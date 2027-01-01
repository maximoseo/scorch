import './style.css';
import { Synth, vibrate } from './audio';
import { translate, type Lang } from './i18n';
import { Renderer } from './render/renderer';
import {
  CAMPAIGN_STAGES,
  createBattle,
  currentTank,
  fireWeapon,
  update,
  type Difficulty,
  type GameEvent,
  type GameState,
  type Mode,
  type Tank,
} from './sim/game';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from './sim/weapons';
import { TANK_CLASSES } from './sim/tanks';
import { APP_VERSION, WHATS_NEW } from './version';
import { checkForUpdate, nativeBridge, type VersionManifest } from './platform/updater';


interface Settings {
  lang: Lang;
  sound: boolean;
  haptics: boolean;
  guide: boolean;
  reduce?: boolean;
  musicVol?: number;
  sfxVol?: number;
}

interface CampaignSave {
  stage: number;
  scrap: number;
  ammo: Record<string, number>;
  done: boolean;
  wins: number;
}

interface PendingResult {
  won: boolean;
  titleKey: string;
  titleClass: string;
  subText: string;
  reward: number | null;
  stats: Tank;
  campaignDone?: boolean;
}

type Screen = 'menu' | 'campaign' | 'shop' | 'battle';

const DEFAULT_SETTINGS: Settings = { lang: 'he', sound: true, haptics: true, guide: true, musicVol: 0.7, sfxVol: 0.9 };
const DEFAULT_CAMPAIGN: CampaignSave = {
  stage: 1,
  scrap: 0,
  ammo: { missile: 3, roller: 2, digger: 2, shield: 1 },
  done: false,
  wins: 0,
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch {
    return fallback;
  }
}

let settings: Settings = loadJson('scorch.settings', DEFAULT_SETTINGS);
let campaign: CampaignSave = loadJson('scorch.campaign', DEFAULT_CAMPAIGN);
if (!campaign.ammo) campaign.ammo = { ...DEFAULT_CAMPAIGN.ammo };

