import { useState, type FormEvent } from 'react';
import type { Project } from '../../models/types';
import { formatDate, formatHours, formatNumber } from '../../utils/format';
import { operationError } from './forms';
import { parseProductionImport, previewProductionImport, productionImportTemplate, type ProductionImportRow } from './productionImport';
import { productionResults, unit, type Lot, type ProductionRun } from './types';

export function ProductionImportPanel({ lots, projects, runs, busy, onImport }: {
  lots: Lot[];
  projects: Project[];
  runs: ProductionRun[];
  busy: boolean;
  onImport: (rows: ProductionImportRow[]) => Promise<{ saved: number; skipped: number } | undefined>;
}) {
  const [source, setSource] = useState('');
  const [rows, setRows] = useState<ProductionImportRow[] | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const registered = new Set(runs.map((run) => run.id));
  const lotsById = new Map(lots.map((lot) => [lot.id, lot]));
  const blocked = busy || reviewing;
  let preview: ReturnType<typeof previewProductionImport> | undefined;
  let stockError = '';
  if (rows) {
    try { preview = previewProductionImport(rows, lots, registered); }
    catch (problem) { stockError = operationError(problem); }
  }

  function changeSource(value: string) {
    setSource(value);
    setRows(null);
    setError('');
    setStatus('');
  }

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked) return;
    setRows(null);
    setError('');
    setStatus('');
    setReviewing(true);
    try {
      setRows(await parseProductionImport(source, lots, projects));
    } catch (problem) {
      setError(operationError(problem));
    } finally {
      setReviewing(false);
    }
  }

  async function save() {
    if (!rows || !preview || !preview.pending.length || preview.shortage || blocked) return;
    setError('');
    try {
      const report = await onImport(rows);
      if (!report) return;
      changeSource('');
      setStatus(`Impresiones guardadas: ${report.saved} · Ya registradas: ${report.skipped}`);
    } catch (problem) {
      setError(operationError(problem));
    }
  }

  return (
    <details className="card diary-import purchase-import">
      <summary>Importar impresiones por JSON</summary>
      <form className="stack-sm" onSubmit={review}>
        <label className="field">JSON de producción
          <textarea rows={6} spellCheck={false} value={source} disabled={blocked} onChange={(event) => changeSource(event.target.value)} required />
        </label>
        <p className="field-hint">Usa el nombre del lote de Inventario. El consumo total de cada lote ya incluye el desperdicio.</p>
        <div className="actions tight">
          <button className="btn secondary" type="submit" disabled={blocked || !source.trim()}>Revisar JSON</button>
          {!source.trim() && <button className="btn secondary small" type="button" disabled={blocked}
            onClick={() => changeSource(productionImportTemplate(lots))}>Cargar ejemplo</button>}
        </div>
      </form>
      {(error || stockError) && <p className="field-error diary-preview" role="alert">{error || stockError}</p>}
      {status && <p className="diary-preview" role="status">{status}</p>}
      {rows && preview && <section className="diary-preview stack-sm" aria-label="Vista previa de producción">
        <h3>Impresiones</h3>
        <ul className="plain-list">
          {rows.map(({ id, run, materials }) => (
            <li key={id}>
              <div>
                <strong>{run.name}</strong>
                <small className="muted block">{formatDate(run.run_date + 'T12:00:00')} · {productionResults[run.result]} · {formatHours(run.minutes / 60)}</small>
                <small className="muted block">{materials.map((material) => {
                  const lot = lotsById.get(material.lot_id);
                  const symbol = lot ? unit(lot.kind) : '';
                  const waste = material.waste ? ` (${formatNumber(material.waste, 3)} ${symbol} de desperdicio)` : '';
                  return `${lot?.name ?? 'Lote anterior'} · ${formatNumber(material.quantity, 3)} ${symbol}${waste}`;
                }).join(' · ')}</small>
                {run.metadata.problems && <small className="muted block">Problema · {run.metadata.problems}</small>}
                {run.metadata.solutions && <small className="muted block">Solución · {run.metadata.solutions}</small>}
              </div>
              <span>{registered.has(id) ? 'Ya registrada' : 'Por guardar'}</span>
            </li>
          ))}
        </ul>
        {preview.stock.length > 0 && <>
          <h3>Descuento total por lote</h3>
          <ul className="plain-list">
            {preview.stock.map(({ lot, used, remaining }) => (
              <li key={lot.id}>
                <strong>{lot.name}</strong>
                <div>
                  <span>Descuento {formatNumber(used, 3)} {unit(lot.kind)}</span>
                  <small className={remaining < 0 ? 'field-error block' : 'muted block'}>
                    {remaining < 0 ? 'Faltan' : 'Quedan'} {formatNumber(Math.abs(remaining), 3)} {unit(lot.kind)}
                  </small>
                </div>
              </li>
            ))}
          </ul>
          {preview.shortage && <p className="field-error" role="alert">El consumo combinado supera las existencias. Ajusta el JSON antes de guardar.</p>}
          <p className="field-hint">Para impresiones pasadas, revisa que esos gramos todavía estén incluidos en el saldo actual.</p>
        </>}
        <button type="button" className="btn primary" disabled={blocked || !preview.pending.length || preview.shortage} onClick={() => void save()}>
          {busy ? 'Guardando…' : 'Guardar impresiones y descontar'}
        </button>
      </section>}
    </details>
  );
}
