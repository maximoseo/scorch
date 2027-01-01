import { RunningGear } from './runningGear';
import { clearAngle } from '../sim/contact';
import * as THREE from 'three';
import { cutaway, skyNoise, skyFragment } from './surface';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ARENAS, type ArenaId } from '../sim/arenas';
import type { GameEvent, GameState, Projectile, Tank } from '../sim/game';
import { previewArc } from '../sim/game';
import { TANK_CLASSES, MARKER_SHAPES } from '../sim/tanks';
import { Terrain, WORLD } from '../sim/terrain';
import { WEAPONS, type WeaponId } from '../sim/weapons';

/** World y grows downward; three.js y grows up. */
const Y = (wy: number): number => -wy;
// The cutaway continues beyond both playable edges on wide or zoomed-out
// screens. Two extra columns repeat the endpoint heights without changing physics.
const SAMPLES = Math.floor(WORLD.w / WORLD.step) + 1;
const sampleIndex = (i: number) => Math.max(0, Math.min(SAMPLES - 1, i - 1));
const columnX = (i: number) => i === 0 ? -4096 : i === SAMPLES + 1 ? WORLD.w + 4096 : (i - 1) * WORLD.step;
const TAN_HALF = Math.tan((38 * Math.PI) / 180 / 2);

function hex(c: string): THREE.Color {
  return new THREE.Color(c);
}

/* ------------------------------------------------------------ particles */

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number; size: number;
  r: number; g: number; b: number;
  grav: number; drag: number; grow: number;
}

class PointCloud {
  geo: THREE.BufferGeometry;
  points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private siz: Float32Array;
  private alp: Float32Array;
  private cap: number;
  private n = 0;
  private list: P[] = [];

  constructor(cap: number, additive: boolean) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.siz = new Float32Array(cap);
    this.alp = new Float32Array(cap);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.siz, 1));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alp, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying float vA; varying vec3 vC;
        void main(){
          vA = alpha; vC = color;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = size * (340.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = vA * (1.0 - smoothstep(0.12, 0.5, d));
          if (a < 0.01) discard;
          gl_FragColor = vec4(vC, a);
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
  }

  emit(p: P): void {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push(p);
  }

  update(dt: number, wind: number): void {
    const out = this.list;
    let count = 0;
    for (const p of this.list) {
      p.life += dt;
      if (p.life >= p.max) continue;
      p.vy += p.grav * dt;
      p.vx += wind * 6 * dt;
      p.vx *= 1 - p.drag * dt;
      p.vy *= 1 - p.drag * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      out[count++] = p;
    }
    out.length = count;
    this.n = out.length;
    for (let i = 0; i < this.n; i++) {
      const p = out[i]!;
      const t = p.life / p.max;
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = Y(p.y);
      this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.r;
      this.col[i * 3 + 1] = p.g;
      this.col[i * 3 + 2] = p.b;
      this.siz[i] = p.size * (1 + p.grow * t);
      this.alp[i] = (1 - t) * (1 - t);
    }
    this.geo.setDrawRange(0, this.n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.list = [];
    this.geo.setDrawRange(0, 0);
  }
}

/* ------------------------------------------------------------- debris */

class Debris {
  mesh: THREE.InstancedMesh;
  private items: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; rot: number; vr: number; life: number; max: number; s: number; rest: boolean }> = [];
  private dummy = new THREE.Object3D();
  private cap: number;

  constructor(cap: number) {
    this.cap = cap;
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({ color: '#6b4a3a', roughness: 0.9, fog: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  burst(x: number, y: number, n: number, power: number, color: THREE.Color): void {
    (this.mesh.material as THREE.MeshStandardMaterial).color.copy(color);
    for (let i = 0; i < n; i++) {
      if (this.items.length >= this.cap) this.items.shift();
      const a = -Math.PI * (0.15 + Math.random() * 0.7);
      const sp = (0.4 + Math.random()) * power;
      this.items.push({
        x: x + (Math.random() - 0.5) * 14, y, z: (Math.random() - 0.5) * 20,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (Math.random() - 0.5) * 60,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12,
        life: 0, max: 1.1 + Math.random() * 0.9, s: 2 + Math.random() * 4, rest: false,
      });
    }
  }

  update(dt: number, ground: (x: number) => number): void {
    const out = this.items;
    let count = 0;
    for (const d of this.items) {
      d.life += dt;
      if (d.life >= d.max) continue;
      d.vy += 460 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rot += d.vr * dt;
      const gy = ground(d.x);
      if (d.y > gy && d.vy > 0) {
        d.y = gy;
        d.vy *= -0.32;
        d.vx *= 0.6;
        d.vr *= 0.5;
        if (Math.abs(d.vy) < 40) d.rest = true; // settled: become a flat ground mark
      }
      if (d.rest) {
        d.y = gy;
        d.vy = 0;
        d.vx *= 0.8;
        d.vr = 0;
      }
      out[count++] = d;
    }
    out.length = count;
    this.mesh.count = out.length;
    for (let i = 0; i < out.length; i++) {
      const d = out[i]!;
      const fade = 1 - Math.max(0, d.life / d.max - 0.7) / 0.3;
      if (d.rest) {
        // flat chip lying on the surface, never a ball buried under a tank
        this.dummy.position.set(d.x, Y(d.y) + d.s * 0.12, d.z);
        this.dummy.rotation.set(0, d.rot, 0);
        this.dummy.scale.set(d.s * fade, d.s * fade * 0.22, d.s * fade);
      } else {
        this.dummy.position.set(d.x, Y(d.y), d.z);
        this.dummy.rotation.set(d.rot, d.rot * 0.7, 0);
        this.dummy.scale.setScalar(d.s * fade);
      }
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.items = [];
    this.mesh.count = 0;
  }
}

/* ------------------------------------------------------------- effects */

interface Effect {
  obj: THREE.Object3D;
  life: number;
  max: number;
  kind: 'flash' | 'fireball' | 'ring' | 'glow' | 'text';
  r: number;
  update?: (t: number, e: Effect) => void;
}

/* --------------------------------------------------------------- tank */

const loader = new GLTFLoader();
const modelCache = new Map<string, Promise<THREE.Group>>();

function loadModel(cls: string): Promise<THREE.Group> {
  let p = modelCache.get(cls);
  if (!p) {
    p = new Promise<THREE.Group>((resolve, reject) => {
      loader.load(
        `${import.meta.env.BASE_URL}tanks/${cls}.glb`,
        (g) => resolve(g.scene),
        undefined,
        (e) => reject(e),
      );
    });
    modelCache.set(cls, p);
  }
  return p;
}

let sharedGlow: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (sharedGlow) return sharedGlow;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  sharedGlow = new THREE.CanvasTexture(c);
  sharedGlow.colorSpace = THREE.SRGBColorSpace;
  return sharedGlow;
}

let sharedRing: THREE.Texture | null = null;
function ringTexture(): THREE.Texture {
  if (sharedRing) return sharedRing;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.7, 'rgba(255,255,255,0)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedRing = new THREE.CanvasTexture(c);
  sharedRing.colorSpace = THREE.SRGBColorSpace;
  return sharedRing;
}

function treadTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, 64, 32);
  ctx.fillStyle = '#2c2c30';
  for (let i = 0; i < 8; i++) ctx.fillRect(i * 8 + 2, 0, 4, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

class TankView {
  group = new THREE.Group();
  private rig = new THREE.Group();
  private barrel: THREE.Object3D | null = null;
  private barrelBaseX = 0;
  private gear = new RunningGear(this.group);
  private dents: THREE.Object3D[] = [];
  private pennant = new THREE.Mesh(new THREE.PlaneGeometry(8,3.5),
    new THREE.MeshStandardMaterial({side:THREE.DoubleSide, color:0xffb750}));
  private aerial: THREE.Object3D | null = null;
  private wheels: THREE.Object3D[] = [];
  private readonly tread: THREE.Texture;
  private readonly materials = new Set<THREE.MeshStandardMaterial>();
  private loaded = false;
  private disposed = false;
  private marker: THREE.Mesh;
  private bar: THREE.Sprite;
  private barCtx: CanvasRenderingContext2D;
  private barTex: THREE.CanvasTexture;
  private shield: THREE.Mesh;
  private lastHp = -1;
  private lastArmor = -1;
  private lastName = '';
  private visAngle = 45;
  private recoil = 0;
  private susp = 0;
  private suspV = 0;
  private wheelSpin = 0;
  private wheelX: number;
  private dead = false;
  readonly tank: Tank;

  constructor(tank: Tank, name: string, tread: THREE.Texture) {
    this.tank = tank;
    this.wheelX = tank.x;
    this.group.add(this.rig);
    const size = TANK_CLASSES[tank.cls].size;
    this.group.scale.setScalar(size);

    // colour-blind-safe seat marker
    const shape = MARKER_SHAPES[tank.marker % MARKER_SHAPES.length];
    const mgeo =
      shape === 'triangle'
        ? new THREE.ConeGeometry(5, 8, 3)
        : shape === 'circle'
          ? new THREE.SphereGeometry(4.4, 12, 8)
          : shape === 'square'
            ? new THREE.BoxGeometry(7, 7, 2)
            : new THREE.OctahedronGeometry(5, 0);
    const mmat = new THREE.MeshBasicMaterial({ color: tank.paint });
    this.marker = new THREE.Mesh(mgeo, mmat);
    this.marker.position.set(0, 62, 0);
    this.group.add(this.marker);
    const outline = new THREE.Mesh(mgeo, new THREE.MeshBasicMaterial({ color: '#0a0a12', side: THREE.BackSide }));
    outline.scale.setScalar(1.25);
    this.marker.add(outline);

    // health bar + callsign sprite
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 80;
    this.barCtx = c.getContext('2d')!;
    this.barTex = new THREE.CanvasTexture(c);
    this.barTex.colorSpace = THREE.SRGBColorSpace;
    this.bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.barTex, transparent: true, depthTest: false }));
    this.bar.scale.set(78, 24, 1);
    this.bar.position.set(0, tank.cls === 'artillery' ? 94 : 80, 0);
    this.group.add(this.bar);

    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(40, 20, 14),
      new THREE.MeshBasicMaterial({ color: '#4be0c0', transparent: true, opacity: 0.16, depthWrite: false }),
    );
    this.shield.position.set(0, 26, 0);
    this.shield.visible = false;
    this.group.add(this.shield);

    this.tread = tread.clone(); // each tank scrolls its own belt
    this.buildFallback(this.tread);
    void loadModel(tank.cls).then((scene) => this.attach(scene)).catch(() => {});
    this.redrawBar(name);
  }

  private buildFallback(tread: THREE.Texture): void {
    const paint = new THREE.MeshStandardMaterial({ color: this.tank.paint, roughness: 0.5, metalness: 0.15 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(46, 12, 22), paint);
    hull.position.y = 16;
    hull.castShadow = true;
    this.rig.add(hull);
    const tur = new THREE.Mesh(new THREE.CylinderGeometry(10, 11, 9, 14), paint);
    tur.position.y = 27;
    tur.castShadow = true;
    this.rig.add(tur);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(32, 3.4, 3.4), new THREE.MeshStandardMaterial({ color: '#8a8580', metalness: 0.7, roughness: 0.35 }));
    bar.geometry.translate(16, 0, 0);
    bar.position.set(7, 0, 0);
    tur.add(bar);
    this.barrel = bar;
    this.barrelBaseX = 7;
    const tm = new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.85, map: tread });
    for (const sz of [12, -12]) {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(50, 10, 6), tm);
      tr.position.set(0, 6, sz);
      tr.castShadow = true;
      this.rig.add(tr);
    }
    this.materials.add(paint);
    this.materials.add(bar.material);
    this.materials.add(tm);
  }

  private clearRig(): void {
    // Fallback geometry is local. Loaded geometry belongs to the model cache.
    this.rig.traverse(o => {
      if (o instanceof THREE.Mesh && !this.loaded) o.geometry.dispose();
    });
    for (const material of this.materials) material.dispose();
    this.materials.clear();
    this.rig.clear();
  }

  private attach(scene: THREE.Group): void {
    if (this.disposed) return;
    this.clearRig();
    this.loaded = true;
    const clone = scene.clone(true);
    const team = new THREE.Color(this.tank.paint);
    const copies = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
    const localMaterial = (source: THREE.MeshStandardMaterial) => {
      const copy = copies.get(source);
      if (copy) return copy;
      const m = source.clone();
      m.fog = false;
      if (m.name === 'PaintLight') m.color.copy(team).lerp(new THREE.Color('#ffffff'), 0.4);
      else if (m.name === 'PaintDark') m.color.copy(team).multiplyScalar(0.42);
      else if (m.name === 'Paint' || m.name === 'Stripe') m.color.copy(team);
      else if (m.name === 'Track') m.map = this.tread;
      copies.set(source, m);
      this.materials.add(m);
      return m;
    };
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.material = Array.isArray(o.material) ? o.material.map(localMaterial) : localMaterial(o.material);
      }
      if (o.name.startsWith('Dent')) this.dents.push(o);
      if (o.name === 'Antenna') this.aerial = o;
      if (o.name.startsWith('Wheel')) this.wheels.push(o);
      if (o.name === 'Barrel') {
        this.barrel = o;
        this.barrelBaseX = o.position.x;
      }
    });
    if (this.aerial) {
      const pole = this.aerial as THREE.Mesh;
      pole.geometry.computeBoundingBox();
      this.pennant.geometry.translate(4,-1.75,0);
      this.pennant.position.y = pole.geometry.boundingBox!.max.y;
      this.pennant.material.color.copy(team);
      this.materials.add(this.pennant.material);
      pole.add(this.pennant);
    }
    this.rig.add(clone);
    if (this.dead) this.applyWreck();
  }

  private applyWreck(): void {
    for (const material of this.materials) material.color.multiplyScalar(0.28);
    this.rig.position.set(0, 0, 0);
    this.marker.visible = false;
    this.bar.visible = false;
  }

  redrawBar(name: string): void {
    const t = this.tank;
    if (t.hp === this.lastHp && t.armor === this.lastArmor && name === this.lastName) return;
    this.lastHp = t.hp;
    this.lastArmor = t.armor;
    this.lastName = name;
    const ctx = this.barCtx;
    ctx.clearRect(0, 0, 256, 80);
    // dark plate so names/health read on bright skies (snow)
    ctx.fillStyle = 'rgba(8,6,14,0.62)';
    ctx.beginPath();
    ctx.roundRect(22, 3, 212, 74, 14);
    ctx.fill();
    ctx.font = '700 28px Rubik, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(8,6,14,0.85)';
    ctx.strokeText(name, 128, 38);
    ctx.fillStyle = t.human ? '#fff0d2' : '#ffc4ba';
    ctx.fillText(name, 128, 38);
    const pct = Math.max(0, t.hp / t.maxHp);
    ctx.fillStyle = 'rgba(8,8,14,0.8)';
    ctx.fillRect(48, 50, 160, 15);
    ctx.fillStyle = pct > 0.55 ? '#5ee6a8' : pct > 0.28 ? '#ffd166' : '#ff6b6b';
    ctx.fillRect(50, 52, Math.max(3, 156 * pct), 11);
    if (t.maxArmor > 0) {
      ctx.fillStyle = '#9aa4b2';
      ctx.fillRect(50, 68, 156 * Math.max(0, t.armor / t.maxArmor), 4);
    }
    this.barTex.needsUpdate = true;
  }

  land(): void {
    this.susp = 2.5;
    this.suspV = -28;
  }

  kick(): void {
    this.recoil = 7;
    this.suspV -= 26;
  }

  update(dt: number, time: number, active: boolean, alpha: number, name: string, state: GameState, reduce: boolean): void {
    const t = this.tank;
    const dx = t.x - this.wheelX;
    this.wheelX = t.x;
    this.gear.update(t, state.terrain, dx);
    // Keep collision-driven gear current, but present the moving rig between
    // fixed samples. Stationary tanks snap to freshly reshaped ground.
    const x = t.prevX + (t.x - t.prevX) * alpha;
    const y = t.prevY + (t.y - t.prevY) * alpha;
    const height = t.fallVy !== null ? Math.min(t.y, y) : t.prevX !== t.x ? y : t.y;
    this.group.position.set(x, Y(height), 0);
    this.group.rotation.y = t.facing === 1 ? 0 : Math.PI;
    this.rig.rotation.z = -t.tilt * t.facing;
    for (const dent of this.dents) dent.visible = t.hp < t.maxHp*0.65;
    if (this.aerial) this.aerial.rotation.z = reduce ? 0 : 0.13 + Math.sin(time*6+t.id)*0.048
      + t.facing*(t.driveVel*0.002-state.wind*0.016) + this.susp*0.08;
    const wind = state.wind*t.facing;
    const direction = Math.sign(wind) || 1;
    this.pennant.scale.x = direction*Math.min(1,0.33+Math.abs(wind)/8);
    this.pennant.rotation.z = -direction*0.65/(1+Math.abs(wind)) + (reduce ? 0 : Math.sin(time*9)*0.12);
    const minAngle = clearAngle(t,state.terrain,0);
    if (!t.alive && this.barrel) this.barrel.rotation.z = minAngle*Math.PI/180 - this.rig.rotation.z;
    if (!t.alive) {
      if (!this.dead) {
        this.dead = true;
        this.applyWreck();
      }
      return;
    }
    this.redrawBar(name);
    this.shield.visible = t.shield;
    if (t.shield) {
      (this.shield.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.06 * Math.sin(time * 6 + t.id);
    }

    // suspension spring toward ground + idle engine shake
    const target = 0;
    this.suspV += (target - this.susp) * 90 * dt - this.suspV * 8 * dt;
    this.susp += this.suspV * dt;
    const idle = 0.14 + Math.sin(time * 22 + t.id * 3) * 0.14;
    this.rig.position.set(0, reduce ? 0 : Math.max(0,this.susp) + idle, 0);

    // turret/barrel ease into place
    const want = t.angle;
    this.visAngle = Math.max(minAngle, reduce ? want : this.visAngle+(want-this.visAngle)*Math.min(1,dt*12));
    if (this.barrel) {
      this.recoil = reduce ? 0 : Math.max(0, this.recoil - dt * 34);
      // Elevation is measured from the horizon, including on a slope.
      const pitch = (this.visAngle * Math.PI) / 180 - this.rig.rotation.z;
      this.barrel.rotation.z = pitch;
      this.barrel.position.x = this.barrelBaseX - Math.cos(pitch) * this.recoil;
      this.barrel.position.y = -Math.sin(pitch) * this.recoil;
    }

    // wheels + tracks roll with movement
    this.wheelSpin += t.facing * dx / 6;
    for (const w of this.wheels) {
      w.rotation.z = -this.wheelSpin;
      // The side view fully occludes the far bank.
      w.visible = w.position.z * t.facing > 0;
    }
    this.tread.offset.x = -this.wheelSpin * 0.16;

    this.marker.position.x = -Math.max(0, this.visAngle - 62) * 0.68;
    this.marker.position.y = this.bar.position.y - 18 + (reduce ? 0 : Math.sin(time * 3 + t.id) * 1.5);
    this.marker.rotation.y = reduce ? 0 : time * 0.8;
    (this.bar.material as THREE.SpriteMaterial).opacity = active ? 1 : 0.82;

  }

  dispose(): void {
    this.disposed = true;
    this.gear.dispose();
    this.pennant.geometry.dispose();
    if (!this.aerial) this.pennant.material.dispose();
    this.clearRig();
    this.marker.geometry.dispose(); // outline shares this geometry
    this.marker.traverse(o => { if (o instanceof THREE.Mesh) o.material.dispose(); });
    this.shield.geometry.dispose();
    (this.shield.material as THREE.Material).dispose();
    this.bar.material.dispose();
    this.barTex.dispose();
    this.tread.dispose();
  }
}