function saveSettings(): void {
  try {
    localStorage.setItem('scorch.settings', JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}
function saveCampaign(): void {
  try {
    localStorage.setItem('scorch.campaign', JSON.stringify(campaign));
  } catch {
    /* ignore */
  }
}

const app = document.getElementById('app') as HTMLDivElement;
const synth = new Synth();
synth.enabled = settings.sound;
synth.setVolumes(settings.musicVol ?? 0.7, settings.sfxVol ?? 0.9);

function t(key: string, vars?: Record<string, string | number>): string {
  return translate(settings.lang, key, vars);
}

function applyLang(): void {
  document.documentElement.lang = settings.lang;
  document.documentElement.dir = settings.lang === 'he' ? 'rtl' : 'ltr';
}

let screen: Screen = 'menu';
let menuPanel: 'main' | 'quick' = 'main';
let quickMode: 'duel' | 'rumble' = 'duel';
let quickDiff: Difficulty = 'normal';

let state: GameState | null = null;
let renderer: Renderer | null = null;
let resizeObs: ResizeObserver | null = null;
let paused = false;
let resultShown = false;
let lastTurnKey = '';
let activeMode: Mode = 'duel';
let activeStage = 4;
let activeAmmo: Partial<Record<WeaponId, number>> | undefined;
let pendingResult: PendingResult | null = null;
let overlayEl: HTMLDivElement | null = null;
let pendingUpdate: VersionManifest | null = null;
let toastTimer: number | null = null;

function overlayRoot(): HTMLDivElement {
  if (!overlayEl || !overlayEl.isConnected) {
    overlayEl = document.createElement('div');
    overlayEl.id = 'overlay-root';
    document.body.appendChild(overlayEl);
  }
  return overlayEl;
}

function closeOverlay(): void {
  if (overlayEl) overlayEl.innerHTML = '';
}

/* ------------------------------------------------------------------ icons */

const ICON_PAUSE = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.4"/><rect x="14" y="5" width="4" height="14" rx="1.4"/></svg>`;
const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none"/><path d="M16 9l5 6M21 9l-5 6"/></svg>`;
const ICON_WIND = `<svg viewBox="0 0 34 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h26M23 2l6 5-6 5"/></svg>`;

const LOGO_SVG = `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <radialGradient id="lgSun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffe6ad"/><stop offset="1" stop-color="#ff8a45"/></radialGradient>
    <linearGradient id="lgGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2130"/><stop offset="1" stop-color="#0d0914"/></linearGradient>
  </defs>
  <circle cx="134" cy="78" r="46" fill="url(#lgSun)" opacity="0.95"/>
  <circle cx="134" cy="78" r="58" fill="none" stroke="rgba(255,190,120,0.28)" stroke-width="1.5" stroke-dasharray="3 8"/>
  <path d="M0 118 Q36 96 70 108 T140 98 T220 112 V150 H0 Z" fill="url(#lgGround)"/>
  <path d="M48 104 Q74 44 112 46" fill="none" stroke="#ffd166" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1 10"/>
  <g fill="#0c0a12">
    <rect x="34" y="112" width="66" height="15" rx="7"/>
    <path d="M43 112 L50 94 H78 L89 112 Z"/>
    <circle cx="64" cy="91" r="11"/>
  </g>
  <rect x="72" y="79" width="44" height="7.5" rx="3.6" fill="#f3e8d8" transform="rotate(-30 72 79)"/>
  <circle cx="64" cy="91" r="12" fill="none" stroke="#4be0c0" stroke-width="3.4"/>
  <circle cx="64" cy="91" r="17" fill="none" stroke="rgba(75,224,192,0.28)" stroke-width="2"/>
</svg>`;

function weaponIcon(id: WeaponId): string {
  const wrap = (inner: string) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  switch (id) {
    case 'baby':
    case 'missile':
    case 'heavy':
      return wrap(`<circle cx="15" cy="9" r="3" fill="currentColor" stroke="none"/><path d="M9 15l-5 5M12 12L7 17"/><path d="M14 14l5-5" opacity="0.5"/>`);
    case 'napalm':
      return wrap(`<path d="M12 3c2 4 5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3 0-6 1-8z" fill="currentColor" stroke="none"/>`);
    case 'funky':
      return wrap(`<circle cx="7" cy="8" r="2.2" fill="currentColor"/><circle cx="16" cy="6" r="2" fill="currentColor"/><circle cx="13" cy="15" r="2.4" fill="currentColor"/><circle cx="5" cy="16" r="1.6" fill="currentColor"/><circle cx="19" cy="15" r="1.6" fill="currentColor"/>`);
    case 'mirv':
      return wrap(`<path d="M12 21V9M12 9l-5-5M12 9l5-5"/><circle cx="7" cy="4" r="1.6" fill="currentColor"/><circle cx="17" cy="4" r="1.6" fill="currentColor"/><circle cx="12" cy="4" r="1.6" fill="currentColor"/>`);
    case 'babyNuke':
    case 'nuke':
      return wrap(`<circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5M5.6 5.6l3.2 3.2M15.2 15.2l3.2 3.2M18.4 5.6l-3.2 3.2M8.8 15.2l-3.2 3.2"/>`);
    case 'digger':
      return wrap(`<path d="M12 3v10M8 9l4 4 4-4M5 20h14"/>`);
    case 'roller':
      return wrap(`<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/>`);
    case 'shield':
      return wrap(`<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>`);
    case 'bouncer':
      return wrap(`<path d="M4 18c3-8 6-8 8 0M12 18c2-6 4-6 8 0"/><circle cx="6" cy="7" r="2.4" fill="currentColor" stroke="none"/>`);
    case 'drill':
      return wrap(`<path d="M8 3h8M12 3v8M9 11l3 10 3-10"/><path d="M5 21h14" opacity="0.5"/>`);
    case 'dirt':
      return wrap(`<path d="M3 19c3-7 6-10 9-10s6 3 9 10z" fill="currentColor" stroke="none"/><path d="M12 3v4M9 5l3 2 3-2"/>`);
    case 'airstrike':
      return wrap(`<path d="M3 8l18-3-6 6-3 8-2-6z" fill="currentColor" stroke="none"/><path d="M8 19l2-2M13 20l2-2"/>`);
    case 'emp':
      return wrap(`<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>`);
    case 'homing':
      return wrap(`<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`);
  }
}

/* -------------------------------------------------------------- menu render */

function menuHTML(): string {
  const langBtn = settings.lang === 'he' ? 'EN' : 'עב';
  const soundIcon = settings.sound ? ICON_SOUND_ON : ICON_SOUND_OFF;
  const titleSub = settings.lang === 'he' ? 'טַנְקִים עַל קַו הָאֹפֶק' : 'TANKS AT DUSK';
  const campaignLabel = campaign.done
    ? t('menu.campaignDone')
    : campaign.stage > 1
      ? t('menu.resumeCampaign', { stage: campaign.stage })
      : t('menu.campaign');

  const quickPanel = `
    <div class="panel menu-sheet">
      <div class="sheet-head">
        <h2>${t('mode.title')}</h2>
        <button class="btn btn-ghost btn-sm" data-action="menu-main">${t('menu.back')}</button>
      </div>
      <div class="mode-grid">
        <button class="mode-card ${quickMode === 'duel' ? 'active' : ''}" data-action="pick-mode" data-mode="duel">
          <strong>${t('mode.duel')}</strong><span>${t('mode.duel.desc')}</span>
        </button>
        <button class="mode-card ${quickMode === 'rumble' ? 'active' : ''}" data-action="pick-mode" data-mode="rumble">
          <strong>${t('mode.rumble')}</strong><span>${t('mode.rumble.desc')}</span>
        </button>
      </div>
      <div class="field-label">${t('mode.difficulty')}</div>
      <div class="chips">
        ${(['easy', 'normal', 'hard', 'insane'] as Difficulty[])
          .map(
            (d) =>
              `<button class="chip ${quickDiff === d ? 'active' : ''}" data-action="pick-diff" data-diff="${d}">${t(`diff.${d}`)}</button>`,
          )
          .join('')}
      </div>
      <div style="height:14px"></div>
      <button class="btn btn-hot btn-block" data-action="start-quick">${t('menu.start')}</button>
    </div>`;

  const mainPanel = `
    <div class="menu-actions">
      <button class="btn btn-hot btn-block" data-action="open-quick">${t('menu.quick')}</button>
      <button class="btn btn-primary btn-block" data-action="open-campaign">${campaignLabel}</button>
      <button class="btn btn-ghost btn-block" data-action="start-hotseat">${t('menu.hotseat')}</button>
      <div class="menu-secondary">
        <button class="btn btn-ghost" data-action="howto">${t('menu.howto')}</button>
        <button class="btn btn-ghost" data-action="settings">${t('menu.settings')}</button>
      </div>
    </div>`;

  return `
  <div class="menu-screen">
    <div class="menu-top">
      <button class="pill" data-action="lang-toggle" aria-label="language">${langBtn}</button>
      <div class="menu-top-spacer"></div>
      <button class="icon-btn" data-action="sound-toggle" aria-label="sound">${soundIcon}</button>
    </div>
    <div class="menu-body">
      <div class="logo">${LOGO_SVG}</div>
      <h1 class="title">SCORCH</h1>
      <div class="title-he">${titleSub}</div>
      <p class="tagline">${t('app.tagline')}</p>
      ${menuPanel === 'quick' ? quickPanel : mainPanel}
      <div class="menu-foot">v${APP_VERSION} · GTI</div>
    </div>
  </div>`;
}

function renderMenu(): void {
  clearBattle();
  screen = 'menu';
  app.dataset.screen = 'menu';
  app.innerHTML = menuHTML();
  synth.setMood('menu');
}

/* --------------------------------------------------------- campaign / shop */

function renderCampaign(): void {
  clearBattle();
  screen = 'campaign';
  app.dataset.screen = 'campaign';
  const scraps = t('campaign.scrap');
  const stages = CAMPAIGN_STAGES.map((st) => {
    const status = campaign.done || st.id < campaign.stage ? 'done' : st.id === campaign.stage ? 'current' : 'locked';
    const name = settings.lang === 'he' ? st.he : st.en;
    const info = `${t(`diff.${st.difficulty}`)} · ${st.enemies === 1 ? (settings.lang === 'he' ? 'טנק אחד' : '1 tank') : settings.lang === 'he' ? `${st.enemies} טנקים` : `${st.enemies} tanks`} · ${t('campaign.reward', { n: st.reward })}`;
    return `
      <div class="stage-card ${status}">
        <div class="stage-num">${status === 'done' ? '✓' : st.id}</div>
        <div class="stage-info">
          <strong>${t('campaign.stage', { n: st.id })} · ${name}</strong>
          <small>${info}</small>
          ${status === 'done' ? `<span class="tick">${t('common.win')}</span>` : ''}
        </div>
        ${
          status === 'current' && !campaign.done
            ? `<button class="btn btn-hot btn-sm" data-action="camp-play">${t('campaign.play')}</button>`
            : status === 'locked'
              ? `<span class="pill">${t('campaign.locked')}</span>`
              : ''
        }
      </div>`;
  }).join('');

  const body = campaign.done
    ? `<div class="panel" style="text-align:center">
         <h2>${t('campaign.done')}</h2>
         <p class="panel-sub">${t('campaign.doneBody')}</p>
         <button class="btn btn-primary btn-block" data-action="camp-restart">${t('campaign.restart')}</button>
       </div>`
    : `<div class="stage-list">${stages}</div>`;

  app.innerHTML = `
    <div class="page">
      <div class="page-head">
        <button class="icon-btn" data-action="menu-main" aria-label="back">‹</button>
        <h2>${t('campaign.title')}</h2>
        <span class="pill amber">${scraps}: <span class="scrap-chip">${campaign.scrap}</span></span>
      </div>
      ${body}
      ${
        campaign.done
          ? ''
          : `<div class="menu-secondary">
               <button class="btn btn-primary" data-action="camp-play">${t('campaign.play')}</button>
               <button class="btn btn-ghost" data-action="camp-shop">${t('campaign.shop')}</button>
             </div>`
      }
    </div>`;
}

function renderShop(): void {
  clearBattle();
  screen = 'shop';
  app.dataset.screen = 'shop';
  const stage = campaign.done ? CAMPAIGN_STAGES.length : campaign.stage;
  const items = WEAPON_ORDER.filter((w) => w !== 'baby')
    .map((w) => {
      const def = WEAPONS[w];
      const locked = def.unlock > stage;
      const owned = campaign.ammo[w] ?? 0;
      const name = settings.lang === 'he' ? def.he : def.en;
      const desc = settings.lang === 'he' ? def.descHe : def.descEn;
      return `
        <div class="shop-item" style="opacity:${locked ? 0.45 : 1}">
          <span class="weapon-dot" style="--wc:${def.color}">${weaponIcon(w)}</span>
          <div class="shop-info">
            <strong>${name}</strong>
            <small>${locked ? t('shop.unlockAt', { n: def.unlock }) : desc}</small>
          </div>
          ${
            locked
              ? `<span class="pill">${t('campaign.locked')}</span>`
              : `<div class="shop-buy">
                   <button class="btn btn-primary" data-action="shop-buy" data-weapon="${w}" ${campaign.scrap < def.cost ? 'disabled' : ''}>${t('shop.buy')} · ${def.cost}</button>
                   <small>${t('shop.have', { n: owned })}</small>
                 </div>`
          }
        </div>`;
    })
    .join('');

  app.innerHTML = `
    <div class="page">
      <div class="page-head">
        <button class="icon-btn" data-action="camp-shop-back" aria-label="back">‹</button>
        <h2>${t('shop.title')}</h2>
        <span class="pill amber"><span class="scrap-chip">${campaign.scrap}</span></span>
      </div>
      <div class="panel-sub">${t('shop.scrap', { n: campaign.scrap })}</div>
      <div class="shop-list">${items}</div>
      <div style="height:4px"></div>
      <button class="btn btn-hot btn-block" data-action="camp-play">${t('campaign.play')}</button>
    </div>`;
}

/* --------------------------------------------------------------- battle UI */

interface BattleRefs {
  angle: HTMLInputElement;
  power: HTMLInputElement;
  angleVal: HTMLElement;
  powerVal: HTMLElement;
  fire: HTMLButtonElement;
  weaponBtn: HTMLButtonElement;
  facingBtn: HTMLButtonElement;
  turnPill: HTMLElement;
  windChip: HTMLElement;
  strip: HTMLElement;
  field: HTMLElement;
}

let refs: BattleRefs | null = null;

function clearBattle(): void {
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  renderer = null;
  refs = null;
  state = null;
  lastTurnKey = '';
  paused = false;
  resultShown = false;
  pendingResult = null;
  closeOverlay();
}

function startBattle(opts: {
  mode: Mode;
  difficulty?: Difficulty;
  stage?: number;
  ammo?: Partial<Record<WeaponId, number>>;
  seed?: number;
}): void {
  clearOverlayOnly();
  const seed = opts.seed ?? ((Math.random() * 0xffffffff) >>> 0);
  activeMode = opts.mode;
  activeStage = opts.stage ?? 4;
  activeAmmo = opts.ammo;
  const st = createBattle({
    mode: opts.mode,
    difficulty: opts.difficulty,
    stage: activeStage,
    playerAmmo: opts.ammo,
    seed,
  });
  state = st;
  screen = 'battle';
  resultShown = false;
  paused = false;
  pendingResult = null;
  activeMode = opts.mode;
  renderBattle();
  if (opts.mode === 'campaign') {
    // campaign difficulty rides on the stage preset
  }
}

function clearOverlayOnly(): void {
  closeOverlay();
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  renderer = null;
  refs = null;
  state = null;
  lastTurnKey = '';
}

function renderBattle(): void {
  if (!state) return;
  synth.setMood('battle');
  app.dataset.screen = 'battle';
  app.innerHTML = `
    <div class="battle dock-side">
      <div class="hud">
        <button class="icon-btn" data-action="battle-pause" aria-label="${t('battle.pause')}">${ICON_PAUSE}</button>
        <div class="hud-center"></div>
        <div class="hud-right">
          <button class="icon-btn" data-action="sound-toggle" aria-label="sound"></button>
        </div>
      </div>
      <div class="tanks-strip"></div>
      <div class="field"><canvas id="battle-canvas" aria-label="Scorch battlefield"></canvas></div>
      <div class="dock">
        <div class="dock-row">
          <button class="weapon-btn" data-action="weapon-open"></button>
          <button class="facing-btn" data-action="facing"><b></b><span>${t('battle.facing')}</span></button>
        </div>
        <div class="dock-row">
          <div class="slider-card">
            <div class="slider-head"><span>${t('battle.angle')}</span><b data-val="angle"></b></div>
            <input type="range" data-input="angle" min="0" max="89" step="1" aria-label="${t('battle.angle')}" />
          </div>
          <div class="slider-card">
            <div class="slider-head"><span>${t('battle.power')}</span><b data-val="power"></b></div>
            <input type="range" data-input="power" min="10" max="100" step="1" aria-label="${t('battle.power')}" />
          </div>
        </div>
        <button class="fire-btn" data-action="fire"><span></span></button>
      </div>
    </div>`;

  const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  const field = app.querySelector('.field') as HTMLElement;
  renderer = new Renderer(canvas);
  renderer.reset(state.seed, state.arena);
  canvas.addEventListener('pointerdown', () => {
    if (state && state.phase === 'flying') skipCinematic();
  });
  resizeObs = new ResizeObserver(() => {
    renderer?.resize();
  });
  resizeObs.observe(field);

  const hudCenter = app.querySelector('.hud-center') as HTMLElement;
  hudCenter.innerHTML = `<span class="turn-pill"></span><span class="wind-chip" data-wind>${ICON_WIND}<b></b><small>${t('battle.wind')}</small></span>`;

  refs = {
    angle: app.querySelector('[data-input="angle"]') as HTMLInputElement,
    power: app.querySelector('[data-input="power"]') as HTMLInputElement,
    angleVal: app.querySelector('[data-val="angle"]') as HTMLElement,
    powerVal: app.querySelector('[data-val="power"]') as HTMLElement,
    fire: app.querySelector('.fire-btn') as HTMLButtonElement,
    weaponBtn: app.querySelector('.weapon-btn') as HTMLButtonElement,
    facingBtn: app.querySelector('.facing-btn') as HTMLButtonElement,
    turnPill: app.querySelector('.turn-pill') as HTMLElement,
    windChip: app.querySelector('[data-wind]') as HTMLElement,
    strip: app.querySelector('.tanks-strip') as HTMLElement,
    field,
  };

  refs.angle.addEventListener('input', () => {
    if (!canControl() || !state) return;
    const tank = currentTank(state);
    tank.angle = Number(refs!.angle.value);
    sliderVisual(refs!.angle, 0, 89);
    refs!.angleVal.textContent = `${tank.angle}°`;
  });
  refs.power.addEventListener('input', () => {
    if (!canControl() || !state) return;
    const tank = currentTank(state);
    tank.power = Number(refs!.power.value);
    sliderVisual(refs!.power, 10, 100);
    refs!.powerVal.textContent = `${tank.power}`;
  });
  refs.angleVal.textContent = '';
  refs.powerVal.textContent = '';
  lastTurnKey = '';
  syncBattleUi(true);
}

function sliderVisual(el: HTMLInputElement, min: number, max: number): void {
  const pct = ((Number(el.value) - min) / (max - min)) * 100;
  el.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

function canControl(): boolean {
  if (!state || !refs || paused || resultShown) return false;
  if (state.phase !== 'aim') return false;
  return currentTank(state).human;
}

function turnKey(st: GameState): string {
  return `${st.turn}|${st.phase}|${st.order[st.turnIndex]}|${paused ? 'p' : 'r'}`;
}

function syncBattleUi(force = false): void {
  if (!state || !refs) return;
  const st = state;
  const key = turnKey(st);
  if (!force && key === lastTurnKey) return;
  lastTurnKey = key;

  const tank = currentTank(st);
  const human = tank.human;
  const aim = st.phase === 'aim';

  // Turn pill
  let pillText: string;
  let pillClass = 'turn-pill';
  if (st.phase === 'over') {
    pillText = t('result.win');
  } else if (st.phase === 'flying') {
    pillText = t('battle.aiming');
    pillClass += human ? '' : ' enemy';
  } else if (st.mode === 'hotseat') {
    pillText = tank.id === 0 ? t('battle.turn.p1') : t('battle.turn.p2');
    pillClass += tank.id === 0 ? '' : ' p2';
  } else if (human) {
    pillText = t('battle.turn.your');
  } else {
    pillText = t('battle.turn.enemy');
    pillClass += ' enemy';
  }
  refs.turnPill.className = pillClass;
  refs.turnPill.textContent = `${pillText} · ${t('battle.turnN', { n: st.turn })}`;

  // Wind chip
  const windVal = refs.windChip.querySelector('b') as HTMLElement;
  const windSvg = refs.windChip.querySelector('svg') as SVGElement;
  windVal.textContent = `${Math.abs(st.wind).toFixed(1)}`;
  windSvg.style.transform = st.wind < 0 ? 'scaleX(-1)' : 'none';
  windSvg.style.opacity = st.wind === 0 ? '0.3' : '1';

  // Sound icon in battle hud
  const soundBtn = app.querySelector('.hud-right .icon-btn') as HTMLElement | null;
  if (soundBtn) soundBtn.innerHTML = settings.sound ? ICON_SOUND_ON : ICON_SOUND_OFF;

  // Controls
  const editable = aim && human && !paused && !resultShown;
  refs.angle.disabled = !editable;
  refs.power.disabled = !editable;
  refs.facingBtn.disabled = !editable;
  refs.weaponBtn.disabled = !editable;
  refs.fire.disabled = !editable;

  if (document.activeElement !== refs.angle) refs.angle.value = String(tank.angle);
  if (document.activeElement !== refs.power) refs.power.value = String(tank.power);
  sliderVisual(refs.angle, 0, 89);
  sliderVisual(refs.power, 10, 100);
  refs.angleVal.textContent = `${tank.angle}°`;
  refs.powerVal.textContent = `${tank.power}`;

  // Weapon button
  const wdef = WEAPONS[tank.weapon];
  const wname = settings.lang === 'he' ? wdef.he : wdef.en;
  const ammoTxt =
    wdef.ammo === null
      ? '∞'
      : tank.weapon === 'shield'
        ? `${t('weapon.shieldHint')}`
        : `${tank.ammo[tank.weapon] ?? 0}`;
  refs.weaponBtn.innerHTML = `
    <span class="weapon-dot" style="--wc:${wdef.color}">${weaponIcon(tank.weapon)}</span>
    <span class="weapon-meta"><strong>${wname}</strong><small>${t('battle.weapon')}</small></span>
    <span class="weapon-ammo">${ammoTxt}</span>`;

  const facingB = refs.facingBtn.querySelector('b') as HTMLElement;
  facingB.textContent = tank.facing === 1 ? '▶' : '◀';

  const fireSpan = refs.fire.querySelector('span') as HTMLElement;
  fireSpan.textContent = aim && human ? t('battle.fire') : t('battle.aiming');

  renderStrip();
}

function renderStrip(): void {
  if (!state || !refs) return;
  const st = state;
  const cur = st.order[st.turnIndex]!;
  refs.strip.innerHTML = st.tanks
    .map((tk) => {
      const name =
        st.mode === 'hotseat'
          ? tk.id === 0
            ? t('battle.turn.p1')
            : t('battle.turn.p2')
          : tk.human
            ? `${t('battle.you')} · ${tk.callsign}`
            : `${t('battle.enemy')} · ${tk.callsign}`;
      const pct = Math.max(0, (tk.hp / tk.maxHp) * 100);
      return `<div class="tank-chip ${tk.alive ? '' : 'dead'} ${tk.id === cur && st.phase !== 'over' ? 'current' : ''}">
        <div class="tc-top"><span>${name}</span><span>${tk.hp}</span></div>
        <div class="tc-bar"><i style="width:${pct}%;background:${pct > 55 ? '#4be0c0' : pct > 28 ? '#ffd166' : '#ff6b6b'}"></i></div>
      </div>`;
    })
    .join('');
}

/* ------------------------------------------------------------- overlays UI */

function showOverlay(html: string, center = false): void {
  overlayRoot().innerHTML = `<div class="overlay ${center ? 'center' : ''}" data-overlay="1">${html}</div>`;
}

function showWeapons(): void {
  if (!state || !canControl()) return;
  const tank = currentTank(state);
  const cards = WEAPON_ORDER.map((w) => {
    const def = WEAPONS[w];
    const unlocked = w === 'baby' || (tank.ammo[w] ?? 0) > 0 || (w === 'shield' && (tank.ammo.shield ?? 0) > 0);
    const owned = def.ammo === null ? '∞' : `${tank.ammo[w] ?? 0}`;
    const locked = !unlocked;
    const name = settings.lang === 'he' ? def.he : def.en;
    const desc = settings.lang === 'he' ? def.descHe : def.descEn;
    return `<button class="weapon-card ${tank.weapon === w ? 'active' : ''}" data-action="weapon-pick" data-weapon="${w}" ${locked ? 'disabled' : ''}>
      <div class="wc-top">
        <span class="weapon-dot" style="--wc:${def.color};width:30px;height:30px;border-radius:9px">${weaponIcon(w)}</span>
        <span class="wc-ammo">${owned}</span>
      </div>
      <div class="wc-name">${name}</div>
      <div class="wc-bar" style="--wc:${def.color}"></div>
      <div class="wc-desc">${desc}</div>
    </button>`;
  }).join('');
  showOverlay(`
    <div class="panel">
      <div class="sheet-head">
        <h2>${t('weapon.title')}</h2>
        <button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('weapon.close')}</button>
      </div>
      <div class="weapon-grid">${cards}</div>
    </div>`);
}

function showPause(): void {
  showOverlay(
    `
    <div class="panel">
      <h2 style="text-align:center">${t('battle.paused')}</h2>
      <div class="result-actions">
        <button class="btn btn-hot btn-block" data-action="resume">${t('battle.resume')}</button>
        <button class="btn btn-ghost btn-block" data-action="restart-battle">${t('battle.restart')}</button>
        <button class="btn btn-ghost btn-block" data-action="settings">${t('menu.settings')}</button>
        <button class="btn btn-ghost btn-block" data-action="quit-menu">${t('battle.quit')}</button>
      </div>
    </div>`,
    true,
  );
}

function settingsHTML(): string {
  return `
    <div class="panel">
      <div class="sheet-head">
        <h2>${t('settings.title')}</h2>
        <button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('settings.close')}</button>
      </div>
      <div class="setting-row">
        <span>${t('settings.sound')}</span>
        <button class="toggle ${settings.sound ? 'on' : ''}" data-action="toggle-sound">${settings.sound ? t('settings.on') : t('settings.off')}</button>
      </div>
      <div class="setting-row">
        <span>${t('settings.haptics')}</span>
        <button class="toggle ${settings.haptics ? 'on' : ''}" data-action="toggle-haptics">${settings.haptics ? t('settings.on') : t('settings.off')}</button>
      </div>
      <div class="setting-row">
        <span>${t('settings.guide')}</span>
        <button class="toggle ${settings.guide ? 'on' : ''}" data-action="toggle-guide">${settings.guide ? t('settings.on') : t('settings.off')}</button>
      </div>
      <div class="setting-row">
        <span>${t('settings.lang')}</span>
        <div class="seg">
          <button class="${settings.lang === 'he' ? 'active' : ''}" data-action="set-lang" data-lang="he">עברית</button>
          <button class="${settings.lang === 'en' ? 'active' : ''}" data-action="set-lang" data-lang="en">English</button>
        </div>
      </div>
    </div>`;
}

function showSettings(): void {
  showOverlay(settingsHTML(), true);
}

function showHowto(): void {
  const items = ['howto.1', 'howto.2', 'howto.3', 'howto.4', 'howto.5']
    .map((k, i) => `<li><span class="num">${i + 1}</span><span>${t(k)}</span></li>`)
    .join('');
  showOverlay(
    `
    <div class="panel">
      <div class="sheet-head">
        <h2>${t('howto.title')}</h2>
        <button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('settings.close')}</button>
      </div>
      <ul class="howto-list">${items}</ul>
      <div style="height:14px"></div>
      <button class="btn btn-primary btn-block" data-action="close-overlay">${t('howto.close')}</button>
    </div>`,
    true,
  );
}

function showResult(): void {
  if (!pendingResult) return;
  const r = pendingResult;
  const acc = r.stats.shots > 0 ? Math.min(100, Math.round((r.stats.hits / r.stats.shots) * 100)) : 0;
  const isCampaign = activeMode === 'campaign';
  let actions = '';
  if (isCampaign) {
    if (r.won && !r.campaignDone) {
      actions = `
        <div class="row">
          <button class="btn btn-hot" data-action="result-shop">${t('result.shop')}</button>
          <button class="btn btn-ghost" data-action="quit-menu">${t('result.menu')}</button>
        </div>`;
    } else if (r.won && r.campaignDone) {
      actions = `
        <div class="row">
          <button class="btn btn-primary" data-action="open-campaign">${t('campaign.title')}</button>
          <button class="btn btn-ghost" data-action="quit-menu">${t('result.menu')}</button>
        </div>`;
    } else {
      actions = `
        <div class="row">
          <button class="btn btn-hot" data-action="result-retry">${t('result.rematch')}</button>
          <button class="btn btn-ghost" data-action="quit-menu">${t('result.menu')}</button>
        </div>`;
    }
  } else {
    actions = `
      <div class="row">
        <button class="btn btn-hot" data-action="result-rematch">${t('result.rematch')}</button>
        <button class="btn btn-ghost" data-action="quit-menu">${t('result.menu')}</button>
      </div>`;
  }
  showOverlay(
    `
    <div class="panel">
      <div class="result-title ${r.titleClass}">${t(r.titleKey)}</div>
      <div class="result-sub">${r.subText}</div>
      ${r.reward !== null ? `<div class="reward-line">${t('result.reward')}: +${r.reward}</div><div style="height:10px"></div>` : ''}
      <div class="stats-grid">
        <div class="stat"><span>${t('result.shots')}</span><b>${r.stats.shots}</b></div>
        <div class="stat"><span>${t('result.hits')}</span><b>${r.stats.hits}</b></div>
        <div class="stat"><span>${t('result.accuracy')}</span><b class="amber">${acc}%</b></div>
        <div class="stat"><span>${t('result.damage')}</span><b class="amber">${r.stats.damage}</b></div>
      </div>
      <div class="result-actions">${actions}</div>
    </div>`,
    true,
  );
}

/* ------------------------------------------------------------- game logic */

function doFire(): void {
  if (!state || !canControl()) return;
  synth.unlock();
  const tank = currentTank(state);
  if (tank.weapon === 'shield') {
    if (!fireWeapon(state, { weapon: 'shield' })) return;
    closeOverlay();
    vibrate(20, settings.haptics);
    syncBattleUi(true);
    return;
  }
  if (!fireWeapon(state, { weapon: tank.weapon })) return;
  vibrate(12, settings.haptics);
  closeOverlay();
  syncBattleUi(true);
}

function startCampaignStage(stageId: number): void {
  startBattle({
    mode: 'campaign',
    stage: stageId,
    ammo: { ...campaign.ammo },
    seed: (Math.random() * 0xffffffff) >>> 0,
  });
}

function handleCampaignWin(player: Tank): void {
  const st = CAMPAIGN_STAGES[Math.min(CAMPAIGN_STAGES.length, activeStage) - 1]!;
  const bonus = Math.min(220, Math.round(player.damage * 0.5));
  const reward = st.reward + bonus;
  campaign.scrap += reward;
  campaign.wins += 1;
  for (const w of WEAPON_ORDER) {
    if (WEAPONS[w].ammo === null) continue;
    campaign.ammo[w] = Math.max(0, player.ammo[w] ?? 0);
  }
  const nextStage = activeStage + 1;
  if (nextStage > CAMPAIGN_STAGES.length) {
    campaign.done = true;
  } else {
    campaign.stage = nextStage;
  }
  saveCampaign();
  pendingResult = {
    won: true,
    titleKey: 'result.win',
    titleClass: '',
    subText: settings.lang === 'he' ? `שלב ${activeStage} הושלם · ${st.reward + bonus} שלל` : `Stage ${activeStage} cleared · ${reward} scrap`,
    reward,
    stats: player,
    campaignDone: campaign.done,
  };
}

function handleCampaignLose(player: Tank): void {
  for (const w of WEAPON_ORDER) {
    if (WEAPONS[w].ammo === null) continue;
    campaign.ammo[w] = Math.max(0, player.ammo[w] ?? 0);
  }
  campaign.done = false;
  saveCampaign();
  pendingResult = {
    won: false,
    titleKey: 'result.lose',
    titleClass: 'lose',
    subText: settings.lang === 'he' ? 'התחמושת נגמרה? קונים הכינו בחנות ונסו שוב.' : 'Try again — stock up in the depot first.',
    reward: null,
    stats: player,
  };
}

function prepareResult(): void {
  if (!state) return;
  const st = state;
  const player = st.tanks.find((tk) => tk.human && (st.mode !== 'hotseat' || tk.id === 0)) ?? st.tanks[0]!;
  if (st.mode === 'campaign') {
    const me = st.tanks.find((tk) => tk.human) ?? st.tanks[0]!;
    if (st.winner === 'player') handleCampaignWin(me);
    else handleCampaignLose(me);
  } else if (st.mode === 'hotseat') {
    const winnerTank = st.tanks.find((tk) => tk.id === st.winnerTank) ?? null;
    const key = st.winner === 'p1' ? 'result.p1' : st.winner === 'p2' ? 'result.p2' : 'result.draw';
    pendingResult = {
      won: !!winnerTank,
      titleKey: key,
      titleClass: st.winner === 'p2' ? 'lose' : '',
      subText: winnerTank ? t('result.vs', { name: winnerTank.callsign }) : '',
      reward: null,
      stats: winnerTank ?? player,
    };
  } else {
    const won = st.winner === 'player';
    pendingResult = {
      won,
      titleKey: won ? 'result.win' : 'result.lose',
      titleClass: won ? '' : 'lose',
      subText: won ? t('result.vs', { name: st.tanks.find((x) => !x.human)?.callsign ?? '' }) : t('result.vs', { name: st.tanks.find((x) => !x.human)?.callsign ?? '' }),
      reward: null,
      stats: player,
    };
  }
  const res = pendingResult;
  if (!res) return;
  if (res.won) synth.victory();
  else if (st.mode !== 'hotseat' || st.winner === 'draw') synth.defeat();
  vibrate(res.won ? [30, 40, 60] : 90, settings.haptics);
  showResult();
}

function processEvents(evs: GameEvent[]): void {
  if (!state) return;
  let stripDirty = false;
  for (const ev of evs) {
    switch (ev.type) {
      case 'fire':
        synth.fire(ev.weapon);
        break;
      case 'drive':
        synth.drive();
        break;
      case 'cratePickup':
        synth.pickup();
        break;
      case 'emp':
        synth.shield();
        break;
      case 'explode':
        synth.explode(ev.radius, ev.weapon);
        vibrate(ev.radius > 80 ? [18, 30, 22] : 14, settings.haptics);
        if (state.tanks.some((t) => t.alive && Math.hypot(t.x - ev.x, t.y - 14 - ev.y) < 46)) {
          triggerSlowmo(0.35);
        }
        stripDirty = true;
        break;
      case 'split':
        synth.split();
        break;
      case 'shield':
        synth.shield();
        vibrate(25, settings.haptics);
        break;
      case 'damage':
        if (ev.killed) triggerSlowmo(0.5);
        synth.damage();
        stripDirty = true;
        break;
      case 'burn':
      case 'fall':
        synth.damage();
        stripDirty = true;
        break;
      case 'turn':
        synth.turn();
        break;
      default:
        break;
    }
  }
  if (stripDirty) renderStrip();
}

/* ----------------------------------------------------------------- action */

function handleAction(action: string, el: HTMLElement): void {
  synth.unlock();
  switch (action) {
    case 'lang-toggle':
      settings.lang = settings.lang === 'he' ? 'en' : 'he';
      saveSettings();
      applyLang();
      synth.click();
      if (screen === 'menu') renderMenu();
      else if (screen === 'campaign') renderCampaign();
      else if (screen === 'shop') renderShop();
      else {
        renderBattle();
        if (overlayEl && overlayEl.innerHTML) closeOverlay();
      }
      break;
    case 'sound-toggle':
      settings.sound = !settings.sound;
      synth.enabled = settings.sound;
      saveSettings();
      if (settings.sound) synth.click();
      if (screen === 'menu') renderMenu();
      else syncBattleUi(true);
      if (overlayEl && overlayEl.querySelector('[data-action="toggle-sound"]')) showSettings();
      break;
    case 'toggle-sound':
      settings.sound = !settings.sound;
      synth.enabled = settings.sound;
      saveSettings();
      if (settings.sound) synth.click();
      showSettings();
      if (screen === 'menu') renderMenu();
      else syncBattleUi(true);
      break;
    case 'toggle-haptics':
      settings.haptics = !settings.haptics;
      saveSettings();
      if (settings.haptics) vibrate(15, true);
      showSettings();
      break;
    case 'toggle-guide':
      settings.guide = !settings.guide;
      saveSettings();
      showSettings();
      break;
    case 'set-lang': {
      const lang = el.dataset.lang as Lang;
      settings.lang = lang;
      saveSettings();
      applyLang();
      if (screen === 'menu') renderMenu();
      else if (screen === 'campaign') renderCampaign();
      else if (screen === 'shop') renderShop();
      else {
        renderBattle();
        showSettings();
      }
      break;
    }
    case 'open-quick':
      menuPanel = 'quick';
      synth.click();
      renderMenu();
      break;
    case 'menu-main':
      menuPanel = 'main';
      synth.click();
      renderMenu();
      break;
    case 'pick-mode':
      quickMode = el.dataset.mode === 'rumble' ? 'rumble' : 'duel';
      synth.click();
      renderMenu();
      break;
    case 'pick-diff':
      quickDiff = (el.dataset.diff as Difficulty) ?? 'normal';
      synth.click();
      renderMenu();
      break;
    case 'start-quick':
      synth.click();
      startBattle({ mode: quickMode === 'rumble' ? 'rumble' : 'duel', difficulty: quickDiff, stage: 4 });
      break;
    case 'start-hotseat':
      synth.click();
      startBattle({ mode: 'hotseat', stage: 4 });
      break;
    case 'open-campaign':
      synth.click();
      renderCampaign();
      break;
    case 'camp-play':
      synth.click();
      if (campaign.done) renderCampaign();
      else startCampaignStage(campaign.stage);
      break;
    case 'camp-shop':
      synth.click();
      renderShop();
      break;
    case 'camp-shop-back':
      synth.click();
      renderCampaign();
      break;
    case 'camp-restart':
      campaign = { ...DEFAULT_CAMPAIGN, ammo: { ...DEFAULT_CAMPAIGN.ammo } };
      saveCampaign();
      synth.click();
      renderCampaign();
      break;
    case 'shop-buy': {
      const w = el.dataset.weapon as WeaponId;
      const def = WEAPONS[w];
      if (!def || campaign.scrap < def.cost) break;
      campaign.scrap -= def.cost;
      campaign.ammo[w] = (campaign.ammo[w] ?? 0) + 1;
      saveCampaign();
      synth.click();
      renderShop();
      break;
    }
    case 'howto':
      synth.click();
      showHowto();
      break;
    case 'settings':
      synth.click();
      showSettings();
      break;
    case 'close-overlay':
      synth.click();
      if (paused) showPause();
      else closeOverlay();
      break;
    case 'battle-pause':
      if (!state || resultShown) break;
      paused = true;
      synth.click();
      showPause();
      syncBattleUi(true);
      break;
    case 'resume':
      paused = false;
      synth.click();
      closeOverlay();
      syncBattleUi(true);
      break;
    case 'restart-battle':
      paused = false;
      synth.click();
      closeOverlay();
      startBattle({
        mode: activeMode,
        difficulty: quickDiff,
        stage: activeStage,
        ammo: activeMode === 'campaign' ? { ...campaign.ammo } : activeAmmo,
      });
      break;
    case 'quit-menu':
      paused = false;
      synth.click();
      renderMenu();
      break;
    case 'weapon-open':
      synth.click();
      showWeapons();
      break;
    case 'weapon-pick': {
      const w = el.dataset.weapon as WeaponId;
      if (!state || !canControl()) break;
      const tank = currentTank(state);
      if (!WEAPONS[w]) break;
      synth.click();
      if (w === 'shield') {
        closeOverlay();
        if (fireWeapon(state, { weapon: 'shield' })) {
          vibrate(20, settings.haptics);
          syncBattleUi(true);
        }
        break;
      }
      tank.weapon = w;
      closeOverlay();
      syncBattleUi(true);
      break;
    }
    case 'facing': {
      if (!state || !canControl()) break;
      const tank = currentTank(state);
      tank.facing = tank.facing === 1 ? -1 : 1;
      synth.click();
      syncBattleUi(true);
      break;
    }
    case 'fire':
      doFire();
      break;
    case 'result-rematch':
      synth.click();
      startBattle({
        mode: activeMode,
        difficulty: quickDiff,
        stage: activeStage,
        ammo: activeMode === 'campaign' ? { ...campaign.ammo } : activeAmmo,
      });
      break;
    case 'result-shop':
      synth.click();
      renderShop();
      break;
    case 'result-retry':
      synth.click();
      startCampaignStage(campaign.stage);
      break;
    case 'update-install': {
      const bridge = nativeBridge();
      if (!bridge || !pendingUpdate) break;
      const res = bridge.downloadAndInstall(pendingUpdate.apkUrl, pendingUpdate.sha256, pendingUpdate.signerSha256);
      closeOverlay();
      if (res && res !== 'ok') showToast(t('update.failed', { reason: String(res) }));
      else showToast(t('update.downloading'));
      break;
    }
    case 'update-later':
      closeOverlay();
      break;
    default:
      break;
  }
  void el;
}

/* ---------------------------------------------------------------- listeners */

app.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!target) return;
  if ((target as HTMLButtonElement).disabled) return;
  handleAction(target.dataset.action!, target);
});

