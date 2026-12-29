import { sendJsonBatches } from '../utils/jsonImport';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppData, Filament, Preferences, ProjectCostUpdate, ProjectRecord, Settings } from '../models/types';
import { createBackup } from './backup';
import { parseOperationsBackup, type OperationsBackup } from './operationsBackup';
import { createEmptyData, DEFAULT_SETTINGS, SCHEMA_VERSION } from './defaults';
import { LocalStorageRepository } from './LocalStorageRepository';
import { StorageError } from './migrations';
import type { FormDraft, LoadResult, StorageRepository } from './StorageRepository';
import { parseAppData } from './validation';

type RecordTable = 'filaments' | 'projects';

function checkError(error: { code: string; message: string } | null, action: string) {
  if (!error) return;
  if (error.code === '42501') throw new StorageError('Supabase rechazó el acceso. Revisa tu sesión y los permisos.');
  if (error.code === 'PGRST205') throw new StorageError('Supabase no encuentra una tabla de Costo3D. Revisa el proyecto configurado.');
  throw new StorageError(`No se pudo ${action} en Supabase. Inténtalo de nuevo.`);
}

export class SupabaseRepository implements StorageRepository {
  private readonly drafts: LocalStorageRepository;

  constructor(private readonly client: SupabaseClient, private readonly userId: string) {
    const prefix = `costo3d:cloud:${userId}:`;
    this.drafts = new LocalStorageRepository({
      getItem: (key) => window.localStorage.getItem(prefix + key),
      setItem: (key, value) => window.localStorage.setItem(prefix + key, value),
      removeItem: (key) => window.localStorage.removeItem(prefix + key),
    });
  }

  private async loadRecords(table: RecordTable): Promise<unknown[]> {
    const rows: unknown[] = [];
    let lastId: string | undefined;

    // Continue until an empty page so a server-side row limit cannot silently truncate records.
    for (;;) {
      let query = this.client.from(table).select('id,data').eq('user_id', this.userId).order('id').limit(500);
      if (lastId !== undefined) query = query.gt('id', lastId);
      const { data, error } = await query;
      checkError(error, `cargar ${table === 'projects' ? 'los proyectos' : 'los filamentos'}`);
      if (!data?.length) return rows;
      for (const row of data) rows.push(row.data);
      lastId = data[data.length - 1].id;
    }
  }

  async load(): Promise<LoadResult> {
    const { data: settings, error } = await this.client.from('settings')
      .select('schema_version,data,preferences').eq('user_id', this.userId).maybeSingle();
    checkError(error, 'cargar la configuración');

    const [filaments, projects] = await Promise.all([
      this.loadRecords('filaments'),
      this.loadRecords('projects'),
    ]);
    const defaults = createEmptyData();
    const result = parseAppData({
      schemaVersion: settings?.schema_version ?? defaults.schemaVersion,
      settings: settings?.data ?? defaults.settings,
      preferences: settings?.preferences ?? defaults.preferences,
      filaments,
      projects,
    });
    if (!result.ok) throw new StorageError(result.errors[0]);
    return { data: result.data };
  }

  async saveSettings(settings: Settings): Promise<void> {
    const { error } = await this.client.from('settings').upsert(
      { user_id: this.userId, schema_version: SCHEMA_VERSION, data: settings },
      { onConflict: 'user_id' },
    );
    checkError(error, 'guardar la configuración');
  }

  async savePreferences(preferences: Preferences): Promise<void> {
    const { error: createError } = await this.client.from('settings').upsert(
      { user_id: this.userId, data: DEFAULT_SETTINGS },
      { onConflict: 'user_id', ignoreDuplicates: true },
    );
    checkError(createError, 'preparar la configuración');
    const { error } = await this.client.from('settings')
      .update({ preferences }).eq('user_id', this.userId).select('user_id').single();
    checkError(error, 'guardar las preferencias');
  }

