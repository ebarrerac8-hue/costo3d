import type { Lot, Movement, ProductionRun } from '../features/operations/types';

type BackupMovement = Movement & { operation_id: string };

export interface OperationsBackup {
  version: 1;
  lots: Lot[];
  runs: ProductionRun[];
  movements: BackupMovement[];
}

const uuid = (v: unknown): v is string => typeof v === 'string'
  && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string';
const date = (v: unknown): v is string => text(v) && Number.isFinite(Date.parse(v));
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 999999999.999;
const quantity = (v: unknown): v is number => number(v) && v >= 0;

function isLot(row: unknown): row is Lot {
  return object(row) && uuid(row.id) && text(row.name) && row.name.trim().length > 0 && [...row.name.trim()].length <= 120
    && (row.kind === 'filamento' || row.kind === 'accesorio') && object(row.metadata)
    && quantity(row.initial_qty) && quantity(row.stock_qty) && date(row.created_at)
    && (row.kind !== 'accesorio' || (Number.isInteger(row.initial_qty) && Number.isInteger(row.stock_qty)));
}

function isRun(row: unknown): row is ProductionRun {
  return object(row) && uuid(row.id) && text(row.name) && row.name.trim().length > 0 && [...row.name.trim()].length <= 120
    && (row.result === 'exitosa' || row.result === 'fallida' || row.result === 'experimental')
    && quantity(row.good_qty) && Number.isInteger(row.good_qty) && (row.result !== 'exitosa' || row.good_qty > 0)
    && quantity(row.minutes) && object(row.metadata) && date(row.run_date) && date(row.created_at)
    && (row.canceled_at === null || date(row.canceled_at));
}

function isMovement(row: unknown): row is BackupMovement {
  if (!object(row) || !uuid(row.id) || !uuid(row.operation_id) || !uuid(row.lot_id)
    || !number(row.quantity) || !quantity(row.waste) || row.waste > Math.abs(row.quantity)
    || !text(row.note) || [...row.note].length > 300 || !date(row.occurred_at)) return false;
  if (row.kind === 'ajuste') return row.quantity !== 0 && row.waste === 0 && row.run_id === null && Boolean(row.note.trim());
  if (!uuid(row.run_id)) return false;
  return (row.kind === 'produccion' && row.quantity < 0)
    || (row.kind === 'reversion' && row.quantity > 0 && row.waste === 0);
}

export function parseOperationsBackup(value: unknown): OperationsBackup {
  if (!object(value) || value.version !== 1) throw new Error('La versión del respaldo de inventario no es compatible.');
  const { lots, runs, movements } = value;
  if (!Array.isArray(lots) || !lots.every(isLot)) throw new Error('El respaldo contiene bobinas o lotes inválidos.');
  if (!Array.isArray(runs) || !runs.every(isRun)) throw new Error('El respaldo contiene impresiones inválidas.');
  if (!Array.isArray(movements) || !movements.every(isMovement)) throw new Error('El respaldo contiene movimientos inválidos.');

  const lotIds = new Set(lots.map((lot) => lot.id.toLowerCase()));
  const runIds = new Set(runs.map((run) => run.id.toLowerCase()));
  const movementIds = new Set(movements.map((move) => move.id.toLowerCase()));
  const operationKeys = new Set(movements.map((move) => `${move.operation_id}/${move.lot_id}/${move.kind}`.toLowerCase()));
  if (lotIds.size !== lots.length || runIds.size !== runs.length || movementIds.size !== movements.length || operationKeys.size !== movements.length) {
    throw new Error('El respaldo de inventario contiene identificadores repetidos.');
  }
  if (movements.some((move) => !lotIds.has(move.lot_id.toLowerCase()) || (move.run_id !== null && !runIds.has(move.run_id.toLowerCase())))) {
    throw new Error('El respaldo tiene movimientos que apuntan a lotes o impresiones faltantes.');
  }
  return { version: 1, lots, runs, movements };
}
