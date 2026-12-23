import { useMemo, useState, type FormEvent } from 'react';
import { JsonImportInput } from '../../components/JsonImportInput';
import { downloadTextFile } from '../../utils/download';
import { formatDateTime, formatMoney } from '../../utils/format';
import type { MarketImportReport, MarketRepository } from './MarketRepository';
import { marketExportBatches, prepareMarketImport, type MarketImportRow } from './import';
import { MARKET_STATUSES, type MarketIdea } from './ideas';

const message = (problem: unknown) => problem instanceof Error ? problem.message : 'Ocurrió un error. Intenta de nuevo.';
const reportText = (report: MarketImportReport) =>
  `Nuevas: ${report.inserted} · Actualizadas: ${report.updated} · Omitidas: ${report.skipped}`;

export function MarketImport({ repo, ideas, disabled, onImport }: {
  repo: MarketRepository;
  ideas: MarketIdea[];
  disabled: boolean;
  onImport: (batchId: string, rows: MarketImportRow[], update: boolean) => Promise<MarketImportReport>;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [preview, setPreview] = useState<{ id: string; rows: MarketImportRow[] } | null>(null);
  const [update, setUpdate] = useState(false);
  const [attemptedUpdate, setAttemptedUpdate] = useState<boolean | null>(null);
  const [report, setReport] = useState<MarketImportReport | null>(null);
  const [history, setHistory] = useState<MarketImportReport[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const exportFiles = useMemo(() => marketExportBatches(ideas), [ideas]);
  const duplicateCount = preview?.rows.filter((row) => row.expectedUpdatedAt !== null).length ?? 0;

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || working) return;
    setWorking(true);
    setError('');
    setUpdate(false);
    setAttemptedUpdate(null);
    setPreview(null);
    setReport(null);
    try {
      const latest = await repo.load();
      setPreview({ id: crypto.randomUUID(), rows: await prepareMarketImport(text, latest) });
    } catch (problem) {
      setError(message(problem));
    } finally {
      setWorking(false);
    }
  }

  async function confirm() {
    if (!preview || disabled || working) return;
    setWorking(true);
    setError('');
    try {
      const updateExisting = attemptedUpdate ?? update;
      setAttemptedUpdate(updateExisting);
      const result = await onImport(preview.id, preview.rows, updateExisting);
      setReport(result);
      if (history) void showHistory();
      setPreview(null);
      setText('');
    } catch (problem) {
      setError(message(problem));
    } finally {
      setWorking(false);
    }
  }

  async function showHistory() {
    if (historyLoading) return;
    setHistoryError('');
    setHistoryLoading(true);
    try {
      setHistory(await repo.history());
    } catch (problem) {
      setHistoryError(message(problem));
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <details className="card diary-import">
      <summary>Importar o exportar JSON</summary>
      <form className="stack-sm" onSubmit={prepare}>
        <JsonImportInput label="Pega el JSON de Investigación" value={text} disabled={disabled || working} onChange={(value) => {
          setText(value);
          setPreview(null);
          setError('');
          setReport(null);
        }} rows={5} />
        <div className="actions">
          <button type="submit" className="btn secondary" disabled={disabled || working}>Revisar JSON</button>
          {exportFiles.map((file, index) => {
            const suffix = exportFiles.length === 1 ? '' : `-${index + 1}`;
            return (
              <button key={suffix} type="button" className="btn secondary"
                onClick={() => downloadTextFile(`costo3d-investigacion${suffix}.json`, file)}
              >
                {suffix ? `Exportar parte ${index + 1}` : 'Exportar fichas'}
              </button>
            );
          })}
        </div>
      </form>
      {error && <p className="field-error diary-preview" role="alert">{error}</p>}
      {report && <p className="callout diary-preview" role="status">{reportText(report)}</p>}

      {preview && (
        <section className="stack-sm diary-preview" aria-labelledby="market-import-preview">
          <h3 id="market-import-preview">Vista previa</h3>
          <p className="muted">Nuevas: {preview.rows.length - duplicateCount} · Coincidencias: {duplicateCount}</p>
          <ul className="plain-list diary-preview-list">
            {preview.rows.map((row) => (
              <li key={row.id}>
                <div>
                  <strong>{row.data.name}</strong>
                  <small className="muted block">{[row.data.category, MARKET_STATUSES[row.data.status]].filter(Boolean).join(' · ')}</small>
                  {row.data.estimatedPrice !== null && <small className="muted block">Precio estimado por unidad: {formatMoney(row.data.estimatedPrice)}</small>}
                </div>
                <span className="badge">{row.expectedUpdatedAt ? 'Ya existe' : 'Nueva'}</span>
              </li>
            ))}
          </ul>
          {duplicateCount > 0 && (
            <label className="market-import-update">
              <input type="checkbox" checked={update} disabled={disabled || working || attemptedUpdate !== null} onChange={(event) => setUpdate(event.target.checked)} />
              Actualizar las fichas que ya existen
            </label>
          )}
          <div className="actions">
            <button type="button" className="btn primary" disabled={disabled || working} onClick={() => void confirm()}>
              {working ? 'Procesando…' : 'Confirmar importación'}
            </button>
            <button type="button" className="btn secondary" disabled={disabled || working} onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </section>
      )}

      <details className="market-form-section diary-preview" onToggle={(event) => {
        if (event.currentTarget.open) void showHistory();
      }}>
        <summary>Historial de importaciones</summary>
        {historyLoading && <p role="status">Cargando historial…</p>}
        {historyError && <p role="alert" className="field-error">{historyError}</p>}
        {history?.length === 0 && <p className="muted">Todavía no hay importaciones.</p>}
        {history && history.length > 0 && (
          <>
            <p className="muted">Últimas importaciones (hasta 10)</p>
            <ul className="plain-list">
              {history.map((item) => <li key={item.id}><time dateTime={item.imported_at}>{formatDateTime(item.imported_at)}</time><span>{reportText(item)}</span></li>)}
            </ul>
          </>
        )}
      </details>
    </details>
  );
}