  private async upsertRecord(table: RecordTable, record: Filament | ProjectRecord): Promise<void> {
    const { error } = await this.client.from(table).upsert(
      { user_id: this.userId, id: record.id, data: record },
      { onConflict: 'user_id,id' },
    );
    checkError(error, 'guardar el registro');
  }

  private async deleteRecord(table: RecordTable, id: string): Promise<void> {
    const { error } = await this.client.from(table).delete().eq('user_id', this.userId).eq('id', id);
    checkError(error, 'eliminar el registro');
  }

  upsertFilament(filament: Filament) { return this.upsertRecord('filaments', filament); }
  deleteFilament(id: string) { return this.deleteRecord('filaments', id); }
  upsertProject(project: ProjectRecord) { return this.upsertRecord('projects', project); }
  async insertProjects(projects: ProjectRecord[]) {
    const results = await sendJsonBatches(projects, 30, async (batch) => {
      const { data: inserted, error } = await this.client.from('projects').upsert(
        batch.map((project) => ({ user_id: this.userId, id: project.id, data: project })),
        { onConflict: 'user_id,id', ignoreDuplicates: true },
      ).select('id');
      checkError(error, 'importar los proyectos');

      const { data: rows, error: readError } = await this.client.from('projects').select('data')
        .eq('user_id', this.userId).in('id', batch.map((project) => project.id));
      checkError(readError, 'consultar los proyectos importados');
      return { records: (rows ?? []).map((row) => row.data as ProjectRecord), inserted: inserted?.length ?? 0 };
    });
    return {
      records: results.flatMap((result) => result.records),
      inserted: results.reduce((sum, result) => sum + result.inserted, 0),
    };
  }

  async completeProjectCost({ sale, project }: ProjectCostUpdate) {
    const { data, error } = await this.client.from('projects').update({ data: project })
      .eq('user_id', this.userId).eq('id', sale.id)
      .eq('data->>kind', 'sale').eq('data->>updatedAt', sale.updatedAt).select('id');
    checkError(error, 'agregar el cálculo al pedido');
    return Boolean(data?.length);
  }

  deleteProject(id: string) { return this.deleteRecord('projects', id); }

  async exportBackup() {
    const { data, error } = await this.client.rpc('export_costo3d_operations_backup', { p_user_id: this.userId });
    if (error?.code === 'PGRST202') throw new StorageError('Falta ejecutar el SQL del respaldo de inventario en Supabase.');
    checkError(error, 'exportar el respaldo');
    if (!data || typeof data !== 'object') throw new StorageError('El respaldo recibido no es válido.');
    const defaults = createEmptyData();
    const result = parseAppData({ ...data, settings: data.settings ?? defaults.settings, preferences: data.preferences ?? defaults.preferences });
    if (!result.ok) throw new StorageError(result.errors[0]);
    return createBackup(result.data, new Date(), parseOperationsBackup(data.operations));
  }

  async replaceAll(data: AppData, operations?: OperationsBackup): Promise<void> {
    const result = parseAppData(data);
    if (!result.ok) throw new StorageError(result.errors[0]);
    const payload = { p_user_id: this.userId, p_data: result.data };
    const { error } = operations
      ? await this.client.rpc('restore_costo3d_operations_backup', { ...payload, p_operations: parseOperationsBackup(operations) })
      : await this.client.rpc('restore_costo3d_backup', payload);
    if (operations && error?.code === 'PGRST202') {
      throw new StorageError('Falta ejecutar el SQL del respaldo de inventario en Supabase.');
    }
    if (operations && error && /^(22|23)/.test(error.code)) {
      throw new StorageError('El archivo contiene datos operativos inválidos. La restauración se canceló.');
    }
    if (error?.code === 'PGRST202') {
      throw new StorageError('Falta ejecutar el SQL de restauración en el proyecto de Supabase.');
    }
    checkError(error, 'restaurar el respaldo');
  }

  loadDraft() { return this.drafts.loadDraft(); }
  saveDraft(draft: FormDraft) { return this.drafts.saveDraft(draft); }
  clearDraft() { return this.drafts.clearDraft(); }
}
