import { lazy, Suspense } from 'react';
import { Shell } from './components/Shell';
import { Toasts } from './components/Toasts';
import { useApp } from './context/AppContext';
import { DiaryPage } from './features/diary/DiaryPage';
import type { DiaryRepository } from './features/diary/DiaryRepository';
import type { OperationsRepository } from './features/operations/OperationsRepository';
import type { MarketRepository } from './features/market/MarketRepository';
import { BackupPage } from './pages/Backup';
import { CalculatorPage } from './pages/Calculator';
import { DashboardPage } from './pages/Dashboard';
import { Onboarding } from './pages/Onboarding';
import { PrintView } from './pages/PrintView';
import { ProjectDetailPage } from './pages/ProjectDetail';
import { PrintQueuePage } from './pages/PrintQueue';
import { ProjectsPage } from './pages/Projects';
import { SettingsPage } from './pages/Settings';
import { href, useRoute } from './router';

const MarketPage = lazy(() => import('./features/market/MarketPage'));
const FilamentsPage = lazy(() => import('./pages/Filaments').then((module) => ({ default: module.FilamentsPage })));
const OperationsPage = lazy(() => import('./features/operations/OperationsPage'));

export default function App({ diary, market, operations }: { diary?: DiaryRepository; market?: MarketRepository; operations?: OperationsRepository }) {
  const { data } = useApp();
  const route = useRoute();

  let content;
  if (!data.settings.setupCompleted) {
    content = <Onboarding />;
  } else if (route.name === 'imprimir') {
    content = <PrintView key={`${route.id}-${route.kind}`} id={route.id} kind={route.kind} />;
  } else {
    let page;
    switch (route.name) {
      case 'panel': page = <DashboardPage operations={operations} diary={diary} />; break;
      case 'pendientes': page = <PrintQueuePage />; break;
      case 'nuevo': page = <CalculatorPage key={route.editId ?? 'nuevo'} editId={route.editId} operations={operations} />; break;
      case 'proyectos': page = <ProjectsPage key={route.status ?? 'todos'} initialStatus={route.status} showInventory={Boolean(operations)} />; break;
      case 'proyecto': page = <ProjectDetailPage key={route.id} id={route.id} operations={operations} />; break;
      case 'filamentos':
        page = <Suspense fallback={<p role="status">Cargando filamentos…</p>}><FilamentsPage operations={operations} /></Suspense>;
        break;
      case 'configuracion': page = <SettingsPage />; break;
      case 'respaldo': page = <BackupPage />; break;
      case 'diario':
        page = diary ? <DiaryPage key="diario" repo={diary} /> : <p>Abre Costo3D con Supabase para acceder al Diario.</p>;
        break;
      case 'planificacion':
        page = diary ? <DiaryPage key="planificacion" repo={diary} planning /> : <p>Abre Costo3D con Supabase para acceder a Planificación.</p>;
        break;
      case 'investigacion':
        page = market ? (
          <Suspense fallback={<p role="status">Cargando investigación…</p>}>
            <MarketPage repo={market} />
          </Suspense>
        ) : <p>Abre Costo3D con Supabase para acceder a Investigación.</p>;
        break;
      case 'inventario':
      case 'produccion':
        page = operations ? (
          <Suspense fallback={<p role="status">Cargando registros…</p>}>
            <OperationsPage key={route.name === 'inventario' ? `inventario:${route.filamentId ?? ''}:${Boolean(route.pendingPayments)}` : route.name} repo={operations} section={route.name}
              filamentId={route.name === 'inventario' ? route.filamentId : undefined}
              pendingPayments={route.name === 'inventario' && route.pendingPayments} />
          </Suspense>
        ) : <p>Abre Costo3D con Supabase para acceder a Inventario y Producción.</p>;
        break;
      default:
        page = (
          <div className="empty card">
            <h2>Página no encontrada</h2>
            <p>La dirección no existe.</p>
            <a className="btn primary" href={href('/nuevo')}>Ir a Nuevo cálculo</a>
          </div>
        );
    }
    content = <Shell route={route} showDiary={Boolean(diary)} showMarket={Boolean(market)} showOperations={Boolean(operations)}>{page}</Shell>;
  }

  return (
    <>
      {content}
      <Toasts />
    </>
  );
}
