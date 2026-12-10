import { useState, type FormEvent } from 'react';
import type { Filament, FilamentUsage, Project } from '../../models/types';
import { formatNumber } from '../../utils/format';
import { operationError } from './forms';
import { linkedLots } from './projectStock';
import type { Lot, Movement, RunInput, StockReconciliationRow } from './types';

const grams = (quantity: number) => formatNumber(quantity, 3) + ' g';
const words = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function suggest(use: FilamentUsage, group: Filament[]) {
  if (group.some((profile) => profile.id === use.filamentId)) return use.filamentId;
  const label = words(use.label);
  const matches = group.filter((profile) => words(profile.name).length
    && words(profile.name).every((word) => label.includes(word)));
  return matches.length === 1 ? matches[0].id : '';
}

export function StockReconciliation({ project, filaments, lots, movements, busy, onCancel, onSave }: {
  project: Project; filaments: Filament[]; lots: Lot[]; movements: Movement[]; busy: boolean;
  onCancel: () => void; onSave: (id: string, run: RunInput, rows: StockReconciliationRow[]) => Promise<void>;
}) {
  const groups = new Map<string, Filament[]>();
  for (const profile of filaments) {
    const label = [profile.brand, profile.type, grams(profile.spoolWeightGrams)].filter(Boolean).join(' · ');
    groups.set(label, [...(groups.get(label) ?? []), profile]);
  }
  const usages = project.input.usages.filter((use) => use.grams > 0);
  const suggestedGroups = Array.from(groups).filter(([, group]) => usages.every((use) => suggest(use, group)));
  const [runId] = useState(() => crypto.randomUUID());
  const [groupId, setGroupId] = useState(suggestedGroups.length === 1 ? suggestedGroups[0][0] : '');
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const group = groups.get(groupId) ?? [];
  const mapping = usages.map((use, index) => choices[index] ?? suggest(use, group));
  const totals = new Map<string, number>();
  usages.forEach((use, index) => {
    totals.set(mapping[index], (totals.get(mapping[index]) ?? 0) + use.grams);
  });
  const rows = group.map((profile) => {
    const linked = linkedLots(lots, profile.id);
    const lot = linked.length === 1 ? linked[0] : undefined;
    const repair = Boolean(lot && lot.initial_qty !== profile.spoolWeightGrams
      && !movements.some((movement) => movement.lot_id === lot.id && movement.kind !== 'ajuste'));
    const used = Math.round((totals.get(profile.id) ?? 0) * 1000) / 1000;
    const before = repair && lot ? Math.min(lot.stock_qty, profile.spoolWeightGrams)
      : linked.length ? lot?.stock_qty : profile.spoolWeightGrams;
    return { profile, lot, linked, repair, used, before };
  });
  const ready = mapping.length > 0 && mapping.every(Boolean) && rows.some((row) => row.used > 0)
    && rows.every((row) => !row.used || (row.before !== undefined && row.before >= row.used));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    const values = new FormData(event.currentTarget);
    setError('');
    try {
      const rowsToSave: StockReconciliationRow[] = rows.filter(({ linked }) => linked.length <= 1).map(({ profile, lot, repair, used }) => ({
        profile_id: profile.id, lot_id: lot?.id ?? crypto.randomUUID(),
        mode: repair ? 'repair' : lot ? 'keep' : 'new',
        expected_stock: lot?.stock_qty ?? null, expected_initial: lot?.initial_qty ?? null, used,
      }));
      await onSave(runId, {
        name: project.name, run_date: String(values.get('run-date')), result: 'exitosa',
        good_qty: project.input.pieces, minutes: Math.round((project.input.hours * 60 + project.input.minutes) * 1000) / 1000,
        metadata: {
          projectId: project.id, settings: '', problems: '', photo: '',
          solutions: '', filamentProfiles: Object.fromEntries(usages.map((use, index) => [use.filamentId, mapping[index]])),
        },
      }, rowsToSave);
    } catch (problem) {
      setError(operationError(problem));
    }
  }

  return (
    <form className="stack-sm" onSubmit={submit}>
      <h3>Registrar las bobinas y el consumo del proyecto</h3>
      <p>Elegí el grupo de bobinas que corresponde. Los perfiles sin lote arrancarán con el peso nuevo. Si ya usaste alguna bobina en otra impresión sin registrar, revisá su saldo antes de confirmar.</p>
      <fieldset className="stack-sm market-fields" disabled={busy}>
        <label className="field">Grupo de filamentos
          <select value={groupId} required onChange={(event) => { setGroupId(event.target.value); setChoices({}); setError(''); }}>
            <option value="">Elegí marca, material y peso</option>
            {Array.from(groups, ([name, profiles]) => <option key={name} value={name}>{name} ({profiles.length})</option>)}
          </select>
        </label>
        {group.length > 0 && <>
          <div className="grid-2">
            {usages.map((use, index) => (
              <label className="field" key={index}>{use.label} · {grams(use.grams)}
                <select required value={mapping[index]} onChange={(event) => setChoices({ ...choices, [index]: event.target.value })}>
                  <option value="">Elegí el perfil que usaste</option>
                  {group.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          <ul className="plain-list" aria-label="Existencias después de registrar el proyecto">
            {rows.map(({ profile, lot, repair, used, before }) => (
              <li key={profile.id}>
                <div><strong>{profile.name}</strong>
                  <small className="muted block">
                    {repair && lot ? `Peso inicial ${grams(lot.initial_qty)} → ${grams(profile.spoolWeightGrams)} · saldo antes del descuento ${grams(Math.min(lot.stock_qty, profile.spoolWeightGrams))}`
                      : before === undefined ? 'Varias bobinas vinculadas' : lot ? 'Bobina existente' : `Bobina nueva de ${grams(before)}`}
                  </small>
                </div>
                <span>{before === undefined ? (used ? 'Usa el registro por lote en Producción' : 'Se conservan los saldos')
                  : before < used ? `Faltan ${grams(used - before)}`
                    : `${grams(Math.round((before - used) * 1000) / 1000)} quedarán${used ? ' · se descuentan ' + grams(used) : ''}`}</span>
              </li>
            ))}
          </ul>
          <label className="field">Fecha de la impresión<input type="date" name="run-date" required /></label>
          <label className="check-row"><input type="checkbox" required /> Confirmo que el proyecto ya se imprimió y su consumo no está incluido en los saldos de esta vista previa.</label>
        </>}
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="actions tight">
          <button type="submit" className="btn primary" disabled={!ready || busy}>{busy ? 'Guardando…' : 'Guardar bobinas y descontar'}</button>
          <button type="button" className="btn secondary" onClick={onCancel}>Cancelar</button>
        </div>
      </fieldset>
    </form>
  );
}
