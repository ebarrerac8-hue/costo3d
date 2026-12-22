import { laborCost, updateExtraCosts } from '../calculations/calculator';
import type { AdvancedInput, Project } from '../models/types';
import { keychainCosts } from './keychainPricing';
import { parseNumber } from './parse';

export const TIME_COST_FIELDS = [
  { key: 'prepMinutes', label: 'Preparación' },
  { key: 'designMinutes', label: 'Diseño o modificación' },
  { key: 'finishMinutes', label: 'Acabado' },
] as const;

export const MONEY_COST_FIELDS = [
  { key: 'packagingCost', label: 'Empaque' },
  { key: 'deliveryCost', label: 'Entrega' },
  { key: 'otherCosts', label: 'Accesorios y otros gastos' },
] as const;

type CostKey = (typeof TIME_COST_FIELDS | typeof MONEY_COST_FIELDS)[number]['key'];
type CostForm = Record<CostKey, string>;
type CostValues = Record<CostKey, number>;

export function costFormValues(project: Project): CostForm {
  const { prepMinutes, designMinutes, finishMinutes } = project.input.advanced;
  const { packagingCost, deliveryCost, otherCosts } = project.result;
  return {
    prepMinutes: String(prepMinutes), designMinutes: String(designMinutes), finishMinutes: String(finishMinutes),
    packagingCost: String(project.input.keychain ? project.input.advanced.packagingCost ?? 0 : packagingCost),
    deliveryCost: String(deliveryCost), otherCosts: String(project.input.keychain ? project.input.advanced.otherCosts : otherCosts),
  };
}

function parseCosts(form: CostForm, isMoney: boolean, fields: typeof TIME_COST_FIELDS | typeof MONEY_COST_FIELDS) {
  const parsed: Partial<CostValues> = {};
  const errors: Partial<CostForm> = {};
  for (const { key } of fields) {
    const value = parseNumber(form[key]) ?? 0;
    if (!Number.isFinite(value) || value < 0 || value > 999999999.99) {
      errors[key] = 'Ingresa un valor entre 0 y 999,999,999.99.';
    } else if (isMoney && Math.abs(value * 100 - Math.round(value * 100)) > 1e-5) {
      errors[key] = 'Usa hasta dos decimales.';
    } else {
      parsed[key] = value;
    }
  }
  return { parsed, errors };
}

export function priceWithCosts(project: Project, form: CostForm, hourlyRate: number) {
  const times = parseCosts(form, false, TIME_COST_FIELDS);
  const money = parseCosts(form, true, MONEY_COST_FIELDS);
  const errors = { ...times.errors, ...money.errors };
  if (Object.keys(errors).length > 0) return { errors, project: undefined };

  const original = costFormValues(project);
  const values = { ...times.parsed, ...money.parsed } as CostValues;
  const changed = (key: CostKey) => values[key] !== Number(original[key]);
  const revisedTime = TIME_COST_FIELDS.some(({ key }) => changed(key));
  if (!revisedTime && !MONEY_COST_FIELDS.some(({ key }) => changed(key))) return { errors, project };

  const advanced: AdvancedInput = {
    ...project.input.advanced, ...values,
    packagingCost: changed('packagingCost') ? values.packagingCost : project.input.advanced.packagingCost,
  };
  const input = { ...project.input, advanced };
  const keychain = keychainCosts(input);
  const activeMinutes = revisedTime ? values.prepMinutes + keychain.designMinutes + values.finishMinutes : project.result.activeMinutes;
  const result = updateExtraCosts(project.result, {
    activeMinutes, laborCost: revisedTime ? laborCost(activeMinutes, hourlyRate) : project.result.laborCost,
    packagingCost: values.packagingCost + keychain.packaging, deliveryCost: values.deliveryCost, otherCosts: values.otherCosts + keychain.extras,
  });
  return { errors, project: { ...project, input, result } };
}

export function readProjectMoney(text: string): { value?: number; error?: string } {
  if (!text.trim()) return {};
  const amount = parseNumber(text);
  if (amount === null || !Number.isFinite(amount) || amount < 0 || amount > 999999999.99
    || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-5) {
    return { error: 'Usa un monto entre Q0 y Q999,999,999.99 con hasta dos decimales.' };
  }
  return { value: amount };
}
