import { useState, type FormEvent, type ReactNode } from 'react';
import type { Filament, Project } from '../../models/types';
import { formatNumber } from '../../utils/format';
import {
  lotKinds, productionResults, realAmount, today, unit, validateUsage,
  type Lot, type LotKind, type MaterialUse, type RunInput,
} from './types';

export const operationError = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error. Intenta de nuevo.';

function fields(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  return (key: string) => String(values.get(key) ?? '').trim();
}

function Editor({ title, busy, onCancel, onSubmit, children }: {
  title: string; busy: boolean; onCancel: () => void;
  onSubmit: (form: ReturnType<typeof fields>) => Promise<void>; children: ReactNode;
}) {
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    const form = fields(event);
    if (busy) return;
    setError('');
    try { await onSubmit(form); } catch (problem) { setError(operationError(problem)); }
  }

  return (
    <form className="card stack-sm" onSubmit={submit}>
      <h2>{title}</h2>
      <fieldset disabled={busy} className="market-fields stack-sm">
        {children}
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="actions">
          <button type="submit" className="btn primary">{busy ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" className="btn secondary" onClick={onCancel}>Cancelar</button>
        </div>
      </fieldset>
    </form>
  );
}

function profileFields(selected: Filament) {
  return {
    name: [selected.brand, selected.name].filter(Boolean).join(' ').slice(0, 120),
    brand: selected.brand, material: selected.type, color: selected.color,
    price: String(selected.actualSpoolCost === undefined ? selected.spoolPrice : selected.actualSpoolCost ?? ''),
    initial: String(selected.spoolWeightGrams),
  };
}

