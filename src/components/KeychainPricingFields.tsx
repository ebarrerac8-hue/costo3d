import { useEffect, useState } from 'react';
import type { OperationsRepository } from '../features/operations/OperationsRepository';
import type { Lot } from '../features/operations/types';
import type { KeychainPricingForm } from '../models/types';
import { formatMoney } from '../utils/format';
import { isKeychainDifficulty, keychainSize, KEYCHAIN_DIFFICULTY, KEYCHAIN_FIELDS, KEYCHAIN_SIZES, KEYCHAIN_STANDARD_RELIEF_MM } from '../utils/keychainPricing';
import { parseNumber } from '../utils/parse';
import { NumberField, SelectField } from './Fields';

const supplies = [
  ['ringUnitCost', 'argolla'],
  ['bagUnitCost', 'bolsa'],
  ['stickerUnitCost', 'hoja de stickers'],
] as const;

export function KeychainPricingFields({ form, errors, onChange, operations }: {
  form: KeychainPricingForm;
  errors: Record<string, string>;
  onChange: (patch: Partial<KeychainPricingForm>) => void;
  operations?: OperationsRepository;
}) {
  const [lots, setLots] = useState<Lot[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [stickersPerSheet, setStickersPerSheet] = useState('');
  const [usableSheets, setUsableSheets] = useState('');
  const stickerCount = parseNumber(stickersPerSheet) ?? 0;
  const sheetCount = parseNumber(usableSheets);

  useEffect(() => {
    if (!operations) return;
    let active = true;
    operations.load().then(({ lots }) => {
      if (active) setLots(lots.filter((lot) => lot.kind === 'accesorio' && lot.initial_qty > 0 && lot.metadata.price != null));
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [operations]);

  const length = parseNumber(form.lengthCm);
  const width = parseNumber(form.widthCm);
  const size = length && width && length >= width ? keychainSize(length, width) : undefined;

  return (
    <fieldset className="field-group stack-sm">
      <legend>Medidas y costo del llavero</legend>
      <p className="field-hint">Medí el cuerpo con la orejita impresa y sin la argolla. El largo es el lado mayor. Se usa el primer tamaño que cubre ambas medidas.</p>
      <dl className="mini-stats">
        {KEYCHAIN_SIZES.map(({ label, length, width, exclusive }) => <div key={label}>
          <dt>{label}</dt><dd>{exclusive ? `Menos de ${length} cm de largo y de ${width} cm de ancho` : `Hasta ${length} × ${width} cm`}</dd>
        </div>)}
      </dl>
      <div className="grid-3">
        <NumberField id="keychain-lengthCm" label="Largo" suffix="cm" value={form.lengthCm}
          onChange={(lengthCm) => onChange({ lengthCm })} error={errors['keychain.lengthCm']} />
        <NumberField id="keychain-widthCm" label="Ancho de la pieza" suffix="cm" value={form.widthCm}
          onChange={(widthCm) => onChange({ widthCm })} error={errors['keychain.widthCm']} />
        <SelectField id="keychain-difficulty" label="Dificultad de diseño" value={form.difficulty}
          onChange={(difficulty) => { if (isKeychainDifficulty(difficulty)) onChange({ difficulty }); }}
          options={Object.entries(KEYCHAIN_DIFFICULTY).map(([value, item]) => ({
            value, label: `${item.label} · mínimo ${item.minutes} min por pedido`,
          }))} error={errors['keychain.difficulty']} />
      </div>
      {size && <p className="field-hint">Tamaño del catálogo: <strong>{size.label}</strong>.</p>}
      <p className="field-hint">Relieve estándar hasta {KEYCHAIN_STANDARD_RELIEF_MM} mm sobre la base. Si lo supera, cotizá el relieve aparte según los gramos y el tiempo de Flash Studio.</p>
      <p className="field-hint">Sencilla: diseño listo o cambio de nombre. Media: adaptación de formas o armado. Alta: diseño nuevo, retrato o relieve detallado. Si trabajaste más, ingresá el tiempo real en Diseño.</p>
      <div className="grid-2">
        <NumberField id="keychain-colorChanges" label="Cambios de color del pedido" value={form.colorChanges}
          onChange={(colorChanges) => onChange({ colorChanges,
            ...(!Number(colorChanges) ? { purgeGramsPerChange: '0' } : form.colorChanges === '0' ? { purgeGramsPerChange: '' } : {}),
          })}
          hint="Usá el conteo de Flash Studio. Si hay varias tandas, sumá los cambios." error={errors['keychain.colorChanges']} />
        <NumberField id="keychain-purgeGramsPerChange" label="Purga adicional por cambio" suffix="g"
          value={form.purgeGramsPerChange} onChange={(purgeGramsPerChange) => onChange({ purgeGramsPerChange })}
          hint="Usá 0 si los gramos ingresados ya incluyen esa purga. Contá aquí solo la que sale fuera de la cama y falta en el cálculo."
          error={errors['keychain.purgeGramsPerChange']} />
      </div>
      <div className="grid-3">
        {supplies.map(([key, label]) => (
          <div className="stack-sm" key={key}>
            <NumberField id={`keychain-${key}`} label={KEYCHAIN_FIELDS[key]} prefix="Q"
              value={form[key]} onChange={(value) => onChange({ [key]: value })} error={errors[`keychain.${key}`]} />
            {lots.length > 0 && <>
              {key === 'stickerUnitCost' && <>
                <NumberField id="keychain-stickers-per-sheet" label="Stickers útiles por hoja"
                  value={stickersPerSheet} onChange={setStickersPerSheet} />
                <NumberField id="keychain-usable-sheets" label="Hojas aprovechables del lote"
                  value={usableSheets} onChange={setUsableSheets} hint="Vacío usa todas las hojas compradas." />
              </>}
              {(key !== 'stickerUnitCost' || (Number.isSafeInteger(stickerCount) && stickerCount > 0)) && (
                <SelectField id={`keychain-lot-${key}`} label={`Usar lote de ${label}`} value="" placeholder="Elegir de Inventario"
                  options={lots.filter((lot) => key !== 'stickerUnitCost' || sheetCount === null || (Number.isSafeInteger(sheetCount) && sheetCount > 0 && sheetCount <= lot.initial_qty)).map((lot) => ({ value: lot.id, label: `${lot.name} · ${formatMoney(lot.metadata.price!)} / ${lot.initial_qty}` }))}
                  onChange={(id) => {
                    const lot = lots.find((item) => item.id === id);
                    if (!lot || lot.metadata.price == null) return;
                    const quantity = key === 'stickerUnitCost' ? (sheetCount ?? lot.initial_qty) * stickerCount : lot.initial_qty;
                    onChange({ [key]: String(lot.metadata.price / quantity) });
                  }} />
              )}
            </>}
          </div>
        ))}
      </div>
      <p className="field-hint">{loadError ? 'No se pudieron cargar los lotes. Podés escribir los costos por unidad. ' : ''}Usá 0 para un insumo que no lleva el pedido. Los costos se multiplican por la cantidad de llaveros.</p>
    </fieldset>
  );
}
