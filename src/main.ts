import { WORLD } from './sim/terrain';
import { clearAngle } from './sim/contact';
import './style.css';
import { Synth, vibrate } from './audio';
import { translate, type Lang } from './i18n';
import { Renderer } from './render/renderer';
import {
  CAMPAIGN_STAGES,
  createBattle,
  currentTank,
  deserializeBattle,
  fireWeapon,
  serializeBattle,
  update,
  type Difficulty,
  type GameEvent,
  type GameState,
  type Mode,
  type SavedBattle,
  type Tank,
  type WindStrength,
} from './sim/game';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from './sim/weapons';
import { TANK_CLASSES, TANK_CLASS_ORDER, classUnlocked, PAINTS, CALLSIGNS_EN, CALLSIGNS_HE, type TankClassId } from './sim/tanks';
import { ARENAS, ARENA_ORDER, type ArenaId } from './sim/arenas';
import { damageScrap, migrateCampaignSave, stageStars, resetCampaignProgress, type CampaignSave } from './sim/save';
import { backAction, quickRoster, repeatOptions, tutorialAdvance, SingleTimer, type OverlayKind } from './platform/uiLogic';
import { APP_VERSION, WHATS_NEW } from './version';
import { checkForUpdate, nativeBridge, type VersionManifest } from './platform/updater';
import { escapeHtml, pickUpdateNotes, canPresentUpdate } from './platform/updateFormat';

interface Settings {
  lang: Lang;
  sound: boolean;
  haptics: boolean;
  guide: boolean;
  reduce?: boolean;
  musicVol?: number;
  sfxVol?: number;
}

const DEFAULT_SETTINGS: Settings = { lang: 'he', sound: true, haptics: true, guide: true, musicVol: 0.7, sfxVol: 0.9 };

function loadSettings(): Settings {
  const result = { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem('scorch.settings') ?? '{}');
    if (raw?.lang === 'en' || raw?.lang === 'he') result.lang = raw.lang;
    for (const key of ['sound', 'haptics', 'guide', 'reduce'] as const) {
      if (typeof raw?.[key] === 'boolean') result[key] = raw[key];
    }
    for (const key of ['musicVol', 'sfxVol'] as const) {
      if (Number.isFinite(raw?.[key])) result[key] = Math.min(1, Math.max(0, raw[key]));
    }
  } catch { /* blocked storage or malformed settings */ }
  return result;
}

const settings = loadSettings();
let campaign: CampaignSave = loadCampaign();

function loadCampaign(): CampaignSave {
  try {
    const raw = localStorage.getItem('scorch.campaign');
    return migrateCampaignSave(raw ? JSON.parse(raw) : null);
  } catch {
    return migrateCampaignSave(null);
  }
}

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

/** Localised commander name for a tank (Hebrew names in the Hebrew game). */
function nameFor(tk: Tank): string {
  if (state?.mode === 'hotseat') return settings.lang === 'he' ? `שחקן ${tk.id + 1}` : `P${tk.id + 1}`;
  if (!tk.human && tk.team === 0) return t('battle.ally');
  const idx = CALLSIGNS_EN.indexOf(tk.callsign);
  if (settings.lang === 'he' && idx >= 0) return CALLSIGNS_HE[idx]!;
  return tk.callsign;
}

let screen: 'menu' | 'campaign' | 'shop' | 'battle' = 'menu';
let menuPanel: 'main' | 'quick' = 'main';
let quickMode: 'duel' | 'rumble' = 'duel';
let quickDiff: Difficulty = 'normal';
let quickTanks = 4;
let quickArena: ArenaId = 'desert';
let quickWind: WindStrength = 'normal';
let quickTeams = false;
let hotseatPlayers = 2;

let state: GameState | null = null;
let renderer: Renderer | null = null;
let resizeObs: ResizeObserver | null = null;
let paused = false;
let resultShown = false;
let lastTurnKey = '';
let activeMode: Mode = 'duel';
let activeStage = 4;
let activeAmmo: Partial<Record<WeaponId, number>> | undefined;
let overlayEl: HTMLDivElement | null = null;
let overlayKind: OverlayKind = 'none';
let pendingUpdate: VersionManifest | null = null;
let pendingWebVersion: string | null = null;
const updateTimer = new SingleTimer((fn, ms) => window.setTimeout(fn, ms), (id) => window.clearTimeout(id));
const webTimer = new SingleTimer((fn, ms) => window.setTimeout(fn, ms), (id) => window.clearTimeout(id));
const tutorialTimer = new SingleTimer((fn, ms) => window.setTimeout(fn, ms), (id) => window.clearTimeout(id));
let toastTimer: number | null = null;
let slidersOpen = false;
let tutorialStep = -1;
let tutorialBattle = false;
let tutorialDrove = false;
let tutorialAimed = false;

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
  overlayKind = 'none';
}
function overlayOpen(): boolean {
  return !!(overlayEl && overlayEl.isConnected && overlayEl.innerHTML.trim().length > 0);
}

/* ------------------------------------------------------------------ icons */

const ICON_PAUSE = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.4"/><rect x="14" y="5" width="4" height="14" rx="1.4"/></svg>`;
const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none"/><path d="M16 9l5 6M21 9l-5 6"/></svg>`;
const ICON_WIND = `<svg viewBox="0 0 34 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h26M23 2l6 5-6 5"/></svg>`;
const ICON_LEFT = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15 5l-7 7 7 7z"/></svg>`;
const ICON_RIGHT = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 5l7 7-7 7z"/></svg>`;
const ICON_FLIP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>`;
const ICON_SLIDERS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2.4" fill="currentColor"/><circle cx="8" cy="16" r="2.4" fill="currentColor"/></svg>`;

const LOGO_SVG = `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <radialGradient id="lgSun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffe6ad"/><stop offset="1" stop-color="#ff8a45"/></radialGradient>
    <linearGradient id="lgGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2130"/><stop offset="1" stop-color="#0d0914"/></linearGradient>
  </defs>
  <circle cx="134" cy="78" r="46" fill="url(#lgSun)" opacity="0.95"/>
  <path d="M0 118 Q36 96 70 108 T140 98 T220 112 V150 H0 Z" fill="url(#lgGround)"/>
  <path d="M48 104 Q74 44 112 46" fill="none" stroke="#ffd166" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1 10"/>
  <g fill="#0c0a12"><rect x="34" y="112" width="66" height="15" rx="7"/><path d="M43 112 L50 94 H78 L89 112 Z"/><circle cx="64" cy="91" r="11"/></g>
  <rect x="72" y="79" width="44" height="7.5" rx="3.6" fill="#f3e8d8" transform="rotate(-30 72 79)"/>
  <circle cx="64" cy="91" r="12" fill="none" stroke="#4be0c0" stroke-width="3.4"/>
</svg>`;

function weaponIcon(id: WeaponId): string {
  const wrap = (inner: string) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  switch (id) {
    case 'missile':
      return wrap('<path d="M6 14L16 4l5-1-1 5-10 10zM7 11H3l3 3m7 3v4l-3-3M3 21l3-3"/>');
    case 'heavy':
      return wrap('<path d="M4 13L14 3h7v7L11 20z" fill="currentColor"/><path d="M3 21l3-3"/>');
    case 'baby':
      return wrap(`<circle cx="15" cy="9" r="3" fill="currentColor" stroke="none"/><path d="M9 15l-5 5M12 12L7 17"/>`);
    case 'napalm':
      return wrap(`<path d="M12 3c2 4 5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3 0-6 1-8z" fill="currentColor" stroke="none"/>`);
    case 'funky':
      return wrap(`<circle cx="7" cy="8" r="2.2" fill="currentColor"/><circle cx="16" cy="6" r="2" fill="currentColor"/><circle cx="13" cy="15" r="2.4" fill="currentColor"/><circle cx="5" cy="16" r="1.6" fill="currentColor"/>`);
    case 'mirv':
      return wrap(`<path d="M12 21V9M12 9l-5-5M12 9l5-5"/><circle cx="7" cy="4" r="1.6" fill="currentColor"/><circle cx="17" cy="4" r="1.6" fill="currentColor"/>`);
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
      return wrap(`<path d="M8 3h8M12 3v8M9 11l3 10 3-10"/>`);
    case 'dirt':
      return wrap(`<path d="M3 19c3-7 6-10 9-10s6 3 9 10z" fill="currentColor" stroke="none"/><path d="M12 3v4M9 5l3 2 3-2"/>`);
    case 'airstrike':
      return wrap(`<path d="M3 8l18-3-6 6-3 8-2-6z" fill="currentColor" stroke="none"/>`);
    case 'emp':
      return wrap(`<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>`);
    case 'homing':
      return wrap(`<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`);
  }
}

/* --------------------------------------------------------------- menu */

