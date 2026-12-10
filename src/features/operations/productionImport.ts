import type { Project } from '../../models/types';
import { stableId } from '../../utils/id';
import { productionResults, realAmount, today, validateUsage, type Lot, type MaterialUse, type RunInput } from './types';

export interface ProductionImportRow {
  id: string;
  run: RunInput;
  materials: MaterialUse[];
}

type NamedRecord = { id: string; name: string };
const normalize = (value: string) => value.toLocaleLowerCase('es');

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Revisa ${label}. Se espera un objeto JSON.`);
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number, optional = false): string {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length > max || (!optional && !value.trim())) {
    throw new Error(`Revisa ${label}. Usa texto de hasta ${max} caracteres.`);
  }
  return value.trim();
}

function amount(value: unknown, label: string, integer = false): number {
  if (typeof value !== 'number') throw new Error(`Escribe ${label} como número, sin comillas.`);
  return realAmount(String(value), label, integer);
}

function match<T extends NamedRecord>(reference: string, options: readonly T[], label: string): T {
  const exact = options.find((item) => item.id === reference);
  if (exact) return exact;
  const matches = options.filter((item) => normalize(item.name.trim()) === normalize(reference));
  if (!matches.length) throw new Error(`No se encontró ${label} «${reference}».`);
  if (matches.length > 1) throw new Error(`Hay varios registros con el nombre «${reference}». Usa el identificador exacto.`);
  return matches[0];
}

function runDate(value: unknown): string {
  const date = text(value, 'la fecha', 10);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
    || date.startsWith('0000')) {
    throw new Error('Escribe una fecha válida con formato AAAA-MM-DD.');
  }
  return date;
}

export async function parseProductionImport(source: string, lots: Lot[], projects: Project[]): Promise<ProductionImportRow[]> {
  if (source.length > 100_000) throw new Error('El JSON de producción es demasiado largo.');
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { throw new Error('Pega un objeto JSON válido.'); }
  const input = record(raw, 'la importación');
  if (!Array.isArray(input.runs) || input.runs.length < 1 || input.runs.length > 20) {
    throw new Error('Incluye de 1 a 20 impresiones en la lista runs.');
  }
  const batch = normalize(text(input.batchId, 'el identificador del grupo (batchId)', 100));
  const keys = new Set<string>();
  return Promise.all(input.runs.map(async (value, index) => {
    try {
      const row = record(value, 'la impresión');
      const key = normalize(text(row.key, 'la clave de la impresión', 80));
      if (keys.has(key)) throw new Error('La clave de la impresión está repetida.');
      keys.add(key);
      const result = row.result as RunInput['result'];
      if (typeof result !== 'string' || !Object.keys(productionResults).includes(result)) throw new Error('Usa un resultado válido: exitosa, fallida o experimental.');
      const good = amount(row.goodPieces, 'la cantidad de piezas buenas', true);
      if (result === 'exitosa' && good === 0) throw new Error('Una impresión exitosa debe registrar al menos una pieza buena.');
      const projectRef = text(row.project, 'el proyecto', 120, true);
      const projectId = projectRef ? match(projectRef, projects, 'el proyecto').id : '';
      const run: RunInput = {
        name: text(row.name, 'el nombre', 120), run_date: runDate(row.date), result, good_qty: good,
        minutes: amount(row.minutes, 'el tiempo real en minutos'),
        metadata: { projectId, settings: text(row.settings, 'la configuración', 2000, true),
          problems: text(row.problems, 'los problemas', 2000, true), solutions: text(row.solutions, 'las soluciones', 2000, true), photo: '' },
      };
      if (!Array.isArray(row.materials) || row.materials.length < 1 || row.materials.length > 12) {
        throw new Error('Incluye de 1 a 12 lotes en la lista materials.');
      }
      const materials = row.materials.map((value) => {
        const row = record(value, 'el material');
        const lot = match(text(row.lot, 'la bobina o lote', 120), lots, 'el lote');
        return {
          lot_id: lot.id, quantity: amount(row.quantity, 'el consumo total'),
          waste: row.waste === undefined ? 0 : amount(row.waste, 'el desperdicio'),
        };
      });
      return { id: await stableId(`costo3d:produccion:v1:${JSON.stringify([batch, key])}`), run, materials };
    } catch (error) {
      throw new Error(`Impresión ${index + 1}. ${error instanceof Error ? error.message : 'Datos inválidos.'}`);
    }
  }));
}

export function previewProductionImport(rows: ProductionImportRow[], lots: Lot[], registered: Set<string>) {
  const pending = rows.filter((row) => !registered.has(row.id));
  const consumption = new Map<string, number>();
  for (const row of pending) {
    validateUsage(row.materials, lots);
    for (const material of row.materials) {
      consumption.set(material.lot_id, (consumption.get(material.lot_id) ?? 0) + Math.round(material.quantity * 1000));
    }
  }
  const stock = lots.filter((lot) => consumption.has(lot.id)).map((lot) => {
    const used = consumption.get(lot.id)!;
    const remaining = Math.round(lot.stock_qty * 1000) - used;
    return { lot, used: used / 1000, remaining: remaining / 1000 };
  });
  return { pending, stock, shortage: stock.some((row) => row.remaining < 0) };
}

export function productionImportTemplate(lots: Lot[]) {
  const lot = lots.find((item) => item.kind === 'filamento' && item.stock_qty >= 0.002) ?? lots.find((item) => item.stock_qty >= 2);
  const reference = lot && (lots.filter((item) => normalize(item.name.trim()) === normalize(lot.name.trim())).length > 1 ? lot.id : lot.name);
  const precision = lot?.kind === 'filamento' ? 1000 : 1;
  const total = lot ? Math.min(10, Math.floor(lot.stock_qty * precision / 2) / precision) : 5;
  return JSON.stringify({
    batchId: `produccion-${today()}-${crypto.randomUUID().slice(0, 8)}`,
    runs: [
      { key: 'primera', name: 'Impresión buena de ejemplo', date: today(), result: 'exitosa', goodPieces: 1, minutes: 30,
        materials: [{ lot: reference ?? 'Nombre de tu bobina', quantity: total, waste: 0 }] },
      { key: 'segunda', name: 'Impresión fallida de ejemplo', date: today(), result: 'fallida', goodPieces: 0, minutes: 12,
        materials: [{ lot: reference ?? 'Nombre de tu bobina', quantity: total, waste: total }],
        problems: 'Escribe qué salió mal.', solutions: 'Escribe qué corregiste.' },
    ],
  }, null, 2);
}
