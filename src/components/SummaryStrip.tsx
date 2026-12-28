import type { ProjectRecord } from '../models/types';
import { formatGrams, formatHours, formatMoney } from '../utils/format';
import { summarize } from '../utils/projects';

export function SummaryStrip({ projects, dashboard = false }: { projects: ProjectRecord[]; dashboard?: boolean }) {
  const s = summarize(projects);
  const items: [string, string][] = [
    ['Proyectos', String(s.count)],
    ...(!dashboard ? [
      ['Valor total a cotizar', formatMoney(s.quotedValue)],
      ['Ganancia estimada acumulada', formatMoney(s.profit)],
    ] as [string, string][] : []),
    ...(dashboard || s.soldCount > 0 ? [['Total cobrado', formatMoney(s.collected)]] as [string, string][] : []),
    ...(!dashboard && s.soldCount > 0 ? [
      ['Ganancia sobre cobros', s.pricedSales ? formatMoney(s.soldProfit) : 'Costos pendientes'],
      ...(s.pricedSales > 0 && s.pricedSales < s.soldCount
        ? [['Cobros con costo calculado', `${s.pricedSales} de ${s.soldCount}`]] : []),
    ] as [string, string][] : []),
    ['Horas de impresión', formatHours(s.hours)],
    ['Filamento calculado', formatGrams(s.grams)],
  ];
  return (
    <dl className="summary">
      {items.map(([label, value]) => (
        <div key={label} className="summary-item">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
