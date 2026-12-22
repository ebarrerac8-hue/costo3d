import { useState, type FormEvent } from 'react';
import { formatMoney } from '../../utils/format';
import type { OperationsRepository } from '../operations/OperationsRepository';
import type { Lot } from '../operations/types';
import { accessoryPrompt, parseAccessoryPurchase, type AccessoryLot } from './accessoryPurchase';

type PreviewRow = { lot: AccessoryLot; available: string };
const message = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error. Intenta de nuevo.';
const unitMoney = (value: number) => 'Q' + value.toFixed(4);

export function AccessoryPurchaseImport({ repo, lots, onImported }: {
  repo: OperationsRepository;
  lots: Lot[];
  onImported: () => Promise<void>;
}) {
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);
  const existing = new Set(lots.map((lot) => lot.id));
  const newRows = preview?.filter(({ lot }) => !existing.has(lot.id)) ?? [];
  const total = newRows.reduce((sum, { lot }) => sum + (lot.metadata.price ?? 0), 0);

  function replaceSource(text: string) {
    setSource(text); setPreview(null); setError(''); setResult('');
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setPreview(null); setError(''); setResult('');
    try {
      if (file.size > 1_000_000) throw new Error('El archivo debe pesar menos de 1 MB.');
      replaceSource(await file.text());
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(''); setResult(''); setPreview(null);
    try {
      setPreview(parseAccessoryPurchase(source).map((lot) => ({ lot, available: String(lot.stock_qty) })));
    } catch (problem) { setError(message(problem)); }
  }

  async function confirm() {
    if (busy || !newRows.length) return;
    setBusy(true); setError('');
    try {
      const rows = newRows.map(({ lot, available }) => {
        const stock = Number(available);
        if (!available.trim() || !Number.isInteger(stock) || stock < 0 || stock > lot.initial_qty) {
          throw new Error(`Revisa la existencia actual de ${lot.name}.`);
        }
        return { ...lot, stock_qty: stock };
      });
      const report = await repo.importAccessories(rows);
      setResult(`Lotes nuevos: ${report.saved} · Existentes omitidos: ${report.skipped + (preview?.length ?? 0) - newRows.length}`);
      setPreview(null); setSource('');
      try { await onImported(); }
      catch { setResult((previous) => previous + '. La compra se guardó. Recarga Inventario para ver los cambios.'); }
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }

  async function copyPrompt() {
    setShowPrompt(true);
    try { await navigator.clipboard.writeText(accessoryPrompt); setCopyStatus('Prompt copiado.'); }
    catch { setCopyStatus('Selecciona el texto y cópialo manualmente.'); }
  }

  return (
    <details className="card diary-import purchase-import">
      <summary>Importar compra de accesorios por JSON</summary>
      <div className="stack-sm">
        <div className="actions">
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void copyPrompt()}>Copiar prompt para ChatGPT</button>
          <button className="btn secondary" type="button" onClick={() => setShowPrompt(!showPrompt)}>{showPrompt ? 'Ocultar formato' : 'Ver formato'}</button>
        </div>
        {showPrompt && <label className="field">Formato y prompt<textarea readOnly rows={8} value={accessoryPrompt} /></label>}
        {copyStatus && <p role="status" className="field-hint">{copyStatus}</p>}
        <label className="field">Selecciona un archivo JSON (opcional)
          <input type="file" accept=".json,application/json" disabled={busy}
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void readFile(file); }} />
        </label>
        <form className="stack-sm" onSubmit={review}>
          <label className="field">Pega el JSON de la compra
            <textarea value={source} rows={6} required disabled={busy} onChange={(event) => replaceSource(event.target.value)} />
          </label>
          <div><button className="btn secondary" type="submit" disabled={busy}>Revisar compra</button></div>
        </form>
        {error && <p role="alert" className="field-error">{error}</p>}
        {result && <p role="status">{result}</p>}
        {preview && <section className="stack-sm diary-preview" aria-label="Vista previa de los accesorios">
          <p className="field-hint">Confirma cuántas unidades te quedan actualmente. Los lotes ya guardados se conservan con su historial y existencias.</p>
          <ul className="plain-list">
            {preview.map(({ lot, available }, index) => {
              const saved = existing.has(lot.id);
              return <li key={lot.id}>
                <div>
                  <strong>{lot.name}</strong>
                  <small className="muted block">{lot.initial_qty} u. · {lot.metadata.price === null ? 'Costo pendiente' : formatMoney(lot.metadata.price) + ' total · ' + unitMoney(lot.metadata.price / lot.initial_qty) + '/u.'}</small>
                  {lot.metadata.supplier && <small className="muted block">{lot.metadata.supplier}</small>}
                  {saved && <small className="muted block">Ya registrado; se omitirá.</small>}
                </div>
                {!saved && <label className="field">Existencia actual ({lot.name})
                  <input type="number" min="0" max={lot.initial_qty} step="1" value={available} disabled={busy}
                    onChange={(event) => setPreview(preview.map((row, i) => i === index ? { ...row, available: event.target.value } : row))} />
                </label>}
              </li>;
            })}
          </ul>
          <p><strong>Costo total conocido de los lotes nuevos: {formatMoney(total)}</strong></p>
          {newRows.some(({ lot }) => lot.metadata.price === null) && <p className="field-hint">Hay lotes con costo pendiente; no se incluyen en el total.</p>}
          <div className="actions">
            <button className="btn primary" type="button" disabled={busy || !newRows.length} onClick={() => void confirm()}>
              {busy ? 'Guardando…' : `Guardar accesorios (${newRows.length})`}
            </button>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </section>}
      </div>
    </details>
  );
}
