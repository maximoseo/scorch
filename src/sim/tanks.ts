export type TankClassId = 'scout' | 'standard' | 'heavy' | 'artillery' | 'engineer';

export interface TankClassDef {
  id: TankClassId;
  he: string;
  en: string;
  descHe: string;
  descEn: string;
  maxHp: number;
  armor: number;
  fuel: number;
  /** Driving speed in world units per second on flat ground. */
  speed: number;
  /** Multiplies all outgoing damage. */
  damageMul: number;
  /** Visual + collision scale. */
  size: number;
  /** Wins needed to unlock (0 = available from the start). */
  unlockWins: number;
}

export const TANK_CLASSES: Record<TankClassId, TankClassDef> = {
  scout: {
    id: 'scout',
    he: 'צופית',
    en: 'Scout',
    descHe: 'מהירה וזריזה, דלק רב — אבל שריון דק.',
    descEn: 'Fast and nimble with a big fuel tank — thin armour.',
    maxHp: 85,
    armor: 4,
    fuel: 150,
    speed: 105,
    damageMul: 0.9,
    size: 0.86,
    unlockWins: 0,
  },
  standard: {
    id: 'standard',
    he: 'אלוף',
    en: 'Aluf',
    descHe: 'מאוזן בכל: שריון, דלק ונזק.',
    descEn: 'Balanced in everything: armour, fuel and damage.',
    maxHp: 100,
    armor: 10,
    fuel: 100,
    speed: 80,
    damageMul: 1,
    size: 1,
    unlockWins: 0,
  },
  heavy: {
    id: 'heavy',
    he: 'כבד',
    en: 'Heavy',
    descHe: 'שריון עבה ונזק רב, אבל זוחל ושותה דלק.',
    descEn: 'Thick armour and heavy hits, but slow and thirsty.',
    maxHp: 130,
    armor: 20,
    fuel: 65,
    speed: 55,
    damageMul: 1.15,
    size: 1.18,
    unlockWins: 2,
  },
  artillery: {
    id: 'artillery',
    he: 'תותחן',
    en: 'Gunner',
    descHe: 'הנזק הגבוה ביותר; פגיעה אחת יכולה להכריע.',
    descEn: 'The highest damage; one good hit can decide it.',
    maxHp: 88,
    armor: 6,
    fuel: 90,
    speed: 70,
    damageMul: 1.3,
    size: 0.98,
    unlockWins: 4,
  },
  engineer: {
    id: 'engineer',
    he: 'הנדסאי',
    en: 'Engineer',
    descHe: 'דלק רב, מתקן טוב יותר ומתחיל עם מגן נוסף.',
    descEn: 'Extra fuel, better repairs and a spare shield.',
    maxHp: 108,
    armor: 12,
    fuel: 120,
    speed: 75,
    damageMul: 0.95,
    size: 1.04,
    unlockWins: 6,
  },
};

export const TANK_CLASS_ORDER: TankClassId[] = ['scout', 'standard', 'heavy', 'artillery', 'engineer'];

export function classUnlocked(id: TankClassId, wins: number): boolean {
  return TANK_CLASSES[id].unlockWins <= wins;
}

/** Paint colours chosen to stay distinct for common colour-blindness types. */
export interface PaintDef {
  id: string;
  hex: string;
  he: string;
  en: string;
}

export const PAINTS: PaintDef[] = [
  { id: 'teal', hex: '#3fd6b6', he: 'טורקיז', en: 'Teal' },
  { id: 'amber', hex: '#ffb454', he: 'ענבר', en: 'Amber' },
  { id: 'sky', hex: '#5aa8ff', he: 'שמיים', en: 'Sky' },
  { id: 'rose', hex: '#ff7a9c', he: 'ורד', en: 'Rose' },
  { id: 'lime', hex: '#b8e05a', he: 'ליים', en: 'Lime' },
  { id: 'violet', hex: '#b58cff', he: 'סגול', en: 'Violet' },
];

/**
 * Team markers: a shape per seat so colour-blind players can tell tanks apart
 * even when two paints look similar. 0=triangle, 1=circle, 2=square, 3=diamond.
 */
export const MARKER_SHAPES = ['triangle', 'circle', 'square', 'diamond'] as const;
export type MarkerShape = (typeof MARKER_SHAPES)[number];

/** Hebrew callsigns for the AI commanders (Latin kept for English). */
export const CALLSIGNS_EN = ['ALFA', 'RUST', 'VEX', 'MOTH', 'ONYX', 'JACKAL'];
export const CALLSIGNS_HE = ['אלפא', 'ראסט', 'וקס', 'עש', 'אוניקס', 'תן'];