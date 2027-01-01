import { describe, expect, it, vi } from 'vitest';
import { backAction, quickRoster, repeatOptions, tutorialAdvance, SingleTimer } from './uiLogic';
import { resetCampaignProgress, type CampaignSave } from '../sim/save';
import { createBattle } from '../sim/game';

describe('backAction', () => {
  const battle = { screen: 'battle' as const, paused: false, resultShown: false };
  it('result window goes to the menu, never just closes (would stuck the game)', () => {
    expect(backAction({ ...battle, overlay: 'result', resultShown: true })).toBe('quit-menu');
    expect(backAction({ ...battle, overlay: 'none', resultShown: true })).toBe('quit-menu');
  });
  it('pause resumes; settings opened from pause returns to pause', () => {
    expect(backAction({ ...battle, overlay: 'pause', paused: true })).toBe('resume');
    expect(backAction({ ...battle, overlay: 'settings', paused: true })).toBe('show-pause');
    expect(backAction({ ...battle, overlay: 'settings', paused: false })).toBe('close-overlay');
  });
  it('update->later, tutorial->skip, weapons/whatsnew->close', () => {
    expect(backAction({ ...battle, overlay: 'update' })).toBe('update-later');
    expect(backAction({ ...battle, overlay: 'tutorial' })).toBe('tutorial-skip');
    expect(backAction({ ...battle, overlay: 'weapons' })).toBe('close-overlay');
    expect(backAction({ ...battle, overlay: 'whatsnew' })).toBe('close-overlay');
  });
  it('no overlay in battle pauses; outside battle goes to menu', () => {
    expect(backAction({ ...battle, overlay: 'none' })).toBe('battle-pause');
    expect(backAction({ screen: 'campaign', overlay: 'none', paused: false, resultShown: false })).toBe('menu-main');
    expect(backAction({ screen: 'menu', overlay: 'none', paused: false, resultShown: false })).toBe('none');
  });
  it('Back never closes the app for any open window on any screen', () => {
    const kinds = ['pause', 'settings', 'weapons', 'result', 'tutorial', 'update', 'whatsnew', 'tanks', 'hotseat', 'howto', 'confirm'] as const;
    for (const screen of ['battle', 'menu', 'campaign', 'shop'] as const) {
      for (const overlay of kinds) {
        const a = backAction({ screen, overlay, paused: overlay === 'pause', resultShown: overlay === 'result' });
        expect(a, `${screen}/${overlay}`).not.toBe('none');
      }
    }
  });
  it('howto and confirm close on Back (menu included)', () => {
    expect(backAction({ screen: 'menu', overlay: 'howto', paused: false, resultShown: false })).toBe('close-overlay');
    expect(backAction({ screen: 'battle', overlay: 'confirm', paused: false, resultShown: false })).toBe('close-overlay');
  });
});

describe('repeatOptions', () => {
  it('keeps every quick roster size and only enables teams for four-seat rumble', () => {
    for (const mode of ['duel', 'rumble'] as const) for (const count of [2, 3, 4]) {
      for (const selected of [true, false]) {
        const s = createBattle({ mode, seed: 2, ...quickRoster(mode, count, selected) });
        const opts = repeatOptions(s);
        const again = createBattle({ ...opts, windStrength: opts.wind, seed: 3 });
        for (const battle of [s, again]) {
          const size = mode === 'duel' ? 2 : count;
          expect(battle.tanks).toHaveLength(size);
          expect(battle.teams).toBe(selected && size === 4);
          expect(new Set(battle.tanks.map(t => t.marker)).size).toBe(size);
          expect(new Set(battle.tanks.map(t => t.color)).size).toBe(size);
        }
      }
    }
  });
  it('keeps wind, teams and enemy count for a 2v2 storm rumble', () => {
    const s = createBattle({ mode: 'rumble', seed: 5, enemyCount: 3, teams: true, windStrength: 'storm', arena: 'snow', difficulty: 'hard' });
    const o = repeatOptions(s);
    expect(o.wind).toBe('storm');
    expect(o.teams).toBe(true);
    expect(s.tanks).toHaveLength(4);
    expect(o.enemyCount).toBe(2);
    expect(o.arena).toBe('snow');
    expect(o.difficulty).toBe('hard');
  });
  it('keeps a 2-tank rumble and hotseat player count', () => {
    const r = createBattle({ mode: 'rumble', seed: 6, enemyCount: 1 });
    expect(repeatOptions(r).enemyCount).toBe(1);
    const h = createBattle({ mode: 'hotseat', seed: 7, hotseatPlayers: 3 });
    expect(repeatOptions(h).hotseatPlayers).toBe(3);
  });
});

describe('tutorialAdvance', () => {
  it('drive then aim advance, but the wind card never advances on a finger move', () => {
    expect(tutorialAdvance(0, true, false)).toBe(1);
    expect(tutorialAdvance(1, true, true)).toBe(2);
    expect(tutorialAdvance(2, true, true)).toBe(2); // wind stays until Next/timer
  });
});

describe('SingleTimer', () => {
  it('keeps at most one pending timer; scheduling replaces the earlier one', () => {
    vi.useFakeTimers();
    const t = new SingleTimer((fn, ms) => setTimeout(fn, ms) as unknown as number, (id) => clearTimeout(id));
    const a = vi.fn();
    const b = vi.fn();
    t.schedule(a, 2000);
    t.schedule(b, 2000); // replaces a
    vi.advanceTimersByTime(2000);
    expect(t.pending).toBe(false);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    t.cancel();
    t.schedule(a, 2000);
    t.cancel(); // dismissed
    vi.advanceTimersByTime(4000);
    expect(t.pending).toBe(false);
    expect(a).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('resetCampaignProgress', () => {
  it('keeps wins, battles, tank class and paint; resets stage/scrap/ammo/stars', () => {
    const c: CampaignSave = {
      v: 2, stage: 9, scrap: 700, ammo: { missile: 5 }, done: false, wins: 7, battles: 12,
      stars: { 1: 3, 2: 2 }, tankClass: 'heavy', paint: '#ffb454',
    };
    const r = resetCampaignProgress(c);
    expect(r.wins).toBe(7);
    expect(r.battles).toBe(12);
    expect(r.tankClass).toBe('heavy');
    expect(r.paint).toBe('#ffb454');
    expect(r.stage).toBe(1);
    expect(r.done).toBe(false);
    expect(r.scrap).toBe(0);
    expect(r.stars).toEqual({});
    // ammo resets to the default loadout (missile 3), not the carried 5
    expect(r.ammo.missile).toBe(3);
  });
});
it('returns from quick setup to the main menu on Back', () => {
  expect(backAction({ screen: 'menu', overlay: 'none', paused: false, resultShown: false, quick: true })).toBe('menu-main');
});
