import { useEffect, useState } from 'react';
import { PROJECT_STATUSES, type ProjectStatus } from './models/types';

/** Router mínimo basado en hash (#/ruta). Funciona en GitHub Pages sin configuración. */
export type Route =
  | { name: 'panel' }
  | { name: 'nuevo'; editId?: string }
  | { name: 'proyectos'; status?: ProjectStatus }
  | { name: 'proyecto'; id: string }
  | { name: 'filamentos' }
  | { name: 'configuracion' }
  | { name: 'respaldo' }
  | { name: 'diario' }
  | { name: 'planificacion' }
  | { name: 'investigacion' }
  | { name: 'inventario'; filamentId?: string; pendingPayments?: boolean }
  | { name: 'produccion' }
  | { name: 'pendientes' }
  | { name: 'imprimir'; id: string; kind: 'cotizacion' | 'interno' }
  | { name: 'noEncontrada' };

export function parseRoute(hash: string): Route {
  const [path, query] = hash.replace(/^#/, '').split('?');
  const [first, second, third] = path.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  switch (first) {
    case undefined:
    case 'nuevo': return { name: 'nuevo' };
    case 'editar': return second ? { name: 'nuevo', editId: second } : { name: 'noEncontrada' };
    case 'panel': return { name: 'panel' };
    case 'proyectos':
      return PROJECT_STATUSES.includes(second as ProjectStatus)
        ? { name: 'proyectos', status: second as ProjectStatus }
        : { name: 'proyectos' };
    case 'proyecto': return second ? { name: 'proyecto', id: second } : { name: 'noEncontrada' };
    case 'filamentos': return { name: 'filamentos' };
    case 'configuracion': return { name: 'configuracion' };
    case 'respaldo': return { name: 'respaldo' };
    case 'diario': return { name: 'diario' };
    case 'planificacion': return { name: 'planificacion' };
    case 'investigacion': return { name: 'investigacion' };
    case 'inventario': return new URLSearchParams(query).get('pagos') === 'pendientes'
      ? { name: 'inventario', filamentId: second, pendingPayments: true } : { name: 'inventario', filamentId: second };
    case 'produccion': return { name: 'produccion' };
    case 'pendientes': return { name: 'pendientes' };
    case 'imprimir':
      return second && (third === 'cotizacion' || third === 'interno')
        ? { name: 'imprimir', id: second, kind: third }
        : { name: 'noEncontrada' };
    default: return { name: 'noEncontrada' };
  }
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return parseRoute(hash);
}

export const href = (path: string): string => `#${path}`;
export function navigate(path: string): void {
  window.location.hash = path;
}
