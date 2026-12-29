import { lazy, Suspense, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { StatusSelect } from '../components/StatusBadge';
import { SummaryStrip } from '../components/SummaryStrip';
import { useApp } from '../context/AppContext';
import { PROJECT_STATUSES, STATUS_LABELS, type ProjectRecord, type ProjectStatus } from '../models/types';
import { href } from '../router';
import { downloadTextFile } from '../utils/download';
import { formatDate, formatGrams, formatHours, formatMoney } from '../utils/format';
import { estimatedQuoteProfit, filamentLabels, filterAndSort, profitAtSale, projectsCsv, quoteLines, type SortDir, type SortKey } from '../utils/projects';

const ProjectImport = lazy(() => import('../components/ProjectImport'));

export function ProjectsPage({ initialStatus = 'todos', showInventory = false }: { initialStatus?: ProjectStatus | 'todos'; showInventory?: boolean } = {}) {
  const { data, deleteProject, duplicateProject, setProjectStatus, loadExample } = useApp();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ProjectStatus | 'todos'>(initialStatus);
  const [filament, setFilament] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<SortKey>('date');
  const [dir, setDir] = useState<SortDir>('desc');
  const [toDelete, setToDelete] = useState<ProjectRecord | null>(null);

  const list = filterAndSort(data.projects, query, status, sort, dir, { filament, from, to });
  const filaments = [...new Set(data.projects.flatMap(filamentLabels))].sort((a, b) => a.localeCompare(b, 'es'));
  const hasFilters = Boolean(query || status !== 'todos' || filament || from || to);

  function clearFilters() {
    setQuery('');
    setStatus('todos');
    setFilament('');
    setFrom('');
    setTo('');
  }

  return (
    <>
      <PageHeader
        title="Mis proyectos"
        subtitle="Consulta, edita o cotiza tus cálculos guardados."
        actions={
          <>
            {data.projects.length > 0 && (
              <button
                type="button"
                className="btn secondary"
                disabled={!list.length}
                onClick={() => downloadTextFile('costo3d-proyectos.csv', projectsCsv(list), 'text/csv')}
              >
                <Icon name="download" />Exportar CSV
              </button>
            )}
            <a className="btn primary" href={href('/nuevo')}><Icon name="plus" />Nuevo cálculo</a>
          </>
        }
      />

      <Suspense fallback={null}><ProjectImport /></Suspense>

      {data.projects.length === 0 ? (
        <div className="empty card">
          <Icon name="folder" size={32} />
          <h2>Todavía no hay proyectos</h2>
          <p>Calcula tu primera impresión o carga datos de ejemplo para explorar la aplicación.</p>
          <div className="actions center">
            <a className="btn primary" href={href('/nuevo')}><Icon name="plus" />Nuevo cálculo</a>
            <button type="button" className="btn secondary" onClick={() => void loadExample()}>Cargar ejemplo</button>
          </div>
        </div>
      ) : (
        <>
          <div className="toolbar project-toolbar card">
            <div className="field grow">
              <label htmlFor="q">Buscar por nombre</label>
              <div className="input-wrap"><span className="affix" aria-hidden="true"><Icon name="search" size={16} /></span>
                <input id="q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre del proyecto" />
              </div>
            </div>
            <div className="field">
              <label htmlFor="f-status">Estado</label>
              <select id="f-status" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus | 'todos')}>
                <option value="todos">Todos</option>
                {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-filament">Filamento</label>
              <select id="f-filament" value={filament} onChange={(e) => setFilament(e.target.value)}>
                <option value="">Todos</option>
                {filaments.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-from">Creado desde</label>
              <input id="f-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="f-to">Creado hasta</label>
              <input id="f-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="f-sort">Ordenar por</label>
              <select id="f-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                <option value="date">Fecha</option>
                <option value="cost">Costo total</option>
                <option value="price">Cobro o cotización</option>
                <option value="profit">Ganancia</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-dir">Orden</label>
              <select id="f-dir" value={dir} onChange={(e) => setDir(e.target.value as SortDir)}>
                <option value="desc">De mayor a menor</option>
                <option value="asc">De menor a mayor</option>
              </select>
            </div>
          </div>

          <div className="project-filter-summary">
            <p className="muted" role="status">{list.length} de {data.projects.length} proyectos</p>
            {hasFilters && <button type="button" className="link-btn" onClick={clearFilters}>Limpiar filtros</button>}
          </div>

          {list.length === 0 ? (
            <div className="empty card"><h2>Ningún proyecto coincide</h2><p>Ajusta la búsqueda o los filtros para ver otros proyectos.</p></div>
          ) : (
            <>
              <SummaryStrip projects={list} />
              <ul className="card-grid wide">
                {list.map((p) => (
                  <li key={p.id} className="card project-card">
                    <div className="project-head">
                      <div>
                        <h3><a href={href(`/proyecto/${p.id}`)}>{p.name}</a></h3>
                        <p className="muted">{formatDate(p.createdAt)} · {p.kind === 'sale'
                          ? `${p.pieces} ${p.pieces === 1 ? 'unidad' : 'unidades'}`
                          : `${p.input.pieces} ${p.input.pieces === 1 ? 'unidad' : 'unidades'} · ${formatHours(p.result.printHours)} · ${formatGrams(p.result.totalGrams)}`}</p>
                        {p.kind !== 'sale' && <p className="muted">{filamentLabels(p).join(' · ')}</p>}
                      </div>
                      <StatusSelect id={`st-${p.id}`} value={p.status} onChange={(s) => void setProjectStatus(p.id, s)} />
                    </div>
                    <dl className="mini-stats">
                      <div><dt>Costo total</dt><dd>{p.kind === 'sale' ? 'Pendiente' : formatMoney(p.result.totalCost)}</dd></div>
                      <div><dt>{p.saleTotal !== undefined ? 'Total cobrado' : p.quoteUnitPrice !== undefined ? 'Total a cotizar' : 'Precio por costo y margen'}</dt>
                        <dd className="accent-text">{p.saleTotal !== undefined ? formatMoney(p.saleTotal) : p.kind === 'sale' ? 'Pendiente'
                          : formatMoney(p.quoteUnitPrice === undefined ? p.result.recommendedPrice : quoteLines(p).total)}</dd></div>
                      <div><dt>{p.saleTotal !== undefined ? 'Ganancia sobre el cobro' : 'Ganancia estimada'}</dt>
                        <dd>{p.kind === 'sale' ? 'Pendiente' : formatMoney(profitAtSale(p) ?? estimatedQuoteProfit(p))}</dd></div>
                    </dl>
                    <div className="actions tight" role="group" aria-label={`Acciones para ${p.name}`}>
                      <a className="btn secondary small" href={href(`/proyecto/${p.id}`)}><Icon name="open" size={16} />{showInventory && p.kind !== 'sale' ? 'Abrir y ver filamento' : 'Abrir'}</a>
                      <a className="btn secondary small" href={href(`/editar/${p.id}`)}><Icon name="edit" size={16} />{p.kind === 'sale' ? 'Agregar cálculo' : 'Editar'}</a>
                      {p.kind !== 'sale' && <>
                      <button type="button" className="btn secondary small" onClick={() => void duplicateProject(p.id)}><Icon name="copy" size={16} />Duplicar</button>
                      <a className="btn secondary small" href={href(`/imprimir/${p.id}/cotizacion`)}><Icon name="file" size={16} />Cotización</a>
                      <a className="btn secondary small" href={href(`/imprimir/${p.id}/interno`)}><Icon name="print" size={16} />Informe</a>
                      </>}
                      <button type="button" className="btn ghost-danger small" onClick={() => setToDelete(p)}><Icon name="trash" size={16} />Eliminar</button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {toDelete && (
        <ConfirmDialog
          title="¿Eliminar este proyecto?" confirmLabel="Eliminar" danger onCancel={() => setToDelete(null)}
          onConfirm={() => { void deleteProject(toDelete.id); setToDelete(null); }}
        >
          <p>Se eliminará <strong>{toDelete.name}</strong>. Esta acción no se puede deshacer, a menos que tengas un respaldo.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
