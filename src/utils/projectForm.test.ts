import { describe, expect, it } from 'vitest';
import type { Filament, ProjectWithoutCost, Settings } from '../models/types';
import { DEFAULT_SETTINGS } from '../storage/defaults';
import { emptyForm, formFromProject, gramBreakdownCheck, isFormPristine, parseProjectForm } from './projectForm';
import { parseProjectImport, projectImportTemplate, reviewProjectImport } from './projectImport';
import { accumulatedProduction, realizedSales, recordedInvestment } from './businessFinance';
import { planDetails, planTags } from '../features/diary/planning';
import type { DiaryEntry } from '../features/diary/entries';
import type { Lot } from '../features/operations/types';
import { keychainSize } from './keychainPricing';
import { costFormValues, priceWithCosts } from './projectPricing';
import { quoteLines, filterAndSort, projectsCsv, profitAtSale, summarize } from './projects';

const settings: Settings = { ...DEFAULT_SETTINGS, printerInvestment: 3000, setupCompleted: true };
const filament: Filament = {
  id: 'f1', brand: 'Marca', name: 'Negro', type: 'PLA', spoolPrice: 150, shippingAndTaxes: 50,
  spoolWeightGrams: 1000, color: '#000000', createdAt: '', updatedAt: '',
};
const valid = () => ({ ...emptyForm('f1'), name: 'Soporte', hours: '2', minutes: '30', pieces: '2', usages: [{ filamentId: 'f1', grams: '100' }] });

describe('importación de un cálculo', () => {
  const red = { ...filament, id: 'f2', name: 'Rojo' };
  const profiles = [filament, red];
  const payload = {
    name: 'Llavero', printMinutes: 76, pieces: 2,
    filaments: [{ profile: 'marca negro', grams: 6.4 }, { profile: red.id, grams: 4.3 }],
    advanced: { designMinutes: 8, packagingCost: 0 },
  };
  it('rellena de forma editable un proyecto multicolor y usa los precios actuales', () => {
    const project = parseProjectImport(JSON.stringify(payload), profiles, settings);
    expect(project.form).toMatchObject({
      name: 'Llavero', hours: '1', minutes: '16', pieces: '2', multicolor: true,
      usages: [{ filamentId: 'f1', grams: '6.4' }, { filamentId: 'f2', grams: '4.3' }],
    });
    expect(project.input.advanced).toMatchObject({ designMinutes: 8, packagingCost: 0 });
    expect(project.result.totalGrams).toBeCloseTo(10.7);
  });

  it('rechaza perfiles ambiguos, campos desconocidos y más de cuatro colores', () => {
    const duplicate = { ...red, id: 'f3' };
    const ambiguous = { ...payload, filaments: [{ profile: 'Rojo', grams: 4.3 }] };
    expect(() => parseProjectImport(JSON.stringify(ambiguous), [...profiles, duplicate], settings)).toThrow('varios perfiles');
    expect(() => parseProjectImport(JSON.stringify({ ...payload, tiemmpo: 8 }), profiles, settings)).toThrow('tiemmpo');
    expect(() => parseProjectImport(JSON.stringify({ ...payload, filaments: Array(5).fill(payload.filaments[0]) }), profiles, settings))
      .toThrow('1 a 4');
    expect(() => parseProjectImport(JSON.stringify({ ...payload, filaments: [{ profile: 'Morado', grams: 1 }] }), profiles, settings))
      .toThrow('Morado');
  });

  it('genera una plantilla usable aunque dos perfiles tengan el mismo nombre', () => {
    const duplicates = [filament, { ...filament, id: 'f3' }];
    const project = parseProjectImport(projectImportTemplate(duplicates), duplicates, settings);
    expect(project.form.usages.map((usage) => usage.filamentId)).toEqual(['f1', 'f3']);
  });
});

