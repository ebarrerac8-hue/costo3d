import type { KeychainPricing, KeychainPricingForm, ProjectInput } from '../models/types';
import { formatNumber } from './format';

export const KEYCHAIN_MAX_SIZE = { label: 'Grande', length: 10, width: 7, exclusive: false } as const;
export const KEYCHAIN_STANDARD_RELIEF_MM = 2;

export const KEYCHAIN_SIZES = [
  { label: 'Pequeño', length: 7, width: 5, exclusive: true },
  { label: 'Mediano', length: 8, width: 6, exclusive: false },
  KEYCHAIN_MAX_SIZE,
] as const;

export const KEYCHAIN_DIFFICULTY = {
  sencilla: { label: 'Sencilla', minutes: 5 },
  media: { label: 'Media', minutes: 12 },
  alta: { label: 'Alta', minutes: 25 },
} as const;

export const KEYCHAIN_FIELDS = {
  lengthCm: 'Largo',
  widthCm: 'Ancho',
  colorChanges: 'Cambios de color',
  purgeGramsPerChange: 'Purga adicional por cambio',
  ringUnitCost: 'Argolla por pieza',
  bagUnitCost: 'Bolsa por pieza',
  stickerUnitCost: 'Sticker por pieza',
} as const;

type NumericField = keyof typeof KEYCHAIN_FIELDS;

export function emptyKeychainForm(): KeychainPricingForm {
  return {
    lengthCm: '', widthCm: '', difficulty: 'sencilla', colorChanges: '0', purgeGramsPerChange: '0',
    ringUnitCost: '', bagUnitCost: '', stickerUnitCost: '',
  };
}

export function keychainSize(lengthCm: number, widthCm: number) {
  return KEYCHAIN_SIZES.find(({ length, width, exclusive }) =>
    exclusive ? lengthCm < length && widthCm < width : lengthCm <= length && widthCm <= width,
  );
}

export function describeKeychainSize({ lengthCm, widthCm }: KeychainPricing) {
  const size = keychainSize(lengthCm, widthCm);
  return `${size?.label ?? 'Llavero'} · ${formatNumber(lengthCm, 2)} × ${formatNumber(widthCm, 2)} cm`;
}

export function isKeychainDifficulty(value: unknown): value is KeychainPricing['difficulty'] {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(KEYCHAIN_DIFFICULTY, value);
}

export function validateKeychainPricing(value: unknown): value is KeychainPricing {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return Object.keys(KEYCHAIN_FIELDS).every((key) => {
    const number = row[key];
    return typeof number === 'number' && Number.isFinite(number) && number >= 0;
  }) && isKeychainDifficulty(row.difficulty)
    && Number.isSafeInteger(row.colorChanges) && (row.colorChanges !== 0 || row.purgeGramsPerChange === 0)
    && (row.lengthCm as number) > 0 && (row.widthCm as number) > 0
    && (row.lengthCm as number) >= (row.widthCm as number)
    && Boolean(keychainSize(row.lengthCm as number, row.widthCm as number));
}

export function keychainFormFromPricing(pricing: KeychainPricing): KeychainPricingForm {
  const fields = Object.keys(KEYCHAIN_FIELDS) as NumericField[];
  const amounts = Object.fromEntries(fields.map((key) => [key, String(pricing[key])])) as Pick<KeychainPricingForm, NumericField>;
  return { ...amounts, difficulty: pricing.difficulty };
}

/** Imputa accesorios por unidad y un tiempo mínimo de diseño por pedido. */
export function keychainCosts(input: ProjectInput) {
  const { keychain, advanced, pieces, usages } = input;
  if (!keychain) return { packaging: 0, extras: 0, rings: 0, purgeCost: 0, purgeGrams: 0, designMinutes: advanced.designMinutes };

  const grams = usages.reduce((sum, usage) => sum + usage.grams, 0);
  const materialCost = usages.reduce((sum, usage) => sum + usage.grams * usage.costPerGram, 0);
  const purgeGrams = keychain.colorChanges * keychain.purgeGramsPerChange;
  const rings = pieces * keychain.ringUnitCost;
  const purgeCost = grams > 0 ? purgeGrams * (materialCost / grams) : 0;
  return {
    packaging: pieces * (keychain.bagUnitCost + keychain.stickerUnitCost),
    extras: rings + purgeCost, rings, purgeCost, purgeGrams,
    designMinutes: Math.max(advanced.designMinutes, KEYCHAIN_DIFFICULTY[keychain.difficulty].minutes),
  };
}
