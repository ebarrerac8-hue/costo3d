import type { Lot } from '../operations/types';

export type AccessoryLot = Omit<Lot, 'created_at'>;

function object(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}: se esperaba un objeto.`);
  }
  return value as Record<string, unknown>;
}

function str(value: unknown, label: string, required = false, limit = 250): string {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new Error(`${label}: revisa el texto (máximo ${limit} caracteres).`);
  }
  return value.trim();
}

function amount(value: unknown, label: string, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 999999999 ||
      (integer && !Number.isInteger(value)) || Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-6) {
    throw new Error(`${label}: usa ${integer ? 'un entero' : 'un número con hasta tres decimales'} mayor o igual a cero.`);
  }
  return value;
}

export function parseAccessoryPurchase(source: string): AccessoryLot[] {
  let parsed: unknown;
  try { parsed = JSON.parse(source.replace(/^\uFEFF/, '')); }
  catch { throw new Error('El JSON no es válido. Pega solo el contenido del archivo JSON.'); }
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > 200) {
    throw new Error('El JSON debe ser un arreglo de 1 a 200 lotes de accesorios.');
  }
  const ids = new Set<string>();
  return parsed.map((item, index): AccessoryLot => {
    const label = `Lote ${index + 1}`;
    const row = object(item, label);
    if (row.kind !== 'accesorio') throw new Error(`${label}: kind debe ser accesorio.`);
    const id = str(row.id, `${label}, id`, true, 36).toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
      throw new Error(`${label}: usa un UUID válido para id.`);
    }
    if (ids.has(id)) throw new Error(`${label}: id duplicado en el archivo.`);
    ids.add(id);
    const name = str(row.name, `${label}, nombre`, true, 120);
    const initial_qty = amount(row.initial_qty, `${label}, cantidad inicial`, true);
    if (initial_qty === 0) throw new Error(`${label}: la cantidad inicial debe ser mayor que cero.`);
    const stock_qty = amount(row.stock_qty === undefined ? initial_qty : row.stock_qty, `${label}, existencia`, true);
    if (stock_qty > initial_qty) throw new Error(`${label}: la existencia supera la cantidad inicial.`);
    const meta = object(row.metadata, `${label}, metadata`);
    const price = meta.price === null ? null : amount(meta.price, `${label}, precio total de compra`);
    const acquiredOn = str(meta.acquiredOn, `${label}, fecha`, false, 10);
    if (acquiredOn) {
      const date = new Date(acquiredOn + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(acquiredOn) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== acquiredOn) {
        throw new Error(`${label}: fecha inválida; usa AAAA-MM-DD o una cadena vacía.`);
      }
    }
    return {
      id, name, kind: 'accesorio', initial_qty, stock_qty,
      metadata: {
        brand: str(meta.brand, `${label}, marca`),
        material: str(meta.material, `${label}, material`),
        color: str(meta.color, `${label}, color`),
        supplier: str(meta.supplier, `${label}, proveedor`),
        acquiredOn, price, filamentId: '',
      },
    };
  });
}

export const accessoryPrompt = `Genera únicamente un JSON válido (arreglo) para importar accesorios a Costo3D.
Cada lote debe tener esta estructura:
[
  {
    "id": "b4a825e0-f6a9-433f-8a29-3854cf991994",
    "name": "Argollas plateadas",
    "kind": "accesorio",
    "initial_qty": 100,
    "stock_qty": 100,
    "metadata": {
      "brand": "",
      "material": "Metal",
      "color": "Plateado",
      "supplier": "",
      "acquiredOn": "",
      "price": 72.41,
      "filamentId": ""
    }
  }
]
Genera un UUID nuevo y distinto por lote nuevo; conserva el mismo UUID si se trata de una corrección o reenvío de la misma compra. No uses el UUID del ejemplo en compras reales. Separa lotes de compras con costos distintos. initial_qty y stock_qty son enteros, y stock_qty no puede superar initial_qty. Para cadenas por metro registra centímetros enteros e indícalo en el nombre. price es el costo TOTAL del lote en quetzales, incluyendo su parte proporcional de descuento y envío (hasta tres decimales); usa null si se desconoce. Deja los textos desconocidos vacíos y fechas en AAAA-MM-DD o vacías. No inventes cantidades ni precios.`;
