import { round2 } from './format';
import { STATUS_LABELS, type Project, type ProjectRecord, type ProjectStatus } from '../models/types';

export interface Summary {
  count: number;
  quotedValue: number;
  profit: number;
  hours: number;
  grams: number;
  soldCount: number;
  collected: number;
  soldProfit: number;
  pricedSales: number;
}

export function summarize(projects: ProjectRecord[]): Summary {
  return projects.reduce<Summary>(
    (s, p) => {
      const saleProfit = profitAtSale(p);
      return {
        count: s.count + 1,
        quotedValue: s.quotedValue + (p.kind === 'sale' ? 0 : quoteLines(p).total),
        profit: s.profit + (p.kind === 'sale' ? 0 : estimatedQuoteProfit(p)),
        hours: s.hours + (p.kind === 'sale' ? 0 : p.result.printHours),
        grams: s.grams + (p.kind === 'sale' ? 0 : p.result.totalGrams),
        soldCount: s.soldCount + Number(p.saleTotal !== undefined),
        collected: s.collected + (p.saleTotal ?? 0),
        soldProfit: s.soldProfit + (saleProfit ?? 0),
        pricedSales: s.pricedSales + Number(saleProfit !== undefined),
      };
    },
    { count: 0, quotedValue: 0, profit: 0, hours: 0, grams: 0, soldCount: 0, collected: 0, soldProfit: 0, pricedSales: 0 },
  );
}

export type SortKey = 'date' | 'cost' | 'price' | 'profit';
export type SortDir = 'asc' | 'desc';
export interface ProjectFilters { filament?: string; from?: string; to?: string }

export function filamentLabels(project: ProjectRecord): string[] {
  if (project.kind === 'sale') return [];
  return [...new Set(project.input.usages.map((usage) => usage.label).filter(Boolean))];
}

function localDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function filterAndSort(
  projects: ProjectRecord[],
  query: string,
  status: ProjectStatus | 'todos',
  sort: SortKey,
  dir: SortDir,
  filters: ProjectFilters = {},
): ProjectRecord[] {
  const q = query.trim().toLowerCase();
  const value = (p: ProjectRecord): number | undefined => {
    switch (sort) {
      case 'cost': return p.kind === 'sale' ? undefined : p.result.totalCost;
      case 'price': return p.kind === 'sale' ? p.saleTotal : p.saleTotal ?? quoteLines(p).total;
      case 'profit': return p.kind === 'sale' ? undefined : profitAtSale(p) ?? estimatedQuoteProfit(p);
      case 'date': return Date.parse(p.createdAt);
    }
  };
  return projects
    .filter((p) => (status === 'todos' ? true : (p.status ?? 'cotizacion') === status))
    .filter((p) => (q ? p.name.toLowerCase().includes(q) : true))
    .filter((p) => !filters.filament || filamentLabels(p).includes(filters.filament))
    .filter((p) => {
      if (!filters.from && !filters.to) return true;
      const date = localDate(p.createdAt);
      return Boolean(date && (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to));
    })
    .sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined);
      return dir === 'asc' ? left - right : right - left;
    });
}

function csvText(value: string): string {
  const safe = /^\s*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function projectsCsv(projects: ProjectRecord[]): string {
  const header = 'Proyecto,Fecha,Estado,Filamentos,Unidades,Minutos de impresión,Gramos,Costo total (Q),Precio recomendado (Q),Ganancia estimada (Q),Total a cotizar (Q),Total cobrado (Q),Ganancia sobre cobro (Q)';
  const rows = projects.map((project) => [
    csvText(project.name),
    csvText(localDate(project.createdAt)),
    csvText(STATUS_LABELS[project.status ?? 'cotizacion']),
    csvText(filamentLabels(project).join(' / ')),
    project.kind === 'sale' ? project.pieces : project.input.pieces,
    project.kind === 'sale' ? '' : Math.round(project.result.printHours * 60),
    project.kind === 'sale' ? '' : project.result.totalGrams,
    project.kind === 'sale' ? '' : project.result.totalCost.toFixed(2),
    project.kind === 'sale' ? '' : project.result.recommendedPrice.toFixed(2),
    project.kind === 'sale' ? '' : project.result.profit.toFixed(2),
    project.kind === 'sale' ? '' : quoteLines(project).total.toFixed(2),
    project.saleTotal?.toFixed(2) ?? '',
    profitAtSale(project)?.toFixed(2) ?? '',
  ].join(','));
  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n';
}

/** Datos de la cotización (lo que ve el cliente). */
export function quoteLines(p: Project): { unitPrice: number; total: number; pieces: number } {
  const pieces = p.input.pieces;
  const unitPrice = p.quoteUnitPrice ?? round2(p.result.recommendedPrice / pieces);
  const total = round2(unitPrice * pieces);
  return { unitPrice, total, pieces };
}

export function profitAtTotal(p: Project, amount: number): number {
  const { commissionFixed, commissionPct } = p.result.effective;
  return amount - p.result.totalCost - commissionFixed - amount * commissionPct / 100;
}

export function profitAtSale(p: ProjectRecord): number | undefined {
  return p.kind === 'sale' || p.saleTotal === undefined ? undefined : profitAtTotal(p, p.saleTotal);
}

export function estimatedQuoteProfit(p: Project): number {
  return p.quoteUnitPrice === undefined ? p.result.profit : profitAtTotal(p, quoteLines(p).total);
}
