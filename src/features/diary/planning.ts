import { readProjectMoney } from '../../utils/projectPricing';
import type { DiaryEntry } from './entries';

export const PLAN_TAG = 'planificacion';
export const PLAN_TYPES = {
  equipo: 'Equipo y herramientas',
  filamento: 'Filamentos',
  insumos: 'Insumos',
  mejora: 'Mejoras del negocio',
} as const;

export type PlanType = keyof typeof PLAN_TYPES;
const TYPE = 'tipo:';
const BUDGET = 'presupuesto:';
const PAID = 'pagado:';
const reserved = (tag: string) => tag === PLAN_TAG || [TYPE, BUDGET, PAID].some((prefix) => tag.startsWith(prefix));

export const isPlan = (entry: DiaryEntry) => entry.tags.includes(PLAN_TAG);
export const ordinaryPlanTags = (tags: string[]) => tags.filter((tag) => !reserved(tag));
export const isPlanType = (value: string): value is PlanType => Object.prototype.hasOwnProperty.call(PLAN_TYPES, value);

export function planDetails(tags: string[]) {
  const find = (prefix: string) => tags.find((tag) => tag.startsWith(prefix))?.slice(prefix.length) ?? '';
  const type = find(TYPE);
  return {
    type: isPlanType(type) ? type : 'mejora' as const,
    budget: readProjectMoney(find(BUDGET)).value,
    paid: readProjectMoney(find(PAID)).value,
  };
}

export function planTags(tags: string[], type: string, budget: string, paid: string) {
  if (!isPlanType(type)) throw new Error('Elegí un tipo de pendiente.');
  const budgetAmount = readProjectMoney(type === 'mejora' ? '' : budget);
  const paidAmount = readProjectMoney(type === 'equipo' ? paid : '');
  if (budgetAmount.error) throw new Error(`Presupuesto. ${budgetAmount.error}`);
  if (paidAmount.error) throw new Error(`Monto pagado. ${paidAmount.error}`);
  return [
    PLAN_TAG, TYPE + type,
    ...(budgetAmount.value === undefined ? [] : [BUDGET + budgetAmount.value]),
    ...(paidAmount.value === undefined ? [] : [PAID + paidAmount.value]),
    ...ordinaryPlanTags(tags),
  ];
}
