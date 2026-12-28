import type { DiaryEntry } from '../features/diary/entries';
import { isPlan, planDetails } from '../features/diary/planning';
import type { Lot } from '../features/operations/types';
import type { CalcResult, Filament, ProjectRecord } from '../models/types';

export function recordedInvestment(printer: number, filaments: Filament[], lots: Lot[], plans: DiaryEntry[]) {
  const pricedProfiles = new Set<string>();
  let supplies = 0;
  const pendingLots = lots.filter((lot) => lot.metadata.price == null);
  for (const lot of lots) {
    const price = lot.metadata.price;
    if (price != null) supplies += price;
    if (lot.kind === 'filamento' && lot.metadata.filamentId && price != null) pricedProfiles.add(lot.metadata.filamentId);
  }
  for (const filament of filaments) {
    if (pricedProfiles.has(filament.id)) continue;
    const paid = filament.actualSpoolCost
      ?? (filament.actualSpoolCost === undefined && filament.costBasis === 'pagado'
        ? filament.spoolPrice + filament.shippingAndTaxes : undefined);
    if (paid === undefined) continue;
    supplies += paid;
  }
  let equipment = 0;
  for (const entry of plans) {
    if (!isPlan(entry) || entry.category !== 'avance') continue;
    const { type, paid } = planDetails(entry.tags);
    if (type === 'equipo' && paid !== undefined) equipment += paid;
  }

  return { total: printer + supplies + equipment, printer, supplies, equipment, unpricedLots: pendingLots.length };
}

function costWithoutReserves(result: CalcResult) {
  return result.totalCost - result.failureReserve - result.maintenanceCost;
}

export function realizedSales(projects: ProjectRecord[]) {
  let revenue = 0;
  let cost = 0;
  let commissions = 0;
  let wear = 0;
  let costed = 0;
  let pending = 0;
  for (const project of projects) {
    if (project.saleTotal === undefined) continue;
    if (project.kind === 'sale') {
      pending++;
      continue;
    }
    const { result } = project;
    revenue += project.saleTotal;
    cost += costWithoutReserves(result);
    commissions += result.effective.commissionFixed + project.saleTotal * result.effective.commissionPct / 100;
    wear += result.wearCost;
    costed++;
  }
  const net = revenue - cost - commissions;
  return { net, costed, pending, revenue, cost, commissions, wear, margin: revenue > 0 ? net / revenue * 100 : null };
}

export function accumulatedProduction(projects: ProjectRecord[]) {
  let cost = 0;
  let modeled = 0;
  let expenses = 0;
  let maintenance = 0;
  let failures = 0;
  let count = 0;
  for (const project of projects) {
    if (project.kind === 'sale'
      || (project.saleTotal === undefined && project.status !== 'producido' && project.status !== 'entregado')) continue;
    const { result } = project;
    const entered = result.packagingCost + result.deliveryCost + result.otherCosts;
    const projectCost = costWithoutReserves(result);
    cost += projectCost;
    modeled += projectCost - entered;
    expenses += entered;
    maintenance += result.maintenanceCost;
    failures += result.failureReserve;
    count++;
  }
  return { cost, modeled, expenses, maintenance, failures, count };
}

export function initialInvestmentRecovery(printer: number, gain: ReturnType<typeof realizedSales>) {
  if (printer <= 0) return null;
  const covered = Math.max(0, gain.net + gain.wear);
  return { covered, remaining: Math.max(0, printer - covered), percentage: 100 * covered / printer };
}