function menuHTML(): string {
  const langBtn = settings.lang === 'he' ? 'EN' : 'עב';
  const soundIcon = settings.sound ? ICON_SOUND_ON : ICON_SOUND_OFF;
  const titleSub = settings.lang === 'he' ? 'טנקים על קו האופק' : 'TANKS AT DUSK';
  const campaignLabel = campaign.done
    ? t('menu.campaignDone')
    : campaign.stage > 1
      ? t('menu.resumeCampaign', { stage: campaign.stage })
      : t('menu.campaign');
  let hasSaved = false;
  try { hasSaved = !!localStorage.getItem('scorch.battle'); } catch { /* storage blocked */ }

  const quickPanel = `
    <div class="panel menu-sheet">
      <div class="sheet-head"><h2>${t('mode.title')}</h2><button class="btn btn-ghost btn-sm" data-action="menu-main">${t('menu.back')}</button></div>
      <div class="mode-grid">
        <button class="mode-card ${quickMode === 'duel' ? 'active' : ''}" data-action="pick-mode" data-mode="duel"><strong>${t('mode.duel')}</strong><span>${t('mode.duel.desc')}</span></button>
        <button class="mode-card ${quickMode === 'rumble' ? 'active' : ''}" data-action="pick-mode" data-mode="rumble"><strong>${t('mode.rumble')}</strong><span>${t('mode.rumble.desc')}</span></button>
      </div>
      <div class="field-label">${t('mode.difficulty')}</div>
      <div class="chips">${(['easy', 'normal', 'hard', 'insane'] as Difficulty[]).map((d) => `<button class="chip ${quickDiff === d ? 'active' : ''}" data-action="pick-diff" data-diff="${d}">${t(`diff.${d}`)}</button>`).join('')}</div>
      ${quickMode === 'rumble' ? `
        <div class="field-label">${t('mode.tanks')}</div>
        <div class="chips">${[2, 3, 4].map((n) => `<button class="chip ${quickTanks === n ? 'active' : ''}" data-action="pick-tanks" data-n="${n}">${n}</button>`).join('')}</div>
        <div class="field-label">${t('mode.teams')}</div>
        <div class="chips">
          <button class="chip ${!quickTeams ? 'active' : ''}" data-action="pick-teams" data-v="0">${t('mode.ffa')}</button>
          <button class="chip ${quickTeams ? 'active' : ''}" data-action="pick-teams" data-v="1" ${quickTanks < 4 ? 'disabled' : ''}>${t('mode.team2v2')}</button>
        </div>` : ''}
      <div class="field-label">${t('mode.arena')}</div>
      <div class="chips">${ARENA_ORDER.map((a) => `<button class="chip ${quickArena === a ? 'active' : ''}" data-action="pick-arena" data-a="${a}">${settings.lang === 'he' ? ARENAS[a].he : ARENAS[a].en}</button>`).join('')}</div>
      <div class="field-label">${t('mode.wind')}</div>
      <div class="chips">${(['calm', 'normal', 'storm'] as WindStrength[]).map((w) => `<button class="chip ${quickWind === w ? 'active' : ''}" data-action="pick-wind" data-w="${w}">${t(`wind.${w}`)}</button>`).join('')}</div>
      <div style="height:14px"></div>
      <button class="btn btn-hot btn-block" data-action="start-quick">${t('menu.start')}</button>
    </div>`;

  const mainPanel = `
    <div class="menu-actions">
      <button class="btn btn-hot btn-block" data-action="open-quick">${t('menu.quick')}</button>
      <button class="btn btn-primary btn-block" data-action="open-campaign">${campaignLabel}</button>
      <button class="btn btn-ghost btn-block" data-action="open-hotseat">${t('menu.hotseat')}</button>
      ${hasSaved ? `<button class="btn btn-ghost btn-block" data-action="continue-battle">${t('menu.continueBattle')}</button>` : ''}
      <button class="btn btn-ghost btn-block" data-action="open-tanks">${t('menu.tanks')}</button>
      <div class="menu-secondary">
        <button class="btn btn-ghost" data-action="tutorial-start">${t('tutorial.start')}</button>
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
      <div class="menu-foot"><bdi>${t('menu.foot', { v: APP_VERSION })}</bdi> · <bdi>${t('menu.wins', { n: campaign.wins })}</bdi></div>
    </div>
  </div>`;
}

function renderMenu(): void {
  clearBattle();
  screen = 'menu';
  app.dataset.screen = 'menu';
  app.innerHTML = menuHTML();
}

/* ---------------------------------------------------- campaign / shop */

function goalText(st: (typeof CAMPAIGN_STAGES)[number]): string {
  if (st.goal === 'turns') return t('goal.turns', { n: st.turnLimit ?? 0 });
  return t(`goal.${st.goal}`);
}

function renderCampaign(): void {
  clearBattle();
  screen = 'campaign';
  app.dataset.screen = 'campaign';
  const stages = CAMPAIGN_STAGES.map((st) => {
    const status = campaign.done || st.id < campaign.stage ? 'done' : st.id === campaign.stage ? 'current' : 'locked';
    const name = settings.lang === 'he' ? st.he : st.en;
    const stars = campaign.stars[st.id] ?? 0;
    const starRow = status === 'done' ? `<span class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>` : '';
    const arena = settings.lang === 'he' ? ARENAS[st.arena].he : ARENAS[st.arena].en;
    return `
      <div class="stage-card ${status}">
        <div class="stage-num">${status === 'done' ? '✓' : st.id}</div>
        <div class="stage-info">
          <strong>${name} ${st.boss ? `<span class="boss-badge">${t('campaign.boss')}</span>` : ''}</strong>
          <small><span class="arena-dot" style="background:${ARENAS[st.arena].strata[0]}"></span>${arena} · ${goalText(st)}</small>
          <small>${t(`diff.${st.difficulty}`)} · ${t('campaign.reward', { n: st.reward })}</small>
          ${starRow}
        </div>
        ${status === 'current' && !campaign.done ? `<button class="btn btn-hot btn-sm" data-action="camp-play" data-stage="${st.id}">${t('campaign.play')}</button>` : status === 'locked' ? `<span class="pill">${t('campaign.locked')}</span>` : ''}
      </div>`;
  }).join('');

  const body = campaign.done
    ? `<div class="panel" style="text-align:center"><h2>${t('campaign.done')}</h2><p class="panel-sub">${t('campaign.doneBody')}</p><button class="btn btn-primary btn-block" data-action="camp-restart">${t('campaign.restart')}</button></div>`
    : `<div class="stage-list">${stages}</div>`;

  app.innerHTML = `
    <div class="page">
      <div class="page-head">
        <button class="icon-btn" data-action="menu-main" aria-label="back">‹</button>
        <h2>${t('campaign.title')}</h2>
        <span class="pill amber">${t('campaign.scrap')}: <bdi dir="ltr">${campaign.scrap}</bdi></span>
      </div>
      ${body}
      ${campaign.done ? '' : `<div class="menu-secondary"><button class="btn btn-primary" data-action="camp-play">${t('campaign.play')}</button><button class="btn btn-ghost" data-action="camp-shop">${t('campaign.shop')}</button></div>`}
    </div>`;
}

function renderShop(): void {
  clearBattle();
  screen = 'shop';
  app.dataset.screen = 'shop';
  const stage = campaign.done ? CAMPAIGN_STAGES.length : campaign.stage;
  const items = WEAPON_ORDER.filter((w) => w !== 'baby').map((w) => {
    const def = WEAPONS[w];
    const locked = def.unlock > stage;
    const owned = campaign.ammo[w] ?? 0;
    const name = settings.lang === 'he' ? def.he : def.en;
    const desc = settings.lang === 'he' ? def.descHe : def.descEn;
    return `
      <div class="shop-item" style="opacity:${locked ? 0.45 : 1}">
        <span class="weapon-dot" style="--wc:${def.color}">${weaponIcon(w)}</span>
        <div class="shop-info"><strong>${name}</strong><small>${locked ? t('shop.unlockAt', { n: def.unlock }) : desc}</small></div>
        ${locked ? `<span class="pill">${t('campaign.locked')}</span>` : `<div class="shop-buy"><button class="btn btn-primary btn-sm" data-action="shop-buy" data-weapon="${w}" ${campaign.scrap < def.cost ? 'disabled' : ''}>${t('shop.buy')} · ${def.cost}</button><small>${t('shop.have', { n: owned })}</small></div>`}
      </div>`;
  }).join('');
  app.innerHTML = `
    <div class="page">
      <div class="page-head"><button class="icon-btn" data-action="camp-shop-back" aria-label="back">‹</button><h2>${t('shop.title')}</h2><span class="pill amber"><bdi dir="ltr">${campaign.scrap}</bdi></span></div>
      <div class="shop-list">${items}</div>
      <button class="btn btn-hot btn-block" data-action="camp-play">${t('campaign.play')}</button>
    </div>`;
}

function showTanks(): void {
  const cards = TANK_CLASS_ORDER.map((c) => {
    const def = TANK_CLASSES[c];
    const unlocked = classUnlocked(c, campaign.wins);
    const selected = campaign.tankClass === c;
    const name = settings.lang === 'he' ? def.he : def.en;
    const desc = settings.lang === 'he' ? def.descHe : def.descEn;
    return `
      <button class="tank-card ${selected ? 'active' : ''}" data-action="pick-class" data-c="${c}" ${unlocked ? '' : 'disabled'}>
        <strong>${name}</strong>
        <small>${unlocked ? desc : t('tank.locked', { n: def.unlockWins })}</small>
        <span class="tank-stats">${t('tank.stats', { hp: def.maxHp, armor: def.armor, fuel: def.fuel, dmg: def.damageMul })}</span>
        ${selected ? `<span class="pill teal">${t('tank.selected')}</span>` : ''}
      </button>`;
  }).join('');
  const paints = PAINTS.map((p) => `<button class="paint-dot ${campaign.paint === p.hex ? 'active' : ''}" style="--pc:${p.hex}" data-action="pick-paint" data-p="${p.hex}" aria-label="${settings.lang === 'he' ? p.he : p.en}"></button>`).join('');
  showOverlay('tanks', `
    <div class="panel">
      <div class="sheet-head"><h2>${t('tank.title')}</h2><button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('common.close')}</button></div>
      <div class="tank-grid">${cards}</div>
      <div class="field-label">${t('tank.paint')}</div>
      <div class="paint-row">${paints}</div>
    </div>`, true);
}

/* --------------------------------------------------------------- battle */

interface BattleRefs {
  angleVal: HTMLElement;
  powerVal: HTMLElement;
  fire: HTMLButtonElement;
  weaponBtn: HTMLButtonElement;
  turnPill: HTMLElement;
  windChip: HTMLElement;
  strip: HTMLElement;
  map: CanvasRenderingContext2D;
  fuelBars: HTMLElement[];
  sliders: HTMLElement;
  angle: HTMLInputElement;
  power: HTMLInputElement;
  finger: HTMLElement;
  driveL: HTMLButtonElement;
  driveR: HTMLButtonElement;
}
let refs: BattleRefs | null = null;

