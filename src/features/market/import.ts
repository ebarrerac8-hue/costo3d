import { emptyMarketDraft, parseMarketDraft, type MarketDraft, type MarketIdea } from './ideas';

export interface MarketImportRow {
  id: string;
  data: MarketDraft;
  expectedUpdatedAt: string | null;
}

const MAX_ROWS = 200;
const MAX_BYTES = 1_000_000;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Se esperaba un objeto JSON.');
  }
  return value as Record<string, unknown>;
}

function normalize(value: string): string {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
}

function fingerprint(name: string, category: string): string {
  return JSON.stringify([normalize(name), normalize(category)]);
}

async function importId(key: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return 'json-' + Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function prepareMarketImport(text: string, current: MarketIdea[]): Promise<MarketImportRow[]> {
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('El JSON supera el máximo de 1 MB.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('El contenido no es un JSON válido.'); }
  const payload = record(raw);
  if (payload.module !== 'investigacion' || payload.version !== 1 || !Array.isArray(payload.ideas)) {
    throw new Error('Se necesita un JSON de Investigación con module: "investigacion", version: 1 y la lista ideas.');
  }
  if (!payload.ideas.length || payload.ideas.length > MAX_ROWS) throw new Error('Pega entre 1 y 200 fichas por lote.');

  const existingById = new Map(current.map((idea) => [idea.id, idea]));
  const existingByKey = new Map<string, MarketIdea[]>();
  for (const idea of current) {
    const key = fingerprint(idea.name, idea.category);
    const matches = existingByKey.get(key) ?? [];
    matches.push(idea);
    existingByKey.set(key, matches);
  }

  const ids = new Set<string>();
  const keys = new Map<string, boolean>();
  const result: MarketImportRow[] = [];
  for (const [index, value] of payload.ideas.entries()) {
    try {
      const rawRow = record(value);
      const id = rawRow.id;
      if (id !== undefined && (typeof id !== 'string' || !id.trim() || id.trim().length > 100)) {
        throw new Error('El identificador es inválido.');
      }
      const idText = typeof id === 'string' ? id.trim() : undefined;
      const sameId = idText ? existingById.get(idText) : undefined;
      const name = rawRow.name ?? sameId?.name;
      const category = rawRow.category ?? sameId?.category ?? '';
      if (typeof name !== 'string' || !name.trim() || typeof category !== 'string') {
        throw new Error('Escribe un nombre para la ficha y usa texto para la categoría.');
      }

      const key = fingerprint(name, category);
      const matches = existingByKey.get(key) ?? [];
      if (!sameId && matches.length > 1) {
        throw new Error('Hay varias fichas con ese nombre y categoría. Usa el identificador de la ficha que quieres actualizar.');
      }
      const existing = sameId ?? matches[0];
      const defaults = existing ?? emptyMarketDraft();
      const evidence = rawRow.evidence === undefined ? {} : record(rawRow.evidence);
      const data = parseMarketDraft({
        ...defaults,
        ...rawRow,
        evidence: {
          internacional: { ...defaults.evidence.internacional, ...(evidence.internacional === undefined ? {} : record(evidence.internacional)) },
          nacional: { ...defaults.evidence.nacional, ...(evidence.nacional === undefined ? {} : record(evidence.nacional)) },
          local: { ...defaults.evidence.local, ...(evidence.local === undefined ? {} : record(evidence.local)) },
        },
      });
      const targetId = existing?.id ?? idText ?? await importId(key);
      if (ids.has(targetId) || (keys.has(key) && (!idText || !keys.get(key)))) {
        throw new Error('La ficha está repetida dentro del lote.');
      }
      ids.add(targetId);
      keys.set(key, Boolean(idText));
      result.push({ id: targetId, data, expectedUpdatedAt: existing?.updatedAt ?? null });
    } catch (error) {
      throw new Error(`Ficha ${index + 1}. ${error instanceof Error ? error.message : 'Datos inválidos.'}`);
    }
  }
  return result;
}

export function marketExportBatches(ideas: MarketIdea[]): string[] {
  const start = '{"module":"investigacion","version":1,"ideas":[\n';
  const end = '\n]}\n';
  const batches: string[] = [];
  const encode = new TextEncoder();
  const overhead = encode.encode(start + end).length;
  let bytes = overhead;
  let batch: string[] = [];

  for (const idea of ideas) {
    const { updatedAt: _updatedAt, ...entry } = idea;
    const row = JSON.stringify(entry);
    const size = encode.encode(row).length;
    if (batch.length && (batch.length >= MAX_ROWS || bytes + size + 2 > MAX_BYTES)) {
      batches.push(start + batch.join(',\n') + end);
      batch = [];
      bytes = overhead;
    }
    batch.push(row);
    bytes += size + 2;
  }
  if (batch.length) batches.push(start + batch.join(',\n') + end);
  return batches;
}
