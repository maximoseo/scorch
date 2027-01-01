import type { GameEvent, GameState, Tank } from '../sim/game';
import { previewArc } from '../sim/game';
import { WORLD } from '../sim/terrain';
import { WEAPONS } from '../sim/weapons';

interface Particle {
  kind: 'smoke' | 'spark' | 'debris' | 'ring' | 'flash' | 'ember' | 'text';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  rot: number;
  vr: number;
  grav: number;
  text?: string;
}

interface Scorch {
  x: number;
  y: number;
  r: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
}

const SKY_STARS = 70;

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private scale = 1;
  private offX = 0;
  private offY = 0;
  private particles: Particle[] = [];
  private scorches: Scorch[] = [];
  private stars: Star[] = [];
  private shake = 0;
  private flash = 0;
  private time = 0;
  private tankFlash = new Map<number, number>();
  private ridgeFar: number[] = [];
  private ridgeNear: number[] = [];
  private seed = 1;
  private lastNow = 0;
  private previewCache: Array<{ x: number; y: number }> = [];

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    // Contain-fit the whole battlefield, letterboxed and centred.
    this.scale = Math.min(cw / WORLD.w, ch / WORLD.h);
    this.offX = (cw - WORLD.w * this.scale) / 2;
    this.offY = (ch - WORLD.h * this.scale) / 2;
  }

  /** Call when a new battlefield loads so stale debris/scorch clear. */
  reset(seed: number): void {
    this.seed = seed;
    this.particles = [];
    this.scorches = [];
    this.shake = 0;
    this.flash = 0;
    this.tankFlash.clear();
    const rnd = (n: number) => {
      let x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
      x = x - Math.floor(x);
      return x;
    };
    this.stars = Array.from({ length: SKY_STARS }, (_, i) => ({
      x: rnd(i * 3 + 1) * WORLD.w,
      y: rnd(i * 3 + 2) * WORLD.h * 0.5,
      r: 0.6 + rnd(i * 3 + 3) * 1.5,
      phase: rnd(i * 7) * Math.PI * 2,
    }));
    this.ridgeFar = Array.from({ length: 49 }, (_, i) => 150 + rnd(i + 100) * 70);
    this.ridgeNear = Array.from({ length: 49 }, (_, i) => 240 + rnd(i + 200) * 65);
  }

  handleEvents(events: GameEvent[], state: GameState): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'fire': {
          const def = WEAPONS[ev.weapon];
          this.spawnMuzzle(ev.x, ev.y, def.color);
          break;
        }
        case 'split':
          for (let i = 0; i < 10; i++) this.spawnSpark(ev.x, ev.y, '#ffd9e8', 90, 240);
          break;
        case 'explode': {
          const r = ev.radius;
          const big = r >= 90;
          this.shake = Math.max(this.shake, Math.min(26, 3 + r * 0.12));
          this.flash = Math.max(this.flash, big ? 0.75 : r > 55 ? 0.33 : 0.16);
          const sx = ev.x;
          const sy = Math.min(ev.y, state.terrain.y(ev.x));
          this.scorches.push({ x: sx, y: sy, r: r * 1.05 });
          if (this.scorches.length > 60) this.scorches.shift();
          const smokeN = Math.round(7 + r * 0.12);
          for (let i = 0; i < smokeN; i++) {
            const ang = Math.random() * Math.PI * 2;
            const sp = (0.3 + Math.random() * 0.8) * r * 0.9;
            this.particles.push({
              kind: 'smoke',
              x: ev.x + Math.cos(ang) * r * 0.15,
              y: ev.y + Math.sin(ang) * r * 0.1,
              vx: Math.cos(ang) * sp,
              vy: Math.sin(ang) * sp - r * 0.25,
              life: 0,
              maxLife: 0.9 + Math.random() * 1.1 + (r > 90 ? 0.7 : 0),
              size: 10 + Math.random() * (r * 0.22),
              color: r > 90 ? '#3a2b34' : '#4a3330',
              rot: Math.random() * 6,
              vr: (Math.random() - 0.5) * 0.4,
              grav: -10,
            });
          }
          const sparkN = Math.round(8 + r * 0.22);
          for (let i = 0; i < sparkN; i++) {
            this.spawnSpark(ev.x, ev.y, Math.random() < 0.5 ? '#ffd166' : '#ff7b3d', 140, 60 + r * 5.5);
          }
          const debrisN = Math.round(3 + r * 0.1);
          for (let i = 0; i < debrisN; i++) {
            const ang = -Math.PI * (0.15 + Math.random() * 0.7);
            const sp = 80 + Math.random() * (110 + r * 1.5);
            this.particles.push({
              kind: 'debris',
              x: ev.x + (Math.random() - 0.5) * r * 0.3,
              y: ev.y - 2,
              vx: Math.cos(ang) * sp,
              vy: Math.sin(ang) * sp,
              life: 0,
              maxLife: 0.9 + Math.random() * 0.9,
              size: 2.5 + Math.random() * 3.5,
              color: ['#6b4a3a', '#4d3330', '#8a5a3c'][Math.floor(Math.random() * 3)]!,
              rot: Math.random() * 6,
              vr: (Math.random() - 0.5) * 10,
              grav: 420,
            });
          }
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            life: 0,
            maxLife: 0.42,
            size: r * 0.2,
            color: r > 90 ? '#fff2c2' : '#ffcf8a',
            rot: 0,
            vr: 0,
            grav: 0,
          });
          this.particles.push({
            kind: 'flash',
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            life: 0,
            maxLife: r > 90 ? 0.32 : 0.18,
            size: r * 0.9,
            color: ev.weapon === 'napalm' ? '#ff9a2e' : '#fff1c9',
            rot: 0,
            vr: 0,
            grav: 0,
          });
          if (ev.weapon === 'napalm') {
            for (let i = 0; i < 12; i++) this.spawnEmber(ev.x + (Math.random() - 0.5) * r * 2, ev.y);
          }
          break;
        }
        case 'damage': {
          this.tankFlash.set(ev.tankId, this.time);
          this.particles.push({
            kind: 'text',
            x: ev.x + (Math.random() - 0.5) * 16,
            y: ev.y - 20,
            vx: 0,
            vy: -40,
            life: 0,
            maxLife: 1.15,
            size: ev.killed ? 26 : 17,
            color: ev.killed ? '#ff6b6b' : '#ffe0a3',
            rot: 0,
            vr: 0,
            grav: 0,
            text: ev.killed ? `-${ev.amount} ✕` : `-${ev.amount}`,
          });
          break;
        }
        case 'burn':
          for (let i = 0; i < 6; i++) this.spawnEmber(ev.x + (Math.random() - 0.5) * 24, ev.y);
          this.particles.push({
            kind: 'text',
            x: ev.x,
            y: ev.y - 22,
            vx: 0,
            vy: -34,
            life: 0,
            maxLife: 1,
            size: 15,
            color: '#ff9f43',
            rot: 0,
            vr: 0,
            grav: 0,
            text: '-9',
          });
          break;
        case 'shield': {
          const t = state.tanks[ev.tankId];
          if (t) {
            for (let i = 0; i < 16; i++) {
              const a = (i / 16) * Math.PI * 2;
              this.particles.push({
                kind: 'spark',
                x: t.x + Math.cos(a) * 26,
                y: t.y - 16 + Math.sin(a) * 26,
                vx: Math.cos(a) * 70,
                vy: Math.sin(a) * 70,
                life: 0,
                maxLife: 0.45,
                size: 2,
                color: '#4be0c0',
                rot: 0,
                vr: 0,
                grav: 0,
              });
            }
          }
          break;
        }
        case 'fall':
          for (let i = 0; i < 8; i++) this.spawnSpark(ev.x, ev.y, '#8a6a58', 90, 300);
          break;
        default:
          break;
      }
    }
  }

  private spawnMuzzle(x: number, y: number, color: string): void {
    for (let i = 0; i < 5; i++) {
      this.particles.push({
        kind: 'smoke',
        x,
        y,
        vx: (Math.random() - 0.5) * 45,
        vy: -20 - Math.random() * 35,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.35,
        size: 4 + Math.random() * 5,
        color: '#c7b8a8',
        rot: 0,
        vr: 0,
        grav: -12,
      });
    }
    for (let i = 0; i < 7; i++) {
      this.particles.push({
        kind: 'spark',
        x,
        y,
        vx: (Math.random() - 0.5) * 220,
        vy: -Math.random() * 180,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.22,
        size: 2,
        color,
        rot: 0,
        vr: 0,
        grav: 200,
      });
    }
    this.particles.push({
      kind: 'flash',
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.12,
      size: 26,
      color,
      rot: 0,
      vr: 0,
      grav: 0,
    });
    this.shake = Math.max(this.shake, 2.2);
  }

  private spawnSpark(x: number, y: number, color: string, base: number, maxSpeed: number): void {
    const ang = Math.random() * Math.PI * 2;
    const sp = base * 0.4 + Math.random() * maxSpeed;
    this.particles.push({
      kind: 'spark',
      x,
      y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp - 40,
      life: 0,
      maxLife: 0.3 + Math.random() * 0.55,
      size: 1.4 + Math.random() * 1.8,
      color,
      rot: 0,
      vr: 0,
      grav: 300,
    });
  }

  private spawnEmber(x: number, y: number): void {
    this.particles.push({
      kind: 'ember',
      x,
      y,
      vx: (Math.random() - 0.5) * 26,
      vy: -30 - Math.random() * 70,
      life: 0,
      maxLife: 0.5 + Math.random() * 0.7,
      size: 2 + Math.random() * 2.4,
      color: Math.random() < 0.5 ? '#ffb347' : '#ff6b35',
      rot: 0,
      vr: 0,
      grav: -40,
    });
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      p.life += dt;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.kind === 'smoke') {
        p.vx *= 1 - 0.6 * dt;
      }
    }
    this.particles = this.particles.filter((p) => p.life < p.maxLife);
    this.shake = Math.max(0, this.shake - dt * 34 - this.shake * dt * 3.5);
    this.flash = Math.max(0, this.flash - dt * 2.2);
  }

  private terrainPath(ctx: CanvasRenderingContext2D, terrain: GameState['terrain']): void {
    ctx.beginPath();
    ctx.moveTo(0, WORLD.h);
    for (let i = 0; i < terrain.cols; i++) {
      ctx.lineTo(i * WORLD.step, terrain.h[i]!);
    }
    ctx.lineTo(WORLD.w, WORLD.h);
    ctx.closePath();
  }

  draw(state: GameState, opts: { preview: boolean }): void {
    const now = performance.now() / 1000;
    const dt = this.lastNow ? Math.min(0.05, now - this.lastNow) : 0;
    this.lastNow = now;
    this.time += dt;
    this.updateParticles(dt);

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Extend sky above and earth below the logical world so letterboxing blends in.
    ctx.fillStyle = '#070b1d';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const worldTop = Math.max(0, this.offY);
    if (worldTop > 0) {
      const tg = ctx.createLinearGradient(0, 0, 0, worldTop);
      tg.addColorStop(0, '#040814');
      tg.addColorStop(1, '#070b1d');
      ctx.fillStyle = tg;
      ctx.fillRect(0, 0, this.canvas.width, worldTop);
    }
    const worldBot = this.offY + WORLD.h * this.scale;
    if (worldBot < this.canvas.height) {
      const bg = ctx.createLinearGradient(0, worldBot, 0, this.canvas.height);
      bg.addColorStop(0, '#0e0912');
      bg.addColorStop(0.6, '#09070f');
      bg.addColorStop(1, '#04060e');
      ctx.fillStyle = bg;
      ctx.fillRect(0, worldBot, this.canvas.width, this.canvas.height - worldBot);
    }

    const shakeX = this.shake ? (Math.random() - 0.5) * this.shake * 1.6 : 0;
    const shakeY = this.shake ? (Math.random() - 0.5) * this.shake * 1.3 : 0;
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offX + shakeX * this.scale, this.offY + shakeY * this.scale);

    this.drawSky(ctx, state);
    this.drawTerrain(ctx, state);
    this.drawFires(ctx, state);
    this.drawPreview(ctx, state, opts.preview);
    this.drawTanks(ctx, state);
    this.drawProjectiles(ctx, state);
    this.drawParticles(ctx);
    this.drawOverlay(ctx, state);
  }

  private drawSky(ctx: CanvasRenderingContext2D, state: GameState): void {
    const h = WORLD.h;
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.8);
    g.addColorStop(0, '#070b1d');
    g.addColorStop(0.38, '#24143a');
    g.addColorStop(0.68, '#7a2a44');
    g.addColorStop(0.88, '#d75b34');
    g.addColorStop(1, '#f08b4b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD.w, h);

    // Stars
    for (const s of this.stars) {
      const a = 0.35 + 0.45 * Math.abs(Math.sin(this.time * 0.7 + s.phase));
      ctx.globalAlpha = a * Math.max(0, 1 - s.y / (h * 0.55));
      ctx.fillStyle = '#ffe9c9';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Setting sun
    const sunX = WORLD.w * 0.72;
    const sunY = h * 0.58;
    const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 260);
    glow.addColorStop(0, 'rgba(255,196,120,0.55)');
    glow.addColorStop(0.35, 'rgba(255,140,90,0.22)');
    glow.addColorStop(1, 'rgba(255,140,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 280, sunY - 260, 560, 420);
    ctx.fillStyle = '#ffd48a';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,120,70,0.28)';
    ctx.beginPath();
    ctx.arc(sunX, sunY + 6, 74, 0, Math.PI * 2);
    ctx.fill();

    // Distant ridges
    const drawRidge = (heights: number[], baseY: number, color: string, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      const n = heights.length;
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * WORLD.w;
        ctx.lineTo(x, baseY - heights[i]! * 0.7);
      }
      ctx.lineTo(WORLD.w, h);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    drawRidge(this.ridgeFar, h * 0.78, '#2a1330', 0.75);
    drawRidge(this.ridgeNear, h * 0.86, '#1c0f24', 0.9);

    // Wind streaks
    if (Math.abs(state.wind) > 0.4) {
      const dir = Math.sign(state.wind);
      const count = Math.min(10, Math.ceil(Math.abs(state.wind)));
      ctx.strokeStyle = 'rgba(255,225,190,0.16)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < count; i++) {
        const y = 60 + ((i * 97 + this.seed * 13) % 240);
        const phase = (this.time * (0.25 + Math.abs(state.wind) * 0.04) + i * 0.37) % 1;
        const x = dir > 0 ? phase * (WORLD.w + 200) - 100 : WORLD.w + 100 - phase * (WORLD.w + 200);
        const len = 30 + Math.abs(state.wind) * 6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + dir * len * 0.5, y - 5, x + dir * len, y + 2);
        ctx.stroke();
      }
    }
  }

  private drawTerrain(ctx: CanvasRenderingContext2D, state: GameState): void {
    const terrain = state.terrain;
    this.terrainPath(ctx, terrain);
    const g = ctx.createLinearGradient(0, WORLD.h * 0.35, 0, WORLD.h);
    g.addColorStop(0, '#4a2c33');
    g.addColorStop(0.35, '#2d1a25');
    g.addColorStop(1, '#0e0912');
    ctx.fillStyle = g;
    ctx.fill();

    // Scorch marks clipped to the ground.
    ctx.save();
    this.terrainPath(ctx, terrain);
    ctx.clip();
    for (const s of this.scorches) {
      const sg = ctx.createRadialGradient(s.x, s.y, s.r * 0.1, s.x, s.y, s.r * 1.15);
      sg.addColorStop(0, 'rgba(8,5,10,0.82)');
      sg.addColorStop(0.6, 'rgba(12,7,12,0.4)');
      sg.addColorStop(1, 'rgba(12,7,12,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Rim light along the surface.
    ctx.beginPath();
    for (let i = 0; i < terrain.cols; i++) {
      const x = i * WORLD.step;
      const y = terrain.h[i]!;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(255,176,110,0.55)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,180,0.16)';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  private drawFires(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const fire of state.fires) {
      for (let i = 0; i < 5; i++) {
        const fx = fire.x + (i - 2) * 11;
        const fy = state.terrain.y(fx);
        const flick = Math.sin(this.time * 11 + i * 1.7 + fire.x) * 4;
        const fh = 18 + Math.abs(Math.sin(this.time * 9 + i * 2.3)) * 16;
        const fg = ctx.createLinearGradient(fx, fy, fx, fy - fh);
        fg.addColorStop(0, 'rgba(255,90,20,0.9)');
        fg.addColorStop(0.6, 'rgba(255,170,40,0.85)');
        fg.addColorStop(1, 'rgba(255,240,160,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(fx - 7, fy + 2);
        ctx.quadraticCurveTo(fx + flick * 0.5, fy - fh * 0.6, fx + flick, fy - fh);
        ctx.quadraticCurveTo(fx + 6, fy - fh * 0.5, fx + 7, fy + 2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawPreview(ctx: CanvasRenderingContext2D, state: GameState, enabled: boolean): void {
    if (!enabled || state.phase !== 'aim') return;
    const t = state.tanks[state.order[state.turnIndex]!]!;
    if (!t.human || t.weapon === 'shield') return;
    const arc = previewArc(state);
    this.previewCache = arc;
    ctx.save();
    for (let i = 0; i < arc.length; i++) {
      const p = arc[i]!;
      const a = 0.62 * (1 - i / (arc.length + 4));
      ctx.fillStyle = `rgba(255,214,140,${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawTanks(ctx: CanvasRenderingContext2D, state: GameState): void {
    const current = state.order[state.turnIndex]!;
    for (const tank of state.tanks) {
      this.drawTank(ctx, tank, tank.id === current && state.phase !== 'over');
    }
  }

  private drawTank(ctx: CanvasRenderingContext2D, tank: Tank, active: boolean): void {
    const x = tank.x;
    const y = tank.y;
    const flashAge = this.time - (this.tankFlash.get(tank.id) ?? -10);
    if (!tank.alive) {
      // Wreck
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1.28, 1.28);
      ctx.fillStyle = '#141017';
      ctx.beginPath();
      ctx.roundRect(-20, -12, 40, 12, 4);
      ctx.fill();
      ctx.fillStyle = '#2a2027';
      ctx.beginPath();
      ctx.roundRect(-13, -22, 18, 10, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,110,120,0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(4, -18);
      ctx.lineTo(20, -28);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (active && tank.human) {
      ctx.save();
      const pulse = 0.5 + 0.35 * Math.sin(this.time * 5);
      ctx.strokeStyle = `rgba(255,214,140,${pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y + 1, 42, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1.28, 1.28);
    if (flashAge < 0.18) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(0, -16, 30, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 27, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tracks
    ctx.fillStyle = '#16121b';
    ctx.beginPath();
    ctx.roundRect(-25, -10, 50, 12, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    for (let i = -20; i <= 16; i += 9) {
      ctx.fillRect(i, -8, 3, 8);
    }

    // Hull
    const hull = ctx.createLinearGradient(0, -22, 0, -6);
    hull.addColorStop(0, tank.color);
    hull.addColorStop(1, shadeColor(tank.color, -38));
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(-20, -8);
    ctx.lineTo(-15, -20);
    ctx.lineTo(14, -20);
    ctx.lineTo(21, -8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Turret + barrel
    const a = (tank.angle * Math.PI) / 180;
    const dir = tank.facing;
    ctx.save();
    ctx.translate(0, -22);
    ctx.fillStyle = shadeColor(tank.color, 25);
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.stroke();
    ctx.rotate(dir === 1 ? -a : Math.PI + a);
    const bg = ctx.createLinearGradient(0, -3, 34, 3);
    bg.addColorStop(0, '#f3e8d8');
    bg.addColorStop(1, '#9a8c7e');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(0, -3.2, 34, 6.4, 2);
    ctx.fill();
    ctx.fillStyle = shadeColor(tank.color, 15);
    ctx.beginPath();
    ctx.roundRect(24, -4.4, 8, 8.8, 2);
    ctx.fill();
    ctx.restore();

    // Shield bubble
    if (tank.shield) {
      const pulse = 0.55 + 0.25 * Math.sin(this.time * 6 + tank.id);
      const sg = ctx.createRadialGradient(0, -18, 12, 0, -18, 40);
      sg.addColorStop(0, 'rgba(75,224,192,0.02)');
      sg.addColorStop(0.7, `rgba(75,224,192,${0.16 * pulse})`);
      sg.addColorStop(1, `rgba(140,255,235,${0.5 * pulse})`);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, -18, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(140,255,235,${0.65 * pulse})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();

    // Health bar + callsign above the tank.
    const barW = 68;
    const bx = x - barW / 2;
    const by = y - 62;
    ctx.fillStyle = 'rgba(8,8,14,0.78)';
    ctx.beginPath();
    ctx.roundRect(bx - 2, by - 2, barW + 4, 11, 5);
    ctx.fill();
    const pct = Math.max(0, tank.hp / tank.maxHp);
    const hpColor = pct > 0.55 ? '#5ee6a8' : pct > 0.28 ? '#ffd166' : '#ff6b6b';
    ctx.fillStyle = hpColor;
    ctx.beginPath();
    ctx.roundRect(bx, by, Math.max(3, barW * pct), 7, 3);
    ctx.fill();
    ctx.font = '800 20px Rubik, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(8,6,14,0.75)';
    ctx.strokeText(tank.callsign, x, by - 8);
    ctx.fillStyle = tank.human ? 'rgba(255,240,210,0.96)' : 'rgba(255,196,186,0.9)';
    ctx.fillText(tank.callsign, x, by - 8);
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, state: GameState): void {
    const list = [] as NonNullable<GameState['projectile']>[];
    if (state.projectile) list.push(state.projectile);
    for (const p of state.extra) list.push(p);
    for (const p of list) {
      const def = WEAPONS[p.weapon];
      // trail
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < p.trail.length; i++) {
        const a = p.trail[i - 1]!;
        const b = p.trail[i]!;
        const t = i / p.trail.length;
        ctx.strokeStyle = def.color;
        ctx.globalAlpha = 0.08 + t * 0.45;
        ctx.lineWidth = (p.small ? 1.2 : 2.2) * (0.4 + t * 0.8);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
      const r = p.small ? 3.2 : 5;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.32, def.color);
      g.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      const inv = 1 - t;
      if (p.kind === 'smoke') {
        ctx.globalAlpha = 0.34 * inv;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.55 + t * 1.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.globalAlpha = Math.max(0, inv);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
        ctx.stroke();
      } else if (p.kind === 'debris') {
        ctx.globalAlpha = Math.max(0, inv * 1.1);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      } else if (p.kind === 'ring') {
        ctx.globalAlpha = Math.max(0, inv * 0.8);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.5 * inv + 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size + t * p.size * 7.5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'flash') {
        ctx.globalAlpha = Math.max(0, inv * 0.85);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
        g.addColorStop(0, p.color);
        g.addColorStop(1, 'rgba(255,180,80,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'ember') {
        ctx.globalAlpha = Math.max(0, inv);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + inv * 0.7), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'text') {
        ctx.globalAlpha = Math.max(0, Math.min(1, inv * 1.6));
        ctx.font = `800 ${p.size}px Rubik, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(10,6,12,0.8)';
        ctx.strokeText(p.text ?? '', p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text ?? '', p.x, p.y);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, _state: GameState): void {
    // Soft vignette keeps focus on the battlefield.
    const v = ctx.createRadialGradient(
      WORLD.w / 2,
      WORLD.h / 2,
      WORLD.h * 0.3,
      WORLD.w / 2,
      WORLD.h / 2,
      WORLD.w * 0.68,
    );
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(4,3,10,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, WORLD.w, WORLD.h);
    const sideFade = 100;
    const lf = ctx.createLinearGradient(0, 0, sideFade, 0);
    lf.addColorStop(0, 'rgba(7,11,29,0.92)');
    lf.addColorStop(1, 'rgba(7,11,29,0)');
    ctx.fillStyle = lf;
    ctx.fillRect(0, 0, sideFade, WORLD.h);
    const rf = ctx.createLinearGradient(WORLD.w - sideFade, 0, WORLD.w, 0);
    rf.addColorStop(0, 'rgba(7,11,29,0)');
    rf.addColorStop(1, 'rgba(7,11,29,0.92)');
    ctx.fillStyle = rf;
    ctx.fillRect(WORLD.w - sideFade, 0, sideFade, WORLD.h);
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255,244,220,${Math.min(0.85, this.flash)})`;
      ctx.fillRect(0, 0, WORLD.w, WORLD.h);
    }
  }

  get preview(): Array<{ x: number; y: number }> {
    return this.previewCache;
  }
}

function shadeColor(hex: string, amt: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

export { lerp };
