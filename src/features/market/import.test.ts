import { describe, expect, it } from 'vitest';
import { emptyMarketDraft } from './ideas';
import { marketExportBatches, prepareMarketImport } from './import';

const json = (ideas: unknown[]) => JSON.stringify({ module: 'investigacion', version: 1, ideas });
const existing = {
  ...emptyMarketDraft(),
  id: 'ficha-manual',
  updatedAt: '2026-12-06T05:00:00Z',
  name: 'Organización de escritorio',
  category: 'Hogar',
  notes: 'Conservar esta observación.',
  evidence: {
    ...emptyMarketDraft().evidence,
    local: { state: 'comprobada' as const, notes: 'Evidencia anterior.' },
  },
};

describe('importador de Investigación', () => {
  it('detecta coincidencias por nombre y categoría y conserva los campos omitidos', async () => {
    const rows = await prepareMarketImport(json([{
      name: ' organizacion de escritorio ',
      category: 'HOGAR',
      evidence: { local: { notes: 'Evidencia actualizada.' } },
    }]), [existing]);
    const [row] = rows;
    expect(row.id).toBe(existing.id);
    expect(row.expectedUpdatedAt).toBe(existing.updatedAt);
    expect(row.data.notes).toBe(existing.notes);
    expect(row.data.evidence.local).toEqual({ state: 'comprobada', notes: 'Evidencia actualizada.' });
  });

  it('asigna un identificador estable a la misma idea y rechaza lotes ambiguos', async () => {
    const a = { name: 'Idea nueva', category: 'Hogar' };
    const b = { ...a, description: 'Nueva descripción.' };
    expect((await prepareMarketImport(json([a]), []))[0].id)
      .toBe((await prepareMarketImport(json([b]), []))[0].id);
    await expect(prepareMarketImport(json([a, b]), [])).rejects.toThrow('Ficha 2');
    await expect(prepareMarketImport(json([existing]), [existing, { ...existing, id: 'otra' }]))
      .resolves.toHaveLength(1);
    await expect(prepareMarketImport(json([{ name: existing.name, category: existing.category }]), [existing, { ...existing, id: 'otra' }]))
      .rejects.toThrow('varias fichas');
  });

  it('rechaza el lote completo si una ficha carece de los datos necesarios', async () => {
    await expect(prepareMarketImport(json([{ name: 'Válida' }, { name: 'Descartada', status: 'descartado' }]), []))
      .rejects.toThrow(/Ficha 2.*motivo de descarte/);
  });

  it('divide exportaciones grandes en archivos que se pueden volver a importar', async () => {
    const entries = Array.from({ length: 201 }, (_, index) => ({ ...existing, id: String(index), name: 'Ficha ' + index }));
    const files = marketExportBatches(entries);
    expect(files).toHaveLength(2);
    const rows = (await Promise.all(files.map(file => prepareMarketImport(file, [])))).flat();
    expect(rows).toHaveLength(201);
    expect(rows[200].data.notes).toBe(existing.notes);
  });
});