document.addEventListener('click', (e) => {
  const ov = (e.target as HTMLElement).closest<HTMLElement>('.overlay');
  if (!ov) return;
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (target) {
    if ((target as HTMLButtonElement).disabled) return;
    handleAction(target.dataset.action!, target);
    return;
  }
  if (e.target === ov && !paused && !(state && state.phase === 'over')) {
    closeOverlay();
  }
});

function overlayOpen(): boolean {
  return !!(overlayEl && overlayEl.isConnected && overlayEl.innerHTML.trim().length > 0);
}

window.addEventListener('keydown', (e) => {
  if (!state || screen !== 'battle') return;
  if (OVERLAY_TARGETS.has(e.key)) return;
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
    if (resultShown) return;
    e.preventDefault();
    if (overlayOpen()) {
      const hasResume = !!overlayEl!.querySelector('[data-action="resume"]');
      if (paused && hasResume) handleAction('resume', app);
      else handleAction('close-overlay', app);
    } else if (!paused) {
      handleAction('battle-pause', app);
    }
    return;
  }
  if (overlayOpen() || !canControl()) return;
  const tank = currentTank(state);
  let handled = true;
  switch (e.key) {
    case 'ArrowUp':
      tank.angle = Math.min(89, tank.angle + (e.shiftKey ? 5 : 1));
      break;
    case 'ArrowDown':
      tank.angle = Math.max(0, tank.angle - (e.shiftKey ? 5 : 1));
      break;
    case 'ArrowRight':
      tank.power = Math.max(10, tank.power - (e.shiftKey ? 5 : 1));
      break;
    case 'ArrowLeft':
      tank.power = Math.min(100, tank.power + (e.shiftKey ? 5 : 1));
      break;
    case 'f':
    case 'F':
      tank.facing = tank.facing === 1 ? -1 : 1;
      break;
    case 'w':
    case 'W':
      showWeapons();
      break;
    case ' ':
    case 'Enter':
      doFire();
      break;
    default:
      handled = false;
  }
  if (handled) {
    e.preventDefault();
    if (refs) {
      lastTurnKey = '';
      syncBattleUi(true);
    }
  }
});

