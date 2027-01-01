import type { GameState, Mode, Difficulty, WindStrength } from '../sim/game';
import type { ArenaId } from '../sim/arenas';

export interface RepeatOptions {
  mode: Mode;
  difficulty: Difficulty;
  stage: number;
  arena: ArenaId;
  wind: WindStrength;
  teams: boolean;
  enemyCount?: number;
  hotseatPlayers?: number;
}

export type OverlayKind =
  | 'none' | 'pause' | 'settings' | 'weapons' | 'result' | 'tutorial' | 'update' | 'whatsnew' | 'tanks' | 'hotseat' | 'howto' | 'confirm';

export interface BackContext {
  screen: 'menu' | 'campaign' | 'shop' | 'battle';
  overlay: OverlayKind;
  paused: boolean;
  resultShown: boolean;
  quick?: boolean;
}

export type BackAction =
  | 'quit-menu' | 'resume' | 'show-pause' | 'close-overlay' | 'tutorial-skip' | 'update-later' | 'battle-pause' | 'menu-main' | 'none';

/** What Android Back / Esc should do for each window. The result window must go
 *  to the menu (closing it would leave the game stuck with resultShown=true). */
export function backAction(ctx: BackContext): BackAction {
  if (ctx.overlay === 'update') return 'update-later';
  if (ctx.screen !== 'battle') {
    if (ctx.overlay !== 'none') return 'close-overlay';
    return ctx.screen === 'menu' && !ctx.quick ? 'none' : 'menu-main';
  }
  if (ctx.resultShown || ctx.overlay === 'result') return 'quit-menu';
  switch (ctx.overlay) {
    case 'tutorial':
      return 'tutorial-skip';
    case 'settings':
      return ctx.paused ? 'show-pause' : 'close-overlay';
    case 'pause':
      return 'resume';
    case 'weapons':
    case 'whatsnew':
    case 'tanks':
    case 'hotseat':
    case 'howto':
    case 'confirm':
      return 'close-overlay';
    default:
      return ctx.paused ? 'resume' : 'battle-pause';
  }
}

export function quickRoster(mode: 'duel' | 'rumble', count: number, teamPlay: boolean) {
  const teams = mode === 'rumble' && count === 4 && teamPlay;
  return { teams, enemyCount: mode === 'duel' ? 1 : count - 1 - Number(teams) };
}

/** Options to recreate the SAME battle (rematch/restart must not change it). */
export function repeatOptions(state: GameState): RepeatOptions {
  const enemies = state.tanks.filter((t) => !t.human && t.team !== 0).length;
  return {
    mode: state.mode as Mode,
    difficulty: state.difficulty as Difficulty,
    stage: state.stage,
    arena: state.arena as ArenaId,
    wind: state.windStrength as WindStrength,
    teams: state.teams,
    enemyCount: state.mode === 'rumble' ? Math.max(1, state.tanks.length - 1 - (state.teams ? 1 : 0)) : enemies,
    hotseatPlayers: state.mode === 'hotseat' ? state.tanks.length : undefined,
  };
}

/** Tutorial auto-advance: drive(0)->aim(1) on action, aim(1)->wind(2) on aim;
 *  the wind card(2) only leaves via Next or a ~2s timer, never on a finger move. */
export function tutorialAdvance(step: number, drove: boolean, aimed: boolean): number {
  if (step === 0 && drove) return 1;
  if (step === 1 && aimed) return 2;
  return step;
}

/** A single deferred callback: scheduling again replaces the earlier timer so
 *  stale timers cannot re-show a dismissed update window. */
export class SingleTimer {
  private id: number | null = null;
  constructor(private set: (fn: () => void, ms: number) => number, private clear: (id: number) => void) {}
  schedule(fn: () => void, ms: number): void {
    this.cancel();
    const id = this.set(() => {
      if (this.id !== id) return;
      this.id = null;
      fn();
    }, ms);
    this.id = id;
  }
  cancel(): void {
    if (this.id !== null) {
      this.clear(this.id);
      this.id = null;
    }
  }
  get pending(): boolean {
    return this.id !== null;
  }
}