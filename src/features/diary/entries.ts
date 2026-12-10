export const DIARY_CATEGORIES = {
  decision: 'Decisión',
  idea: 'Idea',
  estrategia: 'Estrategia',
  aprendizaje: 'Aprendizaje',
  politica: 'Principio o política',
  clientes: 'Clientes',
  incidencia: 'Error o solución',
  avance: 'Avance',
  reunion: 'Reunión',
  meta: 'Meta',
  investigacion: 'Investigación',
  pendiente: 'Pendiente',
} as const;

export type DiaryCategory = keyof typeof DIARY_CATEGORIES;

export interface DiaryDraft {
  date: string;
  title: string;
  category: DiaryCategory;
  description: string;
  tags: string[];
  links: string[];
}

export type DiaryEntry = DiaryDraft & { id: string };
type ImportedEntry = DiaryDraft & { id?: string };
const MAX_IMPORT_SIZE = 1_000_000;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Se esperaba un objeto JSON.');
  }
  return value as Record<string, unknown>;
}

function isCategory(value: unknown): value is DiaryCategory {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DIARY_CATEGORIES, value);
}

function textField(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new Error(`${label} debe tener entre 1 y ${max} caracteres.`);
  }
  return value.trim();
}

function items(value: unknown, label: string, max: number, length: number): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) {
    throw new Error(`${label} admite hasta ${max} elementos.`);
  }
  return [...new Set(value.map((item) => textField(item, label, length)))];
}

function checkDate(value: unknown): string {
  if (typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + 'T00:00:00Z');
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
  }
  throw new Error('La fecha debe ser válida y tener el formato AAAA-MM-DD.');
}

export function parseDiaryDraft(value: unknown): DiaryDraft {
  const row = record(value);
  if (!isCategory(row.category)) throw new Error('Selecciona una categoría válida.');
  const links = items(row.links, 'Enlaces', 8, 2000);
  for (const link of links) {
    if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) {
      throw new Error('Los enlaces deben empezar con https:// o http:// y tener una dirección válida.');
    }
  }
  return {
    date: checkDate(row.date),
    title: textField(row.title, 'El título', 120),
    category: row.category,
    description: textField(row.description, 'La descripción', 6000),
    tags: items(row.tags, 'Etiquetas', 12, 40),
    links,
  };
}

export function parseDiaryEntry(value: unknown): DiaryEntry {
  const row = record(value);
  return { ...parseDiaryDraft(row), id: textField(row.id, 'El identificador', 100) };
}

export function parseDiaryImport(text: string): ImportedEntry[] {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_SIZE) {
    throw new Error('El JSON supera el máximo de 1 MB.');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('El texto no es un JSON válido.');
  }
  const file = record(value);
  if (file.module !== 'diario' || file.version !== 1 || !Array.isArray(file.entries)) {
    throw new Error('El JSON debe incluir module: "diario", version: 1 y la lista entries.');
  }
  if (!file.entries.length) throw new Error('El JSON no contiene entradas.');
  return file.entries.map((entry, index) => {
    try {
      const row = record(entry);
      const draft = parseDiaryDraft(row);
      return row.id === undefined ? draft : { ...draft, id: textField(row.id, 'El identificador', 100) };
    } catch (error) {
      throw new Error(`Entrada ${index + 1}. ${error instanceof Error ? error.message : 'Datos inválidos.'}`);
    }
  });
}

export async function prepareDiaryImport(text: string): Promise<DiaryEntry[]> {
  const entries = await Promise.all(parseDiaryImport(text).map(async (entry) => {
    if (entry.id) return { ...entry, id: entry.id };
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(entry)));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return { ...entry, id: `json-${hash}` };
  }));
  const unique = new Map<string, DiaryEntry>();
  for (const entry of entries) {
    const previous = unique.get(entry.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(entry)) {
      throw new Error('El JSON contiene entradas diferentes con el mismo identificador.');
    }
    unique.set(entry.id, entry);
  }
  return [...unique.values()];
}

export function formatDiaryExport(entries: DiaryEntry[]): string {
  return JSON.stringify({ module: 'diario', version: 1, entries }, null, 2);
}

export function todayForDiary(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}
