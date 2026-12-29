import { quoteLines } from '../utils/projects';
import { BusinessFinance } from '../components/BusinessFinance';
import type { DiaryRepository } from '../features/diary/DiaryRepository';
import type { OperationsRepository } from '../features/operations/OperationsRepository';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { SummaryStrip } from '../components/SummaryStrip';
import { useApp } from '../context/AppContext';
import { PROJECT_STATUSES, STATUS_LABELS } from '../models/types';
import { href } from '../router';
import { formatDate, formatGrams, formatHours, formatMoney } from '../utils/format';

export function DashboardPage({ operations, diary }: { operations?: OperationsRepository; diary?: DiaryRepository }) {
  const { data, loadExample } = useApp();
  const recent = [...data.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);

  return (
    <>
      <PageHeader
        title="Panel principal"
        subtitle={`Resumen de tus proyectos con la ${data.settings.printerName}.`}
        actions={<a className="btn primary" href={href('/nuevo')}><Icon name="plus" />Nuevo cálculo</a>}
      />
      <SummaryStrip projects={data.projects} dashboard />
      <BusinessFinance operations={operations} diary={diary} />

      {recent.length === 0 ? (
        <div className="empty card">
          <Icon name="cube" size={32} />
          <h2>Tu panel está vacío</h2>
          <p>{data.filaments.length === 0 ? 'Crea un perfil de filamento y calcula tu primera impresión, o carga datos de ejemplo.' : 'Calcula tu primera impresión, o carga datos de ejemplo.'}</p>
          <div className="actions center">
            <a className="btn primary" href={href('/nuevo')}>Nuevo cálculo</a>
            {data.filaments.length === 0 && <a className="btn secondary" href={href('/filamentos')}>Crear filamento</a>}
            <button type="button" className="btn secondary" onClick={() => void loadExample()}>Cargar ejemplo</button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <section className="card">
            <h2>Proyectos por estado</h2>
            <ul className="project-status-grid">
              {PROJECT_STATUSES.map((status) => {
                const count = data.projects.filter((project) => (project.status ?? 'cotizacion') === status).length;
                return (
                  <li key={status}>
                    <a
                      className="project-status-link"
                      href={href(status === 'pendiente' ? '/pendientes' : `/proyectos/${status}`)}
                      aria-label={`${STATUS_LABELS[status]}, ${count} ${count === 1 ? 'proyecto' : 'proyectos'}`}
                    >
                      <StatusBadge status={status} />
                      <strong>{count}</strong>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card">
            <div className="section-head">
              <h2>Proyectos recientes</h2>
              <a href={href('/proyectos')}>Ver todos</a>
            </div>
            <ul className="plain-list">
              {recent.map((p) => (
                <li key={p.id}>
                  <span>
                    <a href={href(`/proyecto/${p.id}`)}><strong>{p.name}</strong></a>
                    <small className="muted block">
                      {formatDate(p.updatedAt)} · {p.kind === 'sale' ? 'Costo pendiente' : `${formatHours(p.result.printHours)} · ${formatGrams(p.result.totalGrams)}`}
                    </small>
                  </span>
                  <span className="row-end">
                    <StatusBadge status={p.status} />
                    {(p.saleTotal !== undefined || p.kind !== 'sale') && <span>
                      <small className="muted block">{p.saleTotal !== undefined ? 'Total cobrado' : 'Total a cotizar'}</small>
                      <strong>{p.saleTotal !== undefined ? formatMoney(p.saleTotal)
                        : p.kind !== 'sale' ? formatMoney(quoteLines(p).total) : 'Pendiente'}</strong>
                    </span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