describe('importación de cobros', () => {
  const first = { id: 'pedido-1', name: 'Primer pedido', pieces: 2, saleTotal: 100, quoteUnitPrice: 25 };
  const second = { id: 'pedido-2', name: 'Segundo pedido', pieces: 4, saleTotal: 100 };
  const batch = (projects: unknown[]) => JSON.stringify({ module: 'projects', version: 1, projects });

  it('suma ambos pagos sin asignar inventario, costos ni ganancias ficticias', () => {
    const { projects = [] } = reviewProjectImport(batch([first, second]), [], settings, true);
    expect(projects).toMatchObject([{ kind: 'sale', quoteUnitPrice: 25 }, { kind: 'sale', pieces: 4 }]);
    expect(projects.every((project) => !('input' in project) && !('result' in project))).toBe(true);
    expect(summarize(projects)).toMatchObject({ soldCount: 2, collected: 200, pricedSales: 0 });
    expect(projectsCsv(projects)).toContain(',100.00,\r\n');
  });

  it('puede guardar en un solo proyecto el cálculo y el monto cobrado, incluso Q0', () => {
    const raw = { ...first, saleTotal: 0, printMinutes: 15, filaments: [{ profile: 'f1', grams: 5 }] };
    expect(reviewProjectImport(JSON.stringify(raw), [filament], settings, true).projects)
      .toMatchObject([{ id: 'import-pedido-1', saleTotal: 0, result: { totalGrams: 5 } }]);
  });

  it('completa un cobro existente con seis colores y conserva el monto, fecha y notas', () => {
    const sale: ProjectWithoutCost = {
      id: 'import-pedido-1', kind: 'sale', name: 'Pedido original', pieces: 4, saleTotal: 100,
      status: 'entregado', quoteUnitPrice: 25, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
      notes: 'Cobro original',
    };
    const profiles = Array.from({ length: 6 }, (_, index) => ({ ...filament, id: String(index) }));
    const source = JSON.stringify({ module: 'projects', version: 1, mode: 'complete-costs', projects: [{
      id: 'pedido-1', combinedPrints: true, printMinutes: 120, notes: 'Datos del laminador',
      filaments: profiles.map((profile) => ({ profile: profile.id, grams: 5 })),
    }] });
    const result = reviewProjectImport(source, profiles, settings, false, [sale]);
    const project = result.updates?.[0]?.project;
    expect(project).toMatchObject({
      id: sale.id, name: sale.name, saleTotal: 100, status: 'entregado', quoteUnitPrice: 25,
      createdAt: sale.createdAt, notes: 'Cobro original\n\nDatos del laminador',
      input: { combinedPrints: true, pieces: 4 }, result: { totalGrams: 30, printHours: 2 },
    });
    expect(project?.input.usages).toHaveLength(6);
    expect(() => reviewProjectImport(source, profiles, settings)).toThrow('No se encontró el cobro');
    expect(reviewProjectImport(source, profiles, settings, false, [project!])).toMatchObject({ updates: [], skipped: 1 });
  });

  it('rechaza todo el archivo al encontrar un id repetido o un monto no válido', () => {
    expect(() => reviewProjectImport(batch([first, first]), [], settings)).toThrow('Proyecto 2. El id está repetido');
    for (const invalid of [-1, '100', 19.123, null]) {
      expect(() => reviewProjectImport(batch([first, { ...second, saleTotal: invalid }]), [], settings)).toThrow('Proyecto 2. El total cobrado');
    }
    expect(() => reviewProjectImport(JSON.stringify({ module: 'diario', entries: [] }), [], settings)).toThrow('Proyectos');
  });
});

describe('cotización de llaveros', () => {
  const payload = {
    name: 'Pedido de prueba', pieces: 4, printMinutes: 60,
    filaments: [{ profile: 'f1', grams: 10 }],
    keychain: {
      lengthCm: 5, widthCm: 3.6, difficulty: 'media', colorChanges: 8, purgeGramsPerChange: 0.25,
      ringUnitCost: 0.65, bagUnitCost: 0.2, stickerUnitCost: 0.05,
    },
  };

  it('cobra los insumos por pieza, la purga faltante y el diseño del pedido', () => {
    const parsed = parseProjectImport(JSON.stringify(payload), [filament], { ...settings, defaultPackagingCost: 3 });
    expect(parsed.result.packagingCost).toBe(1);
    expect(parsed.result.otherCosts).toBeCloseTo(3);
    expect(parsed.result.activeMinutes).toBe(12);
    expect(parsed.result.totalGrams).toBe(10);
    expect(parsed.input.keychain).toMatchObject(payload.keychain);
    const project = { id: 'llavero', name: payload.name, input: parsed.input, result: parsed.result, createdAt: '', updatedAt: '' };
    const costs = costFormValues(project);
    expect(costs.packagingCost).toBe('0');
    expect(costs.otherCosts).toBe('0');
    const adjusted = priceWithCosts(project, { ...costs, packagingCost: '1', designMinutes: '20' }, settings.laborHourValue).project;
    expect(adjusted?.result.packagingCost).toBe(2);
    expect(adjusted?.result.otherCosts).toBeCloseTo(3);
    expect(adjusted?.result.activeMinutes).toBe(20);
    expect(formFromProject(adjusted!).keychain?.stickerUnitCost).toBe('0.05');
  });

  it('aplica ambos límites de tamaño y exige declarar el costo de los insumos', () => {
    expect(keychainSize(6.5, 4)?.label).toBe('Pequeño');
    expect(keychainSize(6.5, 5)?.label).toBe('Mediano');
    expect(keychainSize(7, 4)?.label).toBe('Mediano');
    expect(keychainSize(8, 6)?.label).toBe('Mediano');
    expect(keychainSize(8, 6.1)?.label).toBe('Grande');
    expect(keychainSize(8.5, 6)?.label).toBe('Grande');
    expect(keychainSize(10, 7)?.label).toBe('Grande');
    expect(keychainSize(10, 7.1)).toBeUndefined();
    const source = (keychain: object) => JSON.stringify({ ...payload, keychain });
    expect(() => parseProjectImport(source({ ...payload.keychain, lengthCm: 10.1 }), [filament], settings)).toThrow('El máximo del catálogo');
    expect(() => parseProjectImport(source({ ...payload.keychain, stickerUnitCost: undefined }), [filament], settings)).toThrow('Sticker por pieza');
    expect(() => parseProjectImport(source({ ...payload.keychain, colorChanges: 0 }), [filament], settings)).toThrow('Con cero cambios');
  });
});

