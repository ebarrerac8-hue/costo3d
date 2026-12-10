import type { FilamentUsage } from '../../models/types';
import type { Lot, MaterialUse } from './types';

export function linkedLots(lots: Lot[], filamentId: string) {
  return lots.filter((lot) => lot.kind === 'filamento' && lot.metadata.filamentId === filamentId);
}

export function gramsAvailable(lots: Lot[]) {
  return lots.reduce((total, lot) => total + Math.round(lot.stock_qty * 1000), 0) / 1000;
}

export function planProjectStock(usages: FilamentUsage[], lots: Lot[]) {
  const totals = new Map<string, { label: string; grams: number }>();
  for (const use of usages) {
    const current = totals.get(use.filamentId);
    totals.set(use.filamentId, { label: use.label, grams: (current?.grams ?? 0) + use.grams });
  }

  const materials: MaterialUse[] = [];
  const needs = Array.from(totals, ([filamentId, use]) => {
    const required = Math.round(use.grams * 1000);
    const matches = linkedLots(lots, filamentId);
    const available = gramsAvailable(matches);
    let remaining = required;
    // Use the oldest linked spools first, keeping the allocation stable for ties.
    const ordered = matches.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    for (const lot of ordered) {
      const taken = Math.min(remaining, Math.round(lot.stock_qty * 1000));
      if (taken > 0) materials.push({ lot_id: lot.id, quantity: taken / 1000, waste: 0 });
      remaining -= taken;
      if (remaining === 0) break;
    }
    return { filamentId, label: use.label, required: required / 1000, available, missing: remaining / 1000, linked: matches.length };
  });
  return { needs, materials };
}
