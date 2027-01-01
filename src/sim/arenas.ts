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
  /** Ground strata: topsoil, earth, rock, fresh crater face. */
  strata: [string, string, string, string];
  rim: string;
  keyLight: string;
  ambient: string;
  ridgeFar: string;
  ridgeNear: string;
  /** Driving keeps momentum after release (snow). */
  slippery: boolean;
  /** Lava pools burn tanks standing in them. */
  lava: boolean;
  /** Breakable bridges span the gaps. */
  bridges: boolean;
  /** Ambient wind multiplier. */
  windMul: number;
  prop: 'cactus' | 'pine' | 'ruin' | 'spire' | 'vent';
}

export const ARENAS: Record<ArenaId, ArenaDef> = {
  desert: {
    id: 'desert',
    he: 'מדבר בשקיעה',
    en: 'Desert at Dusk',
    descHe: 'הקלאסיקה: רכסים חמים, רוח קלה ושקיעה ארוכה.',
    descEn: 'The classic: warm ridges, light wind and a long sunset.',
    sky: ['#0a1030', '#3a1c50', '#a03a52', '#ff9a55'],
    fog: '#c96a4a',
    sun: '#ffd48a',
    sunX: 0.72,
    sunY: 0.56,
    strata: ['#c98a4b', '#8a5a36', '#54382c', '#3a2620'],
    rim: '#ffd9a0',
    keyLight: '#ffc07a',
    ambient: '#5a4a70',
    ridgeFar: '#4a2450',
    ridgeNear: '#2c1638',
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
    sky: ['#0c1c38', '#28406a', '#6a86b0', '#cfe0f0'],
    fog: '#a8c0d8',
    sun: '#e8f2ff',
    sunX: 0.3,
    sunY: 0.42,
    strata: ['#f2f7fc', '#b8c8d8', '#6a7a8c', '#8fa0b0'],
    rim: '#ffffff',
    keyLight: '#dceaff',
    ambient: '#7088a8',
    ridgeFar: '#3a5070',
    ridgeNear: '#243650',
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
    sky: ['#04060f', '#0a1226', '#1a2a4a', '#3a4a6a'],
    fog: '#2a3a5a',
    sun: '#cfe0ff',
    sunX: 0.8,
    sunY: 0.3,
    strata: ['#5a626e', '#3e444e', '#262a32', '#4a4038'],
    rim: '#9ab0d0',
    keyLight: '#a8c0e8',
    ambient: '#304060',
    ridgeFar: '#141c30',
    ridgeNear: '#0c1222',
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
    sky: ['#1a0f2e', '#4a1c44', '#a03a3a', '#ff8a4a'],
    fog: '#c05a3a',
    sun: '#ffb066',
    sunX: 0.5,
    sunY: 0.62,
    strata: ['#d0703c', '#96482c', '#5e2e20', '#402018'],
    rim: '#ffc080',
    keyLight: '#ff9a60',
    ambient: '#6a4058',
    ridgeFar: '#50203a',
    ridgeNear: '#301428',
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
    sky: ['#0c0608', '#2a0c10', '#6a1c14', '#ff5a2a'],
    fog: '#a03018',
    sun: '#ff7a3a',
    sunX: 0.24,
    sunY: 0.5,
    strata: ['#4a3038', '#33222a', '#1e1418', '#5a3a28'],
    rim: '#ff9a5a',
    keyLight: '#ff8050',
    ambient: '#503040',
    ridgeFar: '#301018',
    ridgeNear: '#1c0a10',
    slippery: false,
    lava: true,
    bridges: false,
    windMul: 0.9,
    prop: 'vent',
  },
};

export const ARENA_ORDER: ArenaId[] = ['desert', 'snow', 'city', 'canyon', 'volcano'];