import { describe, expect, it } from 'vitest';
import { parseProductionImport, previewProductionImport, productionImportTemplate } from './productionImport';
import type { Lot } from './types';

const lot: Lot = {
  id: 'ff24fb51-69bd-4e3d-90fe-6be740d8f599', name: 'SUNLU Negro', kind: 'filamento',
  initial_qty: 250, stock_qty: 20, created_at: '2026-12-10T00:00:00Z',
  metadata: { brand: 'SUNLU', material: 'PLA', color: '#111111', supplier: '', acquiredOn: '', price: 43.91, filamentId: 'perfil-negro' },
};

describe('importación por grupo en Producción', () => {
  it('suma el consumo y omite las impresiones registradas aunque cambie el saldo', async () => {
    const input = JSON.parse(productionImportTemplate([lot]));
    input.runs[0].materials[0].quantity = 11;
    const rows = await parseProductionImport(JSON.stringify(input), [lot], []);
    const preview = previewProductionImport(rows, [lot], new Set());
    expect(preview).toMatchObject({ shortage: true, stock: [{ used: 21, remaining: -1 }] });
    const remaining = previewProductionImport(rows, [lot], new Set([rows[0].id]));
    expect(remaining).toMatchObject({ shortage: false, stock: [{ used: 10, remaining: 10 }] });
    expect(await parseProductionImport(JSON.stringify(input), [lot], [])).toEqual(rows);
  });

  it('rechaza fechas inexistentes y claves repetidas', async () => {
    const input = JSON.parse(productionImportTemplate([lot]));
    input.runs[1].key = input.runs[0].key;
    await expect(parseProductionImport(JSON.stringify(input), [lot], [])).rejects.toThrow('repetida');
    input.runs[1].key = 'segunda';
    input.runs[1].date = '2026-02-30';
    await expect(parseProductionImport(JSON.stringify(input), [lot], [])).rejects.toThrow('fecha válida');
  });
});
