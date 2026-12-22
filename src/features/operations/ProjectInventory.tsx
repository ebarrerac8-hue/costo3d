import { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { Project } from '../../models/types';
import { href } from '../../router';
import { formatDate, formatNumber } from '../../utils/format';
import { operationError, ProductionEditor } from './forms';
import type { OperationsRepository } from './OperationsRepository';
import { planProjectStock } from './projectStock';
import { StockReconciliation } from './StockReconciliation';
import type { MaterialUse, RunInput, StockReconciliationRow } from './types';

type Snapshot = Awaited<ReturnType<OperationsRepository['load']>>;
const grams = (amount: number) => formatNumber(amount, 3) + ' g';

export default function ProjectInventory({ project, repo }: { project: Project; repo: OperationsRepository }) {
  const { data, notify } = useApp();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<MaterialUse[] | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    repo.load().then((loaded) => {
      if (active) setSnapshot(loaded);
    }).catch((problem) => {
      if (active) setError(operationError(problem));
    });
    return () => { active = false; };
  }, [repo, attempt]);

  async function refresh() {
    try {
      setSnapshot(await repo.load());
    } catch (problem) {
      setSnapshot(null);
      setError(operationError(problem));
    }
  }

  async function reconcile(id: string, run: RunInput, rows: StockReconciliationRow[]) {
    setBusy(true);
    try {
      await repo.reconcile(id, run, rows);
      setReconciling(false);
      notify('ok', 'Bobinas actualizadas y consumo descontado');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const runs = snapshot?.runs.filter((run) => run.metadata.projectId === project.id) ?? [];
  const profiles = runs.find((run) => run.metadata.filamentProfiles)?.metadata.filamentProfiles;
  const uses = project.input.usages.map((use) => ({ ...use, filamentId: profiles?.[use.filamentId] || use.filamentId }));
  const plan = snapshot && planProjectStock(uses, snapshot.lots);
  const activeRuns = runs.filter((run) => !run.canceled_at);
  const available = Boolean(plan?.materials.length && plan.needs.every((need) => need.missing === 0));

  return (
    <section className="card stack-sm">
      <h2>Filamento e impresión</h2>
      {!snapshot && !error && <p role="status">Consultando existencias…</p>}
      {error && <div className="stack-sm">
        <p role="alert">{error}</p>
        <div><button type="button" className="btn secondary small" onClick={() => {
          setError('');
          setAttempt(attempt + 1);
        }}>Volver a cargar</button></div>
      </div>}
      {snapshot && plan && <>
        <ul className="plain-list" aria-label="Disponibilidad por filamento">
          {plan.needs.map((need) => (
            <li key={need.filamentId}>
              <div>
                <strong>{need.label}</strong>
                <small className="muted block">Necesitas {grams(need.required)} · Disponibles {grams(need.available)}</small>
              </div>
              {need.missing > 0
                ? <a href={href(data.filaments.some((item) => item.id === need.filamentId)
                    ? `/inventario/${encodeURIComponent(need.filamentId)}` : '/inventario')}>
                    {need.linked ? `Faltan ${grams(need.missing)}` : 'Vincular bobina'}
                  </a>
                : <span>Alcanza</span>}
            </li>
          ))}
        </ul>
        {runs.length > 0 && <div>
          <p>{activeRuns.length} {activeRuns.length === 1 ? 'impresión registrada' : 'impresiones registradas'}</p>
          <ul className="plain-list" aria-label="Impresiones de este proyecto">
            {runs.map((run) => {
              const used = snapshot.movements.filter((movement) => movement.run_id === run.id && movement.kind === 'produccion')
                .filter((movement) => snapshot.lots.some((lot) => lot.id === movement.lot_id && lot.kind === 'filamento'))
                .reduce((sum, movement) => sum - movement.quantity, 0);
              return <li key={run.id}>
                <span>{formatDate(run.run_date + 'T12:00:00')} · {run.name}</span>
                <span>{run.canceled_at ? `Anulada · ${grams(used)} devueltos` : `${grams(used)} descontados`}</span>
              </li>;
            })}
          </ul>
        </div>}
        {!draft && !reconciling && <div className="actions tight">
          {!activeRuns.length && data.filaments.length > 0 && <button type="button" className="btn secondary" disabled={busy}
            onClick={() => setReconciling(true)}>Cargar bobinas y registrar impresión pasada</button>}
          {available && plan.materials.length <= 12 && <button type="button" className="btn primary" disabled={busy} onClick={() => setDraft(plan.materials)}>
            {activeRuns.length ? 'Registrar otra impresión' : 'Registrar impresión y descontar'}
          </button>}
          <a href={href('/produccion')} className="btn secondary">Ir a Producción</a>
        </div>}
        {!draft && !reconciling && !available && <p className="field-hint">Vincula bobinas con existencias para precargar todos los colores. Si el consumo real fue distinto, puedes registrarlo en Producción.</p>}
        {!draft && !reconciling && available && plan.materials.length > 12 && <p className="field-hint">El cálculo necesita más de 12 lotes. Registra el consumo en varias impresiones desde Producción.</p>}
        {reconciling && <StockReconciliation project={project} filaments={data.filaments} lots={snapshot.lots}
          movements={snapshot.movements} busy={busy} onCancel={() => setReconciling(false)} onSave={reconcile} />}
        {draft && <ProductionEditor lots={snapshot.lots} projects={data.projects.filter((project) => project.kind !== 'sale')} initial={{ project, materials: draft }}
          busy={busy} onCancel={() => setDraft(null)} onSave={async (id, run, materials) => {
            setBusy(true);
            try {
              await repo.record(id, run, materials);
              setDraft(null);
              notify('ok', 'Impresión guardada y existencias actualizadas');
              await refresh();
            } finally {
              setBusy(false);
            }
          }} />}
      </>}
    </section>
  );
}
