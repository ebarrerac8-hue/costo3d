import { useRef, useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext';
import type { ProjectFormState } from '../models/types';
import { formatHours, formatMoney, formatNumber } from '../utils/format';
import { projectImportTemplate, projectSalesTemplate, reviewProjectImport } from '../utils/projectImport';

export default function ProjectImport({ hasDraft = false, onApply }: {
  hasDraft?: boolean;
  onApply?: (form: ProjectFormState) => void;
}) {
  const { data: { filaments, settings, projects }, importProjects, completeProjectCost } = useApp();
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof reviewProjectImport> | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  function changeSource(value: string) {
    setSource(value);
    setPreview(null);
    setMessage('');
    setError('');
  }

  async function readFile(file: File) {
    if (pending.current) return;
    changeSource('');
    if (file.size > 160_000) {
      setError('El archivo JSON del proyecto es demasiado grande.');
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      changeSource(await file.text());
    } catch {
      setError('No se pudo leer el archivo JSON.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPreview(null);
    setMessage('');
    setError('');
    try {
      setPreview(reviewProjectImport(source, filaments, settings, Boolean(onApply), projects));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Revisa el JSON del proyecto.');
    }
  }

  async function save() {
    if (!preview?.projects || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const total = preview.projects.length;
      const inserted = await importProjects(preview.projects);
      if (inserted === null) {
        setError('No se pudo confirmar la importación. Puedes reintentar con este mismo JSON.');
        return;
      }
      changeSource('');
      const skipped = total - inserted;
      setMessage(`Proyectos guardados: ${inserted}.${skipped ? ` Proyectos que ya existían: ${skipped}.` : ''}`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function saveCosts() {
    if (!preview?.updates?.length || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      let saved = 0;
      for (const update of preview.updates) {
        if (await completeProjectCost(update)) saved++;
      }
      if (saved === preview.updates.length) {
        changeSource('');
      } else {
        setPreview(null);
        setError('Algunos cálculos siguen pendientes. Recarga la página y vuelve a revisar el archivo.');
      }
      setMessage(`Cálculos agregados: ${saved}.`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const calculation = preview?.form;
  const batch = preview?.projects;
  const existing = new Set(projects.map((project) => project.id));
  const newRows = batch?.filter((project) => !existing.has(project.id)) ?? [];
  const totalCollected = newRows.reduce((sum, project) => sum + (project.saleTotal ?? 0), 0);

  return (
    <details className="card diary-import">
      <summary>{onApply ? 'Importar cálculo por JSON' : 'Importar proyectos y cobros por JSON'}</summary>
      <form className="stack-sm" onSubmit={review}>
        <label className="field">Archivo JSON
          <input type="file" accept=".json,application/json" disabled={busy} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void readFile(file);
            event.target.value = '';
          }} />
        </label>
        <label className="field">O pega el JSON del proyecto
          <textarea rows={6} value={source} onChange={(event) => changeSource(event.target.value)} spellCheck={false} disabled={busy} required />
        </label>
        <p className="field-hint">Usa saleTotal para el total cobrado en quetzales. Conserva el id de cada venta si vuelves a cargar el archivo.</p>
        <div className="actions tight">
          <button type="submit" className="btn secondary" disabled={busy || !source.trim()}>Revisar JSON</button>
          {!source.trim() && <>
            <button type="button" className="btn secondary small" disabled={busy}
              onClick={() => changeSource(projectSalesTemplate())}>Ejemplo de cobro</button>
            {onApply && <>
              <button type="button" className="btn secondary small" disabled={busy}
                onClick={() => changeSource(projectImportTemplate(filaments))}>Ejemplo de cálculo</button>
              <button type="button" className="btn secondary small" disabled={busy}
                onClick={() => changeSource(projectImportTemplate(filaments, true))}>Ejemplo de llavero</button>
            </>}
          </>}
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </form>
      {calculation && onApply && (
        <section className="diary-preview stack-sm" aria-label="Vista previa del cálculo">
          <h3>{calculation.form.name}</h3>
          <p>{calculation.input.pieces} {calculation.input.pieces === 1 ? 'pieza' : 'piezas'} · {formatHours(calculation.result.printHours)} · Costo estimado {formatMoney(calculation.result.totalCost)}</p>
          <ul className="plain-list">
            {calculation.input.usages.map((usage, index) => (
              <li key={index}><span>{usage.label}</span><strong>{formatNumber(usage.grams, 3)} g</strong></li>
            ))}
          </ul>
          {calculation.result.warnings.map((warning) => <p key={warning} className="field-warn">{warning}</p>)}
          {hasDraft && <p className="field-hint">Al aplicar este JSON se reemplazarán los datos del formulario actual.</p>}
          <div className="actions tight">
            <button type="button" className="btn primary" onClick={() => {
              onApply(calculation.form);
              changeSource('');
              setMessage('Formulario rellenado. Revisa los datos y usa Calcular y guardar.');
            }}>{hasDraft ? 'Reemplazar formulario con JSON' : 'Rellenar formulario'}</button>
            <button type="button" className="btn secondary" onClick={() => setPreview(null)}>Cancelar vista previa</button>
          </div>
        </section>
      )}
      {preview?.updates && (
        <section className="diary-preview stack-sm" aria-label="Vista previa de cálculos">
          <h3>Agregar cálculos a los cobros guardados</h3>
          {preview.skipped > 0 && <p>Proyectos con cálculo ya guardado: {preview.skipped}.</p>}
          <ul className="plain-list">
            {preview.updates.map(({ project, sale }) => <li key={project.id}>
              <div><strong>{project.name}</strong>
                <small className="muted block">
                  {formatHours(project.result.printHours)} · {formatNumber(project.result.totalGrams, 3)} g · Costo estimado {formatMoney(project.result.totalCost)}
                </small>
                {project.input.usages.map((usage) => <small className="block" key={usage.filamentId}>
                  {usage.label} · {formatNumber(usage.grams, 3)} g
                </small>)}
                {project.notes !== sale.notes && <p className="field-hint">{project.notes?.slice((sale.notes?.length ?? 0)).trim()}</p>}
              </div>
            </li>)}
          </ul>
          <div className="actions tight">
            <button type="button" className="btn primary" disabled={busy || !preview.updates.length} onClick={() => void saveCosts()}>
              {busy ? 'Guardando…' : 'Agregar cálculos'}
            </button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => setPreview(null)}>Cancelar vista previa</button>
          </div>
        </section>
      )}
      {batch && (
        <section className="diary-preview stack-sm" aria-label="Vista previa de proyectos y cobros">
          <h3>Vista previa de la importación</h3>
          <ul className="plain-list">
            {batch.map((project) => {
              const pieces = project.kind === 'sale' ? project.pieces : project.input.pieces;
              return <li key={project.id}>
                <span>{project.name}<small className="muted block">
                  {pieces} {pieces === 1 ? 'pieza' : 'piezas'} · {existing.has(project.id) ? 'Ya registrado' :
                    project.kind === 'sale' ? 'Costo pendiente' : `Costo estimado ${formatMoney(project.result.totalCost)}`}
                </small></span>
                {project.saleTotal !== undefined && <strong>{formatMoney(project.saleTotal)}</strong>}
              </li>;
            })}
          </ul>
          {newRows.some((project) => project.saleTotal !== undefined) && <p>Total cobrado por importar <strong>{formatMoney(totalCollected)}</strong></p>}
          <div className="actions tight">
            <button type="button" className="btn primary" disabled={busy || !newRows.length}
              onClick={() => void save()}>{busy ? 'Guardando…' : `Guardar ${newRows.length} ${newRows.length === 1 ? 'proyecto' : 'proyectos'}`}</button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => setPreview(null)}>Cancelar vista previa</button>
          </div>
        </section>
      )}
    </details>
  );
}
