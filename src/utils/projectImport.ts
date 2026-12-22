import { PROJECT_STATUSES, type Filament, type ProjectCostUpdate, type ProjectFormState, type ProjectRecord, type ProjectStatus, type Settings } from '../models/types';
import { isKeychainDifficulty, KEYCHAIN_FIELDS } from './keychainPricing';
import { newId } from './id';
import { readProjectMoney } from './projectPricing';
import { emptyForm, filamentLabel, parseProjectForm, projectColorLimit } from './projectForm';

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} debe ser un objeto JSON.`);
  }
  return value as Record<string, unknown>;
}

function verifyKeys(value: Record<string, unknown>, keys: string[], label: string) {
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) throw new Error(`El campo «${unknown}» no se reconoce en ${label}.`);
}

function readText(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label} debe ser texto.`);
  return value.trim();
}

function readNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} debe ser un número, sin comillas.`);
  return value;
}

function resolveProfile(reference: string, filaments: Filament[]): Filament {
  const byId = filaments.find((profile) => profile.id === reference);
  if (byId) return byId;
  const key = reference.toLocaleLowerCase('es');
  const labelMatches = filaments.filter((profile) => filamentLabel(profile).toLocaleLowerCase('es') === key);
  const matches = labelMatches.length ? labelMatches : filaments.filter((profile) => profile.name.trim().toLocaleLowerCase('es') === key);
  if (!reference || !matches.length) throw new Error(`No hay un perfil de filamento llamado «${reference}». Revisa el nombre en Filamentos.`);
  if (matches.length > 1) throw new Error(`«${reference}» coincide con varios perfiles. Usa la marca y el nombre completos o el identificador del perfil.`);
  return matches[0];
}

export function projectImportTemplate(filaments: Filament[], keychain = false): string {
  const profiles = filaments.slice(0, 2).map((profile) => {
    const label = filamentLabel(profile);
    const duplicates = filaments.filter((item) => filamentLabel(item).toLocaleLowerCase('es') === label.toLocaleLowerCase('es'));
    return duplicates.length > 1 ? profile.id : label;
  });
  return JSON.stringify({
    name: keychain ? 'Llaveros de ejemplo' : 'Piezas de ejemplo', printMinutes: 46, pieces: 2,
    ...(keychain ? { keychain: {
      lengthCm: 6, widthCm: 3.5, difficulty: 'media', colorChanges: 5, purgeGramsPerChange: 0,
      ringUnitCost: 0.65, bagUnitCost: 0.25, stickerUnitCost: 0.05,
    } } : {}),
    filaments: (profiles.length ? profiles : ['Marca Negro', 'Marca Rojo']).map((profile, i) => ({
      profile, grams: i === 0 ? 6.4 : 4.3,
    })),
  }, null, 2);
}

function readJson(source: string): Record<string, unknown> {
  if (source.length > 40_000) throw new Error('El JSON del proyecto es demasiado largo.');
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { throw new Error('Pega un objeto JSON válido.'); }

  return object(raw, 'El JSON');
}

export function parseProjectImport(source: string, filaments: Filament[], settings: Settings) {
  return parseCalculation(readJson(source), filaments, settings);
}

function parseCalculation(input: Record<string, unknown>, filaments: Filament[], settings: Settings) {
  verifyKeys(input, ['name', 'printMinutes', 'pieces', 'filaments', 'advanced', 'notes', 'quoteNotes', 'combinedPrints', 'keychain'], 'el proyecto');

  const form = emptyForm();
  if (input.combinedPrints !== undefined && typeof input.combinedPrints !== 'boolean') {
    throw new Error('combinedPrints debe ser true o false.');
  }
  form.combinedPrints = input.combinedPrints === true;
  if (input.keychain !== undefined) {
    const keychain = object(input.keychain, 'La cotización de llaveros');
    verifyKeys(keychain, [...Object.keys(KEYCHAIN_FIELDS), 'difficulty'], 'la cotización de llaveros');
    if (!isKeychainDifficulty(keychain.difficulty)) throw new Error('Usa dificultad sencilla, media o alta.');
    const numeric = Object.keys(KEYCHAIN_FIELDS) as (keyof typeof KEYCHAIN_FIELDS)[];
    const values = Object.fromEntries(numeric.map((key) => [key, String(readNumber(keychain[key], KEYCHAIN_FIELDS[key]))]));
    form.keychain = { ...values, difficulty: keychain.difficulty } as ProjectFormState['keychain'];
  }
  form.name = readText(input.name, 'El nombre');
  const minutes = readNumber(input.printMinutes, 'El tiempo total de impresión');
  if (!Number.isSafeInteger(minutes) || minutes < 1) throw new Error('Indica el tiempo total de impresión en minutos enteros, mayor que 0.');
  form.hours = minutes < 60 ? '' : String(Math.floor(minutes / 60));
  form.minutes = String(minutes % 60);
  const pieces = readNumber(input.pieces, 'La cantidad de piezas');
  if (!Number.isSafeInteger(pieces) || pieces < 1) throw new Error('Indica un número entero de piezas, mayor que 0.');
  form.pieces = String(pieces);

  const maxColors = projectColorLimit(form.combinedPrints);
  if (!Array.isArray(input.filaments) || input.filaments.length < 1 || input.filaments.length > maxColors) {
    throw new Error(`Incluye de 1 a ${maxColors} filamentos.`);
  }
  form.multicolor = input.filaments.length > 1;
  form.usages = input.filaments.map((item, index) => {
    const label = `el filamento ${index + 1}`;
    const row = object(item, label);
    verifyKeys(row, ['profile', 'grams'], label);
    const profile = resolveProfile(readText(row.profile, `El nombre de ${label}`), filaments);
    const grams = readNumber(row.grams, `El consumo de ${label}`);
    if (grams <= 0) throw new Error(`El consumo de ${label} debe ser mayor que 0.`);
    return { filamentId: profile.id, grams: String(grams) };
  });

  if (input.notes !== undefined) form.notes = readText(input.notes, 'Las notas internas');
  if (input.quoteNotes !== undefined) form.quoteNotes = readText(input.quoteNotes, 'Las notas comerciales');
  if (input.advanced !== undefined) {
    const advanced = object(input.advanced, 'Los datos adicionales');
    const keys = Object.keys(form.adv) as (keyof ProjectFormState['adv'])[];
    verifyKeys(advanced, keys, 'los datos adicionales');
    for (const key of keys) {
      if (advanced[key] !== undefined && advanced[key] !== null) {
        form.adv[key] = String(readNumber(advanced[key], key));
      }
    }
  }

  const parsed = parseProjectForm(form, filaments, settings);
  if (!parsed.input || !parsed.result) {
    throw new Error([...Object.values(parsed.fieldErrors), ...parsed.formErrors].join(' ') || 'Revisa los datos del proyecto.');
  }
  return { form, input: parsed.input, result: parsed.result };
}

export function projectSalesTemplate() {
  return JSON.stringify({
    module: 'projects',
    version: 1,
    projects: [{ id: newId(), name: 'Llaveros de ejemplo', pieces: 2, saleTotal: 50, status: 'entregado' }],
  }, null, 2);
}

function optionalMoney(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  const amount = readNumber(value, label);
  const parsed = readProjectMoney(String(amount));
  if (parsed.error) throw new Error(`${label}. ${parsed.error}`);
  return parsed.value;
}

function parseProjectRecord(raw: unknown, filaments: Filament[], settings: Settings, now: string): ProjectRecord {
  const { id, saleTotal, quoteUnitPrice, status, ...calculation } = object(raw, 'El proyecto');
  if (saleTotal !== undefined && id === undefined) throw new Error('Indica un id único para que el cobro no se duplique al importar de nuevo.');
  const key = id === undefined ? newId() : readText(id, 'El identificador');
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(key)) {
    throw new Error('Usa un identificador de hasta 100 letras, números, guiones o guiones bajos.');
  }
  if (status !== undefined && !PROJECT_STATUSES.includes(status as ProjectStatus)) {
    throw new Error('El estado debe ser cotizacion, pendiente, producido o entregado.');
  }

  const fields = {
    id: `import-${key}`,
    createdAt: now,
    updatedAt: now,
    status: (status as ProjectStatus | undefined) ?? 'cotizacion',
    saleTotal: optionalMoney(saleTotal, 'El total cobrado'),
    quoteUnitPrice: optionalMoney(quoteUnitPrice, 'El precio a cotizar por pieza'),
  };

  if (['printMinutes', 'filaments', 'advanced', 'combinedPrints', 'keychain'].some((field) => field in calculation)) {
    const { form, input, result } = parseCalculation(calculation, filaments, settings);
    return { ...fields, name: form.name, notes: form.notes || undefined, quoteNotes: form.quoteNotes || undefined, input, result };
  }

  verifyKeys(calculation, ['name', 'pieces', 'notes', 'quoteNotes'], 'el cobro');
  if (fields.saleTotal === undefined) throw new Error('Indica el total cobrado o incluye los datos del cálculo.');
  const name = readText(calculation.name, 'El nombre');
  if (!name || name.length > 80) throw new Error('Escribe un nombre de entre 1 y 80 caracteres.');
  const pieces = readNumber(calculation.pieces, 'La cantidad de piezas');
  if (!Number.isSafeInteger(pieces) || pieces < 1) throw new Error('Indica un número entero de piezas, mayor que 0.');
  return {
    ...fields, kind: 'sale', name, pieces, saleTotal: fields.saleTotal,
    notes: calculation.notes === undefined ? undefined : readText(calculation.notes, 'Las notas internas'),
    quoteNotes: calculation.quoteNotes === undefined ? undefined : readText(calculation.quoteNotes, 'Las notas comerciales'),
  };
}

function reviewCostUpdates(
  rows: unknown[], projects: ProjectRecord[], filaments: Filament[], settings: Settings,
) {
  const ids = new Set<string>();
  const updates: ProjectCostUpdate[] = [];
  let skipped = 0;
  for (const [index, value] of rows.entries()) {
    try {
      const { id, notes, ...calculation } = object(value, 'El cálculo');
      const key = 'import-' + readText(id, 'El identificador');
      if (ids.has(key)) throw new Error('El id está repetido en el archivo.');
      ids.add(key);
      const existing = projects.find((project) => project.id === key);
      if (!existing) throw new Error('No se encontró el cobro que debe recibir este cálculo.');
      if (existing.kind !== 'sale') {
        skipped++;
        continue;
      }
      verifyKeys(calculation, ['printMinutes', 'filaments', 'advanced', 'combinedPrints', 'keychain'], 'el cálculo del cobro');
      const extraNotes = notes === undefined ? undefined : readText(notes, 'Las notas internas');
      const { input, result } = parseCalculation({
        ...calculation, name: existing.name, pieces: existing.pieces,
      }, filaments, settings);
      const { kind: _kind, pieces: _pieces, ...saleFields } = existing;
      updates.push({
        sale: existing,
        project: {
          ...saleFields, input, result, updatedAt: new Date().toISOString(),
          notes: [existing.notes, extraNotes].filter(Boolean).join('\n\n') || undefined,
        },
      });
    } catch (problem) {
      if (!(problem instanceof Error)) throw problem;
      throw new Error(`Proyecto ${index + 1}. ${problem.message}`);
    }
  }
  return { updates, skipped } as const;
}

type ProjectImportReview =
  | { form: ReturnType<typeof parseCalculation>; projects?: never; updates?: never; skipped?: never }
  | { projects: ProjectRecord[]; form?: never; updates?: never; skipped?: never }
  | { updates: ProjectCostUpdate[]; skipped: number; form?: never; projects?: never };

export function reviewProjectImport(
  source: string, filaments: Filament[], settings: Settings, fillCalculation = false, existing: ProjectRecord[] = [],
): ProjectImportReview {
  const input = readJson(source);
  if (!('module' in input) && !('projects' in input)) {
    if (fillCalculation && !['id', 'saleTotal', 'quoteUnitPrice', 'status'].some((field) => field in input)) {
      return { form: parseCalculation(input, filaments, settings) } as const;
    }
    const projects = [parseProjectRecord(input, filaments, settings, new Date().toISOString())];
    return { projects } as const;
  }

  if (input.module !== 'projects' || input.version !== 1) {
    throw new Error('Usa un JSON de Proyectos con module «projects» y version 1.');
  }
  verifyKeys(input, ['module', 'version', 'projects', 'mode'], 'la importación');
  if (!Array.isArray(input.projects) || input.projects.length < 1 || input.projects.length > 50) {
    throw new Error('Incluye entre 1 y 50 proyectos en el archivo.');
  }
  if (input.mode === 'complete-costs') return reviewCostUpdates(input.projects, existing, filaments, settings);
  if (input.mode !== undefined) throw new Error('El modo de importación no se reconoce.');
  const now = new Date().toISOString();
  const ids = new Set<string>();
  const projects = input.projects.map((raw, index) => {
    try {
      const row = object(raw, 'El proyecto');
      if (row.id === undefined) throw new Error('Indica un id único para que el cobro no se duplique al importar de nuevo.');
      const project = parseProjectRecord(row, filaments, settings, now);
      if (ids.has(project.id)) throw new Error('El id está repetido en el archivo.');
      ids.add(project.id);
      return project;
    } catch (problem) {
      if (!(problem instanceof Error)) throw problem;
      throw new Error(`Proyecto ${index + 1}. ${problem.message}`);
    }
  });
  return { projects } as const;
}
