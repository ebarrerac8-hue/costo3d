import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Icon } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { useApp } from '../../context/AppContext';
import { href } from '../../router';
import { formatDate, formatGrams, formatHours, formatMoney } from '../../utils/format';
import { newId } from '../../utils/id';
import { MarketEditor } from './MarketEditor';
import { MarketImport } from './MarketImport';
import type { MarketImportRow } from './import';
import type { MarketRepository } from './MarketRepository';
import {
  DIFFICULTIES, EVIDENCE_STATES, MARKET_STATUSES, PRIORITIES, READINESS, REGIONS, estimatedProfit,
  type MarketDraft, type MarketIdea,
} from './ideas';

const message = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error. Intenta de nuevo.';
const priorityOrder = { alta: 0, media: 1, baja: 2 };
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function MarketPage({ repo }: { repo: MarketRepository }) {
  const { data, notify } = useApp();
  const [ideas, setIdeas] = useState<MarketIdea[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editor, setEditor] = useState<'new' | MarketIdea | null>(null);
  const [toDelete, setToDelete] = useState<MarketIdea | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [sort, setSort] = useState('recent');

  useEffect(() => {
    let active = true;
    repo.load().then((loaded) => {
      if (active) setIdeas(loaded);
    }).catch((error) => {
      if (active) setLoadError(message(error));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [repo, attempt]);

  const query = normalize(search.trim());
  const visible = ideas.filter((idea) =>
    (!status || idea.status === status) && (!priority || idea.priority === priority) &&
    (!query || normalize([idea.name, idea.category, idea.audience, idea.description].join(' ')).includes(query)),
  ).sort((a, b) => {
    const recent = b.updatedAt.localeCompare(a.updatedAt);
    if (sort === 'priority') return priorityOrder[a.priority] - priorityOrder[b.priority] || recent;
    if (sort === 'profit') {
      const left = estimatedProfit(a) ?? -Infinity;
      const right = estimatedProfit(b) ?? -Infinity;
      return right - left || recent;
    }
    return recent;
  });

  async function save(draft: MarketDraft) {
    if (!editor || busy) return;
    const editing = editor !== 'new';
    const idea = { ...draft, id: editing ? editor.id : newId(), updatedAt: new Date().toISOString() };
    setBusy(true);
    try {
      await repo.save(idea, editing);
      setIdeas((current) => [idea, ...current.filter((existing) => existing.id !== idea.id)]);
      setEditor(null);
      notify('ok', 'Ficha guardada');
    } finally {
      setBusy(false);
    }
  }

  async function importIdeas(batchId: string, rows: MarketImportRow[], update: boolean) {
    setBusy(true);
    try {
      const report = await repo.importIdeas(batchId, rows, update);
      try {
        setIdeas(await repo.load());
      } catch (error) {
        notify('error', 'Se guardó la importación. Recarga la página para actualizar la lista.');
      }
      if (report.inserted || report.updated) {
        setSearch('');
        setStatus('');
        setPriority('');
        setSort('recent');
      }
      return report;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!toDelete || busy) return;
    const { id } = toDelete;
    setToDelete(null);
    setBusy(true);
    try {
      await repo.remove(id);
      setIdeas((current) => current.filter((idea) => idea.id !== id));
      notify('ok', 'Ficha eliminada');
    } catch (error) {
      notify('error', message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Investigación de mercado"
        subtitle="Reúne evidencia y compara ideas antes de fabricar."
        actions={!loading && !loadError && (
          <button className="btn primary" disabled={busy || Boolean(editor)} type="button" onClick={() => setEditor('new')}>
            <Icon name="plus" />Nueva ficha
          </button>
        )}
      />
      {loading && <p role="status">Cargando investigación…</p>}
      {loadError && (
        <div className="card stack-sm">
          <p role="alert">{loadError}</p>
          <div><button type="button" className="btn secondary" onClick={() => {
            setLoading(true); setLoadError(''); setAttempt(attempt + 1);
          }}>Volver a cargar</button></div>
        </div>
      )}
      {!loading && !loadError && (
        <div className="stack">
          {editor && (
            <MarketEditor
              key={editor === 'new' ? 'new' : editor.id}
              initial={editor === 'new' ? undefined : editor}
              projects={data.projects.filter((project) => project.kind !== 'sale')} busy={busy} onSave={save} onCancel={() => setEditor(null)}
            />
          )}
          <MarketImport repo={repo} ideas={ideas} disabled={busy || Boolean(editor)} onImport={importIdeas} />
          {!ideas.length && !editor && <p className="card">Todavía no tienes fichas. Crea una para registrar tu primera idea.</p>}
          {ideas.length > 0 && (
            <>
              <div className="toolbar project-toolbar card">
                <label className="field grow">Buscar ideas<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre, categoría o público" /></label>
                <div className="field">
                  <label htmlFor="market-filter-status">Filtrar por estado</label>
                  <select id="market-filter-status" value={status} onChange={(event) => setStatus(event.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(MARKET_STATUSES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="market-filter-priority">Filtrar por prioridad</label>
                  <select id="market-filter-priority" value={priority} onChange={(event) => setPriority(event.target.value)}>
                    <option value="">Todas</option>
                    {Object.entries(PRIORITIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="market-sort">Ordenar por</label>
                  <select id="market-sort" value={sort} onChange={(event) => setSort(event.target.value)}>
                    <option value="recent">Actualización reciente</option>
                    <option value="priority">Prioridad</option>
                    <option value="profit">Ganancia estimada</option>
                  </select>
                </div>
              </div>
              <p className="muted" role="status">{visible.length} de {ideas.length} fichas</p>
              {!visible.length && <p className="card">Ninguna ficha coincide con estos filtros.</p>}
              <ul className="card-grid wide">
                {visible.map((idea) => (
                  <li key={idea.id} className="card stack-sm market-idea">
                    <IdeaCard idea={idea} projectName={data.projects.find((project) => project.id === idea.projectId)?.name} />
                    <div className="actions tight">
                      <button className="btn secondary small" type="button" disabled={busy || Boolean(editor)} onClick={() => setEditor(idea)}>Editar</button>
                      <button className="btn ghost-danger small" type="button" disabled={busy || Boolean(editor)} onClick={() => setToDelete(idea)}>Eliminar</button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {toDelete && (
        <ConfirmDialog title="¿Eliminar esta ficha?" confirmLabel="Eliminar" danger
          onConfirm={() => void remove()} onCancel={() => setToDelete(null)}
        >
          <p>Se eliminará <strong>{toDelete.name}</strong> de Investigación.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

function IdeaCard({ idea, projectName }: { idea: MarketIdea; projectName?: string }) {
  const profit = estimatedProfit(idea);
  const money = (value: number | null) => value === null ? 'Pendiente' : formatMoney(value);
  const detailFields = [
    ['Problema', idea.problem], ['Público objetivo', idea.audience], ['Demanda', idea.demand],
    ['Competidores', idea.competitors], ['Precios encontrados', idea.pricesFound], ['Licencia', idea.license],
    ['Dificultad', DIFFICULTIES[idea.difficulty]], ['Compatibilidad con tus principios', READINESS[idea.principles]],
    ['Observaciones', idea.notes], ['Motivo de descarte', idea.discardReason],
  ];
  return (
    <>
      <header className="market-card-head">
        <h2>{idea.name}</h2>
        <small className="muted">{[idea.category, formatDate(idea.updatedAt)].filter(Boolean).join(' · ')}</small>
        <ul className="market-badges">
          <li className="badge">{MARKET_STATUSES[idea.status]}</li>
          <li className="badge">Prioridad {PRIORITIES[idea.priority].toLowerCase()}</li>
        </ul>
      </header>
      {idea.description && <p className="pre">{idea.description}</p>}
      <dl className="mini-stats">
        <div><dt>Precio por unidad</dt><dd>{money(idea.estimatedPrice)}</dd></div>
        <div><dt>Costo por unidad</dt><dd>{money(idea.unitCost)}</dd></div>
        <div><dt>Ganancia estimada</dt><dd>{money(profit)}</dd></div>
      </dl>
      {(idea.grams !== null || idea.minutes !== null) && (
        <p className="muted">{[
          idea.grams !== null ? formatGrams(idea.grams) : '',
          idea.minutes !== null ? formatHours(idea.minutes / 60) : '',
        ].filter(Boolean).join(' · ')} por unidad</p>
      )}
      {projectName && <a href={href(`/proyecto/${encodeURIComponent(idea.projectId)}`)}>Cálculo: {projectName}</a>}
      {idea.projectId && !projectName && <small className="muted">Cálculo vinculado no disponible</small>}
      <details className="market-form-section">
        <summary>Ver evidencia y detalles</summary>
        <div className="stack-sm">
          <dl className="market-details">
            {Object.entries(REGIONS).map(([key, label]) => {
              const evidence = idea.evidence[key as keyof typeof REGIONS];
              return (
                <div key={key}>
                  <dt>Evidencia {label.toLowerCase()}</dt>
                  <dd>{EVIDENCE_STATES[evidence.state]}</dd>
                  {evidence.notes && <dd className="pre">{evidence.notes}</dd>}
                </div>
              );
            })}
            {detailFields.filter(([, value]) => value).map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd className="pre">{value}</dd></div>
            ))}
          </dl>
          {idea.references.length > 0 && (
            <ul className="stack-sm">
              {idea.references.map((link) => <li key={link}><a href={link} target="_blank" rel="noreferrer">{link}</a></li>)}
            </ul>
          )}
        </div>
      </details>
    </>
  );
}