export function LotEditor({ lot, filaments, initialProfile, busy, onSave, onCancel }: {
  lot?: Lot; filaments: Filament[]; initialProfile?: Filament; busy: boolean; onCancel: () => void;
  onSave: (lot: Omit<Lot, 'created_at'>) => Promise<void>;
}) {
  const [id] = useState(() => lot?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState<LotKind>(lot?.kind ?? 'filamento');
  const [profile, setProfile] = useState(lot?.metadata.filamentId ?? initialProfile?.id ?? '');
  const [prefill, setPrefill] = useState(() => {
    if (!lot && initialProfile) return profileFields(initialProfile);
    return {
      name: lot?.name ?? '', brand: lot?.metadata.brand ?? '', material: lot?.metadata.material ?? '',
      color: lot?.metadata.color ?? '', price: String(lot?.metadata.price ?? ''), initial: String(lot?.initial_qty ?? ''),
    };
  });

  async function submit(value: ReturnType<typeof fields>) {
    if (!value('name')) throw new Error('Escribe un nombre para el lote.');
    const initial = lot?.initial_qty ?? realAmount(value('initial'), 'la cantidad inicial', kind === 'accesorio');
    const remaining = lot?.stock_qty ?? (value('remaining')
      ? realAmount(value('remaining'), 'la existencia actual', kind === 'accesorio') : initial);
    if (!lot && remaining > initial) throw new Error('La existencia actual debe ser menor o igual a la inicial.');
    await onSave({
      id, kind, name: value('name'), initial_qty: initial, stock_qty: remaining,
      metadata: {
        brand: value('brand'), material: value('material'), color: value('color'),
        supplier: value('supplier'), acquiredOn: value('acquired'),
        price: value('price') ? realAmount(value('price'), 'el precio') : null,
        filamentId: kind === 'filamento' ? profile : '',
      },
    });
  }

  function copyProfile(value: string) {
    setProfile(value);
    const selected = filaments.find((item) => item.id === value);
    if (selected && !lot) {
      setPrefill(profileFields(selected));
    }
  }

  return (
    <Editor title={lot ? 'Editar lote' : 'Nuevo lote'} busy={busy} onCancel={onCancel} onSubmit={submit}>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="stock-kind">Tipo de inventario</label>
          <select id="stock-kind" value={kind} disabled={Boolean(lot)} onChange={(event) => {
            setKind(event.target.value as LotKind);
            setProfile('');
          }}>
            {Object.entries(lotKinds).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select>
        </div>
        {kind === 'filamento' && (
          <div className="field">
            <label htmlFor="stock-profile">Perfil de filamento (opcional)</label>
            <select id="stock-profile" value={profile} onChange={(event) => copyProfile(event.target.value)}>
              <option value="">Sin perfil</option>
              {profile && !filaments.some((item) => item.id === profile) && <option value={profile}>Perfil anterior</option>}
              {filaments.map((item) => <option value={item.id} key={item.id}>{item.brand} {item.name}</option>)}
            </select>
          </div>
        )}
      </div>
      <label className="field">Nombre del lote<input name="name" value={prefill.name} maxLength={120} required autoFocus
        onChange={(event) => setPrefill({ ...prefill, name: event.target.value })} /></label>
      <div className="grid-2">
        <label className="field">Marca<input name="brand" maxLength={100} value={prefill.brand} onChange={(event) => setPrefill({ ...prefill, brand: event.target.value })} /></label>
        <label className="field">Material<input name="material" maxLength={100} value={prefill.material} onChange={(event) => setPrefill({ ...prefill, material: event.target.value })} /></label>
        <label className="field">Color<input name="color" maxLength={50} value={prefill.color} onChange={(event) => setPrefill({ ...prefill, color: event.target.value })} /></label>
        <label className="field">Proveedor<input name="supplier" maxLength={120} defaultValue={lot?.metadata.supplier} /></label>
        <label className="field">Fecha de adquisición<input type="date" name="acquired" defaultValue={lot?.metadata.acquiredOn} /></label>
        <label className="field">Precio de compra (Q)<input name="price" type="number" min="0" step="0.001" value={prefill.price}
          onChange={(event) => setPrefill({ ...prefill, price: event.target.value })} /></label>
      </div>
      {!lot && (
        <div className="grid-2">
          <label className="field">Cantidad inicial ({unit(kind)})
            <input type="number" min="0" step={kind === 'accesorio' ? 1 : 0.001} name="initial" required
              value={prefill.initial} onChange={(event) => setPrefill({ ...prefill, initial: event.target.value })} />
          </label>
          <label className="field">Existencia actual ({unit(kind)})
            <input type="number" min="0" step={kind === 'accesorio' ? 1 : 0.001} name="remaining" required={Boolean(initialProfile)} placeholder={initialProfile ? "Gramos que quedan en la bobina" : "Igual a la inicial si está vacío"} />
          </label>
        </div>
      )}
    </Editor>
  );
}

export function AdjustmentEditor({ lot, busy, onSave, onCount, onCancel }: {
  lot: Lot; busy: boolean; onCancel: () => void; onSave: (id: string, delta: number, note: string) => Promise<void>;
  onCount: (id: string, count: number, note: string) => Promise<void>;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [direction, setDirection] = useState('count');
  return (
    <Editor title={`Ajustar existencias de ${lot.name}`} busy={busy} onCancel={onCancel} onSubmit={async (value) => {
      const quantity = realAmount(value('quantity'), 'la cantidad', lot.kind === 'accesorio');
      if (direction === 'count') {
        await onCount(id, quantity, value('note'));
        return;
      }
      if (!quantity || !value('note')) throw new Error('Indica una cantidad mayor que cero y el motivo.');
      await onSave(id, value('direction') === 'out' ? -quantity : quantity, value('note'));
    }}>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="stock-adjust-direction">Movimiento</label>
          <select id="stock-adjust-direction" name="direction" value={direction} onChange={(event) => setDirection(event.target.value)}><option value="count">Fijar saldo actual</option><option value="in">Entrada</option><option value="out">Salida</option></select>
        </div>
        <label className="field">{direction === 'count' ? 'Saldo actual' : 'Cantidad'} ({unit(lot.kind)})
          <input name="quantity" type="number" min={direction === 'count' ? 0 : lot.kind === 'accesorio' ? 1 : 0.001} step={lot.kind === 'accesorio' ? 1 : 0.001} required autoFocus />
        </label>
      </div>
      <label className="field">Motivo<input name="note" required maxLength={300} placeholder="Ej. conteo físico o reposición" /></label>
    </Editor>
  );
}

export function ProductionEditor({ lots, projects, initial, busy, onSave, onCancel }: {
  lots: Lot[]; projects: Project[]; initial?: { project: Project; materials: MaterialUse[] }; busy: boolean; onCancel: () => void;
  onSave: (id: string, run: RunInput, materials: MaterialUse[]) => Promise<void>;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [rows, setRows] = useState(() => initial?.materials.map((item, key) => ({ key, lotId: item.lot_id })) ?? [{ key: 0, lotId: '' }]);
  const [nextKey, setNextKey] = useState(rows.length);
  const [name, setName] = useState(initial?.project.name ?? '');
  const [projectId, setProjectId] = useState(initial?.project.id ?? '');
  const [result, setResult] = useState<RunInput['result']>('exitosa');

  async function submit(value: ReturnType<typeof fields>) {
    const good = realAmount(value('good_qty'), 'la cantidad de piezas buenas', true);
    if (!name.trim()) throw new Error('Escribe el nombre del producto o la impresión.');
    if (result === 'exitosa' && good === 0) throw new Error('Una impresión exitosa debe registrar al menos una pieza buena.');
    const photo = value('photo');
    if (photo && (!/^https?:\/\//i.test(photo) || !URL.canParse(photo))) throw new Error('Usa un enlace válido de foto que empiece con http:// o https://.');
    const uses = rows.map(({ key, lotId }) => ({
      lot_id: lotId,
      quantity: realAmount(value(`quantity-${key}`), 'el consumo real'),
      waste: realAmount(value(`waste-${key}`) || '0', 'el desperdicio'),
    }));
    validateUsage(uses, lots);
    await onSave(id, {
      name: name.trim(), run_date: value('date'), result, good_qty: good,
      minutes: realAmount(value('minutes'), 'el tiempo de impresión'),
      metadata: { projectId, settings: value('settings'), problems: value('problems'), solutions: value('solutions'), photo },
    }, uses);
  }

  return (
    <Editor title="Registrar impresión" busy={busy} onCancel={onCancel} onSubmit={submit}>
      <div className="grid-2">
        <label className="field">Producto o impresión<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoFocus /></label>
        <div className="field">
          <label htmlFor="production-project">Cálculo vinculado (opcional)</label>
          <select id="production-project" disabled={Boolean(initial)} value={projectId} onChange={(event) => {
            setProjectId(event.target.value);
            const selected = projects.find((project) => project.id === event.target.value);
            if (!name && selected) setName(selected.name);
          }}>
            <option value="">Sin cálculo vinculado</option>
            {projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
          </select>
        </div>
        <label className="field">Fecha<input name="date" type="date" required defaultValue={today()} /></label>
        <div className="field">
          <label htmlFor="production-result">Resultado</label>
          <select id="production-result" value={result} onChange={(event) => setResult(event.target.value as RunInput['result'])}>
            {Object.entries(productionResults).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </div>
        <label className="field">Piezas buenas<input name="good_qty" type="number" min={result === 'exitosa' ? 1 : 0} step="1" defaultValue={initial?.project.input.pieces} required /></label>
        <label className="field">Tiempo real (min)<input name="minutes" type="number" min="0" step="0.001" defaultValue={initial ? initial.project.input.hours * 60 + initial.project.input.minutes : undefined} required /></label>
      </div>
      <fieldset className="field-group stack-sm">
        <legend>Consumo real por lote</legend>
        {initial && <p className="field-hint">Revisa la fecha, los lotes sugeridos y los gramos de Flash Studio antes de guardar. Puedes corregirlos aquí.</p>}
        <p className="field-hint">El consumo total ya incluye el desperdicio. Ambos se registran, y solo el consumo total se descuenta del inventario.</p>
        {rows.map(({ key, lotId }, index) => {
          const lot = lots.find((item) => item.id === lotId);
          const step = lot?.kind === 'accesorio' ? 1 : 0.001;
          const suffix = lot ? ` (${unit(lot.kind)})` : '';
          return (
            <div key={key} className="operations-material">
              <div className="field">
                <label htmlFor={`production-lot-${key}`}>Lote {index + 1}</label>
                <select id={`production-lot-${key}`} value={lotId} required onChange={(event) => {
                  setRows(rows.map((row) => row.key === key ? { ...row, lotId: event.target.value } : row));
                }}>
                  <option value="">Selecciona un lote</option>
                  {lots.filter((item) => item.stock_qty > 0 && (item.id === lotId || !rows.some((row) => row.lotId === item.id)))
                    .map((item) => <option value={item.id} key={item.id}>{item.name} · {formatNumber(item.stock_qty, 3)} {unit(item.kind)}</option>)}
                </select>
              </div>
              <label className="field">Consumo total{suffix}
                <input name={`quantity-${key}`} type="number" min={step} max={lot?.stock_qty} step={step} defaultValue={initial?.materials[key]?.quantity} required />
              </label>
              <label className="field">Desperdicio{suffix}
                <input name={`waste-${key}`} type="number" min="0" step={step} placeholder="0" />
              </label>
              {rows.length > 1 && <button aria-label={`Quitar lote ${index + 1}`} type="button" className="btn secondary small"
                onClick={() => setRows(rows.filter((row) => row.key !== key))}>Quitar</button>}
            </div>
          );
        })}
        <div><button type="button" className="btn secondary small" disabled={rows.length >= 12 || rows.length >= lots.filter((lot) => lot.stock_qty > 0).length}
          onClick={() => { setRows([...rows, { key: nextKey, lotId: '' }]); setNextKey(nextKey + 1); }}>Agregar otro lote</button></div>
      </fieldset>
      <details className="market-form-section">
        <summary>Configuración, problemas y foto</summary>
        <div className="stack-sm">
          <label className="field">Configuración de impresión<textarea name="settings" rows={2} maxLength={2000} /></label>
          <div className="grid-2">
            <label className="field">Problemas encontrados<textarea name="problems" rows={2} maxLength={2000} /></label>
            <label className="field">Soluciones aplicadas<textarea name="solutions" rows={2} maxLength={2000} /></label>
          </div>
          <label className="field">Enlace a una foto<input name="photo" type="url" maxLength={2000} /></label>
        </div>
      </details>
    </Editor>
  );
}
