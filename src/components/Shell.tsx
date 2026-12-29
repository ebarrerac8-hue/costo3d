import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../context/AppContext';
import type { ThemePreference } from '../models/types';
import { href, type Route } from '../router';
import { Icon, type IconName } from './Icon';

type Section = 'panel' | 'nuevo' | 'proyectos' | 'pendientes' | 'filamentos' | 'configuracion' | 'respaldo' | 'diario' | 'planificacion' | 'investigacion' | 'inventario' | 'produccion';

type NavItem = { section: Section; path: string; label: string; icon: IconName };

const NAV_GROUPS: { id: string; label: string; items: NavItem[] }[] = [
  {
    id: 'menu-trabajo',
    label: 'Trabajo',
    items: [
      { section: 'panel', path: '/panel', label: 'Panel principal', icon: 'panel' },
      { section: 'nuevo', path: '/nuevo', label: 'Calculadora', icon: 'plus' },
      { section: 'proyectos', path: '/proyectos', label: 'Mis proyectos', icon: 'folder' },
      { section: 'pendientes', path: '/pendientes', label: 'Pendientes de imprimir', icon: 'clock' },
      { section: 'filamentos', path: '/filamentos', label: 'Filamentos', icon: 'spool' },
      { section: 'diario', path: '/diario', label: 'Diario', icon: 'file' },
      { section: 'planificacion', path: '/planificacion', label: 'Planificación', icon: 'clock' },
      { section: 'investigacion', path: '/investigacion', label: 'Investigación', icon: 'search' },
    ],
  },
  {
    id: 'menu-operaciones',
    label: 'Operación',
    items: [
      { section: 'inventario', path: '/inventario', label: 'Inventario', icon: 'spool' },
      { section: 'produccion', path: '/produccion', label: 'Producción', icon: 'cube' },
    ],
  },
  {
    id: 'menu-ajustes',
    label: 'Ajustes',
    items: [
      { section: 'configuracion', path: '/configuracion', label: 'Configuración', icon: 'settings' },
      { section: 'respaldo', path: '/respaldo', label: 'Respaldo', icon: 'backup' },
    ],
  },
];

function sectionOf(route: Route): Section | null {
  switch (route.name) {
    case 'panel': return 'panel';
    case 'nuevo': return route.editId ? 'proyectos' : 'nuevo';
    case 'proyectos':
    case 'proyecto': return 'proyectos';
    case 'pendientes': return 'pendientes';
    case 'filamentos': return 'filamentos';
    case 'configuracion': return 'configuracion';
    case 'respaldo': return 'respaldo';
    case 'diario': return 'diario';
    case 'planificacion': return 'planificacion';
    case 'investigacion': return 'investigacion';
    case 'inventario': return 'inventario';
    case 'produccion': return 'produccion';
    default: return null;
  }
}

const THEMES: { value: ThemePreference; label: string; icon: IconName }[] = [
  { value: 'system', label: 'Automático', icon: 'monitor' },
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Oscuro', icon: 'moon' },
];

export function Shell({ route, showDiary, showMarket, showOperations, children }: { route: Route; showDiary: boolean; showMarket: boolean; showOperations: boolean; children: ReactNode }) {
  const { data, setTheme } = useApp();
  const [open, setOpen] = useState(false);
  const active = sectionOf(route);
  const routeKey = JSON.stringify(route);

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [routeKey]);

  return (
    <div className="app">
      <a className="skip-link" href="#contenido" onClick={(e) => { e.preventDefault(); document.getElementById('contenido')?.focus(); }}>
        Saltar al contenido
      </a>
      <header className="topbar">
        <a className="brand" href={href('/nuevo')}><span className="brand-mark"><Icon name="cube" size={20} /></span>Costo3D</a>
        <button
          type="button" className="icon-btn on-dark" aria-expanded={open} aria-controls="menu-principal"
          aria-label={open ? 'Cerrar menú' : 'Abrir menú'} onClick={() => setOpen((v) => !v)}
        >
          <Icon name={open ? 'x' : 'menu'} size={22} />
        </button>
      </header>

      <aside className={`sidebar${open ? ' open' : ''}`}>
        <a className="brand desktop-only" href={href('/nuevo')}><span className="brand-mark"><Icon name="cube" size={20} /></span>Costo3D</a>
        <nav id="menu-principal" aria-label="Principal">
          {NAV_GROUPS.filter(({ id }) => showOperations || id !== 'menu-operaciones').map(({ id, label, items }) => (
            <section className="nav-group" key={id} aria-labelledby={id}>
              <h2 id={id}>{label}</h2>
              <ul>
                {items.filter(({ section }) => (showDiary || (section !== 'diario' && section !== 'planificacion')) && (showMarket || section !== 'investigacion')).map(({ section, path, label, icon }) => (
                  <li key={section}>
                    <a
                      href={href(path)}
                      className={section === active ? 'active' : undefined}
                      aria-current={section === active ? 'page' : undefined}
                      onClick={() => setOpen(false)}
                    >
                      <Icon name={icon} />{label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p className="printer-name">{data.settings.printerName}</p>
          <div className="theme-switch" role="group" aria-label="Tema de color">
            {THEMES.map((t) => (
              <button
                key={t.value} type="button" aria-pressed={data.preferences.theme === t.value}
                title={t.label} aria-label={t.label} onClick={() => void setTheme(t.value)}
              >
                <Icon name={t.icon} size={16} />
              </button>
            ))}
          </div>
        </div>
      </aside>

      <main id="contenido" tabIndex={-1}>{children}</main>
    </div>
  );
}