const OVERLAY_TARGETS = new Set<string>(['Tab']);

window.addEventListener('resize', () => {
  renderer?.resize();
});

/* ------------------------------------------------------------------- frame */

let lastTs = 0;
let timeScale = 1;
let slowmoLeft = 0;
const reduceMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');

function triggerSlowmo(seconds: number): void {
  if (reduceMotionMQ.matches || settings.reduce) return;
  slowmoLeft = Math.max(slowmoLeft, seconds);
}

function skipCinematic(): void {
  slowmoLeft = 0;
  timeScale = 1;
  renderer?.skipCinematic();
}

function frame(ts: number): void {
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
  lastTs = ts;
  if (slowmoLeft > 0) {
    slowmoLeft -= dt;
    timeScale = 0.28;
    if (slowmoLeft <= 0) timeScale = 1;
  } else {
    timeScale += (1 - timeScale) * Math.min(1, dt * 8);
  }
  if (state && renderer && screen === 'battle') {
    if (!paused && !resultShown) update(state, dt * timeScale);
    const evs = state.events.splice(0);
    renderer.handleEvents(evs, state);
    processEvents(evs);
    const cur = currentTank(state);
    const throttle = Math.min(1, Math.abs(cur.driveVel) / TANK_CLASSES[cur.cls].speed);
    synth.setEngine(paused ? 0 : throttle, Math.abs(cur.driveVel));
    synth.setWind(state.wind);
    syncBattleUi();
    renderer.draw(state, {
      preview: settings.guide,
      alpha: state.acc / (1 / 120),
      reduceMotion: reduceMotionMQ.matches || !!settings.reduce,
    });
    if (state.phase === 'over' && state.winner && !resultShown) {
      resultShown = true;
      prepareResult();
      lastTurnKey = '';
      syncBattleUi(true);
    }
  }
  requestAnimationFrame(frame);
}

