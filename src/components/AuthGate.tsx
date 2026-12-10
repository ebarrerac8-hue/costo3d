import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';

export function AuthGate({ client, children }: { client: SupabaseClient; children: (session: Session) => ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, activeSession) => {
      setSession(activeSession);
    });
    return () => subscription.unsubscribe();
  }, [client]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setMessage('');
    setBusy(true);

    try {
      const { error } = await client.auth.signInWithPassword({
        email: String(fields.get('email') ?? '').trim(),
        password: String(fields.get('password') ?? ''),
      });
      if (error) {
        setMessage(error.code === 'invalid_credentials'
          ? 'Revisa tu correo y contraseña.'
          : 'No se pudo iniciar sesión. Inténtalo de nuevo.');
      }
    } catch {
      setMessage('No se pudo conectar con Supabase. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (session === undefined) return <div className="boot" role="status">Comprobando sesión…</div>;
  if (session) return <>{children(session)}</>;

  return (
    <main className="onboarding">
      <form className="card onboarding-card" onSubmit={signIn}>
        <h1>Iniciar sesión en Costo3D</h1>

        <label className="field">
          Correo electrónico
          <input name="email" type="email" autoComplete="username" required />
        </label>

        <label className="field">
          Contraseña
          <input name="password" type="password" autoComplete="current-password" required />
        </label>

        {message && <p className="field-error" role="alert">{message}</p>}

        <div className="actions">
          <button className="btn primary" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </div>
      </form>
    </main>
  );
}
