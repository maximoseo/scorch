import { WEAPON_ORDER, WEAPONS } from './weapons';
import { PAINTS, TANK_CLASSES, type TankClassId } from './tanks';

/** Campaign save shape since the 1.1 upgrade. */
export interface CampaignSave {
  v: 2;
  /** Next stage to play (1..12); 13 means the campaign is finished. */
  stage: number;
  scrap: number;
  ammo: Record<string, number>;
  done: boolean;
  wins: number;
  battles: number;
  stars: Record<number, number>;
  tankClass: TankClassId;
  paint: string;
}

export const DEFAULT_CAMPAIGN: CampaignSave = {
  v: 2,
  stage: 1,
  scrap: 0,
  ammo: { missile: 3, roller: 2, digger: 2, shield: 1 },
  done: false,
  wins: 0,
  battles: 0,
  stars: {},
  tankClass: 'standard',
  paint: '#3fd6b6',
};

/**
 * Accepts a 1.0.0 save ({stage, scrap, ammo, done, wins}) or a current save and
 * returns a valid v2 save. Old stages 1–4 keep their ids; a finished 1.0.0
 * campaign continues at stage 5 with its scrap, ammo and wins intact.
 */
export function migrateCampaignSave(raw: unknown): CampaignSave {
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
  const number = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(v))) : fallback;
  const read = (key: string) => record(raw) && Object.hasOwn(raw, key) ? raw[key] : undefined;
  const legacy = read('v') !== 2;
  const finished = read('done') === true;
  let stage = Math.max(1, Math.min(legacy ? 4 : 13, number(read('stage'))));
  if (legacy && finished) stage = 5;

  const stars: CampaignSave['stars'] = {};
  const scores = read('stars');
  for (let i = 1; i <= 12; i++) {
    if (legacy && i < stage) stars[i] = 1;
    if (!legacy && record(scores) && Object.hasOwn(scores, i)) stars[i] = Math.min(3, number(scores[i]));
  }
  const stock = read('ammo');
  const ammo: CampaignSave['ammo'] = {};
  if (record(stock)) {
    for (const id of WEAPON_ORDER) {
      if (WEAPONS[id].ammo !== null && Object.hasOwn(stock, id)) ammo[id] = number(stock[id]);
    }
  } else Object.assign(ammo, DEFAULT_CAMPAIGN.ammo);
  const cls = read('tankClass');
  const wins = number(read('wins'));
  return {
    v: 2, stage, scrap: number(read('scrap')), ammo, stars, wins,
    battles: legacy ? wins : Math.max(wins, number(read('battles'))),
    done: stage === 13 || (stage === 12 && finished),
    tankClass: typeof cls === 'string' && Object.hasOwn(TANK_CLASSES, cls) ? cls as TankClassId : 'standard',
    paint: PAINTS.find(p => p.hex === read('paint'))?.hex ?? DEFAULT_CAMPAIGN.paint,
  };
}

/** Restart the campaign without deleting the player: keep wins, battles, the
 *  unlocked tank class and paint; reset only stage/done/scrap/ammo/stars. */
export function resetCampaignProgress(c: CampaignSave): CampaignSave {
  return {
    ...c,
    stage: 1,
    done: false,
    scrap: 0,
    ammo: { ...DEFAULT_CAMPAIGN.ammo },
    stars: {},
  };
}

export function damageScrap(damage: number): number {
  return Math.min(220, Math.round(damage * 0.5));
}

/** Stars for a cleared stage: 1 for the win, +1 healthy, +1 sharp shooting. */
export function stageStars(hpPct: number, accuracy: number, turnLimit: number | null, turns: number): number {
  let s = 1;
  if (hpPct >= 0.5) s++;
  if (turnLimit !== null ? turns <= turnLimit : accuracy >= 0.4) s++;
  return s;
}
