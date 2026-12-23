import { useState } from 'react';

export function JsonImportInput({ label, value, onChange, disabled, rows = 6 }: {
  label: string;
  value: string;
  onChange: (value: string, fileName?: string) => void;
  disabled?: boolean;
  rows?: number;
}) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');

  async function open(file: File) {
    setReading(true);
    setError('');
    onChange('');
    try {
      onChange(await file.text(), file.name);
    } catch {
      onChange(value);
      setError('No se pudo leer el archivo JSON.');
    } finally {
      setReading(false);
    }
  }

  return (
    <>
      <label className="field">Abrir archivo JSON
        <input type="file" accept=".json,application/json" disabled={disabled || reading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void open(file);
          }} />
      </label>
      <label className="field">{label}
        <textarea value={value} rows={rows} required spellCheck={false} disabled={disabled}
          readOnly={reading} onChange={(event) => { setError(''); onChange(event.target.value); }} />
      </label>
      {reading && <p className="field-hint" role="status">Leyendo archivo…</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  );
}
