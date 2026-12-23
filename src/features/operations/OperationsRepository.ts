import { sendJsonBatches } from '../../utils/jsonImport';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProductionImportRow } from './productionImport';
import type { Filament } from '../../models/types';
import type { Lot, MaterialUse, Movement, ProductionRun, RunInput, StockReconciliationRow } from './types';

type Table = 'inventory_lots' | 'production_runs' | 'inventory_movements';

function checkError(error: { code: string; message: string } | null, action: string) {
  if (!error) return;
  if (error.code === 'PGRST205' || error.code === 'PGRST202') {
    throw new Error('Falta ejecutar el SQL de Inventario y Producción en Supabase.');
  }
  if (error.code === '22023' || error.code === '42501') throw new Error(error.message);
  throw new Error(`No se pudo ${action}. Inténtalo de nuevo.`);
}

export class OperationsRepository {
  constructor(private readonly client: SupabaseClient, private readonly userId: string) {}

  private async read<T>(table: Table, columns: string): Promise<T[]> {
    const rows: T[] = [];
    let lastId: string | undefined;
    for (;;) {
      let query = this.client.from(table).select(columns).eq('user_id', this.userId).order('id').limit(500);
      if (lastId !== undefined) query = query.gt('id', lastId);
      const { data, error } = await query;
      checkError(error, 'cargar los registros');
      if (!data?.length) return rows;
      const page = data as unknown as ({ id: string } & T)[];
      rows.push(...page);
      lastId = page[page.length - 1].id;
    }
  }

  async loadLots() {
    const lots = await this.read<Lot>('inventory_lots', 'id,name,kind,initial_qty,stock_qty,metadata,created_at');
    return lots.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async load() {
    const [lots, runs, movements] = await Promise.all([
      this.loadLots(),
      this.read<ProductionRun>('production_runs', 'id,run_date,name,result,good_qty,minutes,metadata,created_at,canceled_at'),
      this.read<Movement>('inventory_movements', 'id,lot_id,run_id,kind,quantity,waste,note,occurred_at'),
    ]);
    return {
      lots,
      runs: runs.sort((a, b) => b.run_date.localeCompare(a.run_date) || Date.parse(b.created_at) - Date.parse(a.created_at)),
      movements: movements.sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)),
    };
  }

  async saveLot(lot: Omit<Lot, 'created_at'>, editing: boolean) {
    const table = this.client.from('inventory_lots');
    const { error } = editing
      ? await table.update({ name: lot.name, metadata: lot.metadata }).eq('user_id', this.userId).eq('id', lot.id).select('id').single()
      : await table.upsert({ ...lot, user_id: this.userId }, { onConflict: 'user_id,id', ignoreDuplicates: true });
    checkError(error, 'guardar el lote');
  }

  async importAccessories(lots: Omit<Lot, 'created_at'>[]): Promise<{ saved: number; skipped: number }> {
    if (!lots.length || lots.some((lot) => lot.kind !== 'accesorio')) {
      throw new Error('Selecciona los accesorios que deseas importar.');
    }
    const results = await sendJsonBatches(lots, 200, async (batch) => {
      const { data, error } = await this.client.from('inventory_lots')
        .upsert(batch.map((lot) => ({ ...lot, user_id: this.userId })), {
          onConflict: 'user_id,id', ignoreDuplicates: true,
        }).select('id');
      checkError(error, 'importar los accesorios');
      return data?.length ?? 0;
    });
    const saved = results.reduce((total, count) => total + count, 0);
    return { saved, skipped: lots.length - saved };
  }

  async linkFilament(lot: Lot, filamentId: string) {
    const { data, error } = await this.client.from('inventory_lots')
      .update({ metadata: { ...lot.metadata, filamentId } })
      .eq('user_id', this.userId).eq('id', lot.id).eq('kind', 'filamento')
      .eq('metadata', JSON.stringify(lot.metadata)).select('id').maybeSingle();
    checkError(error, 'vincular la bobina');
    if (!data) throw new Error('La bobina cambió. Recarga Inventario antes de volver a vincularla.');
  }

  async adjust(operationId: string, lotId: string, delta: number, note: string) {
    const { error } = await this.client.rpc('adjust_costo3d_inventory', {
      p_user_id: this.userId, p_operation_id: operationId, p_lot_id: lotId, p_delta: delta, p_note: note,
    });
    checkError(error, 'ajustar las existencias');
  }

  async count(operationId: string, lot: Lot, count: number, note: string) {
    const { error } = await this.client.rpc('count_costo3d_inventory', {
      p_user_id: this.userId, p_operation_id: operationId, p_lot_id: lot.id,
      p_expected: lot.stock_qty, p_count: count, p_note: note,
    });
    if (error?.code === 'PGRST202') throw new Error('Falta ejecutar el SQL de corrección de existencias.');
    checkError(error, 'guardar el conteo');
  }

  async reconcile(runId: string, run: RunInput, rows: StockReconciliationRow[]) {
    const { error } = await this.client.rpc('reconcile_costo3d_filament_stock', {
      p_user_id: this.userId, p_run_id: runId, p_run: run, p_rows: rows,
    });
    if (error?.code === 'PGRST202') throw new Error('Falta ejecutar el SQL de corrección de existencias.');
    checkError(error, 'registrar las bobinas y la impresión');
  }

  async record(runId: string, run: RunInput, materials: MaterialUse[]) {
    const { error } = await this.client.rpc('record_costo3d_production', {
      p_user_id: this.userId, p_run_id: runId, p_run: run, p_materials: materials,
    });
    checkError(error, 'registrar la impresión');
  }

  async importProduction(rows: ProductionImportRow[]): Promise<{ saved: number; skipped: number }> {
    const results = await sendJsonBatches(rows, 20, async (batch) => {
      const { data, error } = await this.client.rpc('import_costo3d_production', {
        p_user_id: this.userId, p_rows: batch,
      });
      if (error?.code === 'PGRST202') throw new Error('Falta ejecutar el SQL del importador de Producción en Supabase.');
      if (error?.code === '40P01' || error?.code === '40001') throw new Error('Hubo otro cambio en el inventario. Intenta guardar este mismo grupo otra vez.');
      checkError(error, 'importar las impresiones');
      return data as { saved: number; skipped: number };
    });
    return results.reduce((total, batch) => ({
      saved: total.saved + batch.saved, skipped: total.skipped + batch.skipped,
    }), { saved: 0, skipped: 0 });
  }

  async cancel(runId: string) {
    const { error } = await this.client.rpc('cancel_costo3d_production', { p_user_id: this.userId, p_run_id: runId });
    checkError(error, 'anular la impresión');
  }

  async importFilamentPurchase(rows: Array<{ profile: Filament; lot: {
    id: string; name: string; stockQty: number; metadata: Lot['metadata'];
  } | null }>): Promise<{ profiles: number; lots: number }> {
    const results = await sendJsonBatches(rows, 60, async (batch) => {
      const { data, error } = await this.client.rpc('import_costo3d_filaments', {
        p_user_id: this.userId, p_rows: batch,
      });
      if (error?.code === 'PGRST202') throw new Error('Falta ejecutar el SQL del importador de filamentos en Supabase.');
      checkError(error, 'importar las bobinas');
      return data as { profiles: number; lots: number };
    });
    return results.reduce((total, batch) => ({
      profiles: total.profiles + batch.profiles, lots: total.lots + batch.lots,
    }), { profiles: 0, lots: 0 });
  }
}

