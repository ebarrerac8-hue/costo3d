export const lotKinds = { filamento: 'Filamento', accesorio: 'Accesorio' } as const;
export const productionResults = { exitosa: 'Exitosa', fallida: 'Fallida', experimental: 'Experimental' } as const;
export type LotKind = keyof typeof lotKinds;
export type ProductionResult = keyof typeof productionResults;
export type OperationsSection = 'inventario' | 'produccion';

export interface LotDetails {
  brand: string;
  material: string;
  color: string;
  supplier: string;
  acquiredOn: string;
  price: number | null;
  filamentId: string;
}

export interface Lot {
  id: string;
  name: string;
  kind: LotKind;
  initial_qty: number;
  stock_qty: number;
  metadata: LotDetails;
  created_at: string;
}

export interface RunDetails {
  projectId: string;
  filamentProfiles?: Record<string, string>;
  settings: string;
  problems: string;
  solutions: string;
  photo: string;
}

export interface RunInput {
  name: string;
  run_date: string;
  result: ProductionResult;
  good_qty: number;
  minutes: number;
  metadata: RunDetails;
}

export interface ProductionRun extends RunInput {
  id: string;
  created_at: string;
  canceled_at: string | null;
}

export interface MaterialUse {
  lot_id: string;
  quantity: number;
  waste: number;
}

export interface StockReconciliationRow {
  profile_id: string;
  lot_id: string;
  mode: 'new' | 'keep' | 'repair';
  expected_stock: number | null;
  expected_initial: number | null;
  used: number;
}

export interface Movement {
  id: string;
  lot_id: string;
  run_id: string | null;
  kind: 'produccion' | 'ajuste' | 'reversion';
  quantity: number;
  waste: number;
  note: string;
  occurred_at: string;
}

export const unit = (kind: LotKind) => kind === 'filamento' ? 'g' : 'u.';

export function realAmount(value: string, label: string, integer = false): number {
  const number = Number(value);
  if (!value.trim() || !Number.isFinite(number) || number < 0 || number > 999999999
    || (integer && !Number.isInteger(number)) || Math.abs(number * 1000 - Math.round(number * 1000)) > 1e-6) {
    throw new Error(`Revisa ${label}. Usa ${integer ? 'un número entero' : 'hasta tres decimales'} mayor o igual a cero.`);
  }
  return number;
}

export function validateUsage(rows: MaterialUse[], lots: Lot[]) {
  const lotMap = new Map(lots.map((lot) => [lot.id, lot]));
  const seen = new Set<string>();
  for (const row of rows) {
    const lot = lotMap.get(row.lot_id);
    if (!lot || seen.has(row.lot_id)) throw new Error('Selecciona un lote distinto en cada fila.');
    if (row.quantity <= 0 || row.waste > row.quantity) throw new Error('El consumo debe ser mayor que cero e incluir el desperdicio.');
    if (lot.kind === 'accesorio' && (!Number.isInteger(row.quantity) || !Number.isInteger(row.waste))) {
      throw new Error('Los accesorios se registran en unidades enteras.');
    }
    if (row.quantity > lot.stock_qty) throw new Error(`El consumo supera las existencias de «${lot.name}».`);
    seen.add(row.lot_id);
  }
}

export function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
