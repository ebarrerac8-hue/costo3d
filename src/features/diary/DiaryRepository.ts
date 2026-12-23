import { sendJsonBatches } from '../../utils/jsonImport';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseDiaryEntry, type DiaryEntry } from './entries';

const fields = 'id,entry_date,title,category,description,tags,links';

function checkDiaryError(error: { code: string } | null, action: string) {
  if (!error) return;
  if (error.code === 'PGRST205') throw new Error('Falta crear la tabla del Diario en Supabase.');
  if (error.code === '42501') throw new Error('Supabase rechazó el acceso al Diario. Revisa tu sesión y tus permisos.');
  throw new Error(`No se pudo ${action}. Inténtalo de nuevo.`);
}

export class DiaryRepository {
  constructor(private readonly client: SupabaseClient, private readonly userId: string) {}

  async load(): Promise<DiaryEntry[]> {
    const entries: DiaryEntry[] = [];
    let lastId: string | undefined;
    for (;;) {
      let query = this.client.from('diary_entries').select(fields).eq('user_id', this.userId).order('id').limit(500);
      if (lastId !== undefined) query = query.gt('id', lastId);
      const { data, error } = await query;
      checkDiaryError(error, 'cargar el Diario');
      if (!data?.length) return entries;
      for (const row of data) entries.push(parseDiaryEntry({ ...row, date: row.entry_date }));
      lastId = data[data.length - 1].id;
    }
  }

  private row(entry: DiaryEntry) {
    const { date, ...fields } = entry;
    return { ...fields, user_id: this.userId, entry_date: date };
  }

  async save(entry: DiaryEntry, editing: boolean): Promise<void> {
    const table = this.client.from('diary_entries');
    const { error } = editing
      ? await table.update(this.row(entry)).eq('user_id', this.userId).eq('id', entry.id).select('id').single()
      : await table.insert(this.row(entry));
    checkDiaryError(error, 'guardar la entrada');
  }

  async remove(id: string): Promise<void> {
    const { error } = await this.client.from('diary_entries').delete().eq('user_id', this.userId).eq('id', id);
    checkDiaryError(error, 'eliminar la entrada');
  }

  async import(entries: DiaryEntry[]): Promise<number> {
    const results = await sendJsonBatches(entries, 200, async (batch) => {
      const { count, error } = await this.client.from('diary_entries')
        .upsert(batch.map((entry) => this.row(entry)), { onConflict: 'user_id,id', ignoreDuplicates: true, count: 'exact' });
      checkDiaryError(error, 'importar las entradas');
      return count ?? 0;
    });
    return results.reduce((total, count) => total + count, 0);
  }
}
