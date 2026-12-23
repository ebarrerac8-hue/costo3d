import { stableId } from '../../utils/id';
import { sendJsonBatches } from '../../utils/jsonImport';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseMarketDraft, type MarketIdea } from './ideas';
import type { MarketImportRow } from './import';

export interface MarketImportReport {
  id: string;
  imported_at: string;
  inserted: number;
  updated: number;
  skipped: number;
}

function checkError(error: { code: string } | null, action: string) {
  if (!error) return;
  if (error.code === 'PGRST205') throw new Error('Falta crear la tabla de Investigación en Supabase.');
  if (error.code === '42501') throw new Error('Supabase rechazó el acceso a Investigación. Revisa tu sesión y tus permisos.');
  throw new Error(`No se pudo ${action}. Inténtalo de nuevo.`);
}

export class MarketRepository {
  constructor(private readonly client: SupabaseClient, private readonly userId: string) {}

  async load(): Promise<MarketIdea[]> {
    const ideas: MarketIdea[] = [];
    let lastId: string | undefined;
    for (;;) {
      let query = this.client.from('market_ideas').select('id,data,updated_at').eq('user_id', this.userId).order('id').limit(500);
      if (lastId !== undefined) query = query.gt('id', lastId);
      const { data, error } = await query;
      checkError(error, 'cargar las fichas');
      if (!data?.length) return ideas;
      for (const row of data) ideas.push({ ...parseMarketDraft(row.data), id: row.id, updatedAt: row.updated_at });
      lastId = data[data.length - 1].id;
    }
  }

  async save(idea: MarketIdea, editing: boolean): Promise<void> {
    const { id, updatedAt, ...data } = idea;
    const row = { user_id: this.userId, id, data, updated_at: updatedAt };
    const table = this.client.from('market_ideas');
    const { error } = editing
      ? await table.update(row).eq('user_id', this.userId).eq('id', id).select('id').single()
      : await table.insert(row);
    checkError(error, 'guardar la ficha');
  }

  async remove(id: string): Promise<void> {
    const { error } = await this.client.from('market_ideas').delete().eq('user_id', this.userId).eq('id', id);
    checkError(error, 'eliminar la ficha');
  }

  async importIdeas(batchId: string, rows: MarketImportRow[], update: boolean): Promise<MarketImportReport> {
    const payload = rows.map(({ id, data, expectedUpdatedAt }) => ({ id, data, expected_updated_at: expectedUpdatedAt }));
    const results = await sendJsonBatches(payload, 200, async (batch, index) => {
      const id = index === 0 ? batchId : await stableId(`costo3d:investigacion:${batchId}:${index}`);
      const { data, error } = await this.client.rpc('import_market_ideas', {
        p_user_id: this.userId, p_batch_id: id, p_rows: batch, p_update_existing: update,
      });
      if (error?.code === 'PGRST202') throw new Error('Falta ejecutar el SQL del importador de Investigación en Supabase.');
      if (error?.code === '40001') throw new Error('Una ficha cambió desde la vista previa. Pulsa Revisar JSON de nuevo.');
      checkError(error, 'importar las fichas');
      return data as MarketImportReport;
    });
    return results.reduce((total, batch) => ({
      ...total, inserted: total.inserted + batch.inserted,
      updated: total.updated + batch.updated, skipped: total.skipped + batch.skipped,
    }), { id: batchId, imported_at: results[0]?.imported_at ?? '', inserted: 0, updated: 0, skipped: 0 });
  }

  async history(): Promise<MarketImportReport[]> {
    const { data, error } = await this.client.from('market_imports')
      .select('id,imported_at,inserted,updated,skipped')
      .eq('user_id', this.userId).order('imported_at', { ascending: false }).limit(10);
    if (error?.code === 'PGRST205') throw new Error('Falta ejecutar el SQL del importador de Investigación en Supabase.');
    checkError(error, 'cargar el historial');
    return data ?? [];
  }
}
