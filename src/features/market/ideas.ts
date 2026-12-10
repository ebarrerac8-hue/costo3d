import type { Project } from '../../models/types';

export const MARKET_STATUSES = {
  idea: 'Idea encontrada',
  investigando: 'En investigación',
  pendiente: 'Pendiente de validación',
  evaluacion: 'En evaluación económica',
  pruebas: 'En pruebas',
  aprobado: 'Aprobado',
  comercializacion: 'En comercialización',
  descartado: 'Descartado',
} as const;

export const PRIORITIES = { alta: 'Alta', media: 'Media', baja: 'Baja' } as const;
export const EVIDENCE_STATES = { pendiente: 'Pendiente de validar', estimada: 'Estimación', comprobada: 'Comprobada' } as const;
export const READINESS = { pendiente: 'Pendiente de revisar', compatible: 'Compatible', incompatible: 'Incompatible' } as const;
export const DIFFICULTIES = { pendiente: 'Por evaluar', baja: 'Baja', media: 'Media', alta: 'Alta' } as const;
export const REGIONS = { internacional: 'Internacional', nacional: 'Nacional', local: 'Local' } as const;

export type MarketStatus = keyof typeof MARKET_STATUSES;
export type MarketPriority = keyof typeof PRIORITIES;
type Region = keyof typeof REGIONS;
type Evidence = { state: keyof typeof EVIDENCE_STATES; notes: string };

export interface MarketDraft {
  name: string;
  category: string;
  description: string;
  problem: string;
  audience: string;
  status: MarketStatus;
  priority: MarketPriority;
  evidence: Record<Region, Evidence>;
  references: string[];
  competitors: string;
  pricesFound: string;
  demand: string;
  license: string;
  principles: keyof typeof READINESS;
  difficulty: keyof typeof DIFFICULTIES;
  projectId: string;
  estimatedPrice: number | null;
  unitCost: number | null;
  grams: number | null;
  minutes: number | null;
  notes: string;
  discardReason: string;
}

export interface MarketIdea extends MarketDraft {
  id: string;
  updatedAt: string;
}

function choice<T extends Record<string, string>>(value: unknown, options: T, name: string): keyof T & string {
  if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(options, value)) {
    throw new Error(`Selecciona una opción válida para ${name}.`);
  }
  return value as keyof T & string;
}

function text(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new Error(required ? `${label} es obligatorio y admite hasta ${max} caracteres.` : `${label} admite hasta ${max} caracteres.`);
  }
  return value.trim();
}

function optionalNumber(value: unknown, label: string): number | null {
  if (value === null || value === '') return null;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error(`Revisa el valor de ${label}.`);
  return n;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('La ficha tiene un formato inválido.');
  return value as Record<string, unknown>;
}

export function parseMarketDraft(value: unknown): MarketDraft {
  const row = object(value);
  const status = choice(row.status, MARKET_STATUSES, 'el estado');
  const evidence = object(row.evidence);
  function readEvidence(region: Region): Evidence {
    const entry = object(evidence[region]);
    return {
      state: choice(entry.state, EVIDENCE_STATES, `la evidencia ${region}`),
      notes: text(entry.notes, `La evidencia ${region}`, 3000),
    };
  }
  if (!Array.isArray(row.references) || row.references.length > 12) throw new Error('Agrega hasta 12 enlaces de referencia.');
  const references = [...new Set(row.references.map((value) => {
    const link = text(value, 'El enlace', 2000, true);
    if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) throw new Error('Usa enlaces válidos que empiecen con https:// o http://.');
    return link;
  }))];
  return {
    name: text(row.name, 'El nombre', 120, true),
    category: text(row.category, 'La categoría', 100),
    description: text(row.description, 'La descripción', 3000),
    problem: text(row.problem, 'El problema', 2000),
    audience: text(row.audience, 'El público objetivo', 1000),
    status,
    priority: choice(row.priority, PRIORITIES, 'la prioridad'),
    evidence: { internacional: readEvidence('internacional'), nacional: readEvidence('nacional'), local: readEvidence('local') },
    references,
    competitors: text(row.competitors, 'Competidores', 3000),
    pricesFound: text(row.pricesFound, 'Precios encontrados', 3000),
    demand: text(row.demand, 'Demanda', 3000),
    license: text(row.license, 'La licencia', 1000),
    principles: choice(row.principles, READINESS, 'tus principios'),
    difficulty: choice(row.difficulty, DIFFICULTIES, 'la dificultad'),
    projectId: text(row.projectId, 'El identificador del cálculo', 120),
    estimatedPrice: optionalNumber(row.estimatedPrice, 'precio de venta'),
    unitCost: optionalNumber(row.unitCost, 'costo de producción'),
    grams: optionalNumber(row.grams, 'filamento'),
    minutes: optionalNumber(row.minutes, 'tiempo de impresión'),
    notes: text(row.notes, 'Las observaciones', 3000),
    discardReason: text(row.discardReason, 'El motivo de descarte', 2000, status === 'descartado'),
  };
}

export function emptyMarketDraft(): MarketDraft {
  return {
    name: '', category: '', description: '', problem: '', audience: '',
    status: 'idea', priority: 'media',
    evidence: {
      internacional: { state: 'pendiente', notes: '' },
      nacional: { state: 'pendiente', notes: '' },
      local: { state: 'pendiente', notes: '' },
    },
    references: [], competitors: '', pricesFound: '', demand: '', license: '',
    principles: 'pendiente', difficulty: 'pendiente', projectId: '',
    estimatedPrice: null, unitCost: null, grams: null, minutes: null, notes: '', discardReason: '',
  };
}

export function estimateFromProject(project: Project) {
  return {
    estimatedPrice: project.result.recommendedPricePerUnit,
    unitCost: project.result.costPerUnit,
    grams: project.result.totalGrams / project.input.pieces,
    minutes: project.result.printHours * 60 / project.input.pieces,
  };
}

export function estimatedProfit(idea: Pick<MarketDraft, 'estimatedPrice' | 'unitCost'>): number | null {
  return idea.estimatedPrice === null || idea.unitCost === null ? null : idea.estimatedPrice - idea.unitCost;
}
