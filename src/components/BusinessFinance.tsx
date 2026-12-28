import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { DiaryRepository } from '../features/diary/DiaryRepository';
import type { DiaryEntry } from '../features/diary/entries';
import type { OperationsRepository } from '../features/operations/OperationsRepository';
import type { Lot } from '../features/operations/types';
import { href } from '../router';
import { accumulatedProduction, initialInvestmentRecovery, recordedInvestment, realizedSales } from '../utils/businessFinance';
import { formatMoney, formatPct } from '../utils/format';

type Load<T> = { items: T[]; state: 'loading' | 'ready' | 'error' };

export function BusinessFinance({ operations, diary }: { operations?: OperationsRepository; diary?: DiaryRepository }) {
  const { data } = useApp();
  const [lots, setLots] = useState<Load<Lot>>({ items: [], state: operations ? 'loading' : 'ready' });
  const [plans, setPlans] = useState<Load<DiaryEntry>>({ items: [], state: diary ? 'loading' : 'ready' });

  useEffect(() => {
    let active = true;
    operations?.loadLots().then(
      (items) => { if (active) setLots({ items, state: 'ready' }); },
      () => { if (active) setLots({ items: [], state: 'error' }); },
    );
    diary?.load().then(
      (items) => { if (active) setPlans({ items, state: 'ready' }); },
      () => { if (active) setPlans({ items: [], state: 'error' }); },
    );
    return () => { active = false; };
  }, [operations, diary]);

  const investment = recordedInvestment(data.settings.printerInvestment, data.filaments, lots.items, plans.items);
  const gain = realizedSales(data.projects);
  const production = accumulatedProduction(data.projects);
  const recovery = initialInvestmentRecovery(investment.printer, gain);
  const loading = lots.state === 'loading' || plans.state === 'loading';
  const partial = lots.state === 'error' || plans.state === 'error';

  return (
    <section className="card stack-sm business-finance" aria-labelledby="business-finance">
      <h2 id="business-finance">Inversión y ganancia</h2>
      <dl className="mini-stats">
        <div>
          <dt>Total invertido registrado</dt>
          <dd>{loading ? 'Cargando…' : formatMoney(investment.total)}</dd>
        </div>
        <div>
          <dt>Ganancia real según registros</dt>
          <dd>{gain.costed ? formatMoney(gain.net) : gain.pending ? 'Costos pendientes' : 'Sin cobros'}</dd>
        </div>
        <div>
          <dt>Costo acumulado de producción</dt>
          <dd>{production.count ? formatMoney(production.cost) : 'Sin costos registrados'}</dd>
        </div>
        <div>
          <dt>Margen sobre cobros con costo</dt>
          <dd>{gain.margin === null ? 'Sin base de cálculo' : formatPct(gain.margin)}</dd>
        </div>
      </dl>
      <p className="field-hint">
        Ganancia = {formatMoney(gain.revenue)} de cobros con costo − {formatMoney(gain.cost)} de costo de esos pedidos − {formatMoney(gain.commissions)} de comisiones.
        {gain.pending > 0 && ` Cobros pendientes de costear: ${gain.pending}.`}
      </p>

      <div className="stack-sm">
        <div className="section-head">
          <h3>Recuperación de la inversión inicial en la impresora</h3>
          {recovery && <strong>{formatPct(recovery.percentage)}</strong>}
        </div>
        {recovery ? <>
          <progress className="finance-progress" aria-label="Recuperación de la inversión inicial en la impresora"
            max={100} value={Math.min(100, recovery.percentage)} />
          <p>{formatMoney(recovery.covered)} de {formatMoney(investment.printer)} · Faltan {formatMoney(recovery.remaining)}</p>
          <p className="field-hint">Se usa la ganancia más el desgaste de la impresora ya descontado en esos pedidos. El avance se estima con los costos guardados.</p>
        </> : <p><a href={href('/configuracion')}>Registrá la inversión de la impresora en Configuración</a>.</p>}
      </div>

      <details className="market-form-section">
        <summary>Ver desglose de costos y reservas</summary>
        <dl className="mini-stats">
          <div><dt>Costeo calculado</dt><dd>{formatMoney(production.modeled)}</dd></div>
          <div><dt>Empaque, entrega y otros registrados</dt><dd>{formatMoney(production.expenses)}</dd></div>
          <div><dt>Reserva para mantenimiento</dt><dd>{formatMoney(production.maintenance)}</dd></div>
          <div><dt>Reserva para fallos</dt><dd>{formatMoney(production.failures)}</dd></div>
        </dl>
        <p className="field-hint">El costo de producción incluye proyectos cobrados, producidos o entregados con cálculo guardado. Filamento, luz, mano de obra y desgaste usan los valores guardados del proyecto. Los gastos ingresados también pueden ser estimaciones. Las reservas se muestran aparte.</p>
        {!loading && <p className="field-hint">
          Inversión en impresora {formatMoney(investment.printer)}, insumos y filamentos {formatMoney(investment.supplies)}, equipo comprado {formatMoney(investment.equipment)}.
          {partial && ' El total es parcial. Falló la carga de Inventario o Planificación.'}
        </p>}
      </details>
      {investment.unpricedLots > 0 && <p>
        <a href={href('/inventario?pagos=pendientes')}>Revisar {investment.unpricedLots} {investment.unpricedLots === 1 ? 'lote con pago pendiente' : 'lotes con pago pendiente'}</a>.
      </p>}
    </section>
  );
}