function clearBattle(): void {
  synth.setMood('menu');
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  renderer?.dispose();
  renderer = null;
  refs = null;
  state = null;
  lastTurnKey = '';
  paused = false;
  resultShown = false;
  tutorialBattle = false;
  tutorialStep = -1;
  tutorialTimer.cancel();
  closeOverlay();
}

function startBattle(opts: { mode: Mode; difficulty?: Difficulty; stage?: number; ammo?: Partial<Record<WeaponId, number>>; seed?: number; arena?: ArenaId; wind?: WindStrength; teams?: boolean; enemyCount?: number; hotseatPlayers?: number; tutorial?: boolean }): void {
  closeOverlay();
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  renderer?.dispose();
  renderer = null;
  refs = null;
  const seed = opts.seed ?? ((Math.random() * 0xffffffff) >>> 0);
  activeMode = opts.mode;
  activeStage = opts.stage ?? 4;
  activeAmmo = opts.ammo;
  state = createBattle({
    mode: opts.mode,
    difficulty: opts.difficulty,
    stage: activeStage,
    playerAmmo: opts.ammo,
    seed,
    arena: opts.arena,
    windStrength: opts.wind,
    teams: opts.teams,
    enemyCount: opts.enemyCount,
    hotseatPlayers: opts.hotseatPlayers,
    playerClass: campaign.tankClass,
    playerPaint: campaign.paint,
  });
  screen = 'battle';
  resultShown = false;
  paused = false;
  slidersOpen = false;
  tutorialDrove = false;
  tutorialAimed = false;
  tutorialBattle = !!opts.tutorial;
  tutorialStep = tutorialBattle ? 0 : -1;
  renderBattle();
  if (tutorialStep === 0) showTutorialStep();
}