function showToast(message: string): void {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  document.body.appendChild(el);
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), 2600);
}

function showUpdateDialog(m: VersionManifest): void {
  const notes = (m.notes ?? []).slice(0, 8).map((line) => `<li><span class="num">✦</span><span>${line}</span></li>`).join('');
  showOverlay(
    `
    <div class="panel">
      <div class="sheet-head">
        <h2>${t('update.title')}</h2>
        <span class="pill amber">${t('update.inApp')}</span>
      </div>
      <p class="panel-sub">${t('update.version', { v: m.versionName, c: m.versionCode })}</p>
      ${notes ? `<ul class="howto-list">${notes}</ul><div style="height:12px"></div>` : ''}
      <div class="result-actions">
        <button class="btn btn-hot btn-block" data-action="update-install">${t('update.install')}</button>
        <button class="btn btn-ghost btn-block" data-action="update-later">${t('update.later')}</button>
      </div>
    </div>`,
    true,
  );
}

function checkNativeUpdate(): void {
  if (!nativeBridge()) return;
  void checkForUpdate().then((res) => {
    if (res.status === 'update' && res.manifest) {
      pendingUpdate = res.manifest;
      showUpdateDialog(res.manifest);
    }
  });
}

function showWhatsNew(): void {
  const items = WHATS_NEW[settings.lang]
    .map((line) => `<li><span class="num">✦</span><span>${line}</span></li>`)
    .join('');
  showOverlay(
    `
    <div class="panel">
      <div class="sheet-head">
        <h2>${settings.lang === 'he' ? 'מה חדש ב-Scorch' : 'What\'s new in Scorch'}</h2>
        <span class="pill amber">v${APP_VERSION}</span>
      </div>
      <ul class="howto-list">${items}</ul>
      <div style="height:14px"></div>
      <button class="btn btn-primary btn-block" data-action="close-overlay">${t('howto.close')}</button>
    </div>`,
    true,
  );
}

