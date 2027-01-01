export type ArenaId = 'desert' | 'snow' | 'city' | 'canyon' | 'volcano';

export interface ArenaDef {
  id: ArenaId;
  he: string;
  en: string;
  descHe: string;
  descEn: string;
  /** Sky gradient stops, top → horizon. */
  sky: [string, string, string, string];
  fog: string;
  sun: string;
  sunX: number;
  sunY: number;
  /** Ground strata: bright topsoil, earth, rock, fresh crater face. */
  strata: [string, string, string, string];
  rim: string;
  keyLight: string;
  ambient: string;
  ridgeFar: string;
  ridgeNear: string;
  slippery: boolean;
  lava: boolean;
  bridges: boolean;
  windMul: number;
  prop: 'cactus' | 'pine' | 'ruin' | 'spire' | 'vent';
}

export const ARENAS: Record<ArenaId, ArenaDef> = {
  desert: {
    id: 'desert',
    he: 'מדבר בשקיעה',
    en: 'Desert at Dusk',
    descHe: 'הקלאסיקה: חול זהוב, רכסים סגולים ושקיעה חמה.',
    descEn: 'The classic: golden sand, purple ridges and a warm sunset.',
    sky: ['#1a2a5e', '#5a3f8e', '#c86a5a', '#ffc078'],
    fog: '#e0a878',
    sun: '#ffe6b0',
    sunX: 0.26,
    sunY: 0.22,
    strata: ['#f2c474', '#8a5a30', '#4e3422', '#3a2418'],
    rim: '#fff4d0',
    keyLight: '#ffdca8',
    ambient: '#8a7ab0',
    ridgeFar: '#a888c0',
    ridgeNear: '#7a6098',
    slippery: false,
    lava: false,
    bridges: false,
    windMul: 1,
    prop: 'cactus',
  },
  snow: {
    id: 'snow',
    he: 'שלג חלקלק',
    en: 'Slippery Snow',
    descHe: 'הטנקים מחליקים: התנועה שומרת תנופה גם אחרי שעוזבים.',
    descEn: 'Tanks slide: driving keeps momentum after you let go.',
    sky: ['#0e2246', '#2e4a78', '#7090bc', '#d8e8f6'],
    fog: '#bcd0e4',
    sun: '#f4faff',
    sunX: 0.72,
    sunY: 0.24,
    strata: ['#f6fafd', '#bcccdc', '#708092', '#9aa8b8'],
    rim: '#ffffff',
    keyLight: '#eef4ff',
    ambient: '#8098b8',
    ridgeFar: '#5a7aa0',
    ridgeNear: '#3a5678',
    slippery: true,
    lava: false,
    bridges: false,
    windMul: 1.25,
    prop: 'pine',
  },
  city: {
    id: 'city',
    he: 'הריסות הלילה',
    en: 'Night City Ruins',
    descHe: 'לילה בעיר ההרוסה: חביות נפץ בין הבניינים.',
    descEn: 'Night in the ruined city: explosive barrels between the towers.',
    sky: ['#05070f', '#0c1428', '#1e2e4e', '#34466a'],
    fog: '#3a4c6e',
    sun: '#dce8ff',
    sunX: 0.78,
    sunY: 0.26,
    strata: ['#9aa2ac', '#5c646e', '#363c46', '#6a5a48'],
    rim: '#c0d0e8',
    keyLight: '#c0d0ec',
    ambient: '#405070',
    ridgeFar: '#222c42',
    ridgeNear: '#141c2e',
    slippery: false,
    lava: false,
    bridges: false,
    windMul: 0.8,
    prop: 'ruin',
  },
  canyon: {
    id: 'canyon',
    he: 'קניון הגשרים',
    en: 'Bridge Canyon',
    descHe: 'גשרים מעל תהומות: פגיעה ישירה שוברת אותם.',
    descEn: 'Bridges over the gaps: a direct hit breaks them.',
    sky: ['#2a1a4e', '#6a2c5e', '#c05a3e', '#ff9e5e'],
    fog: '#d88858',
    sun: '#ffc080',
    sunX: 0.3,
    sunY: 0.24,
    strata: ['#f09858', '#9a5030', '#502c1c', '#3a2014'],
    rim: '#ffd8a8',
    keyLight: '#ffb878',
    ambient: '#8a5878',
    ridgeFar: '#8a5680',
    ridgeNear: '#5e3858',
    slippery: false,
    lava: false,
    bridges: true,
    windMul: 1.1,
    prop: 'spire',
  },
  volcano: {
    id: 'volcano',
    he: 'שדה הלבה',
    en: 'Lava Field',
    descHe: 'בריכות לבה בנקודות הנמוכות: אל תעצרו עליהן.',
    descEn: 'Lava pools in the low spots: do not park on them.',
    sky: ['#100608', '#301014', '#6a2418', '#d05a30'],
    fog: '#a84828',
    sun: '#ff9050',
    sunX: 0.7,
    sunY: 0.22,
    strata: ['#7a6a64', '#4e3e3e', '#302428', '#8a5230'],
    rim: '#ffa868',
    keyLight: '#ff9060',
    ambient: '#604050',
    ridgeFar: '#421e26',
    ridgeNear: '#2a1218',
    slippery: false,
    lava: true,
    bridges: false,
    windMul: 0.9,
    prop: 'vent',
  },
};

export const ARENA_ORDER: ArenaId[] = ['desert', 'snow', 'city', 'canyon', 'volcano'];