function renderBattle(): void {
  if (!state) return;
  synth.setMood('battle');
  app.dataset.screen = 'battle';
  app.innerHTML = `
    <div class="battle">
      <canvas id="battle-canvas" aria-label="Scorch battlefield"></canvas>
      <div class="top-stack">
        <div class="hud">
          <button class="icon-btn" data-action="battle-pause" aria-label="${t('battle.pause')}">${ICON_PAUSE}</button>
          <div class="hud-center"><span class="turn-pill"></span><span class="wind-chip" data-wind>${ICON_WIND}<bdi dir="ltr"><b></b></bdi><small>${t('battle.wind')}</small></span></div>
          <button class="icon-btn" data-action="sound-toggle" aria-label="sound"></button>
        </div>
        <div class="range-row">
          <div class="tanks-strip"></div>
          <button class="battle-map" data-action="map" aria-label="${t('battle.overview')}" aria-pressed="false">
            <canvas width="360" height="84" aria-hidden="true"></canvas>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5"/></svg>
          </button>
        </div>
        <div class="drag-hint">${t('battle.dragHint')}<span>${t('battle.zoomHint')}</span></div>
      </div>
      <div class="controls">
        <div class="ctl-aim">
          <div class="aim-group ctl-angle" role="group" aria-label="${t('battle.angle')}"><span class="lbl">${t('battle.angle')}</span><span class="ico" aria-hidden="true">∠</span><button class="fine-btn" data-action="angle-minus" aria-label="-1">−</button><bdi dir="ltr"><b data-val="angle"></b></bdi><button class="fine-btn" data-action="angle-plus" aria-label="+1">+</button></div>
          <div class="aim-group ctl-power" role="group" aria-label="${t('battle.power')}"><span class="lbl">${t('battle.power')}</span><span class="ico" aria-hidden="true">⚡</span><button class="fine-btn" data-action="power-minus" aria-label="-1">−</button><bdi dir="ltr"><b data-val="power"></b></bdi><button class="fine-btn" data-action="power-plus" aria-label="+1">+</button></div>
          <button class="fine-btn wide ctl-flip" data-action="facing" aria-label="${t('battle.flip')}">${ICON_FLIP}<span>${t('battle.flip')}</span></button>
          <button class="fine-btn wide ctl-fine" data-action="toggle-sliders" aria-label="${t('battle.fine')}">${ICON_SLIDERS}<span>${t('battle.fine')}</span></button>
        </div>
        <div class="drive-wrap ctl-dl">
          <button class="drive-btn" data-drive="-1" aria-label="${t('battle.drive')}">${ICON_LEFT}</button>
          <div class="fuel-mini" title="${t('battle.fuel')}"><i></i></div>
        </div>
        <button class="weapon-btn ctl-weapon" data-action="weapon-open"></button>
        <div class="drive-wrap ctl-dr">
          <button class="drive-btn" data-drive="1" aria-label="${t('battle.drive')}">${ICON_RIGHT}</button>
          <div class="fuel-mini" title="${t('battle.fuel')}"><i></i></div>
        </div>
        <button class="fire-btn ctl-fire" data-action="fire"><span></span></button>
      </div>
      <div class="sliders" hidden>
        <input type="range" data-input="angle" min="0" max="90" step="1" aria-label="${t('battle.angle')}" />
        <input type="range" data-input="power" min="10" max="100" step="1" aria-label="${t('battle.power')}" />
      </div>
      <div class="finger-label" hidden></div>
      <div class="foe-indicator" hidden></div>
    </div>`;

  const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  renderer?.dispose();
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  renderer = new Renderer(canvas);
  renderer.reset(state.seed, state.arena, state.tanks.map((t) => t.x));
  (window as unknown as { __scorchRenderer?: Renderer }).__scorchRenderer = renderer;
  const measureHud = () => {
    if (!renderer) return;
    const top = app.querySelector('.top-stack') as HTMLElement | null;
    const ctl = app.querySelector('.controls') as HTMLElement | null;
    const topH = top ? top.getBoundingClientRect().bottom : 0;
    const ctlH = ctl ? window.innerHeight - ctl.getBoundingClientRect().top : 0;
    const sliders = app.querySelector('.sliders') as HTMLElement;
    sliders.style.bottom = `${ctlH + 4}px`;
    document.documentElement.style.setProperty('--hud-top', `${topH + 5}px`);
    document.documentElement.style.setProperty('--hud-bottom', `${ctlH + 6}px`);
    renderer.setHudInsets(topH + (tutorialStep >= 0 ? 72 : 0), ctlH + (sliders.hidden ? 0 : sliders.offsetHeight + 4));
    renderer.resize();
  };
  resizeObs = new ResizeObserver(() => measureHud());
  resizeObs.observe(canvas);
  resizeObs.observe(overlayRoot());
  for (const region of app.querySelectorAll('.top-stack, .controls, .sliders')) resizeObs.observe(region);
  measureHud();

  refs = {
    angleVal: app.querySelector('[data-val="angle"]') as HTMLElement,
    powerVal: app.querySelector('[data-val="power"]') as HTMLElement,
    fire: app.querySelector('.fire-btn') as HTMLButtonElement,
    weaponBtn: app.querySelector('.weapon-btn') as HTMLButtonElement,
    turnPill: app.querySelector('.turn-pill') as HTMLElement,
    windChip: app.querySelector('[data-wind]') as HTMLElement,
    map: app.querySelector<HTMLCanvasElement>('.battle-map canvas')!.getContext('2d')!,
    strip: app.querySelector('.tanks-strip') as HTMLElement,
    fuelBars: Array.from(app.querySelectorAll('.fuel-mini i')) as HTMLElement[],
    sliders: app.querySelector('.sliders') as HTMLElement,
    angle: app.querySelector('[data-input="angle"]') as HTMLInputElement,
    power: app.querySelector('[data-input="power"]') as HTMLInputElement,
    finger: app.querySelector('.finger-label') as HTMLElement,
    driveL: app.querySelector('[data-drive="-1"]') as HTMLButtonElement,
    driveR: app.querySelector('[data-drive="1"]') as HTMLButtonElement,
  };

  refs.angle.addEventListener('input', () => {
    if (!canControl() || !state) return;
    currentTank(state).angle = Number(refs!.angle.value);
    aimed();
    lastTurnKey = '';
    syncBattleUi(true);
  });
  refs.power.addEventListener('input', () => {
    if (!canControl() || !state) return;
    currentTank(state).power = Number(refs!.power.value);
    aimed();
    lastTurnKey = '';
    syncBattleUi(true);
  });

  // hold-to-drive buttons
  for (const [btn, dir] of [[refs.driveL, -1], [refs.driveR, 1]] as Array<[HTMLButtonElement, -1 | 1]>) {
    const down = (e: Event) => {
      e.preventDefault();
      if (!canControl() || !state) return;
      currentTank(state).driveDir = dir;
      tutorialDrove = true;
      synth.drive();
      advanceTutorial();
    };
    const up = () => {
      if (state && currentTank(state).human) currentTank(state).driveDir = 0;
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }

  setupPointerInput(canvas);
  lastTurnKey = '';
  syncBattleUi(true);
}

/* ---------------------------------------------------- pointer input */

function setupPointerInput(canvas: HTMLCanvasElement): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let mode: 'aim' | 'pan' | 'pinch' | null = null;
  let pinchDist = 0;
  let lastTap = 0;
  let moved = 0, originX = 0, originY = 0;

  const dist = () => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0;
    if (pointers.size === 2) {
      mode = 'pinch';
      renderer?.aimWide(false);
      if (refs) refs.finger.hidden = true;
      pinchDist = dist();
    } else if (pointers.size === 1) {
      originX=e.clientX;
      originY=e.clientY;
      const now = performance.now();
      if (now - lastTap < 300) {
        renderer?.resetView();
        lastTap = 0;
      } else {
        lastTap = now;
      }
      mode = canControl() ? 'aim' : 'pan';
      if (state && state.phase === 'flying') skipCinematic();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    moved += Math.abs(dx) + Math.abs(dy);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === 'pinch' && pointers.size === 2) {
      const d = dist();
      if (pinchDist > 0) renderer?.zoom(d / pinchDist);
      pinchDist = d;
      renderer?.pan(dx * 0.5, dy * 0.5);
    } else if (mode === 'pan') {
      renderer?.pan(dx, dy);
    } else if (mode === 'aim' && canControl() && state && renderer) {
      const tk = currentTank(state);
      // Screen-space vector from the first contact. Camera zoom cannot
      // move the aim point, and either thumb can start anywhere on the field.
      if (moved < 5) return;
      renderer.aimWide(true);
      const ddx = e.clientX - originX;
      const ddy = originY - e.clientY;
      if (Math.abs(ddx)>4) tk.facing = ddx >= 0 ? 1 : -1;
      const elevation = Math.round(Math.atan2(Math.max(0,ddy),Math.abs(ddx))*180/Math.PI);
      tk.angle = clearAngle(tk,state.terrain,elevation);
      const span = Math.min(220,innerWidth*0.41,innerHeight*0.38);
      tk.power = Math.max(10,Math.min(100,Math.round(100*Math.hypot(ddx,ddy)/span)));
      tutorialAimed = true;
      const f = refs!.finger;
      f.hidden = false;
      f.style.left = `${Math.max(62,Math.min(innerWidth-62,e.clientX))}px`;
      f.style.top = `${Math.max(4,e.clientY - 56)}px`;
      f.innerHTML = `<bdi dir="ltr">${tk.angle}° · ${tk.power}</bdi>`;
      syncAim(tk);
      advanceTutorial();
    }
  });

  const end = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    renderer?.aimWide(false);
    if (pointers.size === 0) {
      if (mode === 'aim' && refs) refs.finger.hidden = true;
      mode = null;
    } else if (pointers.size === 1) {
      mode = 'pan';
      pinchDist = 0;
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

/* ---------------------------------------------------- battle UI sync */

function battlePaused(): boolean {
  return paused || overlayKind === 'update';
}

function canControl(): boolean {
  if (!state || !refs || battlePaused() || resultShown) return false;
  if (state.phase !== 'aim') return false;
  const t = currentTank(state);
  return t.human && t.alive;
}

function canFire(): boolean {
  return canControl() && state !== null && currentTank(state).fallVy === null;
}

function turnKey(st: GameState): string {
  return `${st.turn}|${st.phase}|${st.order[st.turnIndex]}|${currentTank(st).fallVy !== null}|${battlePaused() ? 'p' : 'r'}`;
}

function syncRange(el: HTMLInputElement, value: number): void {
  if (el.valueAsNumber !== value) el.valueAsNumber = value;
  const min = Number(el.min);
  el.style.setProperty('--fill', (100 * (value - min) / (Number(el.max) - min)) + '%');
}

function syncAim(tank:Tank): void {
  if (!refs) return;
  syncRange(refs.angle, tank.angle);
  syncRange(refs.power, tank.power);
  refs.angleVal.textContent = `${tank.angle}°`;
  refs.powerVal.textContent = String(tank.power);

}

function syncBattleUi(force = false): void {
  if (!state || !refs) return;
  const st = state;
  const cur = currentTank(st);
  if (st.phase === 'aim') {
    const safe = clearAngle(cur,st.terrain,cur.angle);
    if (cur.angle !== safe) {cur.angle = safe; syncAim(cur);}
  }
  const key = turnKey(st);
  if (!force && key === lastTurnKey) {
    syncFuel();
    return;
  }
  lastTurnKey = key;
  const tank = currentTank(st);
  const human = tank.human;
  const aim = st.phase === 'aim';

  let pillText: string;
  let pillClass = 'turn-pill';
  if (st.phase === 'over') pillText = t(st.winner === 'draw' ? 'result.draw' : st.winner === 'enemy' ? 'result.lose' : 'result.win');
  else if (st.phase === 'flying') {
    pillText = t('battle.flying');
    pillClass += human ? '' : ' enemy';
  } else if (st.mode === 'hotseat') {
    pillText = t(`battle.turn.p${tank.id + 1}`);
    pillClass += tank.id === 0 ? '' : ' p2';
  } else if (human) pillText = t('battle.turn.your');
  else {
    pillText = st.mode === 'rumble' || tank.team === 0 ? nameFor(tank) : t('battle.turn.enemy');
    pillClass += ' enemy';
  }
  refs.turnPill.className = pillClass;
  const turnsLeft = st.goal === 'turns' && st.turnLimit !== null ? ` · ${t('battle.turnsLeft', { n: Math.max(0, st.turnLimit - st.playerTurns + 1) })}` : '';
  refs.turnPill.innerHTML = `${pillText} · <bdi dir="ltr">${t('battle.turnN', { n: st.turn })}</bdi>${turnsLeft}`;

  const windVal = refs.windChip.querySelector('b') as HTMLElement;
  const windSvg = refs.windChip.querySelector('svg') as SVGElement;
  windVal.textContent = Math.abs(st.wind).toFixed(1);
  windSvg.style.transform = st.wind < 0 ? 'scaleX(-1)' : 'none';
  windSvg.style.opacity = st.wind === 0 ? '0.3' : '1';

  const soundBtn = app.querySelector('.hud .icon-btn[data-action="sound-toggle"]') as HTMLElement | null;
  if (soundBtn) soundBtn.innerHTML = settings.sound ? ICON_SOUND_ON : ICON_SOUND_OFF;

  const editable = canControl();
  refs.fire.disabled = refs.weaponBtn.disabled = !canFire();
  refs.driveL.disabled = !editable || tank.fuel <= 0;
  refs.driveR.disabled = !editable || tank.fuel <= 0;
  refs.angle.disabled = !editable;
  refs.power.disabled = !editable;
  app.querySelectorAll('.fine-btn').forEach((b) => ((b as HTMLButtonElement).disabled = !editable));

  syncAim(tank);
  const wdef = WEAPONS[tank.weapon];
  const wname = settings.lang === 'he' ? wdef.he : wdef.en;
  const utility = tank.weapon === 'shield' || tank.weapon === 'emp';
  const ammoTxt = utility ? '⚡' : wdef.ammo === null ? '∞' : String(tank.ammo[tank.weapon] ?? 0);
  refs.weaponBtn.innerHTML = `
    <span class="weapon-dot" style="--wc:${wdef.color}">${weaponIcon(tank.weapon)}</span>
    <span class="weapon-meta"><strong>${wname}</strong><small>${t('battle.weapon')}</small></span>
    <span class="weapon-ammo"><bdi dir="ltr">${ammoTxt}</bdi></span>`;

  refs.fire.querySelector('span')!.textContent = st.phase === 'flying' ? t('battle.inFlight')
    : aim && !human ? t('battle.aiming') : t('battle.fire');
  refs.sliders.hidden = !slidersOpen;
  const hint = app.querySelector('.drag-hint') as HTMLElement | null;
  if (hint) hint.style.display = st.turn <= 2 && st.phase === 'aim' && tutorialStep < 0 ? '' : 'none';
  renderStrip();
  syncFuel();
}

function syncFuel(): void {
  if (!state || !refs) return;
  const tank = currentTank(state);
  const pct = Math.max(0, Math.min(100, (tank.fuel / tank.fuelMax) * 100));
  const color = tank.emp > 0 ? '#ff6b6b' : pct > 30 ? '#5aa8ff' : '#ffd166';
  for (const bar of refs.fuelBars) {
    bar.style.width = `${pct}%`;
    bar.style.background = color;
  }
}

function renderStrip(): void {
  if (!state || !refs) return;
  const st = state;
  const cur = st.order[st.turnIndex]!;
  const sides = st.mode === 'rumble' && st.teams;
  const roster = sides ? [...st.tanks].sort((a,b) => a.team - b.team) : st.tanks;
  refs.strip.innerHTML = roster.map((tk) => {
    const pct = Math.max(0, (tk.hp / tk.maxHp) * 100);
    const marker = st.mode === 'rumble' ? ['▲', '●', '■', '◆'][tk.marker] : '';
    const name = (marker ? marker + ' ' : '') + nameFor(tk);
    return `<div class="tank-chip ${sides ? (tk.team === 0 ? 'friendly' : 'opposing') : ''} ${tk.alive ? '' : 'dead'} ${tk.id === cur && st.phase !== 'over' ? 'current' : ''}">
      <div class="tc-top"><span class="tc-name" style="color:${tk.paint}">${name}</span><bdi dir="ltr" class="tc-hp">${tk.hp}</bdi></div>
      <div class="tc-bar"><i style="width:${pct}%;background:${pct > 55 ? '#4be0c0' : pct > 28 ? '#ffd166' : '#ff6b6b'}"></i></div>
    </div>`;
  }).join('');
}

/* ------------------------------------------------------------- overlays */

function showOverlay(kind: Exclude<OverlayKind, 'none'>, html: string, center = false): void {
  tutorialTimer.cancel();
  overlayKind = kind;
  if (kind === 'update' && screen === 'battle' && state) {
    const tank = currentTank(state);
    if (tank.human) {
      tank.driveDir = 0;
      tank.driveVel = 0;
    }
    synth.silenceBattle();
    saveBattle();
    syncBattleUi(true);
  }
  overlayRoot().innerHTML = `<div class="overlay ${kind === 'tutorial' ? 'coach' : ''} ${center ? 'center' : ''}" data-overlay="1">${html}</div>`;
}

// Tiny trajectory diagrams describe the payload without a second tap.
function weaponDiagram(id: WeaponId): string {
  const def = WEAPONS[id];
  const paths: Partial<Record<WeaponId,string>> = {
    roller:'M2 21Q19 -4 34 17L49 21L65 17',
    bouncer:'M2 21Q14 -11 29 21Q39 2 49 21Q56 12 64 21',
    mirv:'M2 21Q14 6 30 6Q38 6 45 21M30 6Q45 6 55 21M30 6Q55 6 66 21',
    funky:'M2 21Q13 -9 35 17Q43 2 54 21M35 17Q25 6 21 21',
    drill:'M2 19Q15 -9 37 13M37 13L31 25M37 13V25M37 13L44 25',
    digger:'M2 19Q24 -13 44 13V26',
    napalm:'M2 18Q18 -5 35 16L49 23L63 24M45 20l3-8 4 9 5-5 3 7',
    dirt:'M2 20Q19 -9 38 18M27 22Q43 1 59 22',
    shield:'M10 22A22 19 0 0 1 54 22M24 22h17',
    airstrike:'M12 2l3 19M26 2l3 19M40 2l3 19M54 2l3 19',
    emp:'M2 14h14l5-11 8 20 7-16 6 7h22',
    homing:'M2 20Q14 -7 31 12T58 14l-6-3m6 3-4 5',
  };
  return `<svg aria-hidden="true" width="62" height="26" viewBox="0 0 68 28" fill="none" stroke="${def.color}" stroke-width="2" stroke-linecap="round">
    <path opacity=".35" d="M1 22H66"/><path d="${paths[id] ?? 'M2 21Q26 -11 51 21'}"/>
    ${paths[id] ? '' : `<circle cx="51" cy="20" r="${Math.min(9,def.radius/12)}"/>`}
  </svg>`;
}

function showWeapons(): void {
  if (!state || !canFire()) return;
  const tank = currentTank(state);
  const cards = WEAPON_ORDER.map((w) => {
    const def = WEAPONS[w];
    const owned = def.ammo === null ? '∞' : String(tank.ammo[w] ?? 0);
    const empty = def.ammo !== null && (tank.ammo[w] ?? 0) <= 0;
    const name = settings.lang === 'he' ? def.he : def.en;
    const desc = settings.lang === 'he' ? def.descHe : def.descEn;
    return `<button class="weapon-card ${tank.weapon === w ? 'active' : ''}" data-action="weapon-pick" data-weapon="${w}" ${empty ? 'disabled' : ''}>
      <div class="wc-top"><span class="weapon-dot" style="--wc:${def.color}">${weaponIcon(w)}</span>${weaponDiagram(w)}<span class="wc-ammo"><bdi dir="ltr">${empty ? t('weapon.empty') : owned}</bdi></span></div>
      <div class="wc-name">${name}</div><div class="wc-bar" style="--wc:${def.color}"></div><div class="wc-desc">${desc}</div>
    </button>`;
  }).join('');
  showOverlay('weapons', `<div class="panel"><div class="sheet-head"><h2>${t('weapon.title')}</h2><button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('weapon.close')}</button></div><div class="weapon-grid">${cards}</div></div>`);
}

function showPause(): void {
  if (state && currentTank(state).human) currentTank(state).driveDir = 0;
  synth.silenceBattle();
  showOverlay('pause', `<div class="panel"><h2 style="text-align:center">${t('battle.paused')}</h2><div class="result-actions">
    <button class="btn btn-hot btn-block" data-action="resume">${t('battle.resume')}</button>
    <button class="btn btn-ghost btn-block" data-action="restart-battle">${t('battle.restart')}</button>
    <button class="btn btn-ghost btn-block" data-action="settings">${t('menu.settings')}</button>
    <button class="btn btn-ghost btn-block" data-action="quit-menu">${t('battle.quit')}</button>
  </div></div>`, true);
}

function settingsHTML(): string {
  const mv = Math.round((settings.musicVol ?? 0.7) * 100);
  const sv = Math.round((settings.sfxVol ?? 0.9) * 100);
  return `
    <div class="panel">
      <div class="sheet-head"><h2>${t('settings.title')}</h2><button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('settings.close')}</button></div>
      <div class="setting-row"><span>${t('settings.sound')}</span><button class="toggle ${settings.sound ? 'on' : ''}" data-action="toggle-sound">${settings.sound ? t('settings.on') : t('settings.off')}</button></div>
      <div class="setting-row"><span>${t('settings.music')}</span><input type="range" class="vol" data-vol="music" min="0" max="100" value="${mv}" aria-label="${t('settings.music')}" /></div>
      <div class="setting-row"><span>${t('settings.sfx')}</span><input type="range" class="vol" data-vol="sfx" min="0" max="100" value="${sv}" aria-label="${t('settings.sfx')}" /></div>
      <div class="setting-row"><span>${t('settings.haptics')}</span><button class="toggle ${settings.haptics ? 'on' : ''}" data-action="toggle-haptics">${settings.haptics ? t('settings.on') : t('settings.off')}</button></div>
      <div class="setting-row"><span>${t('settings.guide')}</span><button class="toggle ${settings.guide ? 'on' : ''}" data-action="toggle-guide">${settings.guide ? t('settings.on') : t('settings.off')}</button></div>
      <div class="setting-row"><span>${t('settings.reduce')}</span><button class="toggle ${settings.reduce ? 'on' : ''}" data-action="toggle-reduce">${settings.reduce ? t('settings.on') : t('settings.off')}</button></div>
      <div class="setting-row"><span>${t('settings.lang')}</span><div class="seg"><button class="${settings.lang === 'he' ? 'active' : ''}" data-action="set-lang" data-lang="he">עברית</button><button class="${settings.lang === 'en' ? 'active' : ''}" data-action="set-lang" data-lang="en">English</button></div></div>
    </div>`;
}
function showSettings(): void {
  showOverlay('settings', settingsHTML(), true);
  overlayRoot().querySelectorAll('[data-vol]').forEach((el) => {
    el.addEventListener('input', () => {
      const input = el as HTMLInputElement;
      const v = Number(input.value) / 100;
      if (input.dataset.vol === 'music') settings.musicVol = v;
      else settings.sfxVol = v;
      synth.setVolumes(settings.musicVol ?? 0.7, settings.sfxVol ?? 0.9);
      saveSettings();
    });
  });
}

function showHowto(): void {
  const items = ['howto.1', 'howto.2', 'howto.3', 'howto.4', 'howto.5'].map((k, i) => `<li><span class="num">${i + 1}</span><span>${t(k)}</span></li>`).join('');
  showOverlay('howto', `<div class="panel"><div class="sheet-head"><h2>${t('howto.title')}</h2><button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('settings.close')}</button></div><ul class="howto-list">${items}</ul><button class="btn btn-primary btn-block" data-action="close-overlay">${t('howto.close')}</button></div>`, true);
}

function showResult(): void {
  if (!state) return;
  const st = state;
  const winner = st.tanks.find(tk => tk.id === st.winnerTank);
  const player = st.mode === 'hotseat' && winner ? winner : st.tanks[0]!;
  const acc = player.shots > 0 ? Math.min(100, Math.round((player.hits / player.shots) * 100)) : 0;
  const isCampaign = st.mode === 'campaign';
  let titleKey = 'result.win';
  let titleClass = '';
  let sub = '';
  let reward: number | null = null;
  let stars = 0;

  if (isCampaign) {
    const me = st.tanks.find((tk) => tk.human) ?? st.tanks[0]!;
    if (st.winner === 'player') {
      const stage = CAMPAIGN_STAGES[Math.min(CAMPAIGN_STAGES.length, activeStage) - 1]!;
      const bonus = damageScrap(me.damage);
      reward = stage.reward + bonus;
      stars = stageStars(me.hp / me.maxHp, me.shots > 0 ? me.hits / me.shots : 0, stage.turnLimit ?? null, st.playerTurns);
      campaign.scrap += reward;
      campaign.wins += 1;
      campaign.battles += 1;
      campaign.stars[activeStage] = Math.max(campaign.stars[activeStage] ?? 0, stars);
      for (const w of WEAPON_ORDER) {
        if (WEAPONS[w].ammo === null) continue;
        campaign.ammo[w] = Math.max(0, me.ammo[w] ?? 0);
      }
      if (activeStage + 1 > CAMPAIGN_STAGES.length) campaign.done = true;
      else campaign.stage = activeStage + 1;
      saveCampaign();
      titleKey = 'result.win';
      sub = t('campaign.stage', { n: activeStage });
    } else {
      for (const w of WEAPON_ORDER) {
        if (WEAPONS[w].ammo === null) continue;
        campaign.ammo[w] = Math.max(0, me.ammo[w] ?? 0);
      }
      campaign.battles += 1;
      saveCampaign();
      titleKey = 'result.lose';
      titleClass = 'lose';
      sub = st.goal === 'turns' ? t('result.turnsOut') : st.goal === 'protect' && st.tower && st.tower.hp <= 0 ? t('result.towerLost') : t('result.lose');
    }
  } else if (st.mode === 'hotseat') {
    titleKey = st.winner === 'draw' ? 'result.draw' : `result.${st.winner}`;
    // Every hotseat player is human. A victory belongs to the winning seat.
  } else {
    const won = st.winner === 'player';
    titleKey = st.winner === 'draw' ? 'result.draw' : won ? 'result.win' : 'result.lose';
    titleClass = st.winner === 'enemy' ? 'lose' : '';
    if (st.mode === 'rumble' && !st.teams) {
      sub = winner ? t('result.winner', { name: nameFor(winner) }) : '';
    } else if (st.mode === 'duel') {
      sub = t('result.vs', { name: nameFor(st.tanks[1]!) });
    }
    // Unlocks count real quick battles as well as campaign play, never practice.
    if (!tutorialBattle) {
      if (won) campaign.wins++;
      campaign.battles++;
      saveCampaign();
    }
  }

  const victory = st.winner === 'player' || (st.mode === 'hotseat' && st.winner !== 'draw');
  synth.setMood(victory ? 'win' : 'menu');
  if (victory) synth.victory();
  else synth.defeat();
  vibrate(victory ? [30, 40, 60] : 90, settings.haptics);
  clearBattleSave();

  const nextLabel = isCampaign && st.winner === 'player' && !campaign.done ? t('result.next') : isCampaign && st.winner === 'player' ? t('campaign.title') : t('result.rematch');
  const nextAction = isCampaign && st.winner === 'player' && !campaign.done ? 'result-next' : isCampaign && st.winner === 'player' ? 'open-campaign' : 'result-rematch';
  const starRow = isCampaign && st.winner === 'player' ? `<div class="result-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>` : '';

  showOverlay('result', `
    <div class="panel">
      <div class="result-title ${titleClass}">${t(titleKey)}</div>
      <div class="result-sub">${sub}</div>
      ${starRow}
      ${reward !== null ? `<div class="reward-line">${t('result.reward')}: <bdi dir="ltr">+${reward}</bdi></div>` : ''}
      <div class="stats-grid">
        <div class="stat"><span>${t('result.accuracy')}</span><b class="amber"><bdi dir="ltr">${acc}%</bdi></b></div>
        <div class="stat"><span>${t('result.damage')}</span><b class="amber"><bdi dir="ltr">${player.damage}</bdi></b></div>
        <div class="stat"><span>${t('result.shots')}</span><b><bdi dir="ltr">${player.shots}</bdi></b></div>
        <div class="stat"><span>${t('result.best')}</span><b><bdi dir="ltr">${player.bestShot}</bdi></b></div>
      </div>
      <div class="result-actions">
        <button class="btn btn-hot btn-block" data-action="${nextAction}">${nextLabel}</button>
        <div class="row">
          ${isCampaign && st.winner === 'player' ? `<button class="btn btn-ghost" data-action="result-shop">${t('result.shop')}</button>` : ''}
          <button class="btn btn-ghost" data-action="quit-menu">${t('result.menu')}</button>
        </div>
      </div>
    </div>`, true);
}

/* ------------------------------------------------------------- tutorial */

const TUTORIAL_KEYS = ['tutorial.drive', 'tutorial.aim', 'tutorial.wind', 'tutorial.fire'];

function showTutorialStep(): void {
  if (tutorialStep < 0 || tutorialStep >= TUTORIAL_KEYS.length) return;
  showOverlay('tutorial', `
    <div class="panel tutorial-card">
      <div class="tutorial-step"><bdi dir="ltr">${tutorialStep + 1}/${TUTORIAL_KEYS.length}</bdi></div>
      <p>${t(TUTORIAL_KEYS[tutorialStep]!)}</p>
      <div class="row">
        <button class="btn btn-ghost btn-sm" data-action="tutorial-skip">${t('tutorial.skip')}</button>
        <button class="btn btn-primary btn-sm" data-action="tutorial-next">${t('tutorial.next')}</button>
      </div>
    </div>`);
  if (tutorialStep === 2) tutorialTimer.schedule(() => {
    if (overlayKind === 'tutorial') { tutorialStep = 3; showTutorialStep(); }
  }, 2200);
}

function returnToBattle(): void {
  closeOverlay();
  if (tutorialStep >= 0 && !paused && !resultShown) showTutorialStep();
}

function aimed(): void {
  tutorialAimed = true;
  advanceTutorial();
}

function advanceTutorial(): void {
  if (tutorialStep < 0) return;
  // the wind card (step 2) never advances on a finger move — only Next or its timer
  const next = tutorialAdvance(tutorialStep, tutorialDrove, tutorialAimed);
  if (next !== tutorialStep) {
    tutorialStep = next;
    showTutorialStep();
  }
}

function finishTutorial(): void {
  tutorialStep = -1;
  tutorialTimer.cancel();
  closeOverlay();
  syncBattleUi(true);
  showToast(t('tutorial.done'));
}

/* ------------------------------------------------------------- actions */

function doFire(): void {
  if (!state || !canFire()) return;
  synth.unlock();
  const tank = currentTank(state);
  if (tank.weapon !== 'baby' && (tank.ammo[tank.weapon] ?? 0) <= 0) tank.weapon = 'baby';
  if (tank.weapon === 'shield' || tank.weapon === 'emp') {
    if (!fireWeapon(state, { weapon: tank.weapon })) return;
    vibrate(20, settings.haptics);
    lastTurnKey = '';
    syncBattleUi(true);
    return;
  }
  if (!fireWeapon(state, { weapon: tank.weapon })) return;
  vibrate(12, settings.haptics);
  lastTurnKey = '';
  syncBattleUi(true);
  if (tutorialStep >= 0) finishTutorial();
}

function startCampaignStage(stageId: number): void {
  startBattle({ mode: 'campaign', stage: stageId, ammo: { ...campaign.ammo }, seed: (Math.random() * 0xffffffff) >>> 0 });
}

function saveBattle(): void {
  if (!state) return;
  const data = serializeBattle(state);
  try {
    if (data) localStorage.setItem('scorch.battle', JSON.stringify({ ...data, tutorial: tutorialBattle }));
  } catch {
    /* ignore */
  }
}
// A checkpoint already reflects shots spent and crates collected. Add only
// the newly paid round, once, even if the player resumes more than once.
function creditSuspendedBattle(weapon: WeaponId): void {
  try {
    const raw = localStorage.getItem('scorch.battle');
    if (!raw) return;
    const saved: SavedBattle = JSON.parse(raw);
    if (saved.mode !== 'campaign' || saved.stage !== campaign.stage) return;
    const ammo = saved.tanks.find(t => t.human)?.ammo;
    if (!ammo) return;
    ammo[weapon] = (ammo[weapon] ?? 0) + 1;
    localStorage.setItem('scorch.battle', JSON.stringify(saved));
  } catch {
    // A stale checkpoint must never overwrite the paid inventory on victory or defeat.
    clearBattleSave();
  }
}

function clearBattleSave(): void {
  try {
    localStorage.removeItem('scorch.battle');
  } catch {
    /* ignore */
  }
}

function handleAction(action: string, el: HTMLElement): void {
  synth.unlock();
  switch (action) {
    case 'lang-toggle':
      settings.lang = settings.lang === 'he' ? 'en' : 'he';
      saveSettings();
      applyLang();
      synth.click();
      rerender();
      break;
    case 'sound-toggle':
      settings.sound = !settings.sound;
      synth.enabled = settings.sound;
      saveSettings();
      if (settings.sound) synth.click();
      // in battle just swap the icon — rebuilding the scene leaks WebGL contexts
      if (screen === 'battle') syncBattleUi(true);
      else rerender();
      break;
    case 'toggle-sound':
      settings.sound = !settings.sound;
      synth.enabled = settings.sound;
      saveSettings();
      showSettings();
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
    case 'toggle-reduce':
      settings.reduce = !settings.reduce;
      saveSettings();
      showSettings();
      break;
    case 'set-lang':
      settings.lang = el.dataset.lang as Lang;
      saveSettings();
      applyLang();
      rerender();
      if (screen === 'battle') showSettings();
      break;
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
    case 'pick-tanks':
      quickTanks = Number(el.dataset.n) || 4;
      if (quickTanks < 4) quickTeams = false;
      synth.click();
      renderMenu();
      break;
    case 'pick-teams':
      quickTeams = el.dataset.v === '1';
      synth.click();
      renderMenu();
      break;
    case 'pick-arena':
      quickArena = el.dataset.a as ArenaId;
      synth.click();
      renderMenu();
      break;
    case 'pick-wind':
      quickWind = el.dataset.w as WindStrength;
      synth.click();
      renderMenu();
      break;
    case 'start-quick':
      menuPanel = 'main';
      synth.click();
      startBattle({
        mode: quickMode,
        difficulty: quickDiff,
        stage: 4,
        arena: quickArena,
        wind: quickWind,
        ...quickRoster(quickMode, quickTanks, quickTeams),
      });
      break;
    case 'open-hotseat':
      synth.click();
      showOverlay('hotseat', `<div class="panel"><div class="sheet-head"><h2>${t('menu.hotseat')}</h2><button class="btn btn-ghost btn-sm" data-action="close-overlay">${t('common.close')}</button></div>
        <p class="panel-sub">${t('menu.hotseat.desc')}</p>
        <div class="field-label">${t('mode.players')}</div>
        <div class="chips">${[2, 3, 4].map((n) => `<button class="chip ${hotseatPlayers === n ? 'active' : ''}" data-action="hotseat-pick" data-n="${n}">${n}</button>`).join('')}</div>
        <div style="height:14px"></div><button class="btn btn-hot btn-block" data-action="hotseat-start">${t('menu.start')}</button></div>`, true);
      break;
    case 'hotseat-pick':
      // tapping a number only selects; the Start button begins the battle
      hotseatPlayers = Number(el.dataset.n) || 2;
      synth.click();
      handleAction('open-hotseat', app);
      break;
    case 'hotseat-start':
      synth.click();
      startBattle({ mode: 'hotseat', stage: 4, arena: quickArena, hotseatPlayers });
      break;
    case 'continue-battle': {
      synth.click();
      try {
        const raw = localStorage.getItem('scorch.battle');
        if (raw) {
          const saved = JSON.parse(raw);
          state = deserializeBattle(saved);
          tutorialBattle = saved.tutorial === true;
          activeMode = state.mode;
          activeStage = state.stage;
          screen = 'battle';
          resultShown = false;
          paused = false;
          renderBattle();
        }
      } catch {
        clearBattleSave();
        renderMenu();
      }
      break;
    }
    case 'open-tanks':
      synth.click();
      showTanks();
      break;
    case 'pick-class':
      campaign.tankClass = el.dataset.c as TankClassId;
      saveCampaign();
      synth.click();
      showTanks();
      break;
    case 'pick-paint':
      campaign.paint = el.dataset.p as string;
      saveCampaign();
      synth.click();
      showTanks();
      break;
    case 'open-campaign':
      synth.click();
      renderCampaign();
      break;
    case 'camp-play':
      synth.click();
      if (campaign.done) renderCampaign();
      else startCampaignStage(el.dataset.stage ? Number(el.dataset.stage) : campaign.stage);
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
      // restart the campaign but keep wins, unlocked tanks and paint
      campaign = resetCampaignProgress(campaign);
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
      creditSuspendedBattle(w);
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
      else returnToBattle();
      break;
    case 'battle-pause':
      if (!state || resultShown) break;
      paused = true;
      saveBattle();
      synth.click();
      showPause();
      lastTurnKey = '';
      syncBattleUi(true);
      break;
    case 'resume':
      paused = false;
      synth.click();
      returnToBattle();
      lastTurnKey = '';
      syncBattleUi(true);
      presentUpdate();
      break;
    case 'restart-battle':
      paused = false;
      synth.click();
      startBattle({ tutorial: tutorialBattle, ...(state ? repeatOptions(state) : { mode: activeMode, difficulty: quickDiff, stage: activeStage, arena: quickArena, hotseatPlayers }), ammo: activeMode === 'campaign' ? { ...campaign.ammo } : activeAmmo });
      break;
    case 'quit-menu':
      paused = false;
      synth.click();
      renderMenu();
      presentUpdate();
      break;
    case 'weapon-open':
      synth.click();
      showWeapons();
      break;
    case 'weapon-pick': {
      const w = el.dataset.weapon as WeaponId;
      if (!state || !canFire() || !WEAPONS[w]) break;
      synth.click();
      if (w === 'shield' || w === 'emp') {
        if (tutorialStep >= 0) finishTutorial();
        else closeOverlay();
        if (fireWeapon(state, { weapon: w })) {
          vibrate(20, settings.haptics);
          lastTurnKey = '';
          syncBattleUi(true);
        }
        break;
      }
      currentTank(state).weapon = w;
      returnToBattle();
      lastTurnKey = '';
      syncBattleUi(true);
      break;
    }
    case 'map':
      el.setAttribute('aria-pressed',String(renderer?.toggleMap()));
      synth.click();
      break;
    case 'facing':
      if (!state || !canControl()) break;
      currentTank(state).facing = currentTank(state).facing === 1 ? -1 : 1;
      synth.click();
      lastTurnKey = '';
      syncBattleUi(true);
      break;
    case 'angle-minus':
    case 'angle-plus':
    case 'power-minus':
    case 'power-plus': {
      if (!state || !canControl()) break;
      const tk = currentTank(state);
      const d = action.endsWith('plus') ? 1 : -1;
      if (action.startsWith('angle')) tk.angle = Math.max(0, Math.min(90, tk.angle + d));
      else tk.power = Math.max(10, Math.min(100, tk.power + d));
      aimed();
      synth.turret();
      lastTurnKey = '';
      syncBattleUi(true);
      break;
    }
    case 'toggle-sliders':
      slidersOpen = !slidersOpen;
      synth.click();
      lastTurnKey = '';
      syncBattleUi(true);
      break;
    case 'fire':
      doFire();
      break;
    case 'result-rematch':
      synth.click();
      startBattle({ tutorial: tutorialBattle, ...(state ? repeatOptions(state) : { mode: activeMode, difficulty: quickDiff, stage: activeStage, arena: quickArena, hotseatPlayers }), ammo: activeMode === 'campaign' ? { ...campaign.ammo } : activeAmmo });
      break;
    case 'result-next':
      synth.click();
      startCampaignStage(campaign.stage);
      break;
    case 'result-shop':
      synth.click();
      renderShop();
      break;
    case 'tutorial-start':
      synth.click();
      startBattle({ mode: 'duel', difficulty: 'easy', stage: 4, tutorial: true });
      break;
    case 'tutorial-next':
      tutorialStep++;
      if (tutorialStep >= TUTORIAL_KEYS.length) finishTutorial();
      else showTutorialStep();
      break;
    case 'tutorial-skip':
      finishTutorial();
      break;
    case 'update-install': {
      const bridge = nativeBridge();
      if (!bridge || !pendingUpdate) break;
      let res: string | void;
      try {
        res = bridge.downloadAndInstall(pendingUpdate.apkUrl, pendingUpdate.sha256, pendingUpdate.signerSha256);
      } catch (err) {
        showUpdateError(String(err));
        break;
      }
      if (res && res !== 'ok') showUpdateError(String(res));
      else {
        pendingUpdate = null;
        dismissUpdate();
        showToast(t('update.downloading'));
      }
      break;
    }
    case 'update-later':
      // dismiss for now: clear the pending offer and any retry timer so it does
      // not pop back up; the next real check (10 min / foreground) may offer again
      pendingUpdate = null;
      pendingWebVersion = null;
      updateTimer.cancel();
      webTimer.cancel();
      dismissUpdate();
      break;
    case 'web-reload':
      location.reload();
      break;
    default:
      break;
  }
}

function rerender(): void {
  if (screen === 'menu') renderMenu();
  else if (screen === 'campaign') renderCampaign();
  else if (screen === 'shop') renderShop();
  else {
    renderBattle();
    if (paused) showPause();
  }
}

/* ------------------------------------------------------------- listeners */

app.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!target || (target as HTMLButtonElement).disabled) return;
  handleAction(target.dataset.action!, target);
});

