import { describe, expect, it } from 'vitest';
import { parseDiaryImport } from '../features/diary/entries';
import { parseProductionImport } from '../features/operations/productionImport';
import type { Lot } from '../features/operations/types';
import { DEFAULT_SETTINGS } from '../storage/defaults';
import { parseImportJson, sendJsonBatches } from './jsonImport';
import { reviewProjectImport } from './projectImport';

describe('importaciones de JSON extensas', () => {
  it('acepta BOM y bloques copiados de un chat y detecta JSON incompleto', () => {
    expect(parseImportJson('\uFEFF' + '\x60\x60\x60json\r\n[1,2]\r\n\x60\x60\x60')).toEqual([1, 2]);
    expect(() => parseImportJson('{"a":')).toThrow('quedó incompleto');
  });

  it('lee el Diario por encima del límite anterior incluso con acentos', () => {
    const entries = Array.from({ length: 150 }, (_, i) => ({
      id: String(i), date: '2026-12-22', title: 'Ejemplo ' + i, category: 'pendiente', description: 'á'.repeat(4000),
    }));
    expect(parseDiaryImport(JSON.stringify({ module: 'diario', version: 1, entries }))).toHaveLength(150);
  });

  it('revisa más de 50 proyectos y más de 20 impresiones en la misma entrada', async () => {
    const projects = Array.from({ length: 51 }, (_, i) => ({
      id: String(i), name: 'Venta ' + i, pieces: 1, saleTotal: 25, notes: 'x'.repeat(1000),
    }));
    expect(reviewProjectImport(JSON.stringify({ module: 'projects', version: 1, projects }), [], DEFAULT_SETTINGS).projects)
      .toHaveLength(51);

    const lot: Lot = {
      id: 'bobina', name: 'Bobina', kind: 'filamento', initial_qty: 250, stock_qty: 250, created_at: '',
      metadata: { brand: '', material: '', color: '', supplier: '', price: 30, filamentId: '', acquiredOn: '' },
    };
    const runs = Array.from({ length: 21 }, (_, i) => ({
      key: String(i), name: 'Impresión ' + i, date: '2026-12-22', result: 'exitosa', goodPieces: 1, minutes: 10,
      settings: 'x'.repeat(1800), problems: 'x'.repeat(1800), solutions: 'x'.repeat(1800),
      materials: [{ lot: 'bobina', quantity: 1 }],
    }));
    const text = JSON.stringify({ batchId: 'test', runs });
    expect(text.length).toBeGreaterThan(100000);
    expect(await parseProductionImport(text, [lot], [])).toHaveLength(21);
  });

  it('envía por partes respetando el orden y comunica un guardado parcial', async () => {
    const seen: number[][] = [];
    const reports = await sendJsonBatches([1, 2, 3, 4, 5], 2, async (batch, index) => {
      seen[index] = batch;
      return batch.length;
    });
    expect(seen).toEqual([[1, 2], [3, 4], [5]]);
    expect(reports).toEqual([2, 2, 1]);
    await expect(sendJsonBatches([1, 2], 1, async (_batch, index) => {
      if (index === 1) throw new Error('Error de red');
    })).rejects.toThrow('Se confirmó la primera parte');
  });
});
