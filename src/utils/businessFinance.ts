import type { DiaryEntry } from '../features/diary/entries';
import { isPlan, planDetails } from '../features/diary/planning';
import type { Lot } from '../features/operations/types';
import type { Filament, ProjectRecord } from '../models/types';
import { profitAtSale } from './projects';

export function recordedInvestment(printer: number, filaments: Filament[], lots: Lot[], plans: DiaryEntry[]) {
  const filamentLots = new Map<string, { priced: boolean; unknown: number }>();
  let supplies = 0;
  let unpricedLots = 0;
  for (const lot of lots) {
    const price = lot.metadata.price;
    if (price != null) supplies += price;
    else unpricedLots++;
    if (lot.kind !== 'filamento' || !lot.metadata.filamentId) continue;
    const history = filamentLots.get(lot.metadata.filamentId) ?? { priced: false, unknown: 0 };
    filamentLots.set(lot.metadata.filamentId, {
      priced: history.priced || price != null,
      unknown: history.unknown + Number(price == null),
    });
  }
  for (const filament of filaments) {
    const history = filamentLots.get(filament.id);
    if (history?.priced) continue;
    const paid = filament.actualSpoolCost
      ?? (filament.actualSpoolCost === undefined && filament.costBasis === 'pagado'
        ? filament.spoolPrice + filament.shippingAndTaxes : undefined);
    if (paid === undefined) continue;
    supplies += paid;
    if (history?.unknown) unpricedLots--;
  }
  let equipment = 0;
  for (const entry of plans) {
    if (!isPlan(entry) || entry.category !== 'avance') continue;
    const { type, paid } = planDetails(entry.tags);
    if (type === 'equipo' && paid !== undefined) equipment += paid;
  }

  return { total: printer + supplies + equipment, printer, supplies, equipment, unpricedLots };
}

export function realizedSales(projects: ProjectRecord[]) {
  let net = 0;
  let costed = 0;
  let pending = 0;
  for (const project of projects) {
    if (project.saleTotal === undefined) continue;
    if (project.kind === 'sale') {
      pending++;
      continue;
    }
    // Las reservas proyectadas de fallos y mantenimiento no son pagos realizados.
    net += (profitAtSale(project) ?? 0) + project.result.failureReserve + project.result.maintenanceCost;
    costed++;
  }
  return { net, costed, pending };
}