document.addEventListener('click', (e) => {
  const ov = (e.target as HTMLElement).closest<HTMLElement>('.overlay');
  if (!ov) return;
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (target) {
    if (!(target as HTMLButtonElement).disabled) handleAction(target.dataset.action!, target);
    return;
  }
  if (e.target === ov && !paused && !resultShown) winHooks.__scorchBack?.();
});

const keysDown = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (winHooks.__scorchBack?.()) e.preventDefault();
    return;
  }
  if (!state || screen !== 'battle') return;
  if (e.key.toLowerCase() === 'p' && !resultShown) {
    e.preventDefault();
    if (paused || (overlayOpen() && overlayKind !== 'tutorial')) winHooks.__scorchBack?.();
    else handleAction('battle-pause', app);
    return;
  }
  if ((overlayOpen() && overlayKind !== 'tutorial') || !canControl()) return;
  if (e.target instanceof HTMLInputElement && e.target.type === 'range' && e.key.startsWith('Arrow')) return;
  const tank = currentTank(state);
  let handled = true;
  switch (e.key) {
    case 'a':
    case 'A':
    case 'ArrowLeft':
      if (e.key === 'ArrowLeft') tank.power = Math.min(100, tank.power + (e.shiftKey ? 5 : 1));
      else {
        tank.driveDir = -1;
        tutorialDrove = true;
        advanceTutorial();
      }
      break;
    case 'd':
    case 'D':
    case 'ArrowRight':
      if (e.key === 'ArrowRight') tank.power = Math.max(10, tank.power - (e.shiftKey ? 5 : 1));
      else {
        tank.driveDir = 1;
        tutorialDrove = true;
        advanceTutorial();
      }
      break;
    case 'ArrowUp':
      tank.angle = Math.min(90, tank.angle + (e.shiftKey ? 5 : 1));
      break;
    case 'ArrowDown':
      tank.angle = Math.max(0, tank.angle - (e.shiftKey ? 5 : 1));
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
    if (e.key.startsWith('Arrow')) aimed();
    e.preventDefault();
    keysDown.add(e.key);
    lastTurnKey = '';
    syncBattleUi(true);
  }
});
window.addEventListener('keyup', (e) => {
  keysDown.delete(e.key);
  if (!state || screen !== 'battle') return;
  const tk = currentTank(state);
  if (!tk.human) return;
  if ((e.key === 'a' || e.key === 'A') && tk.driveDir === -1) tk.driveDir = 0;
  if ((e.key === 'd' || e.key === 'D') && tk.driveDir === 1) tk.driveDir = 0;
});

