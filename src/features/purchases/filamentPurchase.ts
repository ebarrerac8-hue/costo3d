import { stableId } from '../../utils/id';
import { FILAMENT_TYPES, type Filament, type FilamentType } from '../../models/types';

export interface PurchaseMaterial {
  profile: Filament;
  lotId: string;
  paid: number | null;
  supplier: string;
  available: string;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Se esperaba un objeto JSON.');
  return value as Record<string, unknown>;
}

function readText(value: unknown, label: string, max: number, optional = false): string {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length > max || (!optional && !value.trim())) {
    throw new Error(`Revisa ${label}. Usa texto de hasta ${max} caracteres.`);
  }
  return value.trim();
}

function readNumber(value: unknown, label: string, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > 999999999
    || Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-6) {
    throw new Error(`Revisa ${label}. Usa un número válido con hasta tres decimales.`);
  }
  return value;
}

export async function parsePurchase(text: string): Promise<PurchaseMaterial[]> {
  if (new TextEncoder().encode(text).length > 200_000) throw new Error('El JSON supera los 200 KB.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('El contenido no es un JSON válido.'); }
  const data = record(raw);
  if (data.module !== 'compra_filamentos' || data.version !== 1 || !Array.isArray(data.materials)) {
    throw new Error('Se necesita el formato compra_filamentos, versión 1, con la lista materials.');
  }
  if (data.materials.length < 1 || data.materials.length > 60) throw new Error('Incluye entre 1 y 60 bobinas por lote.');
  const purchaseId = readText(data.purchaseId, 'el identificador de la compra', 100);
  const keys = new Set<string>();
  const createdAt = new Date().toISOString();
  const result: PurchaseMaterial[] = [];
  for (const [index, rawRow] of data.materials.entries()) {
    try {
      const row = record(rawRow);
      const brand = readText(row.brand, 'la marca', 40);
      const name = readText(row.name, 'el nombre', 40);
      const key = readText(row.key, 'la clave de la bobina', 80).toLowerCase();
      if (keys.has(key)) throw new Error('La clave está repetida.');
      keys.add(key);
      if (!FILAMENT_TYPES.includes(row.type as FilamentType)) throw new Error('El tipo de material es inválido.');
      const color = readText(row.color, 'el color visual', 7);
      if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('El color visual debe tener formato hexadecimal.');
      const weight = readNumber(row.grams, 'el peso', 0.001);
      const paid = row.paid === null || row.paid === undefined ? null : readNumber(row.paid, 'el gasto real', 0);
      const quoted = readNumber(row.quoted, 'el precio para costear', 0);
      const shipping = row.shipping === undefined ? 0 : readNumber(row.shipping, 'el envío para costear', 0);
      const basis = row.basis;
      if (basis !== 'estimado' && basis !== 'reposicion' && basis !== 'pagado') {
        throw new Error('Indica si el costo es estimado, de reposición o pagado.');
      }
      const available = row.available === null || row.available === undefined ? '' : String(readNumber(row.available, 'la existencia', 0));
      if (available && Number(available) > weight) throw new Error('La existencia supera el peso inicial.');
      const id = await stableId(`costo3d:compra:v1:${JSON.stringify([purchaseId, key])}`);
      result.push({
        profile: {
          id, brand, name, type: row.type as FilamentType, color, spoolWeightGrams: weight,
          spoolPrice: quoted, shippingAndTaxes: shipping, costBasis: basis, actualSpoolCost: paid,
          createdAt, updatedAt: createdAt,
        },
        lotId: id, paid, supplier: readText(row.supplier, 'el proveedor', 120, true), available,
      });
    } catch (error) {
      throw new Error(`Bobina ${index + 1}. ${error instanceof Error ? error.message : 'Datos inválidos.'}`);
    }
  }
  return result;
}
