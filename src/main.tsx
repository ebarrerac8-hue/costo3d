import { Component, StrictMode, useMemo, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthGate } from './components/AuthGate';
import { DiaryRepository } from './features/diary/DiaryRepository';
import { OperationsRepository } from './features/operations/OperationsRepository';
import { MarketRepository } from './features/market/MarketRepository';
import { AppProvider } from './context/AppContext';
import { createRepository } from './storage';
import { SupabaseRepository } from './storage/SupabaseRepository';
import { supabase } from './lib/supabaseClient';
import './styles.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="boot" role="alert">
          <h1>Algo salió mal</h1>
          <p>{this.state.error.message}</p>
          <p>Tus datos guardados no se modificaron. Recarga la página para continuar.</p>
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>Recargar</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function CloudApplication({ client, userId }: { client: SupabaseClient; userId: string }) {
  const repository = useMemo(() => new SupabaseRepository(client, userId), [client, userId]);
  const diary = useMemo(() => new DiaryRepository(client, userId), [client, userId]);
  const market = useMemo(() => new MarketRepository(client, userId), [client, userId]);
  const operations = useMemo(() => new OperationsRepository(client, userId), [client, userId]);
  return <AppProvider repo={repository}><App diary={diary} market={market} operations={operations} /></AppProvider>;
}

const repository = createRepository();
const cloudClient = supabase;
const application = (
  <AppProvider repo={repository}>
    <App />
  </AppProvider>
);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary>
      {cloudClient ? (
        <AuthGate client={cloudClient}>
          {({ user }) => <CloudApplication key={user.id} client={cloudClient} userId={user.id} />}
        </AuthGate>
      ) : application}
    </ErrorBoundary>
  </StrictMode>,
);