window.addEventListener('resize', () => renderer?.resize());

/* ---------------------------------------------------------------- frame */

let lastTs = 0;
let timeScale = 1;
let slowmoLeft = 0;
let approach: GameState['projectile'] = null;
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
  const incoming = state?.projectile;
  if (state && incoming && incoming !== approach && !battlePaused() && incoming.vy>0 &&
      state.tanks.some(t => t.alive && t.id!==incoming.owner &&
        Math.hypot(incoming.x+incoming.vx*0.11-t.x,incoming.y+incoming.vy*0.11-t.y+14)<30)) {
    approach = incoming;
    triggerSlowmo(0.17);
  }
  if (slowmoLeft > 0) {
    slowmoLeft -= dt;
    timeScale = 0.28;
    if (slowmoLeft <= 0) timeScale = 1;
  } else {
    timeScale += (1 - timeScale) * Math.min(1, dt * 8);
  }
  if (state && renderer && screen === 'battle') {
    if (!battlePaused() && !resultShown) update(state, dt * timeScale);
    const evs = state.events.splice(0);
    renderer.handleEvents(evs, state);
    processEvents(evs);
    const cur = currentTank(state);
    const throttle = Math.min(1, Math.abs(cur.driveVel) / TANK_CLASSES[cur.cls].speed);
    if (!battlePaused() && !resultShown && !document.hidden) {
      synth.setEngine(throttle, Math.abs(cur.driveVel));
      synth.setWind(state.wind);
    }
    syncBattleUi();
    renderer.draw(state, {
      preview: settings.guide,
      alpha: state.acc / (1 / 120),
      reduceMotion: reduceMotionMQ.matches || !!settings.reduce,
      nameFor,
    });
    updateFoeIndicator();
    if (refs && (ts >= mapDue || ts < mapDue-100)) {
      drawMap(refs.map,state);
      mapDue=ts+80;
    }
    if (state.phase === 'over' && state.winner && !resultShown) {
      resultShown = true;
      showResult();
      lastTurnKey = '';
      syncBattleUi(true);
    }
  }
  requestAnimationFrame(frame);
}

