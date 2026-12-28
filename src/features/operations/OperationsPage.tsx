import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Icon } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { useApp } from '../../context/AppContext';
import { href } from '../../router';
import { formatDate, formatDateTime, formatHours, formatMoney, formatNumber } from '../../utils/format';
import { AdjustmentEditor, LotEditor, ProductionEditor, operationError } from './forms';
import { AccessoryPurchaseImport } from '../purchases/AccessoryPurchaseImport';
import { FilamentPurchaseImport } from '../purchases/FilamentPurchaseImport';
import type { OperationsRepository } from './OperationsRepository';
import { ProductionImportPanel } from './ProductionImportPanel';
import { linkedLots } from './projectStock';
import { lotKinds, productionResults, unit, type Lot, type Movement, type OperationsSection, type ProductionRun } from './types';

type Snapshot = Awaited<ReturnType<OperationsRepository['load']>>;
type Editor = { mode: 'lot'; lot?: Lot } | { mode: 'adjust'; lot: Lot } | { mode: 'run' };
const movementLabels = { ajuste: 'Ajuste', produccion: 'Consumo de producción', reversion: 'Impresión anulada' };

export default function OperationsPage({ repo, section, filamentId, pendingPayments }: {
  repo: OperationsRepository; section: OperationsSection; filamentId?: string; pendingPayments?: boolean;
}) {
  const inventory = section === 'inventario';
  const { data, notify } = useApp();
  const profile = data.filaments.find((item) => item.id === filamentId);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [toCancel, setToCancel] = useState<ProductionRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(pendingPayments ? 'pago-pendiente' : '');
  const [lotToLink, setLotToLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState('');

  useEffect(() => {
    let active = true;
    repo.load().then((result) => {
      if (active) setSnapshot(result);
    }).catch((problem) => {
      if (active) setError(operationError(problem));
    });
    return () => { active = false; };
  }, [repo, attempt]);

  async function change<T>(operation: () => Promise<T>, success?: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await operation();
      setEditor(null);
      if (success) notify('ok', success);
      try {
        setSnapshot(await repo.load());
      } catch (problem) {
        setSnapshot(null);
        setError(operationError(problem));
      }
      return result;
    } finally {
      setBusy(false);
    }
  }

  const linked = profile && snapshot ? linkedLots(snapshot.lots, profile.id) : [];
  const profileIds = new Set(data.filaments.map((item) => item.id));
  const unlinked = profile ? snapshot?.lots.filter((lot) => lot.kind === 'filamento'
    && !profileIds.has(lot.metadata.filamentId)) ?? [] : [];
  const profileName = profile ? [profile.brand, profile.name].filter(Boolean).join(' ') : '';
  const matching = unlinked.filter((lot) => lot.name.trim().toLocaleLowerCase('es') === profileName.toLocaleLowerCase('es'));
  const selected = unlinked.find((lot) => lot.id === lotToLink) ?? (lotToLink === null && matching.length === 1 ? matching[0] : undefined);

  async function linkExisting() {
    if (!selected || !profile) return;
    setLinkError('');
    try {
      await change(() => repo.linkFilament(selected, profile.id), 'Bobina vinculada');
      setLotToLink(null);
    } catch (problem) {
      setLinkError(operationError(problem));
    }
  }

  const nameQuery = query.trim().toLowerCase();
  const lots = snapshot?.lots.filter((lot) => (!profile || lot.metadata.filamentId === profile.id) && (filter === 'pago-pendiente' ? lot.metadata.price == null : !filter || lot.kind === filter)
    && [lot.name, lot.metadata.brand, lot.metadata.material, lot.metadata.color].join(' ').toLowerCase().includes(nameQuery)) ?? [];
  const runs = snapshot?.runs.filter((run) => (filter === 'anulada' ? run.canceled_at !== null : !filter || (!run.canceled_at && run.result === filter))
    && run.name.toLowerCase().includes(nameQuery)) ?? [];
  const hasStock = snapshot?.lots.some((lot) => lot.stock_qty > 0) ?? false;

  return (
    <>
      <PageHeader
        title={inventory ? 'Inventario' : 'Producción'}
        subtitle={inventory ? 'Revisa existencias de filamentos y accesorios por lote.' : 'Registra el resultado de tus impresiones y el material que usaste.'}
        actions={snapshot && (
          <button type="button" className="btn primary" disabled={busy || Boolean(editor) || (!inventory && !hasStock)}
            onClick={() => setEditor(inventory ? { mode: 'lot' } : { mode: 'run' })}>
            <Icon name="plus" />{inventory ? (profile ? 'Agregar bobina' : 'Nuevo lote') : 'Registrar impresión'}
          </button>
        )}
      />
      {!snapshot && !error && <p role="status">Cargando registros…</p>}
      {error && (
        <div className="card stack-sm">
          <p role="alert">{error}</p>
          <div><button type="button" className="btn secondary" onClick={() => { setError(''); setAttempt(attempt + 1); }}>Volver a cargar</button></div>
        </div>
      )}
      {snapshot && (
        <div className="stack">
          {profile && <div className="actions tight">
            <strong>{profileName}</strong>
            <a className="btn secondary small" href={href('/inventario')}>Ver todos los lotes</a>
          </div>}
          {profile && !editor && (unlinked.length > 0 || linked.length === 0) && (
            <section className="card stack-sm">
              <h2>{unlinked.length ? 'Vincular una bobina de Inventario' : 'Registrar los gramos disponibles'}</h2>
              {unlinked.length > 0 ? <>
                <p>Elegí la bobina que corresponde a {profileName}. Sus gramos y su historial se conservan.</p>
                <div className="field">
                  <label htmlFor="existing-filament-lot">Bobina existente</label>
                  <select id="existing-filament-lot" value={selected?.id ?? ''} disabled={busy}
                    onChange={(event) => { setLotToLink(event.target.value); setLinkError(''); }}>
                    <option value="">Elegí una bobina</option>
                    {unlinked.map((lot) => <option key={lot.id} value={lot.id}>
                      {lot.name} · {formatNumber(lot.stock_qty, 3)} g{matching.length === 1 && matching[0].id === lot.id ? ' (nombre coincide)' : ''}
                    </option>)}
                  </select>
                </div>
                <div><button type="button" className="btn primary" disabled={!selected || busy} onClick={() => void linkExisting()}>
                  Vincular bobina
                </button></div>
                {linkError && <p role="alert" className="field-error">{linkError}</p>}
              </> : <p>El perfil trae el peso de fábrica. En Agregar bobina solo tenés que indicar cuántos gramos quedan. La bobina se vincula a este perfil al guardar.</p>}
            </section>
          )}
          {inventory && !editor && !profile && <>
            <FilamentPurchaseImport repo={repo} onImported={async () => setSnapshot(await repo.load())} />
            <AccessoryPurchaseImport repo={repo} lots={snapshot.lots} onImported={async () => setSnapshot(await repo.load())} />
          </>}
          {!inventory && !editor && <ProductionImportPanel lots={snapshot.lots} projects={data.projects.filter((project) => 'input' in project)} runs={snapshot.runs} busy={busy}
            onImport={(rows) => change(() => repo.importProduction(rows))} />}
          {editor?.mode === 'lot' && <LotEditor lot={editor.lot} initialProfile={profile} filaments={data.filaments} busy={busy} onCancel={() => setEditor(null)}
            onSave={(lot) => change(() => repo.saveLot(lot, Boolean(editor.lot)), 'Lote guardado')} />}
          {editor?.mode === 'adjust' && <AdjustmentEditor lot={editor.lot} busy={busy} onCancel={() => setEditor(null)}
            onCount={(id, count, note) => change(() => repo.count(id, editor.lot, count, note), 'Saldo actualizado')}
            onSave={(id, delta, note) => change(() => repo.adjust(id, editor.lot.id, delta, note), 'Existencias ajustadas')} />}
          {editor?.mode === 'run' && <ProductionEditor lots={snapshot.lots} projects={data.projects.filter((project) => 'input' in project)} busy={busy} onCancel={() => setEditor(null)}
            onSave={(id, run, materials) => change(() => repo.record(id, run, materials), 'Impresión guardada y existencias actualizadas')} />}

          {!inventory && !hasStock && (
            <div className="card stack-sm">
              <p>Para registrar consumo, primero agrega un lote con existencias.</p>
              <div><a href={href('/inventario')} className="btn secondary">Ir a Inventario</a></div>
            </div>
          )}
          {((inventory && (profile ? linked.length > 0 : snapshot.lots.length > 0)) || (!inventory && snapshot.runs.length > 0)) ? (
            <>
              <div className="toolbar project-toolbar card">
                <label className="field grow">
                  {inventory ? 'Buscar lotes' : 'Buscar impresiones'}
                  <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
                <div className="field">
                  <label htmlFor="operations-filter">{inventory ? 'Filtrar lotes' : 'Resultado'}</label>
                  <select id="operations-filter" value={filter} onChange={(event) => setFilter(event.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(inventory ? { ...lotKinds, 'pago-pendiente': 'Pago pendiente' } : { ...productionResults, anulada: 'Anulada' })
                      .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </div>
              </div>
              {inventory ? (
                <>
                  {!lots.length && <p className="card">Ningún lote coincide.</p>}
                  <ul className="card-grid wide">
                    {lots.map((lot) => (
                      <li key={lot.id} className="card stack-sm market-idea">
                        <LotCard lot={lot} profileName={data.filaments.find((item) => item.id === lot.metadata.filamentId)?.name} movements={snapshot.movements.filter((item) => item.lot_id === lot.id)} />
                        <div className="actions tight">
                          <button type="button" className="btn secondary small" disabled={busy || Boolean(editor)} onClick={() => setEditor({ mode: 'lot', lot })}>Editar lote</button>
                          <button type="button" className="btn secondary small" disabled={busy || Boolean(editor)} onClick={() => setEditor({ mode: 'adjust', lot })}>Ajustar existencias</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  {!runs.length && <p className="card">Ninguna impresión coincide.</p>}
                  <ul className="card-grid wide">
                    {runs.map((run) => (
                      <li key={run.id} className="card stack-sm market-idea">
                        <RunCard run={run} lots={snapshot.lots} movements={snapshot.movements.filter((item) => item.run_id === run.id && item.kind === 'produccion')}
                          projectName={data.projects.find((project) => project.id === run.metadata.projectId)?.name} />
                        {!run.canceled_at && (
                          <div><button type="button" className="btn ghost-danger small" disabled={busy || Boolean(editor)} onClick={() => setToCancel(run)}>Anular impresión</button></div>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : inventory ? (!profile && <p className="card">Todavía no tienes lotes de inventario.</p>) : hasStock && <p className="card">Todavía no has registrado impresiones.</p>}
        </div>
      )}
      {toCancel && (
        <ConfirmDialog title="¿Anular esta impresión?" confirmLabel="Anular y devolver material" danger
          onCancel={() => setToCancel(null)} onConfirm={() => {
            const { id } = toCancel;
            setToCancel(null);
            void change(() => repo.cancel(id), 'Impresión anulada y material devuelto')
              .catch((problem) => notify('error', operationError(problem)));
          }}>
          <p>Se devolverá al inventario lo descontado por <strong>{toCancel.name}</strong>. La impresión quedará en el historial como anulada.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

const displayDate = (date: string) => date ? formatDate(date + 'T12:00:00') : '';

function LotCard({ lot, movements, profileName }: { lot: Lot; movements: Movement[]; profileName?: string }) {
  const { brand, material, color, supplier, acquiredOn, price } = lot.metadata;
  return (
    <>
      <header className="market-card-head">
        <h2>{lot.name}</h2>
        <small className="muted">{[lotKinds[lot.kind], brand, material, color].filter(Boolean).join(' · ')}</small>
      </header>
      <dl className="mini-stats">
        <div><dt>Disponible</dt><dd>{formatNumber(lot.stock_qty, 3)} {unit(lot.kind)}</dd></div>
        <div><dt>Inicial</dt><dd>{formatNumber(lot.initial_qty, 3)} {unit(lot.kind)}</dd></div>
        {price !== null && <div><dt>Precio de compra</dt><dd>{formatMoney(price)}</dd></div>}
      </dl>
      {lot.kind === 'filamento' && <p className="muted">{profileName ? 'Perfil vinculado: ' + profileName : 'Sin perfil vinculado'}</p>}
      {(supplier || acquiredOn) && <p className="muted">{[supplier, displayDate(acquiredOn)].filter(Boolean).join(' · ')}</p>}
      <details className="market-form-section">
        <summary>Historial de movimientos</summary>
        {movements.length === 0 ? <p className="muted">Todavía no hay movimientos.</p> : (
          <ul className="plain-list">
            {movements.map((movement) => (
              <li key={movement.id}>
                <span><strong>{movementLabels[movement.kind]}</strong>
                  <small className="muted block">{formatDateTime(movement.occurred_at)}{movement.note && ' · ' + movement.note}</small></span>
                <span>{movement.quantity > 0 ? '+' : ''}{formatNumber(movement.quantity, 3)} {unit(lot.kind)}
                  {movement.waste > 0 && <small className="muted block">{formatNumber(movement.waste, 3)} {unit(lot.kind)} de desperdicio</small>}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </>
  );
}

function RunCard({ run, lots, movements, projectName }: {
  run: ProductionRun; lots: Lot[]; movements: Movement[]; projectName?: string;
}) {
  const { projectId, settings, problems, solutions, photo } = run.metadata;
  return (
    <>
      <header className="market-card-head">
        <h2>{run.name}</h2>
        <small className="muted">{displayDate(run.run_date)}</small>
        <ul className="market-badges">
          <li className="badge">{productionResults[run.result]}</li>
          {run.canceled_at && <li className="badge status-pendiente">Anulada</li>}
        </ul>
      </header>
      <dl className="mini-stats">
        <div><dt>Piezas buenas</dt><dd>{run.good_qty}</dd></div>
        <div><dt>Tiempo real</dt><dd>{formatHours(run.minutes / 60)}</dd></div>
      </dl>
      <ul className="plain-list">
        {movements.map((movement) => {
          const lot = lots.find((candidate) => candidate.id === movement.lot_id);
          const suffix = lot ? ` ${unit(lot.kind)}` : '';
          return (
            <li key={movement.id}>
              <span>{lot?.name ?? 'Lote anterior'}</span>
              <span>{formatNumber(-movement.quantity, 3)}{suffix}
                {movement.waste > 0 && <small className="muted block">{formatNumber(movement.waste, 3)}{suffix} de desperdicio</small>}</span>
            </li>
          );
        })}
      </ul>
      {projectName && <a href={href(`/proyecto/${encodeURIComponent(projectId)}`)}>Cálculo: {projectName}</a>}
      {(settings || problems || solutions || photo) && (
        <details className="market-form-section">
          <summary>Notas de la impresión</summary>
          <div className="stack-sm">
            <dl className="market-details">
              {settings && <div><dt>Configuración</dt><dd className="pre">{settings}</dd></div>}
              {problems && <div><dt>Problemas</dt><dd className="pre">{problems}</dd></div>}
              {solutions && <div><dt>Soluciones</dt><dd className="pre">{solutions}</dd></div>}
            </dl>
            {/^https?:\/\//i.test(photo) && <a href={photo} target="_blank" rel="noreferrer">Abrir foto</a>}
          </div>
        </details>
      )}
    </>
  );
}

