import { useState, type FormEvent } from 'react';
import type { Filament, ProjectFormState, Settings } from '../models/types';
import { formatHours, formatMoney, formatNumber } from '../utils/format';
import { parseProjectImport, projectImportTemplate } from '../utils/projectImport';

export default function ProjectImport({ filaments, settings, hasDraft, onApply }: {
  filaments: Filament[];
  settings: Settings;
  hasDraft: boolean;
  onApply: (form: ProjectFormState) => void;
}) {
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof parseProjectImport> | null>(null);
  const [error, setError] = useState('');
  const [applied, setApplied] = useState(false);

  function changeSource(value: string) {
    setSource(value);
    setPreview(null);
    setApplied(false);
    setError('');
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPreview(null);
    setApplied(false);
    setError('');
    try {
      setPreview(parseProjectImport(source, filaments, settings));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Revisa el JSON del proyecto.');
    }
  }

  return (
    <details className="card diary-import">
      <summary>Importar cálculo por JSON</summary>
      <form className="stack-sm" onSubmit={review}>
        <label className="field">JSON del proyecto
          <textarea rows={6} value={source} onChange={(event) => changeSource(event.target.value)} spellCheck={false} required />
        </label>
        <p className="field-hint">Usa los nombres de tus perfiles. El tiempo va en minutos y el consumo de cada color en gramos.</p>
        <div className="actions tight">
          <button type="submit" className="btn secondary" disabled={!source.trim() || !filaments.length}>Revisar JSON</button>
          {!source.trim() && <button type="button" className="btn secondary small"
            onClick={() => changeSource(projectImportTemplate(filaments))}>Cargar ejemplo</button>}
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        {applied && <p role="status">Formulario rellenado. Revisa los datos y usa Calcular y guardar.</p>}
      </form>
      {preview && (
        <section className="diary-preview stack-sm" aria-label="Vista previa del cálculo">
          <h3>{preview.form.name}</h3>
          <p>{preview.input.pieces} {preview.input.pieces === 1 ? 'pieza' : 'piezas'} · {formatHours(preview.result.printHours)} · Costo estimado {formatMoney(preview.result.totalCost)}</p>
          <ul className="plain-list">
            {preview.input.usages.map((usage, index) => (
              <li key={index}><span>{usage.label}</span><strong>{formatNumber(usage.grams, 3)} g</strong></li>
            ))}
          </ul>
          {preview.result.warnings.map((warning) => <p key={warning} className="field-warn">{warning}</p>)}
          {hasDraft && <p className="field-hint">Al aplicar este JSON se reemplazarán los datos del formulario actual.</p>}
          <div className="actions tight">
            <button type="button" className="btn primary" onClick={() => {
              onApply(preview.form);
              changeSource('');
              setApplied(true);
            }}>{hasDraft ? 'Reemplazar formulario con JSON' : 'Rellenar formulario'}</button>
            <button type="button" className="btn secondary" onClick={() => setPreview(null)}>Cancelar vista previa</button>
          </div>
        </section>
      )}
    </details>
  );
}
