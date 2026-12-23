import { parseImportJson } from '../utils/jsonImport';
import type { AppData } from '../models/types';
import { SCHEMA_VERSION } from './defaults';
import { parseOperationsBackup, type OperationsBackup } from './operationsBackup';
import { parseAppData } from './validation';

export const BACKUP_APP_ID = 'costo3d';

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  exportedAt: string;
  appData: AppData;
  operations?: OperationsBackup;
}

export function createBackup(data: AppData, now: Date = new Date(), operations?: OperationsBackup): BackupFile {
  return { app: BACKUP_APP_ID, exportedAt: now.toISOString(), appData: { ...data, schemaVersion: SCHEMA_VERSION }, ...(operations && { operations }) };
}

export type BackupParseResult =
  | { ok: true; data: AppData; exportedAt: string | null; operations?: OperationsBackup }
  | { ok: false; errors: string[] };

/** Valida el texto de un archivo de respaldo antes de importarlo. */
export function parseBackup(text: string): BackupParseResult {
  let json: unknown;
  try {
    json = parseImportJson(text);
  } catch {
    return { ok: false, errors: ['El archivo no es un JSON válido.'] };
  }
  if (typeof json !== 'object' || json === null || (json as { app?: unknown }).app !== BACKUP_APP_ID) {
    return { ok: false, errors: ['Este archivo no parece un respaldo de Costo3D.'] };
  }
  const file = json as { exportedAt?: unknown; appData?: unknown; operations?: unknown };
  const parsed = parseAppData(file.appData);
  if (!parsed.ok) return parsed;
  try {
    const operations = file.operations === undefined ? undefined : parseOperationsBackup(file.operations);
    return { ok: true, data: parsed.data, exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : null, ...(operations && { operations }) };
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : 'El respaldo de inventario no es válido.'] };
  }
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `costo3d-respaldo-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
