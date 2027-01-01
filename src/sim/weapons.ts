export type WeaponId =
  | 'baby'
  | 'missile'
  | 'heavy'
  | 'napalm'
  | 'funky'
  | 'mirv'
  | 'babyNuke'
  | 'digger'
  | 'roller'
  | 'nuke'
  | 'shield';

export type WeaponKind = 'shell' | 'cluster' | 'mirv' | 'napalm' | 'roller' | 'digger' | 'utility';

export interface WeaponDef {
  id: WeaponId;
  he: string;
  en: string;
  descHe: string;
  descEn: string;
  kind: WeaponKind;
  /** Blast radius in world units (terrain + damage). */
  radius: number;
  /** Max damage at the center of the blast. */
  damage: number;
  /** Starting ammo per battle (null = unlimited). */
  ammo: number | null;
  /** Minimum campaign stage where the weapon is available. */
  unlock: number;
  /** Shop price per unit. */
  cost: number;
  /** Shell speed multiplier. */
  speed: number;
  color: string;
  accent: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  baby: {
    id: 'baby',
    he: 'טיל תינוק',
    en: 'Baby Missile',
    descHe: 'הפגז הבסיסי. אין הגבלה, זריז ומדויק.',
    descEn: 'The basic shell. Unlimited, fast and honest.',
    kind: 'shell',
    radius: 30,
    damage: 26,
    ammo: null,
    unlock: 0,
    cost: 0,
    speed: 1,
    color: '#ffd166',
    accent: '#ffb703',
  },
  missile: {
    id: 'missile',
    he: 'טיל',
    en: 'Missile',
    descHe: 'פיצוץ גדול יותר ופגיעה חזקה.',
    descEn: 'Bigger blast, a proper chunk of damage.',
    kind: 'shell',
    radius: 46,
    damage: 42,
    ammo: 4,
    unlock: 0,
    cost: 120,
    speed: 1,
    color: '#ff9f43',
    accent: '#ff6b35',
  },
  heavy: {
    id: 'heavy',
    he: 'טיל כבד',
    en: 'Heavy Missile',
    descHe: 'פגז כבד עם רדיוס ניכר ששובר רכסים.',
    descEn: 'A heavy shell with a wide crater radius.',
    kind: 'shell',
    radius: 62,
    damage: 58,
    ammo: 2,
    unlock: 2,
    cost: 240,
    speed: 0.95,
    color: '#ff7b54',
    accent: '#ff3d00',
  },
  napalm: {
    id: 'napalm',
    he: 'נפאלם',
    en: 'Napalm',
    descHe: 'מצית את השטח. האש ממשיכה לשרוף בסיבובי התור הבאים.',
    descEn: 'Sets the ground ablaze; fires keep burning on later turns.',
    kind: 'napalm',
    radius: 42,
    damage: 36,
    ammo: 1,
    unlock: 2,
    cost: 280,
    speed: 0.97,
    color: '#ffb347',
    accent: '#ff7a00',
  },
  funky: {
    id: 'funky',
    he: 'פצצה משוגעת',
    en: 'Funky Bomb',
    descHe: 'מתפרקת לשישה פצצות קטנות שמכסות שטח רחב.',
    descEn: 'Bursts into six wild bomblets that cover a wide area.',
    kind: 'cluster',
    radius: 34,
    damage: 30,
    ammo: 2,
    unlock: 3,
    cost: 320,
    speed: 1,
    color: '#c77dff',
    accent: '#9d4edd',
  },
  mirv: {
    id: 'mirv',
    he: 'מירב',
    en: 'MIRV',
    descHe: 'מתפצל בשיא הגובה לחמישה ראשים נפרדים.',
    descEn: 'Splits at the top of its arc into five warheads.',
    kind: 'mirv',
    radius: 32,
    damage: 28,
    ammo: 1,
    unlock: 3,
    cost: 400,
    speed: 0.95,
    color: '#ff6b9d',
    accent: '#ff2d75',
  },
  babyNuke: {
    id: 'babyNuke',
    he: 'פצצה גרעינית',
    en: 'Baby Nuke',
    descHe: 'ענן פטרייה קטן ומהדהד. רדיוס עצום.',
    descEn: 'A small, emphatic mushroom cloud. Huge radius.',
    kind: 'shell',
    radius: 88,
    damage: 72,
    ammo: 1,
    unlock: 3,
    cost: 420,
    speed: 0.95,
    color: '#ffe066',
    accent: '#ff9f1c',
  },
  digger: {
    id: 'digger',
    he: 'חופר',
    en: 'Digger',
    descHe: 'נקבר לתוך האדמה ומפוצץ חלל מתחת לפני השטח.',
    descEn: 'Buries into the ground and detonates a chamber below.',
    kind: 'digger',
    radius: 34,
    damage: 30,
    ammo: 2,
    unlock: 1,
    cost: 140,
    speed: 0.92,
    color: '#b08968',
    accent: '#7f5539',
  },
  roller: {
    id: 'roller',
    he: 'מגלגל',
    en: 'Roller',
    descHe: 'מתגלגל במורד ולא עוצר עד שהוא פוגע בטנק או בעמק.',
    descEn: 'Rolls downhill until it finds a tank or a valley floor.',
    kind: 'roller',
    radius: 48,
    damage: 46,
    ammo: 2,
    unlock: 1,
    cost: 220,
    speed: 1,
    color: '#8ecae6',
    accent: '#219ebc',
  },
  nuke: {
    id: 'nuke',
    he: 'פצצה גרעינית כבדה',
    en: 'Nuke',
    descHe: 'הנשק האולטימטיבי. מוחק את השטח ואת מה שעליו.',
    descEn: 'The last word. Erases the terrain and whatever sits on it.',
    kind: 'shell',
    radius: 150,
    damage: 115,
    ammo: 1,
    unlock: 4,
    cost: 850,
    speed: 0.95,
    color: '#fff3b0',
    accent: '#ff5400',
  },
  shield: {
    id: 'shield',
    he: 'מגן',
    en: 'Shield',
    descHe: 'סופג חצי מהנזק עד התור הבא שלך.',
    descEn: 'Absorbs half of all damage until your next turn.',
    kind: 'utility',
    radius: 0,
    damage: 0,
    ammo: 1,
    unlock: 0,
    cost: 240,
    speed: 1,
    color: '#4be0c0',
    accent: '#00b4d8',
  },
};

export const WEAPON_ORDER: WeaponId[] = [
  'baby',
  'missile',
  'heavy',
  'roller',
  'digger',
  'napalm',
  'funky',
  'mirv',
  'babyNuke',
  'nuke',
  'shield',
];

export const DEFAULT_AMMO: Record<WeaponId, number> = {
  baby: Infinity,
  missile: 4,
  heavy: 2,
  napalm: 1,
  funky: 2,
  mirv: 1,
  babyNuke: 1,
  digger: 2,
  roller: 2,
  nuke: 1,
  shield: 1,
};

export function isUnlocked(id: WeaponId, stage: number): boolean {
  return WEAPONS[id].unlock <= stage;
}