let mapDue = 0;
function drawMap(c:CanvasRenderingContext2D, st:GameState): void {
  c.clearRect(0,0,360,84);
  const x=(v:number)=>8+v*344/WORLD.w;
  const y=(v:number)=>14+v*0.1;
  c.beginPath();
  c.moveTo(8,84);
  for (let i=0;i<st.terrain.cols;i+=3) c.lineTo(x(i*WORLD.step),y(st.terrain.y(i*WORLD.step)));
  c.lineTo(352,84);
  c.fillStyle='#eeb47b50';
  c.fill();
  c.strokeStyle='#ffdaa1';
  c.lineWidth=2;
  c.stroke();
  for(const t of st.tanks) if(t.alive) {
    c.fillStyle=t.paint;
    c.strokeStyle=t===currentTank(st)?'#fff':'#141120';
    c.lineWidth=3;
    c.beginPath();
    c.ellipse(x(t.x),y(t.y)-11,13,8,0,0,2*Math.PI);
    c.fill();
    c.stroke();
  }
  c.fillStyle = '#fff';
  for (let i = -1; i < st.extra.length; i++) {
    const shot = i < 0 ? st.projectile : st.extra[i];
    if (shot) c.fillRect(x(shot.x)-4, Math.max(0,y(shot.y)-4), 8, 8);
  }
}

