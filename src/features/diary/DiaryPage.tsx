import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Icon } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { useApp } from '../../context/AppContext';
import { downloadTextFile } from '../../utils/download';
import { formatDate, formatMoney } from '../../utils/format';
import { newId } from '../../utils/id';
import { isPlan, ordinaryPlanTags, PLAN_TYPES, planDetails, planTags } from './planning';
import type { DiaryRepository } from './DiaryRepository';
import {
  DIARY_CATEGORIES, formatDiaryExport, parseDiaryDraft, prepareDiaryImport, todayForDiary,
  type DiaryDraft, type DiaryEntry,
} from './entries';

const diaryCategories = Object.entries(DIARY_CATEGORIES);
const planningStates = [['pendiente', 'Pendiente'], ['avance', 'Completado']];
const phase = (entry: DiaryEntry) => entry.category === 'avance' ? 'Completado' : 'Pendiente';
const emptyDraft = (): DiaryDraft => ({
  date: todayForDiary(), title: '', category: 'avance', description: '', tags: [], links: [],
});
const splitItems = (value: string, separator: string) => value.split(separator).map((item) => item.trim()).filter(Boolean);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error. Inténtalo de nuevo.';
const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

type Editor = { id?: string; draft: DiaryDraft };

export function DiaryPage({ repo, planning = false }: { repo: DiaryRepository; planning?: boolean }) {
  const categories = planning ? planningStates : diaryCategories;
  const { notify } = useApp();
  const [entries, setEntries] = useState<DiaryEntry[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorError, setEditorError] = useState('');
  const [toDelete, setToDelete] = useState<DiaryEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [planType, setPlanType] = useState('');
  const [editorPlanType, setEditorPlanType] = useState('equipo');
  const [editorPlanPhase, setEditorPlanPhase] = useState('pendiente');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [preview, setPreview] = useState<DiaryEntry[] | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    repo.load().then((result) => {
      if (active) setEntries(result);
    }).catch((error) => {
      if (active) setLoadError(errorMessage(error));
    });
    return () => { active = false; };
  }, [repo, attempt]);

  useEffect(() => {
    if (editor) titleRef.current?.focus();
  }, [editor]);

  const query = normalize(search.trim());
  const scope = (entries ?? []).filter((entry) => isPlan(entry) === planning);
  const visible = scope
    .filter((entry) => (!category || entry.category === category)
      && (!planType || planType === planDetails(entry.tags).type)
      && (!from || entry.date >= from)
      && (!to || entry.date <= to)
      && (!query || normalize([entry.title, entry.description, ...entry.tags].join(' ')).includes(query)))
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'es'));

  function openEditor(entry?: DiaryEntry) {
    setEditorError('');
    setEditorPlanType(entry ? planDetails(entry.tags).type : 'equipo');
    setEditorPlanPhase(entry?.category === 'avance' ? 'avance' : 'pendiente');
    setEditor({ id: entry?.id, draft: entry ?? { ...emptyDraft(), ...(planning ? { category: 'pendiente' } : {}) } });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '');
    setBusy(true);
    setEditorError('');
    try {
      const tags = splitItems(value('tags'), ',');
      const draft = parseDiaryDraft({
        date: value('date'), title: value('title'), category: value('category'),
        description: value('description'),
        tags: planning ? planTags(tags, value('plan-type'), value('budget'), value('category') === 'avance' ? value('paid') : '') : tags,
        links: splitItems(value('links'), '\n'),
      });
      const entry = { ...draft, id: editor.id ?? newId() };
      await repo.save(entry, Boolean(editor.id));
      setEntries((current) => [...(current ?? []).filter((row) => row.id !== entry.id), entry]);
      setEditor(null);
      notify('ok', 'Entrada guardada');
    } catch (error) {
      setEditorError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete || busy) return;
    const { id } = toDelete;
    setToDelete(null);
    setBusy(true);
    try {
      await repo.remove(id);
      setEntries((current) => current?.filter((row) => row.id !== id) ?? []);
      notify('ok', 'Entrada eliminada');
    } catch (error) {
      notify('error', errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function previewImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImportError('');
    setPreview(null);
    setBusy(true);
    try {
      const imported = await prepareDiaryImport(importText);
      if (planning && imported.some((entry) => !isPlan(entry))) {
        throw new Error('Usa un JSON de Planificación o abre Diario para importar notas generales.');
      }
      setPreview(imported);
    } catch (error) {
      setImportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (!preview || busy) return;
    setBusy(true);
    setImportError('');
    try {
      const count = await repo.import(preview);
      setPreview(null);
      setImportText('');
      notify('ok', count === 1 ? 'Se importó 1 entrada' : `Se importaron ${count} entradas`);
      try {
        setEntries(await repo.load());
      } catch (error) {
        setEntries(null);
        setLoadError(errorMessage(error));
      }
    } catch (error) {
      setImportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={planning ? 'Planificación' : 'Diario empresarial'}
        subtitle={planning ? 'Organiza compras pendientes y mejoras del negocio.' : 'Guarda decisiones, ideas y avances de tu negocio.'}
        actions={entries && (
          <>
            {scope.length > 0 && (
              <button
                type="button" className="btn secondary" disabled={busy}
                onClick={() => downloadTextFile(planning ? 'costo3d-planificacion.json' : 'costo3d-diario.json', formatDiaryExport(scope))}
              >
                <Icon name="download" />Exportar {planning ? 'planificación' : 'diario'}
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => openEditor()} disabled={busy || Boolean(editor)}>
              <Icon name="plus" />{planning ? 'Nuevo pendiente' : 'Nueva entrada'}
            </button>
          </>
        )}
      />

      {loadError && (
        <section className="card stack-sm">
          <p role="alert">{loadError}</p>
          <div><button type="button" className="btn secondary" onClick={() => { setLoadError(''); setAttempt(attempt + 1); }}>Volver a cargar</button></div>
        </section>
      )}
      {!entries && !loadError && <p role="status">Cargando diario…</p>}

      {entries && (
        <div className="stack">
          {editor && (
            <form className="card stack-sm" onSubmit={save}>
              <h2>{editor.id ? 'Editar entrada' : 'Nueva entrada'}</h2>
              <fieldset className="diary-editor stack-sm" disabled={busy}>
                {planning && <label className="field">Tipo
                  <select name="plan-type" value={editorPlanType} onChange={(event) => setEditorPlanType(event.target.value)}>
                    {Object.entries(PLAN_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>}
                <div className="grid-2">
                  <label className="field">Fecha<input type="date" name="date" defaultValue={editor.draft.date} required /></label>
                  <div className="field">
                    <label htmlFor="diary-category">{planning ? 'Estado' : 'Categoría'}</label>
                    <select id="diary-category" name="category" defaultValue={editor.draft.category}
                      onChange={(event) => { if (planning) setEditorPlanPhase(event.target.value); }}>
                      {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                </div>
                <label className="field">Título<input ref={titleRef} name="title" defaultValue={editor.draft.title} maxLength={120} required /></label>
                {planning && editorPlanType !== 'mejora' && <div className="grid-2">
                  <label className="field">Presupuesto (Q)
                    <input name="budget" type="number" min="0" step="0.01" defaultValue={planDetails(editor.draft.tags).budget} />
                  </label>
                  {editorPlanType === 'equipo' && editorPlanPhase === 'avance' && <label className="field">Monto pagado (Q)
                    <input name="paid" type="number" min="0" step="0.01" defaultValue={planDetails(editor.draft.tags).paid} />
                    <small className="field-hint">Se suma a la inversión registrada del panel.</small>
                  </label>}
                </div>}
                {planning && (editorPlanType === 'filamento' || editorPlanType === 'insumos') && editorPlanPhase === 'avance' && (
                  <p className="field-hint">Registrá el lote y el pago en Inventario para que se sumen al total invertido.</p>
                )}
                <label className="field">Descripción<textarea name="description" rows={5} maxLength={6000} defaultValue={editor.draft.description} required /></label>
                <div className="grid-2">
                  <label className="field">Etiquetas
                    <input name="tags" defaultValue={(planning ? ordinaryPlanTags(editor.draft.tags) : editor.draft.tags).join(', ')} placeholder="Separadas por comas" />
                  </label>
                  <label className="field">Enlaces
                    <textarea name="links" rows={2} defaultValue={editor.draft.links.join('\n')} placeholder="Un enlace por línea" />
                  </label>
                </div>
                {editorError && <p className="field-error" role="alert">{editorError}</p>}
                <div className="actions">
                  <button type="submit" className="btn primary">{busy ? 'Guardando…' : 'Guardar entrada'}</button>
                  <button type="button" className="btn secondary" onClick={() => setEditor(null)}>Cancelar</button>
                </div>
              </fieldset>
            </form>
          )}

          <details className="card diary-import">
            <summary>{planning ? 'Importar pendientes desde JSON' : 'Importar entradas desde JSON'}</summary>
            <form className="stack-sm" onSubmit={previewImport}>
              <label className="field">
                {planning ? 'Pega el JSON de Planificación' : 'Pega el JSON del Diario'}
                <textarea rows={5} value={importText} disabled={busy} onChange={(event) => {
                  setImportText(event.target.value); setPreview(null); setImportError('');
                }} required />
              </label>
              {importError && <p className="field-error" role="alert">{importError}</p>}
              <div><button type="submit" className="btn secondary" disabled={busy}>Revisar JSON</button></div>
            </form>
            {preview && (
              <div className="stack-sm diary-preview">
                <h3>Vista previa</h3>
                <ul className="plain-list diary-preview-list">
                  {preview.map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.title}</strong>
                        <small className="muted block">{entry.date} · {DIARY_CATEGORIES[entry.category]}</small>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="muted">Se conservan las entradas que ya tienen el mismo identificador.</p>
                <div className="actions">
                  <button type="button" className="btn primary" disabled={busy} onClick={() => void confirmImport()}>
                    {preview.length === 1 ? 'Importar 1 entrada' : `Importar ${preview.length} entradas`}
                  </button>
                  <button type="button" className="btn secondary" disabled={busy} onClick={() => setPreview(null)}>Cancelar importación</button>
                </div>
              </div>
            )}
          </details>

          {scope.length ? (
            <>
              <div className="toolbar project-toolbar card">
                <label className="field grow">Buscar entradas
                  <input type="search" placeholder="Título, descripción o etiqueta" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="field">
                  <label htmlFor="diary-filter-category">{planning ? 'Filtrar por estado' : 'Filtrar por categoría'}</label>
                  <select id="diary-filter-category" value={category} onChange={(event) => setCategory(event.target.value)}>
                    <option value="">Todas</option>
                    {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                {planning && <label className="field">Filtrar por tipo
                  <select value={planType} onChange={(event) => setPlanType(event.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(PLAN_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>}
                <label className="field">Desde
                  <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
                </label>
                <label className="field">Hasta
                  <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
                </label>
              </div>
              <p className="muted" role="status">{visible.length} de {scope.length} entradas</p>
              {visible.length === 0 && <p className="card">Ninguna entrada coincide con estos filtros.</p>}
              <ul className="stack-sm">
                {visible.map((entry) => {
                  const details = planning ? planDetails(entry.tags) : undefined;
                  const tags = planning ? ordinaryPlanTags(entry.tags) : entry.tags;
                  return <li className="card stack-sm diary-entry" key={entry.id}>
                    <div className="section-head">
                      <div><h2>{entry.title}</h2><small className="muted">{formatDate(entry.date + 'T12:00:00')} · {details ? `${PLAN_TYPES[details.type]} · ${phase(entry)}` : DIARY_CATEGORIES[entry.category]}</small></div>
                      <div className="actions tight">
                        <button type="button" className="btn secondary small" disabled={busy || Boolean(editor)} onClick={() => openEditor(entry)}>Editar</button>
                        <button type="button" className="btn ghost-danger small" disabled={busy || Boolean(editor)} onClick={() => setToDelete(entry)}>Eliminar</button>
                      </div>
                    </div>
                    <p className="pre">{entry.description}</p>
                    {details?.budget !== undefined && <small>Presupuesto {formatMoney(details.budget)}</small>}
                    {details?.paid !== undefined && <small>Pagado {formatMoney(details.paid)}</small>}
                    {tags.length > 0 && <ul className="row-end diary-tags">{tags.map((tag) => <li key={tag} className="badge">{tag}</li>)}</ul>}
                    {entry.links.length > 0 && <ul className="stack-sm">{entry.links.map((link) => (
                      <li key={link}><a href={link} target="_blank" rel="noreferrer">{link}</a></li>
                    ))}</ul>}
                  </li>;
                })}
              </ul>
            </>
          ) : <p className="card">{planning ? 'Todavía no tienes pendientes. Agrega una compra o una mejora.' : 'Todavía no tienes entradas. Crea una o importa un JSON del Diario.'}</p>}
        </div>
      )}

      {toDelete && (
        <ConfirmDialog title="¿Eliminar esta entrada?" confirmLabel="Eliminar" danger
          onCancel={() => setToDelete(null)} onConfirm={() => void confirmDelete()}
        >
          <p>Se eliminará <strong>{toDelete.title}</strong>.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