describe('formulario del proyecto', () => {
  it('un formulario vacío está "limpio"; uno con datos no', () => {
    expect(isFormPristine(emptyForm('f1'))).toBe(true);
    expect(isFormPristine(valid())).toBe(false);
  });

  it('calcula con solo los campos esenciales', () => {
    const r = parseProjectForm(valid(), [filament], settings);
    expect(r.formErrors).toEqual([]);
    expect(Object.keys(r.fieldErrors).length).toBe(0);
    expect(r.result?.totalGrams).toBe(100);
    expect(r.result?.filamentCost).toBeCloseTo(20, 8);
    expect(r.result?.printHours).toBeCloseTo(2.5, 8);
  });

  it('pide los datos que faltan con mensajes claros', () => {
    const r = parseProjectForm(emptyForm(), [filament], settings);
    expect(r.fieldErrors.name).toBeDefined();
    expect(r.fieldErrors.time).toBeDefined();
    expect(r.fieldErrors['usage-0-filament']).toBeDefined();
    expect(r.fieldErrors['usage-0-grams']).toBeDefined();
    expect(r.result).toBeUndefined();
  });

  it('no permite negativos ni minutos mayores que 59', () => {
    const f = { ...valid(), minutes: '75', adv: { ...valid().adv, otherCosts: '-3' } };
    const r = parseProjectForm(f, [filament], settings);
    expect(r.fieldErrors.minutes).toBeDefined();
    expect(r.fieldErrors['adv.otherCosts']).toBeDefined();
  });

  it('en modo normal solo cuenta el primer filamento; en multicolor suma todos', () => {
    const two = { ...valid(), usages: [{ filamentId: 'f1', grams: '60' }, { filamentId: 'f1', grams: '40' }] };
    expect(parseProjectForm(two, [filament], settings).result?.totalGrams).toBe(60);
    expect(parseProjectForm({ ...two, multicolor: true }, [filament], settings).result?.totalGrams).toBe(100);
  });

  it('advierte (sin bloquear) cuando el desglose no coincide', () => {
    const f = { ...valid(), adv: { ...valid().adv, modelGrams: '80', supportGrams: '10' } };
    expect(gramBreakdownCheck(f).mismatch).toBe(true);
    const r = parseProjectForm(f, [filament], settings);
    expect(r.result?.warnings.length).toBe(1);
  });

  it('conserva el costo de un filamento eliminado al editar un proyecto', () => {
    const first = parseProjectForm(valid(), [filament], settings);
    const again = parseProjectForm(formFromProject({
      id: 'p', name: 'Soporte', createdAt: '', updatedAt: '', input: first.input!, result: first.result!,
    }), [], settings, first.input!.usages);
    expect(again.result?.filamentCost).toBeCloseTo(first.result!.filamentCost, 10);
  });

  it('rechaza comisión + margen ≥ 100 %', () => {
    const f = { ...valid(), adv: { ...valid().adv, commissionPct: '60', marginPct: '45' } };
    expect(parseProjectForm(f, [filament], settings).formErrors.length).toBeGreaterThan(0);
  });
});

