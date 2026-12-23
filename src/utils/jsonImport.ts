export function parseImportJson(source: string): unknown {
  const text = source.trim();
  const fenced = /^\x60{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\x60{3}$/i.exec(text);
  try {
    return JSON.parse(fenced?.[1] ?? text);
  } catch {
    throw new Error('El JSON no es válido o quedó incompleto. Pega el bloque completo o abre el archivo .json.');
  }
}

/** Agrupa solicitudes sin reducir el tamaño total permitido del documento. */
export async function sendJsonBatches<T, R>(
  rows: readonly T[], maxRows: number, send: (batch: T[], index: number) => Promise<R>,
): Promise<R[]> {
  const reports: R[] = [];
  const encoder = new TextEncoder();
  const maxBytes = 750_000;
  let batch: T[] = [];
  let bytes = 2;
  const flush = async () => {
    try {
      reports.push(await send(batch, reports.length));
    } catch (problem) {
      if (!reports.length) throw problem;
      const message = problem instanceof Error ? problem.message : 'No se pudo terminar la importación.';
      const confirmed = reports.length === 1 ? 'Se confirmó la primera parte.' : `Se confirmaron ${reports.length} partes.`;
      throw new Error(`${confirmed} Reintentá el mismo JSON para continuar. ${message}`);
    }
    batch = [];
    bytes = 2;
  };

  for (const row of rows) {
    const size = encoder.encode(JSON.stringify(row)).length + 1;
    if (batch.length && (batch.length >= maxRows || bytes + size > maxBytes)) await flush();
    batch.push(row);
    bytes += size;
  }
  if (batch.length) await flush();
  return reports;
}
