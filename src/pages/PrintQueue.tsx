import { useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useApp } from '../context/AppContext';
import type { ProjectWithoutCost } from '../models/types';
import { href } from '../router';
import { formatDate, formatHours } from '../utils/format';
import { newId } from '../utils/id';

export function PrintQueuePage() {
  const { data, saveProject, setProjectStatus } = useApp();
  const [editor, setEditor] = useState<ProjectWithoutCost | 'new' | null>(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const pending = data.projects.filter((project) => project.status === 'pendiente')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name, 'es'));
  const editing = editor && editor !== 'new' ? editor : undefined;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const pieces = Number(form.get('pieces'));
    if (!name || name.length > 80 || !Number.isSafeInteger(pieces) || pieces < 1) {
      setFormError('Escribí un nombre y una cantidad válida de piezas.');
      return;
    }
    setFormError('');
    const now = new Date().toISOString();
    locked.current = true;
    setBusy(true);
    try {
      const saved = await saveProject({
        ...editing, id: editing?.id ?? newId(), kind: 'sale', name, pieces, status: 'pendiente',
        notes: String(form.get('notes') ?? '').trim() || undefined,
        createdAt: editing?.createdAt ?? now, updatedAt: now,
      }, editing ? 'Pedido actualizado' : 'Pedido agregado a pendientes');
      if (saved) setEditor(null);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function markPrinted(id: string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await setProjectStatus(id, 'producido');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Pendientes de imprimir"
        subtitle="Anotá los pedidos que te hicieron. Podés agregar el tiempo y el material cuando los laminés."
        actions={<button className="btn primary" type="button" disabled={busy || Boolean(editor)} onClick={() => { setFormError(''); setEditor('new'); }}>
          <Icon name="plus" />Anotar pedido
        </button>} />
      <div className="stack">
        {editor && <form className="card stack-sm" key={editing?.id ?? 'new'} onSubmit={(event) => void save(event)}>
          <h2>{editing ? 'Editar pedido' : 'Anotar pedido'}</h2>
          <fieldset className="field-group stack-sm" disabled={busy}>
            <div className="grid-2">
              <label className="field">Pedido o cliente
                <input name="name" defaultValue={editing?.name} maxLength={80} required autoFocus />
              </label>
              <label className="field">Cantidad de piezas
                <input name="pieces" type="number" min={1} step={1} defaultValue={editing?.pieces ?? 1} required />
              </label>
            </div>
            <label className="field">Notas
              <textarea name="notes" defaultValue={editing?.notes} rows={3} placeholder="Ej. imprimir después de los lapiceros" />
            </label>
          </fieldset>
          {formError && <p className="field-error" role="alert">{formError}</p>}
          <div className="actions tight">
            <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar pedido'}</button>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => setEditor(null)}>Cancelar</button>
          </div>
        </form>}
        <section className="card stack-sm" aria-labelledby="print-queue">
          <h2 id="print-queue">{pending.length} {pending.length === 1 ? 'pedido pendiente' : 'pedidos pendientes'}</h2>
          {pending.length === 0 ? <p>Cuando anotes un pedido o marques un proyecto como pendiente, aparecerá aquí.</p> :
            <ul className="plain-list">
              {pending.map((project) => {
                const pieces = project.kind === 'sale' ? project.pieces : project.input.pieces;
                return (
                  <li key={project.id}>
                    <div>
                      <a href={href(`/proyecto/${project.id}`)}><strong>{project.name}</strong></a>
                      <small className="muted block">{pieces} {pieces === 1 ? 'pieza' : 'piezas'} · {formatDate(project.createdAt)}
                        {' · '}{project.kind === 'sale' ? 'Cálculo pendiente' : formatHours(project.result.printHours)}</small>
                      {project.notes && <p className="pre">{project.notes}</p>}
                      <div className="actions tight">
                        {project.kind === 'sale' && <button className="btn secondary small" type="button" disabled={busy || Boolean(editor)}
                          onClick={() => { setFormError(''); setEditor(project); }}>Editar pedido</button>}
                        <a className="btn secondary small" href={href(`/editar/${project.id}`)}>
                          {project.kind === 'sale' ? 'Agregar cálculo' : 'Editar cálculo'}
                        </a>
                        <button className="btn secondary small" type="button" disabled={busy || Boolean(editor)}
                          onClick={() => void markPrinted(project.id)}>Marcar como impreso</button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>}
        </section>
      </div>
    </>
  );
}
