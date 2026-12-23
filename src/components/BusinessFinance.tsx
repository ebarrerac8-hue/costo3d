import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { DiaryRepository } from '../features/diary/DiaryRepository';
import type { DiaryEntry } from '../features/diary/entries';
import type { OperationsRepository } from '../features/operations/OperationsRepository';
import type { Lot } from '../features/operations/types';
import { recordedInvestment, realizedSales } from '../utils/businessFinance';
import { formatMoney } from '../utils/format';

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
      </dl>
      {!loading && <p className="field-hint">
        Inversión en impresora {formatMoney(investment.printer)}, insumos y filamentos {formatMoney(investment.supplies)}, equipo comprado {formatMoney(investment.equipment)}.
        {partial && ' El total es parcial. Falló la carga de Inventario o Planificación.'}
        {investment.unpricedLots > 0 && ` Lotes con pago pendiente de registrar: ${investment.unpricedLots}.`}
      </p>}
      <p className="field-hint">La ganancia resta los costos guardados y las comisiones a los cobros con costo. Incluye estimaciones de los proyectos. La reserva estimada para fallos y mantenimiento queda fuera del cálculo.
        {gain.pending > 0 && ` Cobros pendientes de costo: ${gain.pending}.`}
      </p>
    </section>
  );
}
