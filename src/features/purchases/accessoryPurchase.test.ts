import { describe, expect, it } from 'vitest';
import { parseAccessoryPurchase } from './accessoryPurchase';

const row = {
  id: 'b4a825e0-f6a9-433f-8a29-3854cf991994', name: 'Argollas', kind: 'accesorio',
  initial_qty: 100, stock_qty: 93,
  metadata: { supplier: 'Mayoreo', price: 72.41, acquiredOn: '2026-12-21' },
};
const parse = (value: unknown) => parseAccessoryPurchase(JSON.stringify(value));

describe('Importador de accesorios', () => {
  it('conserva el identificador, costo total y las existencias', () => {
    expect(parse([row])[0]).toMatchObject({
      id: row.id, initial_qty: 100, stock_qty: 93,
      metadata: { price: 72.41, supplier: 'Mayoreo', filamentId: '' },
    });
    expect(parse([row])).toEqual(parse([row]));
  });
  it('acepta lotes agotados y precios desconocidos', () => {
    expect(parse([{ ...row, stock_qty: 0, metadata: { price: null } }])[0].stock_qty).toBe(0);
  });
  it('rechaza identificadores duplicados', () => {
    expect(() => parse([row, row])).toThrow(/duplicado/);
  });
  it('rechaza cantidades inválidas y otros tipos de inventario', () => {
    for (const patch of [{ stock_qty: 101 }, { stock_qty: -1 }, { stock_qty: 1.5 },
      { initial_qty: 0 }, { kind: 'filamento' }, { id: 'incorrecto' }]) {
      expect(() => parse([{ ...row, ...patch }])).toThrow();
    }
  });
  it('rechaza costos y fechas inválidos', () => {
    expect(() => parse([{ ...row, metadata: { price: -1 } }])).toThrow();
    expect(() => parse([{ ...row, metadata: { price: 20, acquiredOn: '2026-02-30' } }])).toThrow();
  });
  it('rechaza JSON mal formado y lotes vacíos', () => {
    expect(() => parseAccessoryPurchase('invalid')).toThrow();
    expect(() => parse([])).toThrow();
  });
});
