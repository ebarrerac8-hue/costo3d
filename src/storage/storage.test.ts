import { describe, expect, it } from 'vitest';
import { buildCalcInput, calculateProject } from '../calculations/calculator';
import type { Filament, ProjectWithoutCost, Project } from '../models/types';
import { backupFileName, createBackup, parseBackup } from './backup';
import type { OperationsBackup } from './operationsBackup';
import { createEmptyData, DEFAULT_SETTINGS, SCHEMA_VERSION } from './defaults';
import { DATA_KEY, DRAFT_KEY, LocalStorageRepository, type KeyValueStore } from './LocalStorageRepository';

class MemoryStore implements KeyValueStore {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? (this.map.get(k) as string) : null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

const settings = { ...DEFAULT_SETTINGS, printerInvestment: 3000, setupCompleted: true };
const filament: Filament = {
  id: 'f1', brand: 'Marca', name: 'Negro', type: 'PLA', spoolPrice: 150, shippingAndTaxes: 25,
  spoolWeightGrams: 1000, color: '#000000', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};

function makeProject(id = 'p1'): Project {
  const input = {
    hours: 2, minutes: 0, multicolor: false, pieces: 1,
    usages: [{ filamentId: 'f1', grams: 50, label: 'Marca Negro', costPerGram: 0.175 }],
    advanced: {
      modelGrams: null, supportGrams: null, purgeGrams: null, prepMinutes: 0, designMinutes: 0, finishMinutes: 0,
      packagingCost: null, deliveryCost: 0, otherCosts: 0, commissionPct: null, commissionFixed: null, marginPct: null,
    },
  };
  return {
    id, name: 'Pieza de prueba', createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
    input, result: calculateProject(buildCalcInput(input, settings)), status: 'cotizacion',
  };
}

describe('LocalStorageRepository', () => {
  it('inicia vacío cuando no hay datos', async () => {
    const repo = new LocalStorageRepository(new MemoryStore());
    const { data, warning } = await repo.load();
    expect(data.projects).toEqual([]);
    expect(data.settings.setupCompleted).toBe(false);
    expect(warning).toBeUndefined();
  });

  it('guarda y recupera configuración, filamentos y proyectos', async () => {
    const store = new MemoryStore();
    const repo = new LocalStorageRepository(store);
    await repo.load();
    await repo.saveSettings(settings);
    await repo.upsertFilament(filament);
    await repo.upsertProject(makeProject());

    const again = await new LocalStorageRepository(store).load();
    expect(again.data.settings.printerInvestment).toBe(3000);
    expect(again.data.filaments.length).toBe(1);
    expect(again.data.projects.length).toBe(1);
    expect(again.data.projects[0].name).toBe('Pieza de prueba');
    expect(again.data.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('actualiza (upsert) y elimina sin duplicar', async () => {
    const store = new MemoryStore();
    const repo = new LocalStorageRepository(store);
    await repo.load();
    await repo.upsertProject(makeProject('p1'));
    await repo.upsertProject({ ...makeProject('p1'), name: 'Renombrado' });
    await repo.upsertProject(makeProject('p2'));
    let data = (await new LocalStorageRepository(store).load()).data;
    expect(data.projects.length).toBe(2);
    expect(data.projects[0].name).toBe('Renombrado');
    await repo.deleteProject('p1');
    data = (await new LocalStorageRepository(store).load()).data;
    expect(data.projects.length).toBe(1);
    expect(data.projects[0].id).toBe('p2');
  });

  it('importa cobros en lote y no reemplaza registros existentes al reintentar', async () => {
    const store = new MemoryStore();
    const repo = new LocalStorageRepository(store);
    await repo.load();
    const first: ProjectWithoutCost = {
      kind: 'sale', id: 'import-first', name: 'Primer pedido', pieces: 2, saleTotal: 100,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    };
    const second = { ...first, id: 'import-second', name: 'Segundo pedido', pieces: 4 };
    expect(await repo.insertProjects([first, second])).toMatchObject({ inserted: 2 });
    await repo.upsertProject({ ...first, saleTotal: 90 });
    expect(await repo.insertProjects([first, second])).toMatchObject({ inserted: 0, records: [{ saleTotal: 90 }, { saleTotal: 100 }] });
    const { data } = await new LocalStorageRepository(store).load();
    expect(data.projects).toMatchObject([{ kind: 'sale', saleTotal: 90 }, { kind: 'sale', saleTotal: 100 }]);
    expect(parseBackup(JSON.stringify(createBackup(data)))).toMatchObject({ ok: true, data: { projects: data.projects } });
  });

  it('guarda un pendiente sin cobro y permite calcularlo con el mismo identificador', async () => {
    const repo = new LocalStorageRepository(new MemoryStore());
    await repo.load();
    const order: ProjectWithoutCost = {
      id: 'p1', kind: 'sale', name: 'Pedido', status: 'pendiente', pieces: 1,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    };
    await repo.upsertProject(order);
    expect((await repo.load()).data.projects).toEqual([order]);
    expect(await repo.completeProjectCost({ sale: order, project: { ...makeProject(), status: 'pendiente' } })).toBe(true);
    expect((await repo.load()).data.projects).toMatchObject([{ id: order.id, status: 'pendiente', result: { pieces: 1 } }]);
  });

  it('completa el costo solo si sigue vigente el cobro revisado', async () => {
    const repo = new LocalStorageRepository(new MemoryStore());
    await repo.load();
    const sale: ProjectWithoutCost = {
      kind: 'sale', id: 'p1', name: 'Cobro', pieces: 1, saleTotal: 100,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    };
    const modified = { ...sale, saleTotal: 90, updatedAt: '2026-01-02T00:00:00Z' };
    await repo.upsertProject(modified);
    expect(await repo.completeProjectCost({ sale, project: makeProject() })).toBe(false);
    const project = { ...makeProject(), saleTotal: modified.saleTotal };
    expect(await repo.completeProjectCost({ sale: modified, project })).toBe(true);
    expect(await repo.completeProjectCost({ sale: modified, project })).toBe(false);
    expect((await repo.load()).data.projects).toEqual([project]);
  });

  it('no deja un lote parcial en memoria si falla el guardado', async () => {
    const store = new MemoryStore();
    const repo = new LocalStorageRepository(store);
    await repo.load();
    const write = store.setItem.bind(store);
    store.setItem = () => { throw new Error('Sin espacio'); };
    const projects = [makeProject('p1'), makeProject('p2')];
    await expect(repo.insertProjects(projects)).rejects.toThrow('No se pudo guardar');
    store.setItem = write;
    expect(await repo.insertProjects(projects)).toMatchObject({ inserted: 2 });
  });

  it('no pierde campos nuevos de configuración al cargar datos antiguos', async () => {
    const store = new MemoryStore();
    const old = createEmptyData();
    const { businessName: _omit, ...withoutBusiness } = old.settings;
    store.setItem(DATA_KEY, JSON.stringify({ ...old, settings: withoutBusiness }));
    const { data } = await new LocalStorageRepository(store).load();
    expect(data.settings.businessName).toBe('');
  });

  it('conserva una copia si los datos están dañados', async () => {
    const store = new MemoryStore();
    store.setItem(DATA_KEY, '{esto no es json');
    const { data, warning } = await new LocalStorageRepository(store).load();
    expect(data.projects).toEqual([]);
    expect(warning).toBeDefined();
    const copies = [...store.map.keys()].filter((k) => k.startsWith(`${DATA_KEY}:corrupt:`));
    expect(copies.length).toBe(1);
    expect(store.map.get(copies[0])).toBe('{esto no es json');
  });

  it('rechaza datos de una versión de esquema más nueva sin borrarlos', async () => {
    const store = new MemoryStore();
    store.setItem(DATA_KEY, JSON.stringify({ ...createEmptyData(), schemaVersion: SCHEMA_VERSION + 1 }));
    const { warning } = await new LocalStorageRepository(store).load();
    expect(warning).toBeDefined();
    expect([...store.map.keys()].some((k) => k.includes(':corrupt:'))).toBe(true);
  });

  it('guarda, recupera y borra el borrador', async () => {
    const store = new MemoryStore();
    const repo = new LocalStorageRepository(store);
    await repo.load();
    expect(await repo.loadDraft()).toBeNull();
    await repo.saveDraft({ savedAt: '2026-01-01T00:00:00.000Z', form: { name: 'Borrador' } as never });
    expect((await repo.loadDraft())?.form.name).toBe('Borrador');
    await repo.clearDraft();
    expect(await repo.loadDraft()).toBeNull();
    expect(store.map.has(DRAFT_KEY)).toBe(false);
  });
});

describe('respaldo JSON', () => {
  const data = { ...createEmptyData(), settings, filaments: [filament], projects: [makeProject()] };

  it('exporta e importa sin perder información', () => {
    const text = JSON.stringify(createBackup(data));
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.projects.length).toBe(1);
      expect(parsed.data.filaments[0].id).toBe('f1');
      const project = parsed.data.projects[0];
      expect(project.kind === 'sale' ? undefined : project.result.totalCost).toBeCloseTo(data.projects[0].result.totalCost, 10);
    }
  });

  it('recupera cobros y saldos y rechaza un historial que apunta a un lote faltante', () => {
    const lotId = 'fb3a3915-c1eb-4c60-bfd7-ca1d6930c1ad';
    const operationId = 'c7d9bc0d-eafd-4b69-bc43-e5f438537251';
    const time = '2026-12-10T00:00:00.000Z';
    const operations: OperationsBackup = {
      version: 1,
      lots: [{
        id: lotId, name: 'Bobina de prueba', kind: 'filamento', initial_qty: 250, stock_qty: 237.875, created_at: time,
        metadata: { filamentId: 'f1', brand: 'Marca', material: 'PLA', color: '#000000', supplier: '', acquiredOn: '', price: 25 },
      }],
      runs: [{
        id: operationId, name: 'Impresión de prueba', run_date: '2026-12-10', result: 'exitosa', good_qty: 2, minutes: 46,
        created_at: time, canceled_at: null, metadata: { projectId: 'p1', settings: '', problems: '', solutions: '', photo: '' },
      }],
      movements: [{
        id: '7e061fd5-c9ec-4d2d-a64e-e46131b174b1', lot_id: lotId, run_id: operationId, operation_id: operationId,
        kind: 'produccion', quantity: -12.125, waste: 0.125, note: '', occurred_at: time,
      }],
    };
    const file = createBackup({ ...data, projects: [{ ...makeProject(), saleTotal: 30 }] }, new Date(time), operations);
    expect(parseBackup(JSON.stringify(file))).toMatchObject({ ok: true, operations, data: { projects: [{ saleTotal: 30 }] } });
    expect(parseBackup(JSON.stringify({ ...file, operations: { ...operations, lots: [] } }))).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ ...file, operations: undefined }))).not.toHaveProperty('operations');
  });

  it('rechaza archivos que no son JSON o que no son de Costo3D', () => {
    expect(parseBackup('hola').ok).toBe(false);
    expect(parseBackup('{"app":"otra","appData":{}}').ok).toBe(false);
    expect(parseBackup('[]').ok).toBe(false);
  });

  it('rechaza proyectos con datos inválidos', () => {
    const bad = createBackup(data);
    const project = bad.appData.projects[0];
    if (project.kind === 'sale') throw new Error('Se esperaba un proyecto con cálculo.');
    (project.result as { totalCost: unknown }).totalCost = 'mucho';
    expect(parseBackup(JSON.stringify(bad)).ok).toBe(false);
    const bad2 = createBackup(data);
    (bad2.appData.filaments[0] as { spoolWeightGrams: number }).spoolWeightGrams = 0;
    expect(parseBackup(JSON.stringify(bad2)).ok).toBe(false);
  });

  it('rechaza identificadores repetidos', () => {
    const dup = createBackup({ ...data, projects: [makeProject('x'), makeProject('x')] });
    expect(parseBackup(JSON.stringify(dup)).ok).toBe(false);
  });

  it('rechaza una versión de esquema más nueva', () => {
    const future = createBackup(data);
    future.appData.schemaVersion = SCHEMA_VERSION + 5;
    expect(parseBackup(JSON.stringify(future)).ok).toBe(false);
  });

  it('el nombre del archivo incluye la fecha', () => {
    expect(backupFileName(new Date(2026, 9, 12))).toBe('costo3d-respaldo-2026-10-12.json');
  });
});