/* --------------------------------------------------------------------- boot */

// Android back button & background hooks used by the native shell.
const winHooks = window as unknown as {
  __scorchBack?: () => boolean;
  __scorchBackground?: () => void;
};
winHooks.__scorchBack = () => {
  if (screen === 'battle') {
    if (overlayOpen()) {
      const hasResume = !!overlayEl!.querySelector('[data-action="resume"]');
      if (paused && hasResume) handleAction('resume', app);
      else handleAction('close-overlay', app);
    } else if (!paused && !resultShown) {
      handleAction('battle-pause', app);
    }
    return true;
  }
  if (overlayOpen()) {
    closeOverlay();
    return true;
  }
  if (screen !== 'menu') {
    renderMenu();
    return true;
  }
  return false;
};
winHooks.__scorchBackground = () => {
  synth.suspend();
  if (screen === 'battle' && state && !paused && !resultShown && state.phase !== 'over') {
    paused = true;
    showPause();
    syncBattleUi(true);
  }
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    synth.suspend();
  } else {
    synth.resume();
  }
});

applyLang();
renderMenu();
window.setTimeout(checkNativeUpdate, 700);
try {
  if (localStorage.getItem('scorch.seenVersion') !== APP_VERSION) {
    localStorage.setItem('scorch.seenVersion', APP_VERSION);
    showWhatsNew();
  }
} catch {
  /* ignore */
}
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