describe('proyectos: resumen, filtros y cotización', () => {
  const make = (name: string, status: 'cotizacion' | 'entregado', price: number, createdAt: string) => {
    const base = parseProjectForm(valid(), [filament], settings);
    return {
      id: name, name, createdAt, updatedAt: createdAt, status, input: base.input!,
      result: { ...base.result!, recommendedPrice: price, totalCost: price / 2, profit: price / 4 },
    };
  };
  const list = [make('Alfa', 'cotizacion', 100, '2026-01-01'), make('Beta', 'entregado', 300, '2026-02-01'), make('Gamma', 'cotizacion', 200, '2026-03-01')];

  it('suma los totales', () => {
    const s = summarize(list);
    expect(s.count).toBe(3);
    expect(s.quotedValue).toBe(600);
    expect(s.profit).toBe(150);
  });
  it('busca por nombre, filtra por estado y ordena', () => {
    expect(filterAndSort(list, 'be', 'todos', 'date', 'desc').map((p) => p.name)).toEqual(['Beta']);
    expect(filterAndSort(list, '', 'cotizacion', 'price', 'desc').map((p) => p.name)).toEqual(['Gamma', 'Alfa']);
    expect(filterAndSort(list, '', 'todos', 'cost', 'asc').map((p) => p.name)).toEqual(['Alfa', 'Gamma', 'Beta']);
    expect(filterAndSort(list, '', 'todos', 'date', 'desc').map((p) => p.name)).toEqual(['Gamma', 'Beta', 'Alfa']);
  });
  it('la cotización muestra precio por unidad y total', () => {
    const q = quoteLines(make('X', 'cotizacion', 100, '2026-01-01'));
    expect(q.pieces).toBe(2);
    expect(q.unitPrice).toBe(50);
    expect(q.total).toBe(100);
  });

  it('guarda el precio de cotización y calcula la ganancia sobre el cobro con las comisiones originales', () => {
    const base = make('Llavero', 'entregado', 4.83, '2026-01-01');
    expect(quoteLines(base)).toEqual({ unitPrice: 2.42, total: 4.84, pieces: 2 });
    expect(profitAtSale(base)).toBeUndefined();
    const sold = { ...base, saleTotal: 30, quoteUnitPrice: 13, result: {
      ...base.result, totalCost: 2.9, effective: { ...base.result.effective, commissionPct: 5, commissionFixed: 1 },
    } };
    expect(quoteLines(sold)).toEqual({ unitPrice: 13, total: 26, pieces: 2 });
    expect(profitAtSale(sold)).toBeCloseTo(24.6);
    expect(profitAtSale({ ...sold, saleTotal: 0 })).toBeCloseTo(-3.9);
    expect(summarize([base, sold])).toMatchObject({ soldCount: 1, collected: 30, soldProfit: 24.6 });
    expect(projectsCsv([sold])).toContain(',26.00,30.00,24.60');
  });

  it('ajusta mano de obra y empaque usando la base guardada y conserva el cobro', () => {
    const baseline = make('Llavero', 'entregado', 4.83, '2026-01-01');
    const project = { ...baseline, saleTotal: 30 };
    const form = costFormValues(project);
    expect(priceWithCosts(project, form, 25).project).toBe(project);

    const adjusted = priceWithCosts(project, { ...form, designMinutes: '12', packagingCost: '1.5' }, 25).project!;
    expect(adjusted.saleTotal).toBe(30);
    expect(adjusted.input.usages).toBe(project.input.usages);
    expect(adjusted.result.filamentCost).toBe(project.result.filamentCost);
    expect(adjusted.result.wearCost).toBe(project.result.wearCost);
    expect(adjusted.result.laborCost).toBe(5);
    expect(adjusted.result.packagingCost).toBe(1.5);
    expect(adjusted.input.advanced.designMinutes).toBe(12);
    expect(adjusted.input.advanced.packagingCost).toBe(1.5);
    expect(adjusted.result.totalCost).toBeGreaterThan(project.result.totalCost);
    expect(priceWithCosts(adjusted, { ...costFormValues(adjusted), otherCosts: '2' }, 50).project?.result.laborCost).toBe(5);
    expect(priceWithCosts(project, { ...form, deliveryCost: '-1' }, 25).project).toBeUndefined();
  });

  it('combina un filamento histórico con fechas inclusivas y orden de ganancia', () => {
    const projects = [
      make('Primero', 'cotizacion', 120, new Date(2026, 0, 1, 23, 59).toISOString()),
      make('Segundo', 'cotizacion', 60, new Date(2026, 0, 1, 0, 1).toISOString()),
      make('Después', 'cotizacion', 160, new Date(2026, 0, 2).toISOString()),
    ];
    const label = projects[0].input.usages[0].label;
    expect(filterAndSort(projects, '', 'todos', 'profit', 'asc', {
      filament: label, from: '2026-01-01', to: '2026-01-01',
    }).map((project) => project.name)).toEqual(['Segundo', 'Primero']);
    expect(filterAndSort(projects, '', 'todos', 'profit', 'asc', { filament: 'Otro' })).toEqual([]);
  });

  it('exporta montos, comillas y texto que una hoja de cálculo podría leer como fórmula', () => {
    const project = make('=Nombre, "prueba"', 'cotizacion', 20, new Date(2026, 0, 1).toISOString());
    const csv = projectsCsv([project]);
    expect(csv.startsWith('\uFEFFProyecto,Fecha,Estado')).toBe(true);
    expect(csv).toContain(`"'=Nombre, ""prueba""","2026-01-01","Cotización"`);
    expect(csv).toContain(',10.00,20.00,5.00,20.00,,\r\n');
  });
});


