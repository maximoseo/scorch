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
  | 'shield'
  | 'bouncer'
  | 'drill'
  | 'dirt'
  | 'airstrike'
  | 'emp'
  | 'homing';

export type WeaponKind =
  | 'shell'
  | 'cluster'
  | 'mirv'
  | 'napalm'
  | 'roller'
  | 'digger'
  | 'utility'
  | 'bouncer'
  | 'drill'
  | 'dirt'
  | 'airstrike'
  | 'homing';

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

const missilePayload = { radius: 46, damage: 42 };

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
    ...missilePayload,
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
    he: 'פצצה גרעינית קטנה',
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
  bouncer: {
    id: 'bouncer',
    he: 'פגז קופץ',
    en: 'Bouncer',
    descHe: 'מקפץ על הקרקע עד שלוש פעמים ומתפוצץ בקפיצה האחרונה.',
    descEn: 'Bounces off the ground up to three times, then blows.',
    kind: 'bouncer',
    radius: 40,
    damage: 38,
    ammo: 2,
    unlock: 1,
    cost: 200,
    speed: 1,
    color: '#7ae08a',
    accent: '#2eb85c',
  },
  drill: {
    id: 'drill',
    he: 'אשכול קודח',
    en: 'Drill Cluster',
    descHe: 'שלושה קודחים קטנים נקברים ומפוצצים חללים מתחת לקרקע.',
    descEn: 'Three small drills burrow and detonate chambers below.',
    kind: 'drill',
    radius: 30,
    damage: 26,
    ammo: 2,
    unlock: 3,
    cost: 340,
    speed: 0.96,
    color: '#d8b48a',
    accent: '#a8763e',
  },
  dirt: {
    id: 'dirt',
    he: 'פצצת עפר',
    en: 'Dirt Bomb',
    descHe: 'מוסיפה גבעת עפר: בונה מחסה או קובר אויב בבור.',
    descEn: 'Adds a mound of earth: build cover or bury a foe in a hole.',
    kind: 'dirt',
    radius: 52,
    damage: 14,
    ammo: 2,
    unlock: 2,
    cost: 180,
    speed: 0.9,
    color: '#c9a06a',
    accent: '#8a6a3c',
  },
  airstrike: {
    id: 'airstrike',
    he: 'תקיפה אווירית',
    en: 'Airstrike',
    descHe: 'מטוס חולף מעל נקודת הפגיעה ומטיל ארבע פצצות.',
    descEn: 'A plane sweeps over the impact point and drops four bombs.',
    kind: 'airstrike',
    ...missilePayload,
    ammo: 1,
    unlock: 4,
    cost: 520,
    speed: 1,
    color: '#9ad0ff',
    accent: '#3a86ff',
  },
  emp: {
    id: 'emp',
    he: 'פולס אלקטרומגנטי',
    en: 'EMP',
    descHe: 'משבית את הנהיגה של האויב הקרוב ומוריד את המגן שלו.',
    descEn: 'Disables the nearest enemy driving and drops their shield.',
    kind: 'utility',
    radius: 0,
    damage: 0,
    ammo: 1,
    unlock: 2,
    cost: 260,
    speed: 1,
    color: '#8ff0ff',
    accent: '#00c2e0',
  },
  homing: {
    id: 'homing',
    he: 'טיל מתביית',
    en: 'Homing Shell',
    descHe: 'מתקן את מסלולו לעבר האויב הקרוב בזמן הטיסה.',
    descEn: 'Steers toward the nearest enemy while in flight.',
    kind: 'homing',
    radius: 38,
    damage: 34,
    ammo: 1,
    unlock: 3,
    cost: 380,
    speed: 0.88,
    color: '#ff8fa3',
    accent: '#e0356a',
  },
};

export const WEAPON_ORDER: WeaponId[] = [
  'baby',
  'missile',
  'heavy',
  'roller',
  'digger',
  'bouncer',
  'napalm',
  'dirt',
  'emp',
  'funky',
  'drill',
  'mirv',
  'homing',
  'babyNuke',
  'airstrike',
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
  bouncer: 2,
  drill: 2,
  dirt: 2,
  airstrike: 1,
  emp: 1,
  homing: 1,
};

export function isUnlocked(id: WeaponId, stage: number): boolean {
  return WEAPONS[id].unlock <= stage;
}