import type { Filament, ProjectFormState, Settings } from '../models/types';
import { emptyForm, filamentLabel, MAX_COLORS, parseProjectForm } from './projectForm';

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

export function projectImportTemplate(filaments: Filament[]): string {
  const profiles = filaments.slice(0, 2).map((profile) => {
    const label = filamentLabel(profile);
    const duplicates = filaments.filter((item) => filamentLabel(item).toLocaleLowerCase('es') === label.toLocaleLowerCase('es'));
    return duplicates.length > 1 ? profile.id : label;
  });
  return JSON.stringify({
    name: 'Llaveros de ejemplo', printMinutes: 46, pieces: 2,
    filaments: (profiles.length ? profiles : ['Marca Negro', 'Marca Rojo']).map((profile, i) => ({
      profile, grams: i === 0 ? 6.4 : 4.3,
    })),
  }, null, 2);
}

export function parseProjectImport(source: string, filaments: Filament[], settings: Settings) {
  if (source.length > 40_000) throw new Error('El JSON del proyecto es demasiado largo.');
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { throw new Error('Pega un objeto JSON válido.'); }

  const input = object(raw, 'El proyecto');
  verifyKeys(input, ['name', 'printMinutes', 'pieces', 'filaments', 'advanced', 'notes', 'quoteNotes'], 'el proyecto');

  const form = emptyForm();
  form.name = readText(input.name, 'El nombre');
  const minutes = readNumber(input.printMinutes, 'El tiempo total de impresión');
  if (!Number.isSafeInteger(minutes) || minutes < 1) throw new Error('Indica el tiempo total de impresión en minutos enteros, mayor que 0.');
  form.hours = minutes < 60 ? '' : String(Math.floor(minutes / 60));
  form.minutes = String(minutes % 60);
  const pieces = readNumber(input.pieces, 'La cantidad de piezas');
  if (!Number.isSafeInteger(pieces) || pieces < 1) throw new Error('Indica un número entero de piezas, mayor que 0.');
  form.pieces = String(pieces);

  if (!Array.isArray(input.filaments) || input.filaments.length < 1 || input.filaments.length > MAX_COLORS) {
    throw new Error(`Incluye de 1 a ${MAX_COLORS} filamentos.`);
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