/* ---------------------------------------------------------- projectile */

class ProjectileView {
  group = new THREE.Group();
  trail: THREE.Line;
  private body: THREE.Mesh;
  private glow: THREE.Sprite;
  private trailGeo: THREE.BufferGeometry;
  private trailPos: Float32Array;

  constructor(weapon: WeaponId) {
    const def = WEAPONS[weapon];
    const color = hex(def.color);
    let geo: THREE.BufferGeometry;
    if (weapon === 'nuke' || weapon === 'babyNuke') geo = new THREE.SphereGeometry(6, 12, 10);
    else if (weapon === 'roller' || weapon === 'bouncer') geo = new THREE.SphereGeometry(4.5, 12, 10);
    else if (weapon === 'dirt') geo = new THREE.IcosahedronGeometry(5, 0);
    else geo = new THREE.ConeGeometry(3, 12, 10);
    this.body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.35, fog: false }));
    this.group.add(this.body);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.glow.scale.setScalar(26);
    this.group.add(this.glow);
    this.trailPos = new Float32Array(140 * 3);
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trail = new THREE.Line(this.trailGeo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }));
    this.trail.frustumCulled = false;
  }

  dispose(): void {
    this.body.geometry.dispose();
    (this.body.material as THREE.Material).dispose();
    this.glow.material.dispose();
    this.trailGeo.dispose();
    (this.trail.material as THREE.Material).dispose();
  }

  update(p: Projectile, alpha: number): void {
    const x = p.prevX + (p.x - p.prevX) * alpha;
    const y = p.prevY + (p.y - p.prevY) * alpha;
    this.group.position.set(x, Y(y), 0);
    const ang = Math.atan2(-(p.vy), p.vx);
    this.body.rotation.z = ang - Math.PI / 2;
    const n = Math.min(p.trail.length, 140);
    for (let i = 0; i < n; i++) {
      const pt = p.trail[p.trail.length - n + i]!;
      this.trailPos[i * 3] = pt.x;
      this.trailPos[i * 3 + 1] = Y(pt.y);
      this.trailPos[i * 3 + 2] = -2;
    }
    this.trailGeo.setDrawRange(0, n);
    (this.trailGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

class AimDots {
  points: THREE.Points;
  geo: THREE.BufferGeometry;
  private pos: Float32Array;
  private siz: Float32Array;
  private cap: number;

  constructor(color: string, cap = 48) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.siz = new Float32Array(cap);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.siz, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { color: { value: new THREE.Color(color) } },
      vertexShader: `attribute float size; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*(340.0/-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 color; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor=vec4(color,1.0); }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
  }

  set(arc: Array<{ x: number; y: number }>, baseSize: number): void {
    const n = Math.min(arc.length, this.cap);
    for (let i = 0; i < n; i++) {
      this.pos[i * 3] = arc[i]!.x;
      this.pos[i * 3 + 1] = Y(arc[i]!.y);
      this.pos[i * 3 + 2] = 2;
      this.siz[i] = baseSize * (1 - i / (n + 5));
    }
    this.geo.setDrawRange(0, n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }

  hide(): void {
    this.geo.setDrawRange(0, 0);
  }
}

/* ------------------------------------------------------------- renderer */

export interface DrawOpts {
  preview: boolean;
  alpha?: number;
  reduceMotion?: boolean;
  nameFor?: (t: Tank) => string;
}

export class Renderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;

  private soft: PointCloud;
  private glow: PointCloud;
  private debris: Debris;
  private effects: Effect[] = [];
  private tankViews = new Map<number, TankView>();
  private readonly activeIds = new Set<number>();
  private readonly visibleShots: Projectile[] = [];
  private projViews = new Map<number, ProjectileView>();
  private tread: THREE.Texture;

  private terrainMesh: THREE.Mesh | null = null;
  private terrainTop: THREE.Mesh | null = null;
  private rim: THREE.Line | null = null;
  private origH: Float32Array = new Float32Array(0);
  private fieldObjects = new Map<string, THREE.Group>();
  private surface = new Float32Array(0);
  private bridgeMeshes: THREE.Group[] = [];
  private lavaMeshes: THREE.Mesh[] = [];
  private props = new THREE.Group();
  private ridges = new THREE.Group();
  private ridgeMeshes: Array<{ mesh: THREE.Mesh; z: number; par: number }> = [];
  private skyLife = new THREE.Group();
  private planeX = 0;
  private cloudField = skyNoise();
  private sky: THREE.Mesh | null = null;
  private key: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private guideCache = {tank:-1, angle:0, power:0, weapon:'', facing:0, x:0, y:0, wind:0, dot:0, bonus:false};
  private aimEdge: AimDots;
  private aimFill: AimDots;
  private lastTrailLine: THREE.Line;

  private arena: ArenaId = 'desert';
  private seed = 1;
  private time = 0;
  private lastNow = 0;
  private shadowTime = -1;
  private lastShadowAngle = -1;
  private shake = 0;
  private flash = 0;
  private flashMesh: THREE.Mesh;

  // camera state
  private fx = WORLD.w / 2;
  private fy = 320;
  private scale = 1;
  private userPanX = 0;
  private userPanY = 0;
  private userZoom = 1;
  private impactZoom = 0;
  private impactX = 0;
  private impactY = 0;
  private lastTurn = 0;
  private intro = 0;
  private resized = false;
  private pinned = false;
  private dragging = false;
  private reduced = false;

  toggleMap(): boolean {
    this.resetView();
    this.intro = 0;
    this.pinned = !this.pinned;
    return this.pinned;
  }

  aimWide(active:boolean): void {
    this.dragging = active;
    if (active) this.resetView();
  }

  private spawnXs: number[] = [];
  private hudTop = 0;
  private hudBottom = 0;
  private lastCur: { x: number; y: number; size: number } | null = null;
  private detail = new THREE.Group();
  private stones: THREE.InstancedMesh | null = null;
  private stoneData: Array<{ x: number; depth: number; s: number; rot: number }> = [];
  private strataLines: Array<{ line: THREE.Line; offset: number }> = [];
  private detailDummy = new THREE.Object3D();
  private quality: 'high' | 'medium' | 'low' = 'high';
  private frameAvg = 16;
  ready: Promise<void>;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(38, 1, 1, 5000);
    this.scene.add(this.camera);
    this.scene.fog = new THREE.FogExp2('#c96a4a', 0.00035);

    this.soft = new PointCloud(900, false);
    this.glow = new PointCloud(700, true);
    this.debris = new Debris(220);
    this.scene.add(this.soft.points, this.glow.points, this.debris.mesh, this.props, this.ridges, this.skyLife, this.detail);
    this.tread = treadTexture();

    this.key = new THREE.DirectionalLight('#ffc07a', 3.0);
    this.key.position.set(WORLD.w * 0.7, 340, 460);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const sc = this.key.shadow.camera;
    sc.left = -420; sc.right = 420; sc.top = 420; sc.bottom = -420; sc.near = 1; sc.far = 2200;
    sc.updateProjectionMatrix();
    this.key.shadow.bias = -0.0001;
    this.key.shadow.normalBias = 1.5; // kills shadow-acne hatching on the hull
    this.scene.add(this.key, this.key.target);
    // cool rim/back light so tanks read against the ground in daylight
    this.rimLight = new THREE.DirectionalLight('#bcd0ff', 1.5);
    this.rimLight.position.set(WORLD.w * 0.2, 160, -420);
    this.scene.add(this.rimLight, this.rimLight.target);
    this.hemi = new THREE.HemisphereLight('#5a4a70', '#241a18', 1.25);
    this.scene.add(this.hemi);
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.2));

    this.flashMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 4000),
      new THREE.MeshBasicMaterial({ color: '#fff4dc', transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    );
    this.flashMesh.position.z = 900;
    this.flashMesh.renderOrder = 999;
    this.scene.add(this.flashMesh);

    this.aimEdge = new AimDots('#1a1208');
    this.aimFill = new AimDots('#ffd68c');
    this.aimEdge.points.renderOrder = 3;
    this.aimFill.points.renderOrder = 4;
    this.scene.add(this.aimEdge.points, this.aimFill.points);
    this.lastTrailLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: '#bbf5ff', transparent: true, opacity: 0.64 }),
    );
    this.lastTrailLine.geometry.setAttribute('position',
      new THREE.BufferAttribute(new Float32Array(140 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.lastTrailLine.frustumCulled = false;
    this.scene.add(this.lastTrailLine);

    this.resize();
    this.ready = Promise.all(
      ['scout', 'standard', 'heavy', 'artillery', 'engineer'].map((c) => loadModel(c).catch(() => null)),
    ).then(() => undefined);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.resized ||= this.cssW !== rect.width || this.cssH !== rect.height;
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
    this.dpr = Math.min(this.quality === 'low' ? 1 : this.quality === 'medium' ? 1.5 : 2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.cssW, this.cssH, false);
    this.camera.aspect = this.cssW / this.cssH;
    this.camera.updateProjectionMatrix();
    if (this.sky) (this.sky.material as THREE.ShaderMaterial).uniforms.aspect.value = this.cssW / this.cssH;
  }

  setQuality(q: 'high' | 'medium' | 'low'): void {
    this.quality = q;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.key.castShadow = q !== 'low';
    this.key.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (this.key.shadow.map) {
      this.key.shadow.map.dispose();
      this.key.shadow.map = null;
    }
    this.resize();
  }

  private disposeTanks(): void {
    for (const v of this.tankViews.values()) {
      this.scene.remove(v.group);
      v.dispose();
    }
    this.tankViews.clear();
  }

  reset(seed: number, arena: ArenaId = 'desert', spawns: number[] = []): void {
    this.seed = seed;
    this.arena = arena;
    this.spawnXs = spawns;
    this.time = 0;
    this.shake = 0;
    this.flash = 0;
    this.soft.clear();
    this.glow.clear();
    this.debris.clear();
    for (const e of this.effects) this.scene.remove(e.obj);
    this.effects = [];
    this.disposeTanks();
    for (const v of this.projViews.values()) this.scene.remove(v.group, v.trail);
    this.projViews.clear();
    this.userPanX = 0;
    this.userPanY = 0;
    this.userZoom = 1;
    this.impactZoom = 0;
    this.lastTurn = 0;

    this.buildArena();
  }

  /* ------------------------------------------------------- arena build */

  private buildArena(): void {
    const a = ARENAS[this.arena];
    (this.scene.fog as THREE.FogExp2).color.set(a.fog);
    this.key.color.set(a.keyLight);
    this.rimLight.color.set(a.ambient);
    this.hemi.color.set(a.ambient);
    this.hemi.groundColor.set(a.strata[2]);

    // sky gradient plane (camera-attached so sun/clouds stay in frame at any zoom)
    if (this.sky) this.sky.parent?.remove(this.sky);
    const skyMat = new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: {
        c0: { value: hex(a.sky[0]) }, c1: { value: hex(a.sky[1]) },
        c2: { value: hex(a.sky[2]) }, c3: { value: hex(a.sky[3]) },
        sun: { value: hex(a.sun) }, sunPos: { value: new THREE.Vector2(a.sunX, a.sunY) },
        night: { value: this.arena === 'city' ? 1 : 0 },
        pan: {value:0}, drift: {value:0}, clouds: {value:this.cloudField},
        aspect: { value: this.cssW / this.cssH },
      },
      // screen-space quad: uv 0..1 maps exactly to the screen at any zoom/orientation
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.0,1.0); }`,
      fragmentShader: skyFragment,
    });
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // parallax ridges (local coords; crest at local y=0, positioned per-frame)
    this.ridges.clear();
    this.ridgeMeshes = [];
    const rnd = (n: number) => {
      const x = Math.sin(n * 127.1 + this.seed * 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const ridge = (z: number, amp: number, color: string, phase: number, par: number) => {
      const N = 240;
      // foot reaches far below any valley so no sky shows under the ridge
      const offsets = [0, 2, 32, 118, 2000];
      const rows = offsets.length;
      const crest: number[] = [];
      const xs: number[] = [];
      for (let i = 0; i <= N; i++) {
        xs.push(-600 + (i / N) * (WORLD.w + 1200));
        crest.push(Math.sin(i * 0.09 + phase) * amp * 0.46 + Math.sin(i * 0.037 + phase * 2) * amp * 0.4 + Math.sin(i*0.29+phase)*amp*0.13 + rnd(i + phase * 10) * amp * 0.085);
      }
      const pos = new Float32Array((N + 1) * rows * 3);
      const col = new Float32Array((N + 1) * rows * 3);
      const idx: number[] = [];
      const baseC = hex(color).lerp(hex(a.fog), (par - 0.02)*2.4);
      // thin rim tinted from the arena (not a thick white outline), fades to face
      const litC = baseC.clone().lerp(hex(a.rim), this.arena === 'snow' ? 0.55 : 0.12);
      const fogC = hex(a.fog);
      const black = new THREE.Color('#000000');
      for (let i = 0; i <= N; i++) {
        // wide irregular facets (runs of ~3 columns), faded out toward the foot
        const facetBase = 1 + (rnd(Math.floor(i / 3) + phase * 20) - 0.5) * 0.55;
        for (let r = 0; r < rows; r++) {
          const v = (i * rows + r) * 3;
          pos[v] = xs[i]! + offsets[r]! * 0.14;
          pos[v + 1] = crest[i]! - offsets[r]!; // local: crest 0, foot negative
          pos[v + 2] = 0;
          const depth = offsets[r]!;
          const c = r === 0 ? litC.clone() : r === 1 ? baseC.clone() : baseC.clone().lerp(fogC, Math.min(1, (depth - 15) / 220)).lerp(black, 0.08 * r);
          const facet = 1 + (facetBase - 1) * (1 - r / (rows - 1));
          c.multiplyScalar(facet);
          col[v] = c.r;
          col[v + 1] = c.g;
          col[v + 2] = c.b;
        }
      }
      for (let i = 0; i < N; i++) {
        for (let r = 0; r < rows - 1; r++) {
          const a0 = i * rows + r, b0 = (i + 1) * rows + r, c0 = (i + 1) * rows + r + 1, d0 = i * rows + r + 1;
          idx.push(a0, c0, b0, a0, d0, c0); // counter-clockwise from +z
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide }));
      m.position.z = z;
      m.frustumCulled = false;
      this.ridges.add(m);
      this.ridgeMeshes.push({ mesh: m, z, par });
    };
    const midColor = '#' + hex(a.ridgeFar).lerp(hex(a.ridgeNear), 0.5).getHexString();
    ridge(-560, 165, a.ridgeFar, 1, 0.12);
    ridge(-430, 130, midColor, 2.5, 0.07);
    ridge(-300, 100, a.ridgeNear, 4, 0.03);

    // sky life: a distant plane with a contrail and a small bird flock
    this.skyLife.clear();
    const dark = new THREE.MeshBasicMaterial({ color: '#2a2438', fog: false, transparent: true, opacity: 0.7 });
    const plane = new THREE.Group();
    const fus = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 2), dark);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5, 1, 14), dark);
    wing.position.x = -1;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(3, 4, 1), dark);
    tail.position.x = -7;
    plane.add(fus, wing, tail);
    plane.position.set(0, 320, -700);
    plane.name = 'plane';
    this.skyLife.add(plane);
    this.planeX = -WORLD.w;
    const birdMat = new THREE.LineBasicMaterial({ color: '#2a2438', transparent: true, opacity: 0.65, fog: false });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-5, 0, 0, 0, 2, 0, 0, 2, 0, 5, 0, 0]), 3));
      const bird = new THREE.LineSegments(g, birdMat);
      bird.position.set(120 + i * 60 + rnd(i) * 40, 250 + rnd(i + 5) * 70, -650);
      bird.name = 'bird';
      bird.userData.ph = rnd(i + 9) * 6;
      this.skyLife.add(bird);
    }

    // props & scenery
    this.props.clear();
    this.buildProps(a, rnd);

    this.buildTerrain();
    this.buildBridgesLava();
  }

  private buildProps(a: (typeof ARENAS)[ArenaId], rnd: (n: number) => number): void {
    const std = (color: string, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, fog: false });
    const add = (g: THREE.Group, x: number, z: number) => {
      g.position.set(x, Y(WORLD.h * 0.62), z);
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      this.props.add(g);
    };
    const cactus = (h: number) => {
      const g = new THREE.Group();
      const m = std('#3e8a4a');
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, h, 8), m);
      trunk.position.y = h / 2;
      g.add(trunk);
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, h * 0.42, 7), m);
        arm.position.set(side * 3.4, h * 0.55, 0);
        arm.rotation.z = side * -0.5;
        g.add(arm);
        const up = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, h * 0.3, 7), m);
        up.position.set(side * 4.6, h * 0.72, 0);
        g.add(up);
      }
      const rib = std('#2e6a3a');
      for (let k = 0; k < 3; k++) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(0.4, h * 0.9, 0.4), rib);
        r.position.set(-1.5 + k * 1.5, h / 2, 2.3);
        g.add(r);
      }
      return g;
    };
    const pine = (h: number) => {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.4, h * 0.3, 6), std('#5a4030'));
      trunk.position.y = h * 0.15;
      g.add(trunk);
      const m = std('#2e6a48');
      for (let k = 0; k < 3; k++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(7 - k * 1.8, h * 0.4, 8), m);
        cone.position.y = h * (0.35 + k * 0.22);
        g.add(cone);
      }
      const snow = new THREE.Mesh(new THREE.ConeGeometry(2.4, h * 0.16, 8), std('#f4f8fc'));
      snow.position.y = h * 0.92;
      g.add(snow);
      return g;
    };
    const ruin = (h: number) => {
      const g = new THREE.Group();
      const m = std('#4a5058');
      const body = new THREE.Mesh(new THREE.BoxGeometry(14, h, 10), m);
      body.position.y = h / 2;
      g.add(body);
      const win = std('#141a24');
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 2; c++) {
          const w = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 0.6), win);
          w.position.set(-3.5 + c * 7, h * 0.3 + r * h * 0.22, 5.1);
          g.add(w);
        }
      const broken = new THREE.Mesh(new THREE.BoxGeometry(6, h * 0.25, 8), m);
      broken.position.set(-3, h + h * 0.1, 0);
      broken.rotation.z = 0.2;
      g.add(broken);
      return g;
    };
    const spire = (h: number) => {
      const g = new THREE.Group();
      const m = std('#8a4a34');
      for (let k = 0; k < 3; k++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(4 - k, h * (0.7 + k * 0.15), 7), m);
        cone.position.set(-4 + k * 4, (h * (0.7 + k * 0.15)) / 2, k * 2);
        g.add(cone);
      }
      return g;
    };
    const vent = (h: number) => {
      const g = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(6, h, 8), std('#2a1a1e'));
      cone.position.y = h / 2;
      g.add(cone);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff6a2a' }));
      glow.position.y = h * 0.92;
      g.add(glow);
      return g;
    };
    let detailSeed = 1700;
    const rock = () => {
      const g = new THREE.Group();
      const r = new THREE.Mesh(new THREE.IcosahedronGeometry(3 + rnd(rnd(detailSeed++) * 99) * 4, 0), std(a.strata[2]));
      r.position.y = 2;
      r.rotation.set(rnd(detailSeed++), rnd(detailSeed++), rnd(detailSeed++));
      g.add(r);
      return g;
    };
    const bush = () => {
      const g = new THREE.Group();
      const m = std(a.prop === 'pine' ? '#3a5a48' : '#7a6a3a');
      for (let k = 0; k < 4; k++) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(1.6, 5 + rnd(detailSeed++) * 3, 5), m);
        c.position.set(-2 + k * 1.4, 2.5, (rnd(detailSeed++) - 0.5) * 2);
        c.rotation.z = (rnd(detailSeed++) - 0.5) * 0.4;
        g.add(c);
      }
      return g;
    };
    const fence = () => {
      const g = new THREE.Group();
      const m = std('#6a5030');
      for (let k = 0; k < 4; k++) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8, 0.8), m);
        p.position.set(-9 + k * 6, 4, 0);
        g.add(p);
      }
      for (const yy of [3, 6]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(20, 0.7, 0.6), m);
        rail.position.set(0, yy, 0);
        g.add(rail);
      }
      return g;
    };

    const clearOfSpawns = (x: number) => this.spawnXs.every((sx) => Math.abs(sx - x) > 75);
    for (let i = 0; i < 13; i++) {
      const x = 30 + rnd(i * 3 + 50) * (WORLD.w - 60);
      if (!clearOfSpawns(x)) continue;
      const z = -12 - rnd(i + 2) * 28;
      const h = 18 + rnd(i + 9) * 26;
      const g =
        a.prop === 'cactus' ? cactus(h) :
        a.prop === 'pine' ? pine(h) :
        a.prop === 'ruin' ? ruin(h * 1.4) :
        a.prop === 'spire' ? spire(h) : vent(h);
      add(g, x, z);
    }
    // scattered rocks, bushes and fences
    for (let i = 0; i < 9; i++) {
      const x = 20 + rnd(i * 7 + 200) * (WORLD.w - 40);
      if (!clearOfSpawns(x)) continue;
      const z = -10 - rnd(i + 30) * 50;
      add(i % 3 === 0 ? fence() : i % 2 === 0 ? rock() : bush(), x, z);
    }
  }

  private terrainGeo: { pos: Float32Array; col: Float32Array; idx: Uint32Array; cols: number; rows: number } | null = null;

  private buildTerrain(): void {
    if (this.terrainMesh) this.scene.remove(this.terrainMesh);
    if (this.terrainTop) this.scene.remove(this.terrainTop);
    if (this.rim) this.scene.remove(this.rim);
    const cols = SAMPLES + 2;
    // A resumed battle can already contain several overlapping craters.
    this.origH = Terrain.generate(this.seed, this.arena).h;
    this.surface = new Float32Array(SAMPLES);
    const rows = 8;
    const pos = new Float32Array(cols * rows * 3);
    const col = new Float32Array(cols * rows * 3);
    const idx: number[] = [];
    for (let i = 0; i < cols; i++) {
      for (let r = 0; r < rows; r++) {
        const v = (i * rows + r) * 3;
        pos[v] = columnX(i);
        pos[v + 2] = 0;
      }
    }
    for (let i = 0; i < cols - 1; i++) {
      for (let r = 0; r < rows - 1; r++) {
        const a = i * rows + r, b = (i + 1) * rows + r, c = (i + 1) * rows + r + 1, d = i * rows + r + 1;
        // counter-clockwise seen from +Z so the cut-away face is front-facing
        idx.push(a, c, b, a, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cols*rows*2), 2));
    const mat = new THREE.MeshBasicMaterial({vertexColors:true, map:cutaway(this.seed), fog:false});
    this.terrainMesh = new THREE.Mesh(geo, mat);
    // cut-away face must NOT catch the tank shadow (no dark smear down the soil)
    this.terrainMesh.receiveShadow = false;
    this.scene.add(this.terrainMesh);
    this.terrainGeo = { pos, col, idx: new Uint32Array(idx), cols, rows };

    // top plateau cap receding in z
    const topPos = new Float32Array(cols * 2 * 3);
    const topIdx: number[] = [];
    for (let i = 0; i < cols - 1; i++) {
      const a = i * 2, b = (i + 1) * 2, c = (i + 1) * 2 + 1, d = i * 2 + 1;
      topIdx.push(a, b, c, a, c, d);
    }
    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.BufferAttribute(topPos, 3));
    topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topPos.length), 3));
    topGeo.setIndex(topIdx);
    topGeo.computeVertexNormals();
    this.terrainTop = new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: false }));
    this.terrainTop.receiveShadow = true;
    this.scene.add(this.terrainTop);

    const rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * 3), 3));
    this.rim = new THREE.Line(rimGeo, new THREE.LineBasicMaterial({ color: ARENAS[this.arena].rim, transparent: true, opacity: 0.85 }));
    this.rim.frustumCulled = false;
    this.scene.add(this.rim);
    this.buildDetail();
  }

  private buildDetail(): void {
    this.detail.clear();
    this.strataLines = [];
    this.stoneData = [];
    const a = ARENAS[this.arena];
    const rnd = (n: number) => {
      const x = Math.sin(n * 91.7 + this.seed * 47.3) * 43758.5453;
      return x - Math.floor(x);
    };
    // embedded stones in the cut face
    const stoneMat = new THREE.MeshStandardMaterial({ color: hex(a.strata[2]).lerp(hex(a.strata[1]), 0.5), roughness: 1, fog: false });
    this.stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), stoneMat, 80);
    this.stones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stones.frustumCulled = false;
    for (let i = 0; i < 80; i++) {
      this.stoneData.push({ x: rnd(i) * WORLD.w, depth: 24 + rnd(i + 100) * 300, s: 2 + rnd(i + 200) * 5, rot: rnd(i + 300) * 6 });
    }
    this.detail.add(this.stones);
    // thin strata lines
    const cols = SAMPLES + 2;
    for (const offset of [32, 84, 165]) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex(a.strata[2]).multiplyScalar(0.7), transparent: true, opacity: 0.5, fog: false }));
      line.frustumCulled = false;
      this.detail.add(line);
      this.strataLines.push({ line, offset });
    }
    // per-arena features in the cut face
    if (this.arena === 'volcano') {
      // glowing cracks with width and glow, embedded in the soil (no thin lines)
      for (let i = 0; i < 6; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ff6a2a', transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }));
        sp.name = 'crack';
        sp.userData.x = rnd(i + 800) * WORLD.w;
        sp.userData.depth = 40 + rnd(i + 850) * 160;
        sp.scale.set(30 + rnd(i + 870) * 22, 8 + rnd(i + 880) * 6, 1);
        this.detail.add(sp);
      }
    } else if (this.arena === 'snow') {
      const iceMat = new THREE.MeshStandardMaterial({ color: '#cfe6f4', roughness: 0.4, fog: false });
      for (let i = 0; i < 6; i++) {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(6 + rnd(i + 900) * 6, 10, 6), iceMat);
        lens.scale.set(1.8, 0.6, 0.5);
        lens.name = 'ice';
        lens.userData.x = rnd(i + 950) * WORLD.w;
        lens.userData.depth = 40 + rnd(i + 980) * 140;
        this.detail.add(lens);
      }
    } else if (this.arena === 'city') {
      const pipeMat = new THREE.MeshStandardMaterial({ color: '#6a7078', roughness: 0.6, metalness: 0.4, fog: false });
      for (let i = 0; i < 5; i++) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 26, 8), pipeMat);
        pipe.rotation.z = Math.PI / 2;
        pipe.name = 'pipe';
        pipe.userData.x = rnd(i + 1000) * WORLD.w;
        pipe.userData.depth = 50 + rnd(i + 1050) * 150;
        this.detail.add(pipe);
      }
    }
  }

  private updateDetail(state: GameState): void {
    const t = state.terrain;
    if (this.stones) {
      for (let i = 0; i < this.stoneData.length; i++) {
        const d = this.stoneData[i]!;
        const y = this.origH[Math.round(d.x / WORLD.step)]! + d.depth;
        this.detailDummy.position.set(d.x, Y(y), 1);
        this.detailDummy.rotation.set(d.rot, d.rot * 0.6, 0);
        this.detailDummy.scale.setScalar(y > t.groundY(d.x) + d.s ? d.s : 0);
        this.detailDummy.updateMatrix();
        this.stones.setMatrixAt(i, this.detailDummy.matrix);
      }
      this.stones.instanceMatrix.needsUpdate = true;
    }
    const cols = SAMPLES + 2;
    for (const { line, offset } of this.strataLines) {
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < cols; i++) {
        const j = sampleIndex(i);
        pos.setXYZ(i, columnX(i), Y(t.h[j]! + offset + 4*Math.sin(i*0.095+offset)), 0.8);
      }
      pos.needsUpdate = true;
    }
    for (const child of this.detail.children) {
      if (child.name === 'roots' || child.name === 'cracks') {
        const pos = (child as THREE.LineSegments).geometry.attributes.position as THREE.BufferAttribute;
        const base = child.userData.base as Float32Array;
        for (let i = 0; i < pos.count; i++) {
          const x = base[i * 3]!;
          const localDepth = -base[i * 3 + 1]!;
          pos.setXYZ(i, x, Y(t.y(x) + localDepth), base[i * 3 + 2]!);
        }
        pos.needsUpdate = true;
      } else if (child.name === 'ice' || child.name === 'pipe' || child.name === 'crack') {
        const x = child.userData.x as number;
        const depth = child.userData.depth as number;
        child.position.set(x, Y(t.y(x) + depth), 1);
      }
    }
  }

  private syncTerrain(state: GameState): void {
    if (!this.terrainGeo || !this.terrainMesh || !this.terrainTop || !this.rim) return;
    const t = state.terrain;
    for (const prop of this.props.children) {
      prop.position.y = Y(t.y(prop.position.x)+2);
      prop.visible = !state.tanks.some(tk => tk.alive && Math.abs(tk.x - prop.position.x) < 48);
    }
    // Camera motion does not change the terrain. Rebuild only on deformation.
    if (this.surface.every((h, i) => h === t.h[i])) return;
    this.surface.set(t.h);
    const a = ARENAS[this.arena];
    const { pos, col, cols, rows } = this.terrainGeo;
    const top = hex(a.strata[0]), earth = hex(a.strata[1]).multiplyScalar(0.9);
    const rock = hex(a.strata[2]).multiplyScalar(0.8);
    const exposed = hex(a.strata[1]).lerp(hex(a.strata[3]), 0.16);
    const lip = exposed.clone().lerp(top, 0.34);
    const uv = this.terrainMesh.geometry.attributes.uv as THREE.BufferAttribute;
    const ash = hex(a.strata[3]).multiplyScalar(0.42);
    const topPos = this.terrainTop.geometry.attributes.position as THREE.BufferAttribute;
    const topCol = this.terrainTop.geometry.attributes.color as THREE.BufferAttribute;
    const light = new THREE.Color(), shadow = new THREE.Color(), face = new THREE.Color();
    const heights = new Float32Array(rows);
    const colors = [light, shadow, face, earth, rock, rock, rock, rock];
    for (let i = 0; i < cols; i++) {
      const j = sampleIndex(i);
      const x = columnX(i);
      const surf = t.h[j]!;
      // Feather only the soil thickness and colour. The mesh, cap and rim
      // all follow the unfiltered collision samples, including steep cuts.
      const cut = Math.max(soilExposure(t.h,this.origH,j),t.scorch[j]*0.8);
      const hollow = Math.max(0,surf - (t.h[Math.max(j-18,0)]+t.h[Math.min(j+18,t.cols-1)])*0.5);
      const shade = 1 - Math.min(0.52,hollow/50);
      const sand = 14 + 3*Math.sin(x*.09) + 2*Math.sin(x*.37);
      heights[0] = surf;
      heights[1] = surf + 2;
      heights[2] = surf + sand*(1-0.6*cut);
      heights[3] = heights[2]+8;
      heights[4] = surf+86+12*Math.sin(x*.035)+4*Math.sin(x*.18);
      heights[5] = surf+170;
      heights[6] = surf+420;
      heights[7] = WORLD.h+2200;
      light.lerpColors(top, lip, cut).multiplyScalar(1.45*shade);
      shadow.lerpColors(top, ash, cut).multiplyScalar(shade);
      face.lerpColors(top, exposed, cut).multiplyScalar(0.72*shade);
      for (let r = 0; r < rows; r++) {
        const v = (i * rows + r) * 3;
        pos[v] = x;
        pos[v + 1] = Y(heights[r]!);
        uv.setXY(i*rows+r, x/505, 1-Math.min(1,(heights[r]-surf)/490));
        colors[r]!.toArray(col, v);
      }
      for (let side = 0; side < 2; side++) {
        topPos.setXYZ(i * 2 + side, x, Y(surf), -70 * side);
        topCol.setXYZ(i * 2 + side, light.r, light.g, light.b);
      }
    }
    (this.terrainMesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.terrainMesh.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    uv.needsUpdate = true;

    topPos.needsUpdate = true;
    topCol.needsUpdate = true;
    this.terrainTop.geometry.computeVertexNormals();

    const rimPos = this.rim.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cols; i++) rimPos.setXYZ(i, columnX(i), Y(t.h[sampleIndex(i)]!), 1);
    rimPos.needsUpdate = true;

    this.updateDetail(state);
  }

  /** The player must see the same hazards and supplies the AI can see. */
  private syncFieldObjects(state: GameState): void {
    for (const g of this.fieldObjects.values()) g.visible = false;
    const show = (key: string, x: number, y: number, build: (group: THREE.Group) => void) => {
      let group = this.fieldObjects.get(key);
      if (!group) {
        group = new THREE.Group();
        build(group);
        this.scene.add(group);
        this.fieldObjects.set(key, group);
      }
      group.visible = true;
      group.position.set(x, Y(y), 1);
      return group;
    };
    const part = (g: THREE.Group, geometry: THREE.BufferGeometry, color: string, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({color, fog: false}));
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    };
    for (const b of state.barrels) if (b.alive) {
      show(`barrel-${b.id}`, b.x, b.y, g => {
        part(g, new THREE.CylinderGeometry(7, 7, 19, 12), '#d43a24', 0, 9);
        for (const h of [2, 16]) part(g, new THREE.CylinderGeometry(7.6, 7.6, 2, 12), '#27252c', 0, h);
        part(g, new THREE.BoxGeometry(5, 5, 1), '#ffe156', 0, 9, 7).rotation.z = Math.PI / 4;
      });
    }
    if (state.tower?.hp) {
      const tower = state.tower;
      const g = show('tower', tower.x, tower.y, g => {
        part(g, new THREE.BoxGeometry(22, 40, 16), '#758692', 0, 20);
        part(g, new THREE.BoxGeometry(30, 8, 20), '#243347', 0, 41);
        part(g, new THREE.BoxGeometry(2, 25, 2), '#31343a', 0, 56);
        part(g, new THREE.BoxGeometry(17, 10, 1), '#54eedb', 8, 63);
        part(g, new THREE.BoxGeometry(20, 4, 1), '#5ee6a8', 0, 30, 9).name = 'health';
      });
      g.getObjectByName('health')!.scale.x = tower.hp / tower.maxHp;
    }
    state.crates.forEach((c, i) => {
      const g = show(`supply-${i}-${c.kind}`, c.x, c.y, g => {
        const color = { repair:'#4be0a4', ammo:'#ffc85d', fuel:'#68b1ff' }[c.kind];
        part(g, new THREE.BoxGeometry(20, 16, 13), '#3a2c29', 0, 0);
        for (const x of [-8, 8]) part(g, new THREE.BoxGeometry(3, 17, 14), color, x, 0);
        part(g, new THREE.BoxGeometry(9, 3, 1), color, 0, 0, 7);
        if (c.kind === 'repair') part(g, new THREE.BoxGeometry(3, 9, 1), color, 0, 0, 7);
        const chute = new THREE.Group();
        chute.name = 'chute';
        g.add(chute);
        part(chute, new THREE.SphereGeometry(21, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), '#fff1ce', 0, 29).scale.y = 0.7;
        for (const side of [-1, 1]) part(chute, new THREE.BoxGeometry(1, 26, 1), '#fff1ce', side * 14, 18).rotation.z = -side * 0.51;
      });
      g.getObjectByName('chute')!.visible = !c.landed;
    });
  }

  private buildBridgesLava(): void {
    for (const m of this.bridgeMeshes) this.scene.remove(m);
    for (const m of this.lavaMeshes) this.scene.remove(m);
    this.bridgeMeshes = [];
    this.lavaMeshes = [];
  }

  private syncBridgesLava(state: GameState): void {
    const t = state.terrain;
    while (this.bridgeMeshes.length < t.bridges.length) {
      const g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: '#7a5636', roughness: 0.85, fog: false });
      const dark = new THREE.MeshStandardMaterial({ color: '#4a3420', roughness: 0.9, fog: false });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1, 5, 24), wood);
      deck.castShadow = true;
      g.add(deck);
      for (let k = 1; k < 8; k++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(0.012, 5.3, 24), dark);
        plank.position.x = -0.5 + k / 8;
        g.add(plank);
      }
      for (const sx of [-0.5, 0.5]) {
        for (const sz of [12, -12]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 18, 2.5), wood);
          post.position.set(sx, 9, sz);
          post.castShadow = true;
          g.add(post);
        }
        const rope = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.6), dark);
        rope.position.set(0, 16, sx > 0 ? 12 : -12);
        g.add(rope);
      }
      this.scene.add(g);
      this.bridgeMeshes.push(g);
    }
    t.bridges.forEach((b, i) => {
      const m = this.bridgeMeshes[i]!;
      m.visible = b.alive;
      m.scale.x = b.x1 - b.x0;
      m.position.set((b.x0 + b.x1) / 2, Y(b.y) - 2.5, -10);
    });
    while (this.lavaMeshes.length < t.lava.length) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 30), new THREE.MeshBasicMaterial({ color: '#ff5a1e', transparent: true, opacity: 0.92 }));
      m.rotation.x = -Math.PI / 2;
      this.scene.add(m);
      this.lavaMeshes.push(m);
    }
    t.lava.forEach((l, i) => {
      const m = this.lavaMeshes[i]!;
      m.scale.x = l.x1 - l.x0;
      m.position.set((l.x0 + l.x1) / 2, Y(l.level) + 1, -10);
      (m.material as THREE.MeshBasicMaterial).color.setHSL(0.04, 1, 0.5 + 0.08 * Math.sin(this.time * 3 + i));
    });
  }

  /* ---------------------------------------------------------- events */

  handleEvents(events: GameEvent[], state: GameState): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'fire': {
          this.resetView();
          const def = WEAPONS[ev.weapon];
          this.muzzle(ev.x, ev.y, def.color);
          const v = this.tankViews.get(ev.owner);
          if (v) v.kick();
          break;
        }
        case 'explode':
          this.explode(ev.x, ev.y, ev.radius, ev.weapon, state);
          break;
        case 'barrel':
          this.explode(ev.x, ev.y, ev.radius, 'missile', state);
          break;
        case 'dirt':
          this.debris.burst(ev.x, ev.y - 10, 14, 150, hex(ARENAS[this.arena].strata[1]));
          break;
        case 'bounce':
          this.sparkBurst(ev.x, ev.y, '#7ae08a', 8, 160);
          break;
        case 'split':
          this.sparkBurst(ev.x, ev.y, '#ffd9e8', 12, 220);
          break;
        case 'damage': {
          const v = this.tankViews.get(ev.tankId);
          if (v) v.kick();
          this.sparkBurst(ev.x, ev.y, ev.killed ? '#ff6b6b' : '#ffe0a3', ev.killed ? 22 : 8, 220);
          const victim = state.tanks[ev.tankId]!;
          this.spawnDamageText(victim.x, victim.y - (victim.cls === 'artillery' ? 106 : 92) * TANK_CLASSES[victim.cls].size, ev);
          break;
        }
        case 'burn':
        case 'lava':
          this.emberBurst(ev.x, ev.y, 8);
          break;
        case 'fall':
          this.tankViews.get(ev.tankId)?.land();
          for (let i=0;i<10;i++) this.soft.emit({
            x:ev.x+(Math.random()-.5)*40,y:ev.y-2,z:20,vx:(i%2?-1:1)*42,vy:-12-Math.random()*24,vz:0,
            life:0,max:0.42,size:9,r:0.84,g:0.61,b:0.4,grav:-6,drag:1,grow:3,
          });
          this.debris.burst(ev.x, ev.y, 8, 120, hex('#8a6a58'));
          break;
        case 'bridge': {
          const cx = (ev.x0 + ev.x1) / 2;
          this.debris.burst(cx, ev.y, 26, 220, hex('#6a4a30'));
          this.shake = Math.max(this.shake, 12);
          break;
        }
        case 'crateLand':
          this.sparkBurst(ev.x, ev.y, '#ffd166', 6, 90);
          break;
        case 'cratePickup':
          this.sparkBurst(ev.x, ev.y - 20, '#5ee6a8', 14, 160);
          break;
        case 'shield': {
          const t = state.tanks[ev.tankId];
          if (t) this.sparkBurst(t.x, t.y - 20, '#4be0c0', 16, 120);
          break;
        }
        case 'emp': {
          const t = state.tanks[ev.targetId];
          if (t) this.sparkBurst(t.x, t.y - 20, '#8ff0ff', 20, 180);
          break;
        }
        default:
          break;
      }
    }
  }

  private muzzle(x: number, y: number, color: string): void {
    const c = hex(color);
    for (let i = 0; i < 6; i++) {
      this.soft.emit({
        x, y, z: 4, vx: (Math.random() - 0.5) * 50, vy: -25 - Math.random() * 40, vz: 0,
        life: 0, max: 0.4 + Math.random() * 0.3, size: 6 + Math.random() * 6,
        r: 0.78, g: 0.72, b: 0.66, grav: -14, drag: 1.2, grow: 2,
      });
    }
    this.sparkBurst(x, y, color, 8, 220);
    this.glow.emit({ x, y, z: 5, vx: 0, vy: 0, vz: 0, life: 0, max: 0.12, size: 30, r: c.r, g: c.g, b: c.b, grav: 0, drag: 0, grow: 1 });
    this.shake = Math.max(this.shake, 2.4);
  }

  private sparkBurst(x: number, y: number, color: string, n: number, speed: number): void {
    const c = hex(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.7);
      this.glow.emit({
        x, y, z: 3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, vz: (Math.random() - 0.5) * 40,
        life: 0, max: 0.3 + Math.random() * 0.5, size: 2 + Math.random() * 2,
        r: c.r, g: c.g, b: c.b, grav: 300, drag: 0.4, grow: 0,
      });
    }
  }

  private spawnDamageText(x: number, y: number, { hpLost, armorLost, killed }: Extract<GameEvent, { type: 'damage' }>): void {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 72;
    const ctx = c.getContext('2d')!;
    const hp = hpLost ? `-${hpLost}${killed ? ' ✕' : ''}` : '';
    const armor = String(armorLost);
    const hpFont = '900 46px Rubik, system-ui, sans-serif';
    const armorFont = '900 34px Rubik, system-ui, sans-serif';
    ctx.direction = 'ltr';
    ctx.font = hpFont;
    const hpWidth = ctx.measureText(hp).width;
    ctx.font = armorFont;
    const armorWidth = armorLost ? 36 + ctx.measureText(armor).width : 0;
    const gap = hpLost && armorLost ? 16 : 0;
    const left = (c.width - hpWidth - gap - armorWidth) / 2;
    ctx.lineWidth = 9;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,6,14,0.9)';
    if (hpLost) {
      ctx.font = hpFont;
      ctx.strokeText(hp, left, 50);
      ctx.fillStyle = killed ? '#ff6b6b' : '#ffe0a3';
      ctx.fillText(hp, left, 50);
    }
    if (armorLost) {
      // Draw the shield directly so it also works on WebViews without emoji.
      ctx.translate(left + hpWidth + gap, 0);
      ctx.fillStyle = '#aee4ff';
      ctx.beginPath();
      ctx.moveTo(0, 23);
      ctx.lineTo(13, 18);
      ctx.lineTo(26, 23);
      ctx.quadraticCurveTo(27, 43, 13, 51);
      ctx.quadraticCurveTo(-1, 43, 0, 23);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.font = armorFont;
      ctx.strokeText(armor, 36, 47);
      ctx.fillText(armor, 36, 47);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(120, 27, 1);
    sp.position.set(x + (Math.random() - 0.5) * 12, Y(y - 24), 2); // start above the name plate
    sp.renderOrder = 50;
    this.scene.add(sp);
    this.effects.push({ obj: sp, life: 0, max: 1.1, kind: 'text', r: 0 });
  }

  private emberBurst(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.glow.emit({
        x: x + (Math.random() - 0.5) * 24, y, z: 2, vx: (Math.random() - 0.5) * 26, vy: -30 - Math.random() * 70, vz: 0,
        life: 0, max: 0.5 + Math.random() * 0.7, size: 2 + Math.random() * 2.4,
        r: 1, g: 0.6 + Math.random() * 0.3, b: 0.2, grav: -40, drag: 0.3, grow: 0,
      });
    }
  }

  private explode(x: number, y: number, r: number, weapon: WeaponId, state: GameState): void {
    const big = r >= 90;
    this.shake = Math.max(this.shake, Math.min(26, 3 + r * 0.12));
    this.flash = Math.max(this.flash, big ? 0.3 : r > 55 ? 0.16 : 0.08);
    this.impactZoom = 0.78;
    this.impactX = x;
    this.impactY = y;
    const sy = Math.min(y, state.terrain.y(x));
    const def = WEAPONS[weapon];
    const c = hex(def.color);

    // flash
    this.glow.emit({ x, y: sy, z: 6, vx: 0, vy: 0, vz: 0, life: 0, max: big ? 0.3 : 0.18, size: r * 1.4, r: 1, g: 0.95, b: 0.8, grav: 0, drag: 0, grow: 1.5 });
    // soft fireball: bright core that fades quickly (radial texture, no polygon)
    const fb = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    fb.position.set(x, Y(sy), 4);
    fb.scale.setScalar(r * 1.5);
    this.scene.add(fb);
    this.effects.push({ obj: fb, life: 0, max: 0.3, kind: 'fireball', r });
    // one thin fast shock ring with a soft edge
    const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color: '#ffcf8a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.set(x, Y(sy), 5);
    ring.scale.setScalar(r * 0.8);
    this.scene.add(ring);
    this.effects.push({ obj: ring, life: 0, max: 0.35, kind: 'ring', r });
    // soft crater heat glow that cools over a few seconds
    const glowDecal = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ff6a2a', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    glowDecal.position.set(x, Y(state.terrain.y(x)) + 2, 1);
    glowDecal.scale.set(r * 0.8, r * 0.10, 1);
    this.scene.add(glowDecal);
    this.effects.push({ obj: glowDecal, life: 0, max: 3.5, kind: 'glow', r });

    // smoke column drifting with wind
    const smokeN = Math.round(8 + r * 0.14);
    for (let i = 0; i < smokeN; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random() * 0.8) * r * 0.8;
      this.soft.emit({
        x: x + Math.cos(a) * r * 0.15, y: sy + Math.sin(a) * r * 0.1, z: -3,
        vx: Math.cos(a) * sp, vy: -Math.abs(Math.sin(a) * sp) - r * 0.3, vz: 0,
        life: 0, max: 1 + Math.random() * 1.2 + (big ? 0.8 : 0), size: 12 + Math.random() * r * 0.24,
        r: 0.28, g: 0.22, b: 0.2, grav: -12, drag: 0.7, grow: 2.4,
      });
    }
    this.sparkBurst(x, sy, Math.random() < 0.5 ? '#ffd166' : '#ff7b3d', Math.round(10 + r * 0.24), 80 + r * 5);
    this.debris.burst(x, sy, Math.round(4 + r * 0.12), 120 + r * 1.6, hex(ARENAS[this.arena].strata[1]));
    if (weapon === 'napalm') for (let i = 0; i < 14; i++) this.emberBurst(x + (Math.random() - 0.5) * r * 2, sy, 1);
  }

  /* ------------------------------------------------------------ camera */

  pan(dx: number, dy: number): void {
    this.userPanX = Math.max(-WORLD.w, Math.min(WORLD.w, this.userPanX + dx / this.scale));
    this.userPanY = Math.max(-WORLD.h, Math.min(WORLD.h, this.userPanY + dy / this.scale));
  }

  zoom(factor: number): void {
    this.intro = 0;
    this.userZoom = Math.max(0.5, Math.min(3, this.userZoom * factor));
  }

  resetView(): void {
    this.userPanX = 0;
    this.userPanY = 0;
    this.userZoom = 1;
  }

  skipCinematic(): void {
    this.impactZoom = 0;
  }

  worldToScreen(x: number, wy: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, Y(wy), 0).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.cssW, y: (-v.y * 0.5 + 0.5) * this.cssH };
  }

  /** Real pixel heights of the top bar and bottom controls, so the camera can
   *  frame the tank in the free area between them at every screen size. */
  setHudInsets(top: number, bottom: number): void {
    this.hudTop = top;
    this.hudBottom = bottom;
  }

  /** Screen-y fraction (0 top..1 bottom) of each ridge crest centre; for tests. */
  debugRidgeCrests(): number[] {
    return this.ridgeMeshes.map((r) => {
      const v = new THREE.Vector3(this.fx, r.mesh.position.y, r.z).project(this.camera);
      return 0.5 - v.y * 0.5;
    });
  }

  /** Screen-space box of the active tank + its name plate, for HUD-overlap tests. */
  debugTankBox(): { left: number; top: number; right: number; bottom: number } | null {
    if (!this.lastCur) return null;
    const { x, y, size } = this.lastCur;
    const pts: Array<[number, number]> = [
      [x - 34 * size, y + 4], [x + 34 * size, y + 4],
      [x - 39 * size, y - 106 * size], [x + 39 * size, y - 106 * size],
    ];
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const [wx, wy] of pts) {
      const s = this.worldToScreen(wx, wy);
      left = Math.min(left, s.x);
      top = Math.min(top, s.y);
      right = Math.max(right, s.x);
      bottom = Math.max(bottom, s.y);
    }
    return { left, top, right, bottom };
  }

  /** Screen-y fraction of each ridge foot; must sit below the ground line. */
  debugRidgeFeet(): number[] {
    return this.ridgeMeshes.map((r) => {
      const v = new THREE.Vector3(this.fx, r.mesh.position.y - 2000, r.z).project(this.camera);
      return 0.5 - v.y * 0.5;
    });
  }

  screenToWorld(px: number, py: number): { x: number; y: number } {
    const ndc = new THREE.Vector2((px / this.cssW) * 2 - 1, -(py / this.cssH) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3();
    ray.ray.intersectPlane(plane, hit);
    return { x: hit.x, y: -hit.y };
  }

  private updateCamera(state: GameState, dt: number): void {
    const cur = state.tanks[state.order[state.turnIndex]!]!;
    const size = TANK_CLASSES[cur.cls].size;
    const freeH = Math.max(80, this.cssH - this.hudTop - this.hudBottom);
    const midY = this.hudTop + freeH / 2;
    const base = Math.max(this.cssW / 920, this.cssH / 500, 1.95);
    let targetScale = Math.min(base, freeH / (144 * size));
    let tx = cur.x;
    let centerY = cur.y - 47 * size;
    const changed = this.lastTurn !== state.turn;
    this.lastTurn = state.turn;
    if (changed) {
      this.intro = this.reduced ? 0 : 1.55;
      this.resetView();
      this.impactZoom = 0;
    } else if (!this.reduced) this.intro = Math.max(0,this.intro-dt);

    // Fit the whole vertical interval inside the *uncovered* part of the screen.
    // Use the live shell and a single anchor so a distant shooter can't drag
    // the camera away from a landing, including a shot that fell short.
    const framePair = (x: number, y: number, anchor: Tank, impact: boolean) => {
      const extent = TANK_CLASSES[anchor.cls].size;
      const top = Math.min(y - 28, anchor.y - (impact ? 153 : 110) * extent);
      const bottom = Math.max(y + 30, anchor.y + 22);
      tx = (x + anchor.x) / 2;
      centerY = (top + bottom) / 2;
      targetScale = Math.min(base * (impact ? 1.3 : 1),
        this.cssW / (Math.abs(x - anchor.x) + 150), freeH / (bottom - top + 14));
    };
    const nearest = (x: number, tanks: Tank[]) => tanks.reduce((near, t) =>
      Math.abs(t.x - x) < Math.abs(near.x - x) ? t : near, cur);
    const p = state.projectile ?? state.extra[0];
    const landing = state.phase === 'flying' && p && p.vy > 0;
    if (this.impactZoom > 0 && !this.reduced) {
      // Include newly wrecked tanks. Keep the impact framed through the blast.
      framePair(this.impactX, this.impactY, nearest(this.impactX, state.tanks), true);
      // Slow motion can outlast the zoom timer. Don't cut back to the old
      // shooter for a handful of frames before handing over the turn.
      this.impactZoom = Math.max(state.phase === 'between' ? 0.01 : 0, this.impactZoom - dt);
    } else if (state.phase === 'flying' && p && !this.reduced) {
      const anchor = landing ? nearest(p.x + p.vx * 0.18, state.tanks.filter(t => t.alive)) : cur;
      framePair(p.x, p.y, anchor, false);
    } else {
      let left = cur.x, right = cur.x, top = cur.y-110*size, bottom = cur.y+22;
      for (const tank of state.tanks) {
        if (!tank.alive) continue;
        left = Math.min(left,tank.x);
        right = Math.max(right,tank.x);
        top = Math.min(top,tank.y-110*TANK_CLASSES[tank.cls].size);
        bottom = Math.max(bottom,tank.y+22);
      }
      const fit = Math.min(this.cssW/(right-left+122),freeH/(bottom-top+20));
      if (this.intro > 0 || this.reduced || this.dragging || this.pinned || fit >= targetScale) {
        tx = (left+right)/2;
        centerY = (top+bottom)/2;
        targetScale = Math.min(targetScale,fit);
      }
    }
    targetScale = Math.max(0.32, Math.min(4, targetScale * this.userZoom));
    const k = changed || this.resized || this.reduced ? 1 : 1 - Math.exp(-dt * (landing || this.impactZoom > 0 ? 14 : 8));
    this.resized = false;
    this.scale += (targetScale - this.scale) * k;
    const viewH = this.cssH / this.scale;
    const ty = centerY - (midY - this.cssH / 2) / this.scale;
    const cx = Math.max(0, Math.min(WORLD.w, tx + this.userPanX));
    const cy = ty + this.userPanY;
    this.fx += (cx - this.fx) * k;
    this.fy += (cy - this.fy) * k;
    const dist = viewH / (2 * TAN_HALF);
    const shakeX = this.shake ? (Math.random() - 0.5) * this.shake * 1.4 : 0;
    const shakeY = this.shake ? (Math.random() - 0.5) * this.shake * 1.1 : 0;
    this.camera.position.set(this.fx + shakeX, Y(this.fy) + shakeY, dist);
    this.camera.lookAt(this.fx + shakeX, Y(this.fy) + shakeY, 0);
    // fit the shadow camera to the visible area so it stays crisp
    this.key.position.set(this.fx + 240, 340, 460);
    this.key.target.position.set(this.fx, Y(this.fy), 0);
    // place ridge crests ~15% of screen height above the ground line in every
    // view (perspective-correct per layer), feet always reaching below it
    const visH = this.cssH / this.scale;
    const rdist = visH / (2 * TAN_HALF);
    // ridges a little lower while aiming so the barrel/aim dots stand on sky
    const lift = state.phase === 'flying' ? 0.08 : 0.014;
    for (const r of this.ridgeMeshes) {
      r.mesh.position.y = -this.fy + (lift + r.par * 0.62) * visH * ((rdist - r.z) / rdist);
      r.mesh.position.x = this.fx * r.par;
    }
    this.flashMesh.position.set(this.fx, Y(this.fy), dist - 10);
  }

  /* -------------------------------------------------------------- draw */

  draw(state: GameState, opts: DrawOpts): void {
    const now = performance.now() / 1000;
    const dt = this.lastNow ? Math.min(0.05, now - this.lastNow) : 0.016;
    this.lastNow = now;
    this.time += dt;
    const reduce = this.reduced = !!opts.reduceMotion;

    // auto quality from frame time
    this.frameAvg = this.frameAvg * 0.95 + (dt * 1000) * 0.05;
    if (this.frameAvg > 26 && this.quality === 'high') this.setQuality('medium');
    else if (this.frameAvg > 34 && this.quality === 'medium') this.setQuality('low');

    if (reduce) { this.shake = 0; this.impactZoom = 0; }
    this.syncTerrain(state);
    this.syncBridgesLava(state);
    this.syncFieldObjects(state);
    const viewportChanged = this.resized;
    const lightX = this.key.position.x, targetY = this.key.target.position.y;
    this.updateCamera(state, dt);
    // Both light and target follow fx. Only the target follows fy.
    const lightMoved = lightX !== this.key.position.x || targetY !== this.key.target.position.y;
    if (this.sky) {
      const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
      u.pan.value = this.fx * 0.000016;
      if (!reduce) u.drift.value -= dt * state.wind * 0.00008;
    }
    const curT = state.tanks[state.order[state.turnIndex]!]!;
    this.lastCur = { x: curT.x, y: curT.y, size: TANK_CLASSES[curT.cls].size };

    const nameFor = opts.nameFor ?? ((t: Tank) => t.callsign);
    const curId = state.order[state.turnIndex];
    for (const t of state.tanks) {
      let v = this.tankViews.get(t.id);
      if (!v) {
        v = new TankView(t, nameFor(t), this.tread);
        this.tankViews.set(t.id, v);
        this.scene.add(v.group);
      }
      v.update(dt, this.time, t.id === curId && state.phase !== 'over', opts.alpha ?? 1, nameFor(t), state, reduce);
      if (!reduce && t.alive && t.hp/t.maxHp < 0.22 && Math.random() < dt*1.3)
        this.sparkBurst(t.x-t.facing*13,t.y-17,'#ffa047',3,60);
      // damage smoke
      if (t.alive && t.hp / t.maxHp < 0.35 && Math.random() < 0.3) {
        this.soft.emit({
          x: t.x + (Math.random() - 0.5) * 16, y: t.y - 24, z: 2, vx: (Math.random() - 0.5) * 12, vy: -30 - Math.random() * 20, vz: 0,
          life: 0, max: 0.9, size: 7, r: 0.2, g: 0.18, b: 0.18, grav: -16, drag: 0.6, grow: 2,
        });
      }
      if (!t.alive && Math.random() < 0.2) {
        this.soft.emit({
          x: t.x + (Math.random() - 0.5) * 14, y: t.y - 18, z: 2, vx: (Math.random() - 0.5) * 10, vy: -26, vz: 0,
          life: 0, max: 1.2, size: 8, r: 0.16, g: 0.15, b: 0.15, grav: -14, drag: 0.5, grow: 2.4,
        });
      }
      // driving dust
      if (t.alive && Math.abs(t.driveVel) > 4 && Math.random() < 0.6) {
        const c = hex(ARENAS[this.arena].strata[0]);
        this.soft.emit({
          x: t.x - Math.sign(t.driveVel) * 22, y: t.y - 2, z: 3, vx: -Math.sign(t.driveVel) * 30, vy: -12 - Math.random() * 16, vz: 0,
          life: 0, max: 0.6, size: 6, r: c.r, g: c.g, b: c.b, grav: -6, drag: 1, grow: 2,
        });
      }
    }

    // projectiles
    const active = this.activeIds;
    active.clear();
    const list = this.visibleShots;
    list.length = 0;
    if (state.projectile) list.push(state.projectile);
    for (const p of state.extra) list.push(p);
    const alpha = opts.alpha ?? 1;
    for (const p of list) {
      active.add(p.id);
      let v = this.projViews.get(p.id);
      if (!v) {
        v = new ProjectileView(p.weapon);
        this.projViews.set(p.id, v);
        this.scene.add(v.group, v.trail);
      }
      v.update(p, alpha);
      if (Math.random() < 0.5) {
        this.soft.emit({
          x: p.x, y: p.y, z: 1, vx: (Math.random() - 0.5) * 10, vy: -8, vz: 0,
          life: 0, max: 0.5, size: 4, r: 0.6, g: 0.55, b: 0.5, grav: -8, drag: 1, grow: 2,
        });
      }
    }
    for (const [id, v] of this.projViews) {
      if (!active.has(id)) {
        this.scene.remove(v.group, v.trail);
        v.dispose();
        this.projViews.delete(id);
      }
    }

    // aim preview + last shot trace
    this.updatePreview(state, opts.preview);

    // fires
    this.drawFires(state);
    if (!reduce) this.ambientParticles(state);
    // drift the plane and bob the birds
    if (!reduce) this.planeX += dt * 26;
    if (this.planeX > WORLD.w + 300) this.planeX = -300;
    const plane = this.skyLife.getObjectByName('plane');
    if (plane) plane.position.x = this.planeX;
    for (const b of this.skyLife.children) {
      if (!reduce && b.name === 'bird') {
        b.position.x += dt * 14;
        if (b.position.x > WORLD.w + 200) b.position.x = -200;
        b.position.y += Math.sin(this.time * 3 + (b.userData.ph as number)) * dt * 6;
      }
    }

    this.soft.update(dt, state.wind);
    this.glow.update(dt, state.wind);
    this.debris.update(dt, (x) => state.terrain.y(x));
    this.updateEffects(dt, state);

    this.shake = Math.max(0, this.shake - dt * 34 - this.shake * dt * 3.5);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    (this.flashMesh.material as THREE.MeshBasicMaterial).opacity = reduce ? 0 : Math.min(0.22, this.flash);
    if (reduce) this.shake = 0;

    // Static lighting can reuse the shadow texture while only the sky,
    // flag and particles move. Also refresh when an async rig replaces its proxy.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = viewportChanged || lightMoved || !this.key.shadow.map ||
      state.phase !== 'aim' || !!curT.driveVel ||
      !!state.terrain.loose || this.lastShadowAngle !== curT.angle || this.time - this.shadowTime > 0.24;
    if (this.renderer.shadowMap.needsUpdate) {
      this.shadowTime = this.time;
      this.lastShadowAngle = curT.angle;
    }
    this.renderer.render(this.scene, this.camera);
  }

  private updatePreview(state: GameState, enabled: boolean): void {
    const t = state.tanks[state.order[state.turnIndex]!]!;
    const show = enabled && state.phase === 'aim' && t.human && t.weapon !== 'shield' && t.weapon !== 'emp';
    if (show) {
      const dot = Math.min(2.6,Math.max(1,this.cssH/480 / this.scale));
      const old = this.guideCache;
      if (old.tank===t.id && old.angle===t.angle && old.power===t.power && old.weapon===t.weapon &&
          old.facing===t.facing && old.x===t.x && old.y===t.y && old.wind===state.wind &&
          old.bonus===!!t.rangeBonus && Math.abs(old.dot-dot)<0.025 && !state.terrain.loose) return;
      old.tank=t.id; old.angle=t.angle; old.power=t.power; old.weapon=t.weapon; old.facing=t.facing;
      old.x=t.x; old.y=t.y; old.wind=state.wind; old.dot=dot; old.bonus=!!t.rangeBonus;
      const size = TANK_CLASSES[t.cls].size;
      const plate = t.y - (t.cls === 'artillery' ? 94 : 80) * size;
      const arc = previewArc(state).filter(p => {
        if (Math.abs(p.x - t.x) < 42 * size && Math.abs(p.y - plate) < 23 * size) return false;
        return Math.hypot(p.x - t.x, p.y - t.y + 22) > (t.cls === 'artillery' ? 54 : 40) * size;
      });
      this.aimEdge.set(arc, 14*dot);
      this.aimFill.set(arc, 9*dot);
    } else {
      this.guideCache.tank=-1;
      this.aimEdge.hide();
      this.aimFill.hide();
    }
    if (t.lastTrail && t.lastTrail.length > 1 && state.phase === 'aim' && t.human) {
      const pos = this.lastTrailLine.geometry.getAttribute('position');
      const count = Math.min(pos.count, t.lastTrail.length);
      for (let i = 0; i < count; i++) {
        const p = t.lastTrail[i]!;
        pos.setXYZ(i, p.x, Y(p.y), 1);
      }
      pos.needsUpdate = true;
      this.lastTrailLine.geometry.setDrawRange(0, count);
      this.lastTrailLine.visible = true;
    } else {
      this.lastTrailLine.visible = false;
    }
  }

  private ambientParticles(state: GameState): void {
    const a = this.arena;
    const n = a === 'snow' ? 3 : a === 'volcano' ? 2 : 1;
    const halfW = this.cssW / this.scale / 2;
    for (let i = 0; i < n; i++) {
      if (Math.random() < 0.5) continue;
      const x = this.fx + (Math.random() - 0.5) * halfW * 2;
      if (a === 'snow') {
        this.soft.emit({ x, y: this.fy - 320, z: 6, vx: state.wind * 4, vy: 40 + Math.random() * 30, vz: 0, life: 0, max: 3, size: 3 + Math.random() * 3, r: 1, g: 1, b: 1, grav: 8, drag: 0.2, grow: 0 });
      } else if (a === 'volcano') {
        this.glow.emit({ x, y: this.fy + 220, z: 4, vx: (Math.random() - 0.5) * 10, vy: -30 - Math.random() * 40, vz: 0, life: 0, max: 2, size: 2 + Math.random() * 2, r: 1, g: 0.5, b: 0.15, grav: -10, drag: 0.2, grow: 0 });
      } else {
        this.soft.emit({ x, y: this.fy - 200 + Math.random() * 320, z: 5, vx: state.wind * 5, vy: 5, vz: 0, life: 0, max: 2.5, size: 2 + Math.random() * 2, r: 0.85, g: 0.75, b: 0.6, grav: 0, drag: 0.3, grow: 0.5 });
      }
    }
  }

  private drawFires(state: GameState): void {
    for (const fire of state.fires) {
      if (Math.random() < 0.5) {
        this.glow.emit({
          x: fire.x + (Math.random() - 0.5) * fire.r * 1.6, y: state.terrain.y(fire.x) - 4, z: 2,
          vx: (Math.random() - 0.5) * 16, vy: -40 - Math.random() * 50, vz: 0,
          life: 0, max: 0.4 + Math.random() * 0.4, size: 6 + Math.random() * 6,
          r: 1, g: 0.55 + Math.random() * 0.3, b: 0.15, grav: -30, drag: 0.4, grow: 0.5,
        });
      }
    }
  }

  private updateEffects(dt: number, state: GameState): void {
    let count = 0;
    for (const e of this.effects) {
      e.life += dt;
      const t = e.life / e.max;
      if (t >= 1) {
        this.scene.remove(e.obj);
        const material = (e.obj as THREE.Sprite).material;
        if (e.kind === 'text') material.map?.dispose();
        material.dispose();
        continue;
      }
      if (e.kind === 'fireball') {
        e.obj.scale.setScalar(e.r * (1.45 + t * 1.2));
        (e.obj as THREE.Sprite).material.opacity = 0.95 * (1 - t) * (1 - t);
      } else if (e.kind === 'ring') {
        e.obj.scale.setScalar(e.r * (0.9 + t * 2.4));
        (e.obj as THREE.Sprite).material.opacity = 0.8 * (1 - t);
      } else if (e.kind === 'glow') {
        e.obj.position.y = Y(state.terrain.y(e.obj.position.x)) + 1;
        (e.obj as THREE.Sprite).material.opacity = 0.5 * (1 - t);
      } else if (e.kind === 'text') {
        e.obj.position.y += dt * 42;
        (e.obj as THREE.Sprite).material.opacity = 1 - t * t;
      }
      this.effects[count++] = e;
    }
    this.effects.length = count;
  }

  dispose(): void {
    this.disposeTanks();
    // release every geometry/material/texture so repeated battles do not leak
    // WebGL contexts (the browser drops them after ~16 and the picture goes black)
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (mat) {
        for (const m of Array.isArray(mat) ? mat : [mat]) {
          for (const key of Object.keys(m) as Array<keyof THREE.Material>) {
            const val = (m as unknown as Record<string, unknown>)[key as string];
            if (val && (val as THREE.Texture).isTexture) (val as THREE.Texture).dispose();
          }
          m.dispose();
        }
      }
    });
    this.tread.dispose();
    this.cloudField.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** A small triangular filter fades the bright topsoil into exposed earth
 *  even when a blast removes an entire layer in one heightmap column. */
function soilExposure(surface: Float32Array, original: Float32Array, center: number): number {
  const radius = 6;
  let sum = 0, weights = 0;
  for (let j = Math.max(0, center - radius); j <= Math.min(center + radius, surface.length - 1); j++) {
    const weight = radius + 1 - Math.abs(j - center);
    sum += weight * THREE.MathUtils.smoothstep(surface[j]! - original[j]!, 0, 18);
    weights += weight;
  }
  return sum / weights;
}