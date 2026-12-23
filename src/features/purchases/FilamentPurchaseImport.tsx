import { useState, type FormEvent } from 'react';
import { JsonImportInput } from '../../components/JsonImportInput';
import { costPerGram } from '../../calculations/calculator';
import { useApp } from '../../context/AppContext';
import { formatMoney, formatPerGram } from '../../utils/format';
import type { OperationsRepository } from '../operations/OperationsRepository';
import { realAmount } from '../operations/types';
import { parsePurchase, type PurchaseMaterial } from './filamentPurchase';

const message = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error. Intenta de nuevo.';

export function FilamentPurchaseImport({ repo, onImported }: {
  repo: OperationsRepository; onImported?: () => Promise<void>;
}) {
  const { data, reloadFilaments, notify } = useApp();
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<PurchaseMaterial[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const lotCount = preview?.filter((item) => item.available !== '').length ?? 0;

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setResult('');
    setPreview(null);
    setBusy(true);
    try {
      setPreview(await parsePurchase(source));
    } catch (problem) {
      setError(message(problem));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (busy || !preview) return;
    setBusy(true);
    setError('');
    try {
      const rows = preview.map(({ profile, lotId, paid, supplier, available }) => {
        const stockQty = available === '' ? null : realAmount(available, `los gramos disponibles de ${profile.name}`);
        if (stockQty !== null && stockQty > profile.spoolWeightGrams) {
          throw new Error(`La existencia de ${profile.name} supera el peso de la bobina.`);
        }
        return {
          profile,
          lot: stockQty === null ? null : {
            id: lotId, name: [profile.brand, profile.name].join(' '), stockQty,
            metadata: {
              brand: profile.brand, material: profile.type, color: profile.color, supplier,
              acquiredOn: '', price: paid, filamentId: profile.id,
            },
          },
        };
      });
      const report = await repo.importFilamentPurchase(rows);
      setResult(`Perfiles nuevos: ${report.profiles} · Lotes nuevos: ${report.lots}`);
      setPreview(null);
      setSource('');
      const loaded = await reloadFilaments();
      if (!loaded) notify('error', 'La compra se guardó. Recarga Costo3D para actualizar los perfiles.');
      if (onImported) {
        try { await onImported(); } catch { notify('error', 'La compra se guardó. Recarga Costo3D para actualizar las existencias.'); }
      }
    } catch (problem) {
      setError(message(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card diary-import purchase-import">
      <summary>Importar compra de filamento por JSON</summary>
      <form className="stack-sm" onSubmit={review}>
        <JsonImportInput label="Pega el JSON de la compra" value={source} onChange={(value) => {
          setSource(value); setPreview(null); setError(''); setResult('');
        }} rows={5} disabled={busy} />
        <div><button className="btn secondary" type="submit" disabled={busy}>Revisar compra</button></div>
      </form>
      {error && <p role="alert" className="field-error diary-preview">{error}</p>}
      {result && <p role="status" className="diary-preview">{result}</p>}
      {preview && (
        <section className="stack-sm diary-preview" aria-label="Vista previa de la compra">
          <p className="field-hint">Escribe los gramos que realmente quedan para crear un lote. Deja la existencia vacía para guardar solo el perfil.</p>
          <ul className="plain-list">
            {preview.map(({ profile, available, paid }, index) => (
              <li key={profile.id}>
                <div>
                  <strong>{profile.brand} {profile.name}</strong>
                  <small className="muted block">{profile.spoolWeightGrams} g · {formatPerGram(costPerGram(profile))}</small>
                  <small className="muted block">
                    {paid === null ? 'Pago sin confirmar' : `Pago por bobina: ${formatMoney(paid)}`}
                    {data.filaments.some((existing) => existing.id === profile.id) && ' · Perfil ya guardado'}
                  </small>
                </div>
                <label className="field">
                  Existencia ({profile.name}, g)
                  <input type="number" min="0" max={profile.spoolWeightGrams} step="0.001" value={available}
                    disabled={busy} onChange={(event) => setPreview(preview.map((row, i) => (
                      i === index ? { ...row, available: event.target.value } : row
                    )))} />
                </label>
              </li>
            ))}
          </ul>
          <p className="field-hint">Si repetís esta compra, se conservan los perfiles y lotes que ya existen.</p>
          <div className="actions">
            <button className="btn primary" type="button" disabled={busy} onClick={() => void confirm()}>
              {busy ? 'Guardando…' : lotCount ? `Guardar perfiles y lotes (${lotCount})` : 'Guardar perfiles'}
            </button>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </section>
      )}
    </details>
  );
}
