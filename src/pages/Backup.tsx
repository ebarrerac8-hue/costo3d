import { useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { JsonImportInput } from '../components/JsonImportInput';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useApp } from '../context/AppContext';
import { supabase } from '../lib/supabaseClient';
import { backupFileName, parseBackup, type BackupParseResult } from '../storage/backup';
import { downloadTextFile } from '../utils/download';
import { formatDateTime } from '../utils/format';

type Pending = Extract<BackupParseResult, { ok: true }> & { fileName: string };

export function BackupPage() {
  const { data, exportBackup, replaceAll, notify, loadExample } = useApp();
  const [source, setSource] = useState('');
  const [fileName, setFileName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);

  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoreLock = useRef(false);

  const exportNow = async () => {
    if (exporting || restoring) return;
    setExporting(true);
    try {
      const backup = await exportBackup();
      downloadTextFile(backupFileName(), JSON.stringify(backup, null, 2));
      notify('ok', 'Respaldo descargado');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'No se pudo descargar el respaldo.');
    } finally {
      setExporting(false);
    }
  };

  const restore = async () => {
    if (!pending || restoreLock.current) return;
    restoreLock.current = true;
    setRestoring(true);
    try {
      const ok = await replaceAll(pending.data, pending.operations);
      if (ok) { setPending(null); setSource(''); setFileName(''); }
    } finally {
      restoreLock.current = false;
      setRestoring(false);
    }
  };

  const review = () => {
    setErrors([]);
    setPending(null);
    const result = parseBackup(source);
    if (!result.ok) { setErrors(result.errors); return; }
    if (result.operations && !supabase) {
      setErrors(['Abre Costo3D con Supabase para restaurar este respaldo con inventario.']);
      return;
    }
    setPending({ ...result, fileName: fileName || 'JSON pegado' });
  };

  return (
    <>
      <PageHeader
        title="Respaldo"
        subtitle={supabase ? 'Descarga una copia de tus datos de Supabase.' : 'Tus datos viven en este navegador. Descarga una copia para no perderlos.'}
      />
      <div className="stack">
        <section className="card stack-sm">
          <h2>Exportar</h2>
          <p>{supabase
            ? 'Descarga un JSON con tus proyectos y cobros, perfiles de filamento, configuración, lotes de inventario, impresiones y movimientos.'
            : 'Descarga un archivo JSON con tu configuración, filamentos y proyectos.'}</p>
          {supabase && <p>Las entradas del Diario se exportan desde <a href="#/diario">Diario</a>.</p>}
          <dl className="mini-stats">
            <div><dt>Proyectos</dt><dd>{data.projects.length}</dd></div>
            <div><dt>Filamentos</dt><dd>{data.filaments.length}</dd></div>
          </dl>
          <div className="actions"><button type="button" className="btn primary" disabled={exporting || restoring} onClick={() => void exportNow()}><Icon name="download" />{exporting ? 'Preparando respaldo…' : 'Exportar respaldo JSON'}</button></div>
        </section>

        <section className="card stack-sm">
          <h2>Importar</h2>
          <p>{supabase
            ? 'Revisa la vista previa para ver qué datos de Supabase se reemplazarán al confirmar.'
            : 'Elige un respaldo de Costo3D. Antes de reemplazar tus datos actuales, se te pedirá confirmación.'}</p>
          <form className="stack-sm" onSubmit={(event) => { event.preventDefault(); review(); }}>
            <JsonImportInput label="Pega el JSON del respaldo" value={source} rows={4}
              disabled={exporting || restoring} onChange={(value, name) => {
                setSource(value); setFileName(name ?? ''); setErrors([]); setPending(null);
              }} />
            <div className="actions"><button type="submit" className="btn secondary" disabled={exporting || restoring || !source.trim()}>
              Revisar respaldo JSON
            </button></div>
          </form>
          {errors.length > 0 && (
            <div className="callout error" role="alert">
              <Icon name="alert" />
              <div><p><strong>No se importó el archivo.</strong></p>{errors.map((e) => <p key={e}>{e}</p>)}</div>
            </div>
          )}
        </section>

        <section className="card stack-sm">
          <h2>Datos de ejemplo</h2>
          <p>Agrega 3 filamentos y 3 proyectos de muestra marcados como ejemplo. No reemplaza tus datos; puedes eliminarlos después.</p>
          <div className="actions"><button type="button" className="btn secondary" onClick={() => void loadExample()}>Cargar ejemplo</button></div>
        </section>
      </div>

      {pending && (
        <ConfirmDialog
          title="¿Reemplazar tus datos actuales?" confirmLabel="Reemplazar con el respaldo" danger busy={restoring}
          onCancel={() => setPending(null)}
          onConfirm={() => void restore()}
        >
          <p>El archivo <strong>{pending.fileName}</strong>{pending.exportedAt ? ` (creado el ${formatDateTime(pending.exportedAt)})` : ''} contiene {pending.data.projects.length} proyectos y {pending.data.filaments.length} filamentos.</p>
          <p>Se reemplazarán tus {data.projects.length} proyectos, {data.filaments.length} perfiles de filamento, configuración y preferencias.</p>
          {pending.operations ? <>
            <p>También se reemplazarán los lotes, impresiones y movimientos actuales por los del archivo.</p>
            <dl className="mini-stats" aria-label="Inventario y producción en el archivo">
              <div><dt>Lotes</dt><dd>{pending.operations.lots.length}</dd></div>
              <div><dt>Impresiones</dt><dd>{pending.operations.runs.length}</dd></div>
              <div><dt>Movimientos</dt><dd>{pending.operations.movements.length}</dd></div>
            </dl>
          </>
            : supabase && <p>El archivo no incluye inventario ni producción. Se conservarán los lotes, impresiones y movimientos actuales.</p>}
          <p><button type="button" className="link-btn" disabled={exporting || restoring} onClick={() => void exportNow()}>
            {exporting ? 'Preparando respaldo…' : 'Descargar primero un respaldo de mis datos actuales'}
          </button></p>
        </ConfirmDialog>
      )}
    </>
  );
}