function updateFoeIndicator(): void {
  const el = app.querySelector('.foe-indicator') as HTMLElement | null;
  if (!el || !state || !renderer) return;
  const cur = currentTank(state);
  const foes = state.tanks.filter((o) => o.alive && o.team !== cur.team);
  if (foes.length === 0 || state.phase !== 'aim' || slidersOpen) {
    el.hidden = true;
    return;
  }
  foes.sort((a, b) => Math.abs(a.x - cur.x) - Math.abs(b.x - cur.x));
  const foe = foes[0]!;
  const s = renderer.worldToScreen(foe.x, foe.y - 20);
  const w = window.innerWidth;
  if (s.x > 20 && s.x < w - 20) {
    el.hidden = true;
    return;
  }
  const left = s.x <= 20;
  const dist = Math.round(Math.abs(foe.x - cur.x));
  if (!el.hidden && el.dataset.range === foe.id+'|'+dist+'|'+left) return;
  el.dataset.range = foe.id+'|'+dist+'|'+left;
  el.hidden = false;
  el.style.left = left ? 'calc(8px + var(--safe-left))' : 'auto';
  el.style.right = left ? 'auto' : 'calc(8px + var(--safe-right))';
  el.innerHTML = `${left ? '‹' : '›'} <span>${nameFor(foe)}</span> <bdi dir="ltr">${dist}</bdi>`;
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
        stripDirty = true;
        break;
      case 'emp':
      case 'airstrike':
        synth.fire(ev.type);
        break;
      case 'explode':
        synth.explode(ev.radius, ev.weapon);
        vibrate(ev.radius > 80 ? [18, 30, 22] : 14, settings.haptics);
        if (state.tanks.some((tk) => tk.alive && Math.hypot(tk.x - ev.x, tk.y - 14 - ev.y) < 46)) triggerSlowmo(0.35);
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
      case 'bonus': {
        const salvo = ev.kind === 'salvo';
        if (state.tanks[ev.tankId].human && (salvo || settings.guide)) {
          synth.pickup();
          showToast(settings.lang === 'he'
            ? salvo ? 'פגיעה כפולה · טיל נוסף' : 'כמעט! מסלול ארוך יותר בתור הבא'
            : salvo ? 'Combo · +1 missile' : 'Close call! Longer guide next turn');
        }
        break;
      }
      case 'fall':
        synth.landing();
        break;
      case 'burn':
      case 'lava':
        synth.damage();
        stripDirty = true;
        break;
      case 'turn':
        synth.turn();
        saveBattle();
        break;
      case 'wind':
        break;
      default:
        break;
    }
  }
  if (stripDirty) renderStrip();
}

/* ----------------------------------------------------------------- toast */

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

/* --------------------------------------------------------------- updates */

function dismissUpdate(): void {
  closeOverlay();
  if (paused) showPause(); // Backgrounding during an offer still requires Resume.
  if (screen === 'battle') syncBattleUi(true);
}

function showUpdateDialog(m: VersionManifest): void {
  const notes = pickUpdateNotes(m, settings.lang)
    .map((line) => `<li><span class="num">✦</span><span>${escapeHtml(line)}</span></li>`)
    .join('');
  const author = typeof m.author === 'string' ? escapeHtml(m.author) : '';
  const versionName = escapeHtml(m.versionName);
  showOverlay('update', `
    <div class="panel">
      <div class="sheet-head"><h2>${t('update.title')}</h2><span class="pill amber">${t('update.inApp')}</span></div>
      <p class="panel-sub">${t('update.version', { v: versionName, c: m.versionCode })}${author ? ` · ${author}` : ''}</p>
      ${notes ? `<ul class="howto-list">${notes}</ul>` : ''}
      <div class="result-actions">
        <button class="btn btn-hot btn-block" data-action="update-install">${t('update.install')}</button>
        <button class="btn btn-ghost btn-block" data-action="update-later">${t('update.later')}</button>
      </div>
    </div>`, true);
}

function showUpdateError(reason: string): void {
  showOverlay('update', `
    <div class="panel">
      <div class="sheet-head"><h2>${t('update.title')}</h2></div>
      <p class="panel-sub">${t('update.failed', { reason: escapeHtml(reason) })}</p>
      <div class="result-actions">
        <button class="btn btn-hot btn-block" data-action="update-install">${t('update.install')}</button>
        <button class="btn btn-ghost btn-block" data-action="update-later">${t('update.later')}</button>
      </div>
    </div>`, true);
}

/** Show a pending update only when no other window is open and no shell is
 *  flying. One retry timer at most; "Later" clears the pending update. */
function presentUpdate(): void {
  if (!pendingUpdate) return;
  const flying = !!state && state.phase === 'flying';
  if (!canPresentUpdate({ screen, overlayOpen: overlayOpen(), paused, resultShown, flying })) {
    updateTimer.schedule(presentUpdate, 2000);
    return;
  }
  updateTimer.cancel();
  showUpdateDialog(pendingUpdate);
}

function checkNativeUpdate(): void {
  if (!nativeBridge()) return;
  if (state && state.phase === 'flying') {
    updateTimer.schedule(checkNativeUpdate, 1500);
    return;
  }
  void checkForUpdate().then((res) => {
    if (res.status === 'update' && res.manifest && typeof res.manifest.versionName === 'string' && res.manifest.versionName.trim()) {
      pendingUpdate = res.manifest;
      presentUpdate();
    }
  });
}

function presentWebUpdate(): void {
  if (!pendingWebVersion) return;
  const flying = !!state && state.phase === 'flying';
  if (!canPresentUpdate({ screen, overlayOpen: overlayOpen(), paused, resultShown, flying })) {
    webTimer.schedule(presentWebUpdate, 5000);
    return;
  }
  webTimer.cancel();
  showOverlay('update', `
    <div class="panel">
      <div class="sheet-head"><h2>${t('update.webReload')}</h2><span class="pill amber"><bdi dir="ltr">v${escapeHtml(pendingWebVersion)}</bdi></span></div>
      <div class="result-actions">
        <button class="btn btn-hot btn-block" data-action="web-reload">${t('update.reload')}</button>
        <button class="btn btn-ghost btn-block" data-action="update-later">${t('update.later')}</button>
      </div>
    </div>`, true);
}

function checkWebUpdate(): void {
  if (nativeBridge()) return;
  fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((m: { version?: string } | null) => {
      if (m && typeof m.version === 'string' && m.version !== APP_VERSION) {
        pendingWebVersion = m.version;
        presentWebUpdate();
      }
    })
    .catch(() => {});
}

function showWhatsNew(): void {
  const items = WHATS_NEW[settings.lang].map((line) => `<li><span class="num">✦</span><span>${line}</span></li>`).join('');
  showOverlay('whatsnew', `
    <div class="panel">
      <div class="sheet-head"><h2>${t('whatsnew.title', { v: APP_VERSION })}</h2><span class="pill amber"><bdi dir="ltr">v${APP_VERSION}</bdi></span></div>
      <p class="panel-sub">${t('whatsnew.sub')}</p>
      <ul class="howto-list">${items}</ul>
      <button class="btn btn-primary btn-block" data-action="close-overlay">${t('whatsnew.cta')}</button>
    </div>`, true);
}

/* ------------------------------------------------------------------ boot */

const winHooks = window as unknown as { __scorchBack?: () => boolean; __scorchBackground?: () => void };
winHooks.__scorchBack = () => {
  const action = backAction({ screen, overlay: overlayKind, paused, resultShown, quick: menuPanel === 'quick' });
  switch (action) {
    case 'none':
      return false;
    case 'quit-menu':
      handleAction('quit-menu', app);
      return true;
    case 'resume':
      handleAction('resume', app);
      return true;
    case 'show-pause':
      showPause();
      return true;
    case 'tutorial-skip':
      handleAction('tutorial-skip', app);
      return true;
    case 'update-later':
      handleAction('update-later', app);
      return true;
    case 'battle-pause':
      handleAction('battle-pause', app);
      return true;
    case 'menu-main':
      menuPanel = 'main';
      renderMenu();
      return true;
    case 'close-overlay':
      returnToBattle();
      return true;
    default:
      return false;
  }
};
winHooks.__scorchBackground = () => {
  synth.suspend();
  saveBattle();
  if (screen === 'battle' && state && !paused && !resultShown && state.phase !== 'over') {
    paused = true;
    if (overlayKind !== 'update') showPause();
    lastTurnKey = '';
    syncBattleUi(true);
  }
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    winHooks.__scorchBackground?.();
  } else {
    synth.resume();
    checkNativeUpdate();
    checkWebUpdate();
  }
});

applyLang();
renderMenu();
window.setTimeout(checkNativeUpdate, 700);
window.setTimeout(checkWebUpdate, 1200);
// re-check every 10 minutes while visible (the checks themselves defer mid-shot)
window.setInterval(() => {
  if (!document.hidden) {
    checkNativeUpdate();
    checkWebUpdate();
  }
}, 10 * 60 * 1000);
try {
  const seen = localStorage.getItem('scorch.seenVersion');
  if (seen && seen !== APP_VERSION) {
    localStorage.setItem('scorch.seenVersion', APP_VERSION);
    showWhatsNew();
  } else if (!seen) {
    localStorage.setItem('scorch.seenVersion', APP_VERSION);
  }
} catch {
  /* ignore */
}
requestAnimationFrame(frame);

if (import.meta.env.PROD && 'serviceWorker' in navigator && isSecureContext && !nativeBridge()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}