describe('finanzas del panel', () => {
  it('cuenta pagos de lotes y equipo comprado, sin duplicar el perfil de filamento', () => {
    const equipment: DiaryEntry = {
      id: 'equipo', date: '2026-12-01', title: 'Herramienta', category: 'avance',
      description: 'Compra registrada', tags: planTags([], 'equipo', '75', '50'), links: [],
    };
    const lot: Lot = {
      id: 'lote', kind: 'filamento', name: 'Bobina', initial_qty: 100, stock_qty: 10, created_at: '',
      metadata: { price: 20, brand: '', material: '', color: '', supplier: '', acquiredOn: '', filamentId: filament.id },
    };
    const actual = { ...filament, actualSpoolCost: 20 };
    const planned = { ...equipment, id: 'futuro', category: 'pendiente' as const };
    expect(planDetails(equipment.tags)).toEqual({ type: 'equipo', budget: 75, paid: 50 });
    expect(recordedInvestment(300, [actual], [lot], [equipment, planned]))
      .toEqual({ total: 370, printer: 300, supplies: 20, equipment: 50, unpricedLots: 0 });
    expect(recordedInvestment(0, [], [{ ...lot, metadata: { ...lot.metadata, price: null } }, { ...lot, id: 'gratis', metadata: { ...lot.metadata, price: 0 } }], []).unpricedLots).toBe(1);
    expect(recordedInvestment(300, [actual, { ...filament, id: 'sin-pago', costBasis: 'reposicion' }], [], [planned]).total).toBe(320);
  });

  it('importa un pedido pendiente sin costo ni cobro y lo conserva en proyectos', () => {
    const source = JSON.stringify({ module: 'projects', version: 1, projects: [
      { id: 'personalizado', name: 'Pedido personalizado', pieces: 2, status: 'pendiente', notes: 'Después de los lapiceros' },
    ] });
    const result = reviewProjectImport(source, [filament], settings);
    expect(result.projects).toMatchObject([{ kind: 'sale', status: 'pendiente', pieces: 2 }]);
    expect(result.projects?.[0].saleTotal).toBeUndefined();
    expect(realizedSales(result.projects ?? [])).toMatchObject({ collected: 0, pending: 0 });
  });

  it('usa cobros con costos y conserva el conteo pendiente en el resultado real', () => {
    const parsed = parseProjectForm(valid(), [filament], settings);
    const calculated = {
      id: 'proyecto', name: 'Pieza', createdAt: '', updatedAt: '', saleTotal: 100,
      input: parsed.input!, result: { ...parsed.result!, totalCost: 30, failureReserve: 2, maintenanceCost: 1, wearCost: 4,
        effective: { ...parsed.result!.effective, commissionFixed: 2, commissionPct: 5 } },
    };
    const gain = realizedSales([calculated, { ...calculated, saleTotal: undefined }, {
      kind: 'sale', id: 'pendiente', name: 'Pendiente', createdAt: '', updatedAt: '', saleTotal: 50, pieces: 1,
    }]);
    expect(gain).toMatchObject({ costed: 1, pending: 1, net: 66, collected: 150, revenue: 100, cost: 27, commissions: 7, margin: 66 });
    expect(accumulatedProduction([
      calculated,
      { ...calculated, saleTotal: undefined, status: 'producido' },
      { ...calculated, saleTotal: undefined, status: 'cotizacion' },
    ])).toMatchObject({ count: 2, cost: 54, maintenance: 2, failures: 4 });
  });
});
