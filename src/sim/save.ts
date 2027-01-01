import { TANK_CLASSES, type TankClassId } from './tanks';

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
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CAMPAIGN, ammo: { ...DEFAULT_CAMPAIGN.ammo } };
  const r = raw as Record<string, unknown>;
  if (r.v === 2 && typeof r.stage === 'number') {
    const merged = { ...DEFAULT_CAMPAIGN, ...(r as Partial<CampaignSave>) } as CampaignSave;
    if (!merged.ammo || typeof merged.ammo !== 'object') merged.ammo = { ...DEFAULT_CAMPAIGN.ammo };
    if (!merged.stars || typeof merged.stars !== 'object') merged.stars = {};
    if (!TANK_CLASSES[merged.tankClass]) merged.tankClass = 'standard';
    merged.stage = Math.max(1, Math.min(13, Math.round(merged.stage)));
    return merged;
  }
  const oldStage = typeof r.stage === 'number' ? Math.max(1, Math.min(4, Math.round(r.stage))) : 1;
  const done = r.done === true;
  const wins = typeof r.wins === 'number' ? Math.max(0, Math.round(r.wins)) : 0;
  const stars: Record<number, number> = {};
  for (let s = 1; s < oldStage; s++) stars[s] = 1;
  if (done) for (let s = 1; s <= 4; s++) stars[s] = 1;
  return {
    v: 2,
    stage: done ? 5 : oldStage,
    scrap: typeof r.scrap === 'number' ? Math.max(0, Math.round(r.scrap)) : 0,
    ammo:
      r.ammo && typeof r.ammo === 'object'
        ? { ...(r.ammo as Record<string, number>) }
        : { ...DEFAULT_CAMPAIGN.ammo },
    done: false,
    wins,
    battles: wins,
    stars,
    tankClass: 'standard',
    paint: '#3fd6b6',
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

/** Stars for a cleared stage: 1 for the win, +1 healthy, +1 sharp shooting. */
export function stageStars(hpPct: number, accuracy: number, turnLimit: number | null, turns: number): number {
  let s = 1;
  if (hpPct >= 0.5) s++;
  if (turnLimit !== null ? turns <= turnLimit : accuracy >= 0.4) s++;
  return s;
}
