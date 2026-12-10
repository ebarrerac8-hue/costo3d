import { useState, type FormEvent } from 'react';
import type { Project } from '../../models/types';
import { formatMoney } from '../../utils/format';
import {
  DIFFICULTIES, EVIDENCE_STATES, MARKET_STATUSES, PRIORITIES, READINESS, REGIONS,
  emptyMarketDraft, estimateFromProject, estimatedProfit, parseMarketDraft,
  type MarketDraft, type MarketStatus,
} from './ideas';

function Options({ choices }: { choices: Record<string, string> }) {
  return <>{Object.entries(choices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>;
}

const fields = [
  ['estimatedPrice', 'Precio de venta (Q)'],
  ['unitCost', 'Costo de producción (Q)'],
  ['grams', 'Filamento (g)'],
  ['minutes', 'Tiempo de impresión (min)'],
] as const;

const message = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error. Intenta de nuevo.';

export function MarketEditor({ initial, projects, busy, onSave, onCancel }: {
  initial?: MarketDraft;
  projects: Project[];
  busy: boolean;
  onSave: (data: MarketDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const draft = initial ?? emptyMarketDraft();
  const [status, setStatus] = useState(draft.status);
  const [projectId, setProjectId] = useState(draft.projectId);
  const [amounts, setAmounts] = useState(() => ({
    estimatedPrice: String(draft.estimatedPrice ?? ''),
    unitCost: String(draft.unitCost ?? ''),
    grams: String(draft.grams ?? ''),
    minutes: String(draft.minutes ?? ''),
  }));
  const [error, setError] = useState('');
  const selectedProject = projects.find((project) => project.id === projectId);
  const profit = estimatedProfit({
    estimatedPrice: amounts.estimatedPrice === '' ? null : Number(amounts.estimatedPrice),
    unitCost: amounts.unitCost === '' ? null : Number(amounts.unitCost),
  });

  function useProject(project: Project) {
    const values = estimateFromProject(project);
    const fieldValue = (value: number) => String(Number(value.toFixed(4)));
    setAmounts({
      estimatedPrice: fieldValue(values.estimatedPrice),
      unitCost: fieldValue(values.unitCost),
      grams: fieldValue(values.grams),
      minutes: fieldValue(values.minutes),
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '');
    const evidence = (key: string) => ({ state: text(key + '-state'), notes: text(key + '-notes') });
    try {
      await onSave(parseMarketDraft({
        ...Object.fromEntries(form),
        ...amounts,
        projectId,
        references: text('references').split('\n').map((link) => link.trim()).filter(Boolean),
        evidence: { internacional: evidence('internacional'), nacional: evidence('nacional'), local: evidence('local') },
      }));
    } catch (problem) {
      setError(message(problem));
    }
  }

  return (
    <form className="card stack-sm market-editor" onSubmit={submit}>
      <h2>{initial ? 'Editar ficha' : 'Nueva ficha de investigación'}</h2>
      <fieldset className="market-fields stack-sm" disabled={busy}>
        <div className="grid-2">
          <label className="field">Nombre<input name="name" defaultValue={draft.name} maxLength={120} required autoFocus /></label>
          <label className="field">Categoría<input name="category" defaultValue={draft.category} maxLength={100} /></label>
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="market-edit-status">Estado</label>
            <select id="market-edit-status" name="status" value={status} onChange={(event) => setStatus(event.target.value as MarketStatus)}>
              <Options choices={MARKET_STATUSES} />
            </select>
          </div>
          <div className="field">
            <label htmlFor="market-edit-priority">Prioridad</label>
            <select id="market-edit-priority" name="priority" defaultValue={draft.priority}><Options choices={PRIORITIES} /></select>
          </div>
        </div>
        <div hidden={status !== 'descartado' && !draft.discardReason}>
          <label className="field">Motivo de descarte
            <textarea name="discardReason" rows={2} maxLength={2000} defaultValue={draft.discardReason} required={status === 'descartado'} />
          </label>
        </div>
        <label className="field">Descripción<textarea name="description" rows={3} maxLength={3000} defaultValue={draft.description} /></label>
        <div className="grid-2">
          <label className="field">Problema que resuelve<textarea name="problem" rows={2} maxLength={2000} defaultValue={draft.problem} /></label>
          <label className="field">Público objetivo<textarea name="audience" rows={2} maxLength={1000} defaultValue={draft.audience} /></label>
        </div>

        <details className="market-form-section">
          <summary>Evidencia, demanda y referencias</summary>
          <div className="stack-sm">
            {Object.entries(REGIONS).map(([key, label]) => {
              const entry = draft.evidence[key as keyof typeof REGIONS];
              return (
                <div key={key} className="grid-2">
                  <div className="field">
                    <label htmlFor={`market-state-${key}`}>Evidencia {label.toLowerCase()}</label>
                    <select id={`market-state-${key}`} name={key + '-state'} defaultValue={entry.state}><Options choices={EVIDENCE_STATES} /></select>
                  </div>
                  <label className="field">Hallazgos de alcance {label.toLowerCase()}
                    <textarea name={key + '-notes'} rows={2} maxLength={3000} defaultValue={entry.notes} />
                  </label>
                </div>
              );
            })}
            <label className="field">Enlaces de investigación o fotos
              <textarea name="references" rows={2} defaultValue={draft.references.join('\n')} placeholder="Un enlace por línea" />
            </label>
            <div className="grid-2">
              <label className="field">Competidores<textarea name="competitors" rows={2} maxLength={3000} defaultValue={draft.competitors} /></label>
              <label className="field">Precios encontrados<textarea name="pricesFound" rows={2} maxLength={3000} defaultValue={draft.pricesFound} /></label>
            </div>
            <label className="field">Demanda<textarea name="demand" rows={2} maxLength={3000} defaultValue={draft.demand} /></label>
          </div>
        </details>

        <details className="market-form-section" open>
          <summary>Estimación por unidad</summary>
          <div className="stack-sm">
            <div className="grid-2">
              <div className="field">
                <label htmlFor="market-project">Cálculo vinculado</label>
                <select id="market-project" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                  <option value="">Sin cálculo vinculado</option>
                  {projectId && !selectedProject && <option value={projectId}>Cálculo anterior no disponible</option>}
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
              </div>
              {selectedProject && <div className="actions market-copy"><button type="button" className="btn secondary" onClick={() => useProject(selectedProject)}>Copiar datos del cálculo</button></div>}
            </div>
            <div className="grid-2">
              {fields.map(([key, label]) => (
                <label className="field" key={key}>{label}
                  <input
                    type="number" min="0" step="any" value={amounts[key]} onChange={(event) => setAmounts({ ...amounts, [key]: event.target.value })}
                  />
                </label>
              ))}
            </div>
            {profit !== null && <p><strong>Ganancia estimada antes de comisiones: </strong>{formatMoney(profit)}</p>}
          </div>
        </details>

        <details className="market-form-section">
          <summary>Fabricación, licencia y observaciones</summary>
          <div className="stack-sm">
            <label className="field">Licencia comercial del modelo<input name="license" maxLength={1000} defaultValue={draft.license} /></label>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="market-principles">Compatibilidad con tus principios</label>
                <select id="market-principles" name="principles" defaultValue={draft.principles}><Options choices={READINESS} /></select>
              </div>
              <div className="field">
                <label htmlFor="market-difficulty">Dificultad de fabricación</label>
                <select id="market-difficulty" name="difficulty" defaultValue={draft.difficulty}><Options choices={DIFFICULTIES} /></select>
              </div>
            </div>
            <label className="field">Observaciones<textarea name="notes" rows={2} maxLength={3000} defaultValue={draft.notes} /></label>
          </div>
        </details>

        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="actions">
          <button type="submit" className="btn primary">{busy ? 'Guardando…' : 'Guardar ficha'}</button>
          <button type="button" className="btn secondary" onClick={onCancel}>Cancelar</button>
        </div>
      </fieldset>
    </form>
  );
}
