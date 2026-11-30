import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  DAIRY_BARN_CENTER,
  FARM_YARD_CENTER,
  getShorelineX,
  getSurfaceType,
  getTerrainHeight,
  OSM_DATA,
  REAL_SPOTS,
  WATER_LEVEL
} from './terrain';
import { GNOME_COUNT, SECRET_DEFS, type BavarianDiscoveryTracker, type SecretDef } from './discoveries';
import type { RealMuensingWorld } from './realWorld';
import { FLECKVIEH_COWS } from './worldDetails';

/**
 * [quill/eggs] Easter eggs & secrets.
 *
 * Small, Bavarian-flavoured surprises hidden around the valley. Each one is a tiny hand-built model (merged into
 * one vertex-coloured mesh where possible), shown only within its own draw distance and only when its condition
 * holds (time of day, season, vehicle). Finding one logs it in the Discovery Journal (see SECRET_DEFS in
 * src/discoveries.ts) and raises a toast through the `onFound` hook.
 */

export interface EggFrame {
  camera: THREE.Camera;
  player: THREE.Vector3;
  mode: string;
  timeOfDay: string;
  weather: string;
  elapsed: number;
}

export interface EasterEggHooks {
  /** Toast text for a newly found secret (already recorded in the tracker). */
  onFound: (message: string) => void;
  /** Synth output for moo / stork clatter. Null while audio is off or muted. */
  getAudio: () => { ctx: AudioContext; out: GainNode } | null;
}

interface Egg {
  id: string;
  root: THREE.Object3D;
  anchor: THREE.Vector3;
  drawDist: number;
  isActive: (f: EggFrame) => boolean;
  tryFind: (f: EggFrame) => boolean;
  animate?: (dt: number, f: EggFrame) => void;
}

type ColliderBox = [number, number, number, number, number, number, number?];

// ---------------------------------------------------------------------------------------------------------------
// Geometry kit: bake many small coloured primitives into one non-indexed geometry with vertex colours.
// ---------------------------------------------------------------------------------------------------------------

const tmpColor = new THREE.Color();
const tmpMat4 = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();

type V3 = [number, number, number];

class Kit {
  private parts: THREE.BufferGeometry[] = [];

  /** Adds a primitive with one colour, or a per-triangle colour function of the triangle centroid (local space). */
  add(
    geo: THREE.BufferGeometry,
    color: number | ((c: THREE.Vector3) => number),
    pos: V3 = [0, 0, 0],
    rot: V3 = [0, 0, 0],
    scale: V3 = [1, 1, 1]
  ): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    g.deleteAttribute('uv');
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const cen = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      let hex: number;
      if (typeof color === 'number') hex = color;
      else {
        cen.set(
          (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3,
          (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3,
          (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3
        );
        hex = color(cen);
      }
      tmpColor.setHex(hex, THREE.SRGBColorSpace);
      for (let k = 0; k < 3 && i + k < p.count; k++) {
        col[(i + k) * 3] = tmpColor.r;
        col[(i + k) * 3 + 1] = tmpColor.g;
        col[(i + k) * 3 + 2] = tmpColor.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    tmpEuler.set(rot[0], rot[1], rot[2]);
    tmpQuat.setFromEuler(tmpEuler);
    tmpMat4.compose(new THREE.Vector3(...pos), tmpQuat, new THREE.Vector3(...scale));
    g.applyMatrix4(tmpMat4);
    this.parts.push(g);
    return this;
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts, false) ?? new THREE.BufferGeometry();
    for (const g of this.parts) g.dispose();
    this.parts = [];
    merged.computeBoundingSphere();
    return merged;
  }

  mesh(mat: THREE.Material, shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(this.build(), mat);
    m.castShadow = shadow;
    m.receiveShadow = false;
    return m;
  }
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const sph = (r: number, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const cyl = (rt: number, rb: number, h: number, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s);
const cone = (r: number, h: number, s = 10) => new THREE.ConeGeometry(r, h, s);

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Pretzel (Brezn) as three tubes: thick belly + two thin twisted arms. Width ~1.24 at scale 1, in the XY plane. */
function addPretzel(kit: Kit, color: number, scale: number, pos: V3, rot: V3 = [0, 0, 0]): void {
  const v = (x: number, y: number, z = 0) => new THREE.Vector3(x * scale, y * scale, z * scale);
  const belly = new THREE.CatmullRomCurve3([v(-0.56, -0.12), v(-0.42, -0.44), v(0, -0.58), v(0.42, -0.44), v(0.56, -0.12)]);
  const armR = new THREE.CatmullRomCurve3([
    v(0.56, -0.12),
    v(0.64, 0.26),
    v(0.42, 0.53),
    v(0.13, 0.43),
    v(0, 0.1, 0.04),
    v(-0.15, -0.2),
    v(-0.3, -0.42)
  ]);
  const armL = new THREE.CatmullRomCurve3([
    v(-0.56, -0.12),
    v(-0.64, 0.26),
    v(-0.42, 0.53),
    v(-0.13, 0.43),
    v(0, 0.1, -0.04),
    v(0.15, -0.2),
    v(0.3, -0.42)
  ]);
  const place = (g: THREE.BufferGeometry) => {
    tmpEuler.set(rot[0], rot[1], rot[2]);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(tmpEuler));
    return g;
  };
  kit.add(place(new THREE.TubeGeometry(belly, 18, 0.13 * scale, 8, false)), color, pos);
  kit.add(place(new THREE.TubeGeometry(armR, 22, 0.075 * scale, 7, false)), color, pos);
  kit.add(place(new THREE.TubeGeometry(armL, 22, 0.075 * scale, 7, false)), color, pos);
  // Coarse salt crystals on the belly
  for (let i = 0; i < 9; i++) {
    const t = 0.08 + (i / 8) * 0.84;
    const p = belly.getPoint(t);
    const s = new THREE.Vector3(0, 0, 0.12 * scale).applyEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    const q = p.clone().applyEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    kit.add(box(0.05 * scale, 0.05 * scale, 0.05 * scale), 0xfbfbf6, [pos[0] + q.x + s.x, pos[1] + q.y + s.y, pos[2] + q.z + s.z], [i, i * 2, 0]);
  }
}

function makeGlowTexture(star: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,250,210,0.75)');
  grd.addColorStop(1, 'rgba(255,240,180,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  if (star) {
    g.fillStyle = 'rgba(255,255,240,0.95)';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? 31 : 4;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeZzzTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 22px Georgia, serif';
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(40,50,70,0.55)';
  g.fillStyle = '#ffffff';
  const zs: [string, number, number, number][] = [
    ['z', 12, 52, 18],
    ['z', 36, 38, 24],
    ['Z', 62, 24, 30]
  ];
  for (const [t, x, y, size] of zs) {
    g.font = `bold ${size}px Georgia, serif`;
    g.strokeText(t, x, y);
    g.fillText(t, x, y);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSignTexture(lines: string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#7a5532';
  g.fillRect(0, 0, 256, 96);
  for (let y = 6; y < 96; y += 18) {
    g.fillStyle = 'rgba(40,24,10,0.18)';
    g.fillRect(0, y, 256, 2);
  }
  g.strokeStyle = '#4a3018';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 90);
  g.fillStyle = '#f4ead2';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 30px Georgia, serif';
  g.fillText(lines[0], 128, lines.length > 1 ? 34 : 48);
  if (lines[1]) {
    g.font = 'italic 20px Georgia, serif';
    g.fillText(lines[1], 128, 68);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------------------------------------------

export class EasterEggs {
  private readonly scene: THREE.Scene;
  private readonly world: RealMuensingWorld;
  private readonly tracker: BavarianDiscoveryTracker;
  private readonly hooks: EasterEggHooks;
  private readonly eggs: Egg[] = [];
  private readonly defs = new Map<string, SecretDef>(SECRET_DEFS.map((d) => [d.id, d]));

  private readonly vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.0 });
  private readonly goldMat = new THREE.MeshStandardMaterial({
    color: 0xffc93c,
    metalness: 0.9,
    roughness: 0.22,
    emissive: 0x6a4800,
    emissiveIntensity: 0.45
  });
  private readonly glowTex = makeGlowTexture(false);
  private readonly starTex = makeGlowTexture(true);

  private colliders: ColliderBox[] = [];
  /** Garden spots already taken by another secret, so two never share a garden. */
  private usedSpots: THREE.Vector2[] = [];
  private checkTimer = 0;
  private visTimer = 0;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();

  // Gnomes
  private gnomeSpots: THREE.Vector3[] = [];

  // Cow chorus
  private cowBounce: { obj: THREE.Object3D; baseY: number; t: number; delay: number }[] = [];

  // Lake monster
  private monster: THREE.Group | null = null;
  private monsterT = -1;
  private monsterOpenWaterSec = 0;
  private monsterNextAt = 40 + Math.random() * 20;
  private monsterHumps: THREE.Mesh[] = [];
  private monsterHead: THREE.Object3D | null = null;
  private monsterRings: THREE.Mesh[] = [];
  private monsterDir = new THREE.Vector3(1, 0, 0);
  private monsterOrigin = new THREE.Vector3();

  constructor(scene: THREE.Scene, world: RealMuensingWorld, tracker: BavarianDiscoveryTracker, hooks: EasterEggHooks) {
    this.scene = scene;
    this.world = world;
    this.tracker = tracker;
    this.hooks = hooks;

    this.buildWolpertinger();
    this.buildBottle();
    this.buildBalloon();
    this.buildParaglider();
    this.buildPretzel();
    this.buildLakeMonster();
    this.buildPanoramaBench();
    this.buildSwans();
    this.buildBrotzeit();
    this.buildFireflies();

    // Garden & rooftop secrets need the LoD2 building boxes (same file the village uses; cached by the browser).
    fetch('./map/lod2_colliders.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((boxes: ColliderBox[]) => {
        this.colliders = boxes;
        this.buildGoldenMass();
        this.buildStorks();
        this.buildGnomes();
        this.buildCat();
        this.buildSandbox();
        this.refreshVisibility(null);
      })
      .catch(() => {
        // Without colliders those secrets simply stay hidden.
      });
  }

  // ===========================================================================================================
  // Public API
  // ===========================================================================================================

  public update(dt: number, f: EggFrame): void {
    this.visTimer -= dt;
    if (this.visTimer <= 0) {
      this.visTimer = 0.25;
      this.refreshVisibility(f);
    }
    for (const egg of this.eggs) {
      if (egg.root.visible && egg.animate) egg.animate(dt, f);
    }
    this.updateCowBounce(dt);
    this.updateLakeMonster(dt, f);

    this.checkTimer -= dt;
    if (this.checkTimer <= 0) {
      this.checkTimer = 0.2;
      for (const egg of this.eggs) {
        if (!egg.root.visible || this.tracker.isSecretFound(egg.id)) continue;
        if (egg.tryFind(f)) this.reveal(egg.id);
      }
      this.checkGnomes(f);
    }
  }

  /** Horn / bike bell pressed at `pos`. Nearby cows moo back. Returns how many answered. */
  public onHorn(pos: THREE.Vector3): number {
    const answering: THREE.Object3D[] = [];
    for (const cow of FLECKVIEH_COWS) {
      if (cow.position.distanceTo(pos) < 40) answering.push(cow);
    }
    const inBarn = Math.hypot(pos.x - DAIRY_BARN_CENTER.x, pos.z - DAIRY_BARN_CENTER.z) < 45;
    const count = answering.length + (inBarn ? 6 : 0);
    if (count === 0) return 0;
    const audio = this.hooks.getAudio();
    const voices = Math.min(4, count);
    for (let i = 0; i < voices; i++) {
      if (audio) this.playMoo(audio.ctx, audio.out, 0.35 + i * 0.55 + Math.random() * 0.25, 0.82 + Math.random() * 0.35);
    }
    for (let i = 0; i < answering.length; i++) {
      const cow = answering[i];
      if (this.cowBounce.some((b) => b.obj === cow)) continue;
      this.cowBounce.push({ obj: cow, baseY: cow.position.y, t: 0, delay: 0.3 + i * 0.22 });
    }
    if (this.tracker.markSecret('moo')) this.announce('moo');
    return count;
  }

  /** Harness/debug: where every secret lives and whether it is currently shown. */
  public debugList(): { id: string; x: number; y: number; z: number; visible: boolean; found: boolean }[] {
    const out = this.eggs.map((e) => {
      const p = e.root.getWorldPosition(new THREE.Vector3());
      if (e.anchor.lengthSq() > 0 && e.root.parent === this.scene) p.copy(e.anchor);
      return {
        id: e.id,
        x: +p.x.toFixed(1),
        y: +p.y.toFixed(1),
        z: +p.z.toFixed(1),
        visible: e.root.visible,
        found: this.tracker.isSecretFound(e.id)
      };
    });
    this.gnomeSpots.forEach((g, i) =>
      out.push({ id: `gnome_${i}`, x: +g.x.toFixed(1), y: +g.y.toFixed(1), z: +g.z.toFixed(1), visible: true, found: this.tracker.gnomeIds.has(i) })
    );
    return out;
  }

  /** Harness/debug: start the lake monster sequence in front of the player right now. */
  public debugTriggerMonster(f: { player: THREE.Vector3; camera: THREE.Camera }): void {
    this.startMonster(f.player, f.camera);
  }

  // ===========================================================================================================
  // Shared helpers
  // ===========================================================================================================

  private announce(id: string): void {
    const def = this.defs.get(id);
    if (!def) return;
    const { found, total } = this.tracker.getSecretCount();
    this.hooks.onFound(`✦ Secret found (${found}/${total}): ${def.title} — ${def.subtitle}`);
  }

  private reveal(id: string): void {
    if (this.tracker.markSecret(id)) this.announce(id);
  }

  private refreshVisibility(f: EggFrame | null): void {
    for (const egg of this.eggs) {
      if (!f) continue;
      const camPos = f.camera.position;
      const anchor = egg.root.parent === this.scene ? egg.anchor : egg.root.getWorldPosition(this.tmpV2);
      const near = camPos.distanceTo(anchor) < egg.drawDist;
      egg.root.visible = near && egg.isActive(f);
    }
  }

  /** True when `p` is within `maxDist` of the camera and projects comfortably inside the screen. */
  private inView(f: EggFrame, p: THREE.Vector3, maxDist: number, margin = 0.85): boolean {
    if (f.camera.position.distanceTo(p) > maxDist) return false;
    this.tmpV.copy(p).project(f.camera);
    return this.tmpV.z < 1 && Math.abs(this.tmpV.x) < margin && Math.abs(this.tmpV.y) < margin;
  }

  private near(f: EggFrame, p: THREE.Vector3, r: number): boolean {
    const dx = f.player.x - p.x;
    const dz = f.player.z - p.z;
    return dx * dx + dz * dz < r * r;
  }

  private addEgg(egg: Egg): void {
    egg.root.visible = false;
    if (!egg.root.parent) this.scene.add(egg.root);
    this.eggs.push(egg);
  }

  /** Clear of every building box (LoD2 colliders + the world's explorer OBBs) by `pad` metres. */
  private clearOfBuildings(x: number, z: number, pad: number): boolean {
    for (const b of this.colliders) {
      const dx = x - b[0];
      const dz = z - b[2];
      const r = Math.hypot(b[3], b[5]) * 0.5 + pad;
      if (dx * dx + dz * dz > r * r) continue;
      const rot = b[6] ?? 0;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) < b[3] * 0.5 + pad && Math.abs(lz) < b[5] * 0.5 + pad) return false;
    }
    for (const o of this.world.buildingObbs) {
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz > (o.boundR + pad) * (o.boundR + pad)) continue;
      const lx = dx * o.cos - dz * o.sin;
      const lz = dx * o.sin + dz * o.cos;
      if (Math.abs(lx) < o.hw + pad && Math.abs(lz) < o.hd + pad) return false;
    }
    return true;
  }

  private grassyAround(x: number, z: number, r: number): boolean {
    if (getSurfaceType(x, z) !== 'grass') return false;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      if (getSurfaceType(x + Math.cos(a) * r, z + Math.sin(a) * r) !== 'grass') return false;
    }
    return true;
  }

  private distToRoad(x: number, z: number, limit: number): number {
    let best = limit;
    for (const r of OSM_DATA.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i];
        const [bx, bz] = r.pts[i + 1];
        if (Math.min(ax, bx) - best > x || Math.max(ax, bx) + best < x) continue;
        if (Math.min(az, bz) - best > z || Math.max(az, bz) + best < z) continue;
        const dx = bx - ax;
        const dz = bz - az;
        const l2 = dx * dx + dz * dz;
        const t = l2 > 1e-4 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
        if (d < best) best = d;
      }
    }
    return best;
  }

  /** Nearest open grassy spot to (x, z), searching outward in rings. */
  private findOpenSpot(x: number, z: number, maxR: number, clearR: number, roadClear = 6): [number, number] {
    for (let r = 0; r <= maxR; r += 3) {
      const steps = Math.max(1, Math.round((r * Math.PI * 2) / 4));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2 + r * 0.37;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (!this.grassyAround(px, pz, clearR)) continue;
        if (!this.clearOfBuildings(px, pz, clearR + 0.5)) continue;
        if (this.distToRoad(px, pz, roadClear + 1) < roadClear) continue;
        return [px, pz];
      }
    }
    return [x, z];
  }

  /**
   * A garden spot off one corner of a house box: on grass, clear of roads and other houses. Corners are used because
   * the village gardens (src/villageLife.ts) put hedges, flowerbeds, benches and woodpiles along the facades.
   */
  private gardenSpot(b: ColliderBox, gap: number, pad: number): { x: number; z: number; face: number } | null {
    const [cx, , cz, w, , d] = b;
    const rot = b[6] ?? 0;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (const [sx, sz] of [
      [1, 1],
      [-1, -1],
      [-1, 1],
      [1, -1]
    ]) {
      const lx = sx * (w * 0.5 + gap);
      const lz = sz * (d * 0.5 + gap);
      const x = cx + lx * c + lz * s;
      const z = cz - lx * s + lz * c;
      if (this.usedSpots.some((u) => Math.hypot(u.x - x, u.y - z) < 25)) continue;
      if (!this.grassyAround(x, z, pad)) continue;
      if (this.distToRoad(x, z, 7) < 5) continue;
      if (!this.clearOfBuildings(x, z, Math.min(pad, gap - 0.4))) continue;
      this.usedSpots.push(new THREE.Vector2(x, z));
      // Face away from the house across its z side
      return { x, z, face: Math.atan2(sz * s, sz * c) };
    }
    return null;
  }

  private housesNear(x: number, z: number, r: number): ColliderBox[] {
    return this.colliders
      .filter((b) => {
        if (Math.hypot(b[0] - x, b[2] - z) > r) return false;
        if (b[3] < 6 || b[5] < 6 || b[3] > 24 || b[5] > 24 || b[4] < 4) return false;
        if (Math.hypot(b[0] - FARM_YARD_CENTER.x, b[2] - FARM_YARD_CENTER.z) < 70) return false;
        if (Math.hypot(b[0] - DAIRY_BARN_CENTER.x, b[2] - DAIRY_BARN_CENTER.z) < 70) return false;
        return true;
      })
      .sort((a, b) => hash(a[0] * 0.13 + a[2]) - hash(b[0] * 0.13 + b[2]));
  }

  // ===========================================================================================================
  // 1. Wolpertinger: blue hour only, at the woodland edge west of Wimpasing
  // ===========================================================================================================

  private buildWolpertinger(): void {
    const fur = 0x8b6844;
    const kit = new Kit();
    kit.add(sph(0.3, 12, 9), fur, [0, 0.3, 0], [0, 0, 0], [1, 0.82, 1.35]);
    kit.add(sph(0.16, 10, 8), 0xf2ede2, [0, 0.36, -0.37]); // white tail puff
    kit.add(sph(0.19, 10, 8), fur, [0, 0.55, 0.36], [0, 0, 0], [1, 0.95, 1.15]);
    kit.add(sph(0.07, 8, 6), 0x5d4128, [0, 0.52, 0.56]); // snout
    kit.add(sph(0.03, 6, 5), 0x2a1a12, [0, 0.55, 0.62]); // nose
    for (const sx of [-1, 1]) {
      kit.add(cyl(0.05, 0.06, 0.42, 7), fur, [sx * 0.09, 0.86, 0.3], [-0.35, 0, sx * 0.22], [1, 1, 0.55]);
      kit.add(cyl(0.032, 0.04, 0.36, 6), 0xd7a98a, [sx * 0.095, 0.86, 0.33], [-0.35, 0, sx * 0.22], [1, 1, 0.4]);
      // Little roe-deer antlers with a tine each
      kit.add(cyl(0.018, 0.028, 0.32, 5), 0xe8dcc0, [sx * 0.07, 0.86, 0.42], [-0.25, 0, sx * 0.42]);
      kit.add(cyl(0.014, 0.02, 0.15, 5), 0xe8dcc0, [sx * 0.15, 0.93, 0.48], [0.6, 0, sx * 0.9]);
      kit.add(cyl(0.014, 0.02, 0.13, 5), 0xe8dcc0, [sx * 0.11, 1.02, 0.38], [-0.9, 0, sx * 0.4]);
      // Fangs
      kit.add(cone(0.016, 0.07, 5), 0xfffdf4, [sx * 0.03, 0.45, 0.57], [Math.PI, 0, 0]);
      // Legs
      kit.add(sph(0.09, 8, 6), fur, [sx * 0.17, 0.14, -0.2], [0, 0, 0], [0.9, 0.7, 1.6]);
      kit.add(sph(0.06, 8, 6), fur, [sx * 0.13, 0.08, 0.26], [0, 0, 0], [0.9, 0.9, 1.2]);
    }
    const body = kit.mesh(this.vcMat);
    const root = new THREE.Group();
    const hop = new THREE.Group();
    hop.add(body);
    // Pheasant-like wings (animated)
    const wings: THREE.Mesh[] = [];
    for (const sx of [-1, 1]) {
      const wk = new Kit();
      wk.add(sph(0.2, 8, 6), 0xb48a5a, [sx * 0.16, 0, -0.06], [0, 0, 0], [1.2, 0.18, 0.75]);
      wk.add(sph(0.14, 8, 6), 0xe9dcc4, [sx * 0.3, -0.01, -0.12], [0, 0, 0], [1.1, 0.12, 0.6]);
      const wing = wk.mesh(this.vcMat);
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.18, 0.46, -0.02);
      pivot.add(wing);
      hop.add(pivot);
      wings.push(pivot as unknown as THREE.Mesh);
    }
    // Faintly glowing amber eyes so it can be spotted in the gloom
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffc04a });
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(sph(0.03, 6, 5), eyeMat);
      eye.position.set(sx * 0.1, 0.6, 0.5);
      hop.add(eye);
    }
    hop.scale.setScalar(1.15);
    root.add(hop);

    // Hops along the eastern edge of the spruce wood west of Wimpasing
    const path: [number, number][] = [];
    for (let k = 0; k < 6; k++) path.push([-496 + Math.sin(k * 1.7) * 3, 790 + k * 14]);
    const start = path[0];
    const anchor = new THREE.Vector3(start[0], getTerrainHeight(start[0], start[1]), start[1]);
    let idx = 0;
    let hopT = 0;
    let rest = 1.5;
    let fleeing = 0;
    let hidden = 0;
    const from = new THREE.Vector2(start[0], start[1]);
    const to = new THREE.Vector2(path[1][0], path[1][1]);
    root.position.copy(anchor);

    this.addEgg({
      id: 'wolpertinger',
      root,
      anchor: anchor.clone().setY(anchor.y + 0.5),
      drawDist: 150,
      isActive: (f) => f.timeOfDay === 'dusk' && hidden <= 0,
      tryFind: (f) => this.inView(f, root.position, 45) && fleeing <= 0.01,
      animate: (dt, f) => {
        const t = f.elapsed;
        const d = Math.hypot(f.player.x - root.position.x, f.player.z - root.position.z);
        if (fleeing <= 0 && d < 13) {
          fleeing = 2.6;
          from.set(root.position.x, root.position.z);
          to.set(root.position.x - 26, root.position.z + (Math.random() - 0.5) * 10);
          hopT = 0;
        }
        if (fleeing > 0) {
          fleeing -= dt;
          hopT = Math.min(1, hopT + dt / 2.4);
          const x = THREE.MathUtils.lerp(from.x, to.x, hopT);
          const z = THREE.MathUtils.lerp(from.y, to.y, hopT);
          root.position.set(x, getTerrainHeight(x, z) + Math.abs(Math.sin(hopT * Math.PI * 7)) * 0.55, z);
          root.rotation.y = Math.atan2(to.x - from.x, to.y - from.y);
          for (const w of wings) w.rotation.z = Math.sin(t * 38) * 0.7 * (w.position.x > 0 ? 1 : -1);
          if (fleeing <= 0) {
            hidden = 25; // back in the wood for a while; reappears at its usual spot
            root.visible = false;
            root.position.copy(anchor);
            idx = 0;
            setTimeout(() => (hidden = 0), 25000);
          }
          return;
        }
        if (rest > 0) {
          rest -= dt;
          root.position.y = getTerrainHeight(root.position.x, root.position.z);
          hop.rotation.x = Math.sin(t * 2.1) * 0.04;
          for (const w of wings) w.rotation.z = Math.sin(t * 3) * 0.08 * (w.position.x > 0 ? 1 : -1);
          if (rest <= 0) {
            from.set(root.position.x, root.position.z);
            idx = (idx + 1) % path.length;
            to.set(path[idx][0], path[idx][1]);
            hopT = 0;
          }
          return;
        }
        hopT = Math.min(1, hopT + dt / 1.6);
        const x = THREE.MathUtils.lerp(from.x, to.x, hopT);
        const z = THREE.MathUtils.lerp(from.y, to.y, hopT);
        root.position.set(x, getTerrainHeight(x, z) + Math.abs(Math.sin(hopT * Math.PI * 4)) * 0.32, z);
        root.rotation.y = Math.atan2(to.x - from.x, to.y - from.y);
        for (const w of wings) w.rotation.z = Math.sin(t * 22) * 0.35 * (w.position.x > 0 ? 1 : -1);
        if (hopT >= 1) rest = 2 + Math.random() * 3.5;
      }
    });
  }

  // ===========================================================================================================
  // 2. Golden Maß on an Ammerland rooftop
  // ===========================================================================================================

  private buildGoldenMass(): void {
    // A roof near Schloss Ammerland: pick the house box closest to our wish spot.
    const wish = new THREE.Vector2(-908, 826);
    let best: ColliderBox | null = null;
    let bestD = 1e9;
    for (const b of this.colliders) {
      if (b[3] < 7 || b[5] < 6 || b[3] > 22 || b[5] > 22) continue;
      const d = Math.hypot(b[0] - wish.x, b[2] - wish.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best || bestD > 60) return;
    const top = best[1] + best[4] * 0.5;
    const root = new THREE.Group();
    const stein = new THREE.Group();
    const body = new THREE.Mesh(cyl(0.36, 0.4, 1.05, 16), this.goldMat);
    body.position.y = 0.52;
    stein.add(body);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 6, 18), this.goldMat);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = 0.12;
    stein.add(ring1);
    const ring2 = ring1.clone();
    ring2.position.y = 0.92;
    stein.add(ring2);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.06, 8, 14, Math.PI * 1.1), this.goldMat);
    handle.position.set(0.4, 0.55, 0);
    handle.rotation.z = -Math.PI * 0.55;
    stein.add(handle);
    // Frothy head of foam (white)
    const foamKit = new Kit();
    foamKit.add(cyl(0.37, 0.36, 0.14, 16), 0xfffbef, [0, 1.1, 0]);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      foamKit.add(sph(0.13, 8, 6), 0xfffdf6, [Math.cos(a) * 0.24, 1.2, Math.sin(a) * 0.24]);
    }
    foamKit.add(sph(0.16, 8, 6), 0xfffdf6, [0.05, 1.25, 0]);
    stein.add(foamKit.mesh(this.vcMat));
    stein.rotation.y = 0.7;
    stein.scale.setScalar(1.25);
    root.add(stein);
    const glint = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.starTex, color: 0xfff1b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    glint.position.set(-0.2, 1.1, 0.3);
    glint.scale.setScalar(0.01);
    root.add(glint);
    root.position.set(best[0], top - 0.12, best[2]);
    this.scene.add(root);

    this.addEgg({
      id: 'golden_mass',
      root,
      anchor: root.position.clone(),
      drawDist: 320,
      isActive: () => true,
      tryFind: (f) => this.inView(f, root.position, 75, 0.8),
      animate: (_dt, f) => {
        const ph = (f.elapsed % 3.2) / 3.2;
        const s = ph < 0.18 ? Math.sin((ph / 0.18) * Math.PI) * 2.6 : 0.01;
        glint.scale.setScalar(s);
        glint.material.rotation = f.elapsed * 0.8;
      }
    });
  }

  // ===========================================================================================================
  // 3. Garden gnomes (collect them all)
  // ===========================================================================================================

  private buildGnomes(): void {
    const villages: { x: number; z: number; r: number; n: number }[] = [
      { x: -360, z: 960, r: 170, n: 2 }, // Wimpasing
      { x: -285, z: 414, r: 110, n: 1 }, // Ried
      { x: 1480, z: 1010, r: 220, n: 2 }, // Münsing
      { x: -950, z: 860, r: 140, n: 1 }, // Ammerland
      { x: 455, z: -1200, r: 110, n: 2 } // Weipertshausen
    ];
    const spots: { x: number; z: number; face: number }[] = [];
    for (const v of villages) {
      let placed = 0;
      for (const b of this.housesNear(v.x, v.z, v.r)) {
        if (placed >= v.n) break;
        const g = this.gardenSpot(b, 2.2, 0.9);
        if (!g) continue;
        if (spots.some((s) => Math.hypot(s.x - g.x, s.z - g.z) < 30)) continue;
        spots.push(g);
        placed++;
      }
    }
    if (spots.length === 0) return;

    const kit = new Kit();
    kit.add(cyl(0.1, 0.16, 0.26, 10), 0x2f62b0, [0, 0.2, 0]); // coat
    kit.add(box(0.07, 0.07, 0.11), 0x4a2f1b, [-0.06, 0.035, 0.02]); // boots
    kit.add(box(0.07, 0.07, 0.11), 0x4a2f1b, [0.06, 0.035, 0.02]);
    kit.add(cyl(0.162, 0.162, 0.04, 10), 0x3b2616, [0, 0.16, 0]); // belt
    kit.add(sph(0.09, 10, 8), 0xf1c7a5, [0, 0.4, 0]); // face
    kit.add(sph(0.03, 6, 5), 0xe48d7c, [0, 0.39, 0.09]); // nose
    kit.add(cone(0.095, 0.2, 10), 0xf6f3ea, [0, 0.29, 0.055], [Math.PI + 0.25, 0, 0]); // beard
    kit.add(cone(0.11, 0.3, 10), 0xd2302a, [0, 0.6, -0.02], [-0.18, 0, 0]); // hat
    kit.add(cyl(0.035, 0.04, 0.14, 6), 0xf1c7a5, [-0.14, 0.24, 0.04], [0.2, 0, 0.5]); // arms
    kit.add(cyl(0.035, 0.04, 0.14, 6), 0xf1c7a5, [0.14, 0.24, 0.04], [0.2, 0, -0.5]);
    kit.add(cyl(0.012, 0.012, 0.5, 5), 0x7a5532, [0.18, 0.28, 0.1]); // little rake handle
    kit.add(box(0.14, 0.02, 0.03), 0x7a7a7a, [0.18, 0.52, 0.1]);
    const geo = kit.build();
    const inst = new THREE.InstancedMesh(geo, this.vcMat, spots.length);
    inst.castShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    spots.forEach((s, i) => {
      const y = getTerrainHeight(s.x, s.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.face + (hash(i) - 0.5) * 0.8);
      const sc = 1.15 + hash(i + 7) * 0.25;
      m.compose(new THREE.Vector3(s.x, y - 0.02, s.z), q, new THREE.Vector3(sc, sc, sc));
      inst.setMatrixAt(i, m);
      this.gnomeSpots.push(new THREE.Vector3(s.x, y, s.z));
    });
    inst.computeBoundingSphere();
    this.scene.add(inst);
  }

  private checkGnomes(f: EggFrame): void {
    const r = f.mode === 'scorpion' || f.mode === 'unimog' ? 8 : 5.5;
    for (let i = 0; i < this.gnomeSpots.length && i < GNOME_COUNT; i++) {
      if (this.tracker.gnomeIds.has(i)) continue;
      if (!this.near(f, this.gnomeSpots[i], r)) continue;
      const first = !this.tracker.isSecretFound('gnomes');
      if (this.tracker.markGnome(i)) {
        const { gnomes, found, total } = this.tracker.getSecretCount();
        const def = this.defs.get('gnomes')!;
        this.hooks.onFound(
          first
            ? `✦ Secret found (${found}/${total}): ${def.title} — Gartenzwerg ${gnomes}/${this.gnomeSpots.length}. Find the rest!`
            : gnomes >= this.gnomeSpots.length
              ? `✦ All ${gnomes} Gartenzwerge found! The gnome guild salutes you.`
              : `✦ Gartenzwerg ${gnomes}/${this.gnomeSpots.length} found!`
        );
      }
    }
  }

  // ===========================================================================================================
  // 4. Message in a bottle on the Ammerland shore
  // ===========================================================================================================

  private buildBottle(): void {
    const z = 1052;
    // Walk from land towards the lake until the ground meets the water line
    let x = getShorelineX(z) + 12;
    for (let i = 0; i < 80; i++) {
      if (getTerrainHeight(x, z) <= WATER_LEVEL + 0.12) break;
      x -= 0.5;
    }
    const kit = new Kit();
    kit.add(cyl(0.085, 0.085, 0.36, 12), 0x3f8a5a, [0, 0, 0], [0, 0, Math.PI / 2]);
    kit.add(cyl(0.035, 0.08, 0.1, 10), 0x3f8a5a, [0.22, 0, 0], [0, 0, Math.PI / 2]);
    kit.add(cyl(0.032, 0.035, 0.1, 10), 0x3f8a5a, [0.31, 0, 0], [0, 0, Math.PI / 2]);
    kit.add(cyl(0.03, 0.03, 0.06, 8), 0xa77b4a, [0.37, 0, 0], [0, 0, Math.PI / 2]); // cork
    kit.add(cyl(0.05, 0.05, 0.24, 8), 0xf3e6c2, [-0.01, 0.0, 0], [0, 0, Math.PI / 2]); // rolled note inside
    kit.add(box(0.012, 0.11, 0.012), 0xb23a2a, [0.02, 0, 0.0]); // red ribbon
    const glass = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.86
    });
    const bottle = kit.mesh(glass);
    bottle.scale.setScalar(1.6);
    const root = new THREE.Group();
    root.add(bottle);
    // A ring of foam where the waves lap at it
    const foam = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.75, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false })
    );
    foam.rotation.x = -Math.PI / 2;
    root.add(foam);
    const baseY = Math.max(getTerrainHeight(x, z), WATER_LEVEL) + 0.06;
    root.position.set(x, baseY, z);
    root.rotation.y = 0.8;
    this.scene.add(root);
    this.addEgg({
      id: 'bottle',
      root,
      anchor: root.position.clone(),
      drawDist: 140,
      isActive: () => true,
      tryFind: (f) => this.near(f, root.position, f.mode === 'boat' ? 14 : 9),
      animate: (_dt, f) => {
        const t = f.elapsed;
        bottle.position.y = Math.sin(t * 1.3) * 0.05;
        bottle.rotation.x = Math.sin(t * 1.1) * 0.25;
        bottle.rotation.y = Math.sin(t * 0.4) * 0.15;
        foam.scale.setScalar(1 + Math.sin(t * 1.3 + 1) * 0.15);
        (foam.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(t * 1.3) * 0.1;
      }
    });
  }

  // ===========================================================================================================
  // 5. Storks nesting on a chimney in Münsing
  // ===========================================================================================================

  private makeStork(withLegs: boolean): { group: THREE.Group; head: THREE.Group; wings: THREE.Group[] } {
    const group = new THREE.Group();
    const body = new Kit();
    body.add(sph(0.3, 12, 9), 0xf7f5ef, [0, 0, 0], [0, 0, 0], [0.8, 0.75, 1.35]);
    body.add(sph(0.26, 10, 8), 0x1f1d1c, [0, 0.03, -0.18], [0, 0, 0], [0.9, 0.55, 1.15]); // black flight feathers
    body.add(cone(0.12, 0.3, 8), 0xf7f5ef, [0, -0.02, -0.48], [-Math.PI / 2, 0, 0]); // tail
    if (withLegs) {
      body.add(cyl(0.022, 0.022, 0.7, 6), 0xd8452a, [-0.08, -0.5, 0.02]);
      body.add(cyl(0.022, 0.022, 0.7, 6), 0xd8452a, [0.08, -0.5, 0.02]);
    }
    group.add(body.mesh(this.vcMat));
    const head = new THREE.Group();
    const hk = new Kit();
    hk.add(cyl(0.06, 0.09, 0.55, 8), 0xf7f5ef, [0, 0.27, 0]);
    hk.add(sph(0.09, 8, 6), 0xf7f5ef, [0, 0.58, 0.03]);
    hk.add(cone(0.04, 0.42, 8), 0xe2532b, [0, 0.56, 0.3], [Math.PI / 2, 0, 0]);
    hk.add(sph(0.018, 5, 4), 0x111111, [0.06, 0.61, 0.08]);
    hk.add(sph(0.018, 5, 4), 0x111111, [-0.06, 0.61, 0.08]);
    head.add(hk.mesh(this.vcMat));
    head.position.set(0, 0.12, 0.3);
    group.add(head);
    const wings: THREE.Group[] = [];
    if (!withLegs) {
      for (const sx of [-1, 1]) {
        const wk = new Kit();
        wk.add(box(0.95, 0.03, 0.42), 0xf7f5ef, [sx * 0.5, 0, 0.06]);
        wk.add(box(0.6, 0.035, 0.36), 0x1f1d1c, [sx * 1.2, 0, 0.0]);
        wk.add(box(0.95, 0.032, 0.16), 0x1f1d1c, [sx * 0.5, 0, -0.18]);
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.18, 0.05, 0);
        pivot.add(wk.mesh(this.vcMat));
        group.add(pivot);
        wings.push(pivot);
      }
      head.rotation.x = 1.25; // neck stretched forward in flight
      head.position.set(0, 0.02, 0.32);
    }
    return { group, head, wings };
  }

  private buildStorks(): void {
    const wish = new THREE.Vector2(1445, 951.5);
    let best: ColliderBox | null = null;
    let bestD = 1e9;
    for (const b of this.colliders) {
      if (b[3] < 7 || b[5] < 7 || b[3] > 24 || b[5] > 24) continue;
      const d = Math.hypot(b[0] - wish.x, b[2] - wish.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best || bestD > 60) return;
    const top = best[1] + best[4] * 0.5;
    const rot = best[6] ?? 0;
    const along = Math.max(best[3], best[5]) * 0.5 - 2.2;
    const lx = best[3] >= best[5] ? along : 0;
    const lz = best[3] >= best[5] ? 0 : along;
    const cx = best[0] + lx * Math.cos(rot) + lz * Math.sin(rot);
    const cz = best[2] - lx * Math.sin(rot) + lz * Math.cos(rot);

    const root = new THREE.Group();
    const base = new Kit();
    base.add(box(0.9, 2.6, 0.9), 0xe7ded0, [0, -0.3, 0]); // plastered chimney
    base.add(box(1.08, 0.16, 1.08), 0x8e4a33, [0, 1.02, 0]);
    // Big untidy twig nest
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const r = 0.72 + hash(i) * 0.25;
      base.add(
        cyl(0.035, 0.035, 0.9 + hash(i + 3) * 0.5, 4),
        i % 3 === 0 ? 0x7d6244 : i % 3 === 1 ? 0x5f4a32 : 0x947552,
        [Math.cos(a) * r, 1.25 + hash(i + 9) * 0.22, Math.sin(a) * r],
        [Math.PI / 2 + (hash(i + 1) - 0.5) * 0.5, 0, a + (hash(i + 2) - 0.5)]
      );
    }
    base.add(cyl(0.95, 0.7, 0.42, 14), 0x6f5639, [0, 1.25, 0]);
    base.add(cyl(0.78, 0.78, 0.08, 14), 0xa58a5e, [0, 1.45, 0]); // straw lining
    root.add(base.mesh(this.vcMat));
    const a = this.makeStork(true);
    const b = this.makeStork(true);
    a.group.position.set(-0.25, 1.82, 0.1);
    a.group.rotation.y = 0.6;
    b.group.position.set(0.3, 1.78, -0.15);
    b.group.rotation.y = -2.4;
    root.add(a.group, b.group);
    root.position.set(cx, top - 0.6, cz);
    this.scene.add(root);

    const flyer = this.makeStork(false);
    flyer.group.scale.setScalar(1.1);
    this.scene.add(flyer.group);
    flyer.group.visible = false;

    const storksHere = (f: EggFrame) => f.weather !== 'winter' && f.weather !== 'autumn';
    let clatterT = 4;
    this.addEgg({
      id: 'storks',
      root,
      anchor: root.position.clone(),
      drawDist: 380,
      isActive: () => true,
      tryFind: (f) => storksHere(f) && this.inView(f, root.position, 110, 0.85),
      animate: (dt, f) => {
        const t = f.elapsed;
        const present = storksHere(f);
        a.group.visible = b.group.visible = flyer.group.visible = present;
        if (!present) return;
        // Bill clattering: heads thrown back and rattling
        clatterT -= dt;
        const clatter = clatterT < 1.6 && clatterT > 0;
        if (clatterT <= 0) {
          clatterT = 7 + Math.random() * 8;
          const d = f.camera.position.distanceTo(root.position);
          const audio = this.hooks.getAudio();
          if (audio && d < 70) this.playClatter(audio.ctx, audio.out, Math.max(0.05, 0.5 - d / 140));
        }
        a.head.rotation.x = clatter ? -1.1 + Math.sin(t * 40) * 0.12 : Math.sin(t * 0.6) * 0.15;
        b.head.rotation.x = clatter ? -1.0 + Math.sin(t * 38 + 1) * 0.12 : 0.35 + Math.sin(t * 0.5 + 2) * 0.2;
        // Third stork circling overhead on the thermals
        const ang = t * 0.16;
        const R = 38;
        flyer.group.position.set(root.position.x + Math.cos(ang) * R, root.position.y + 22 + Math.sin(t * 0.3) * 3, root.position.z + Math.sin(ang) * R);
        flyer.group.rotation.set(0, -ang, 0);
        flyer.group.rotateZ(-0.25);
        const flap = Math.sin(t * 2.2) > 0.6 ? Math.sin(t * 9) * 0.45 : 0.05;
        flyer.wings[0].rotation.z = flap;
        flyer.wings[1].rotation.z = -flap;
      }
    });
  }

  // ===========================================================================================================
  // 6. Cat asleep on a sunny stone wall in Wimpasing
  // ===========================================================================================================

  private buildCat(): void {
    let spot: { x: number; z: number; face: number } | null = null;
    for (const b of this.housesNear(-400, 960, 110)) {
      spot = this.gardenSpot(b, 3.4, 2.4);
      if (spot) break;
    }
    if (!spot) return;
    const root = new THREE.Group();
    const wall = new Kit();
    wall.add(box(3.6, 0.72, 0.5), 0x6f6a60, [0, 0.36, 0]);
    let i = 0;
    for (let row = 0; row < 3; row++) {
      for (let x = -1.65 + (row % 2) * 0.22; x < 1.7; x += 0.42 + hash(i) * 0.16) {
        const g = 0.5 + hash(i + 11) * 0.2;
        const warm = hash(i + 23) * 0.08;
        const col =
          (Math.round(g * 255) << 16) | (Math.round(g * (0.94 - warm) * 255) << 8) | Math.round(g * (0.84 - warm * 2) * 255);
        wall.add(box(0.4 + hash(i) * 0.12, 0.22, 0.56), col, [x, 0.13 + row * 0.24, (hash(i + 5) - 0.5) * 0.04], [0, 0, (hash(i + 3) - 0.5) * 0.12]);
        i++;
      }
    }
    wall.add(box(3.7, 0.08, 0.6), 0xb3a58c, [0, 0.76, 0]); // flat capstones, sun-warmed
    wall.add(sph(0.3, 8, 6), 0x6f9a3c, [1.75, 0.7, 0.05], [0, 0, 0], [0.9, 0.35, 1.2]); // moss
    wall.add(sph(0.22, 8, 6), 0x5c8a3a, [-1.9, 0.18, 0.1], [0, 0, 0], [1, 0.8, 1]); // tuft of greenery
    wall.add(sph(0.14, 8, 6), 0xd84f7a, [-1.85, 0.36, 0.2]);
    root.add(wall.mesh(this.vcMat));

    const cat = new Kit();
    const fur = 0xe08a34;
    const tabby = (c: THREE.Vector3) => (Math.sin(c.x * 46) > 0.35 && c.y > 0.0 ? 0xb8641f : fur);
    cat.add(sph(0.2, 16, 10), tabby, [0, 0.12, 0], [0, 0, 0], [1.35, 0.62, 0.95]);
    cat.add(sph(0.13, 12, 9), fur, [0.25, 0.13, 0.12], [0, 0, 0], [1, 0.85, 1]); // head resting on paws
    cat.add(sph(0.065, 8, 6), 0xf6e8d4, [0.34, 0.1, 0.15]); // white muzzle
    cat.add(sph(0.022, 6, 4), 0xe58a8a, [0.395, 0.12, 0.15]); // pink nose
    cat.add(sph(0.07, 8, 6), 0xf6e8d4, [0.3, 0.04, 0.0], [0, 0, 0], [1.4, 0.6, 1]); // paws
    cat.add(cone(0.06, 0.12, 4), fur, [0.24, 0.27, 0.05], [-0.25, 0, -0.25]);
    cat.add(cone(0.06, 0.12, 4), fur, [0.24, 0.27, 0.2], [0.25, 0, -0.25]);
    cat.add(cone(0.035, 0.07, 4), 0xf0b0a0, [0.255, 0.265, 0.05], [-0.25, 0, -0.25]);
    cat.add(cone(0.035, 0.07, 4), 0xf0b0a0, [0.255, 0.265, 0.2], [0.25, 0, -0.25]);
    // Tail curled round the front
    cat.add(new THREE.TorusGeometry(0.24, 0.045, 6, 18, Math.PI * 1.05), (c) => (c.x > 0.12 ? 0xf6e8d4 : fur), [0.02, 0.05, 0.02], [Math.PI / 2, 0, -0.5]);
    cat.add(box(0.07, 0.012, 0.012), 0x2a1a10, [0.36, 0.165, 0.09], [0, 0.3, 0.15]); // closed eyes
    cat.add(box(0.07, 0.012, 0.012), 0x2a1a10, [0.36, 0.165, 0.22], [0, -0.3, 0.15]);
    const catMesh = cat.mesh(this.vcMat);
    catMesh.position.set(0.6, 0.8, 0);
    root.add(catMesh);
    const zzz = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: makeZzzTexture(), transparent: true, opacity: 0, depthWrite: false })
    );
    zzz.scale.set(0.42, 0.28, 1);
    zzz.position.set(0.85, 1.3, 0);
    root.add(zzz);

    // Wall runs parallel to the house facade, a little into the garden
    root.position.set(spot.x, getTerrainHeight(spot.x, spot.z) - 0.05, spot.z);
    root.rotation.y = spot.face;
    this.scene.add(root);
    const catWorld = new THREE.Vector3();
    const sunny = (f: EggFrame) => f.weather !== 'rain' && f.weather !== 'winter' && f.timeOfDay !== 'dusk';
    this.addEgg({
      id: 'cat',
      root,
      anchor: root.position.clone(),
      drawDist: 150,
      isActive: () => true,
      tryFind: (f) => sunny(f) && this.near(f, catMesh.getWorldPosition(catWorld), 10),
      animate: (_dt, f) => {
        catMesh.visible = sunny(f);
        const t = f.elapsed;
        catMesh.scale.set(1, 1 + Math.sin(t * 1.6) * 0.04, 1 + Math.sin(t * 1.6) * 0.02);
        const ph = (t % 4) / 4;
        (zzz.material as THREE.SpriteMaterial).opacity = catMesh.visible ? Math.sin(ph * Math.PI) * 0.8 : 0;
        zzz.position.y = 1.15 + ph * 0.35;
      }
    });
  }

  // ===========================================================================================================
  // 7. Hot-air balloon over the lake on summer evenings
  // ===========================================================================================================

  private buildBalloon(): void {
    const prof: THREE.Vector2[] = [
      [1.4, 0],
      [3.6, 3],
      [6.8, 7],
      [8.6, 11],
      [9.2, 14],
      [8.6, 17.5],
      [6.6, 20.5],
      [3.4, 22.5],
      [0.01, 23.2]
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const kit = new Kit();
    kit.add(new THREE.LatheGeometry(prof, 28), (c) => {
      const a = Math.atan2(c.z, c.x) + Math.PI;
      const stripe = Math.floor((a / (Math.PI * 2)) * 14) % 2;
      if (c.y > 17 && c.y < 19.5) return 0xf2c230; // golden band
      return stripe === 0 ? 0x2b6cc4 : 0xf6f6f2;
    });
    kit.add(box(1.3, 1.0, 1.3), 0x8a6238, [0, -4.2, 0]);
    kit.add(box(1.4, 0.12, 1.4), 0x5d3f22, [0, -3.68, 0]);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      kit.add(cyl(0.03, 0.03, 4.6, 4), 0x3b3b3b, [sx * 1.0, -1.45, sz * 1.0], [sz * 0.12, 0, -sx * 0.12]);
    }
    const balloon = kit.mesh(this.vcMat, false);
    const flame = new THREE.Mesh(
      cone(0.35, 1.4, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85 })
    );
    flame.position.y = -2.6;
    const root = new THREE.Group();
    root.add(balloon, flame);
    root.scale.setScalar(1.15);
    this.scene.add(root);
    const anchor = new THREE.Vector3(-1500, 150, 900);
    root.position.copy(anchor);
    let burner = 0;
    this.addEgg({
      id: 'balloon',
      root,
      anchor,
      drawDist: 4200,
      isActive: (f) => f.weather === 'summer' && (f.timeOfDay === 'sunset' || f.timeOfDay === 'dusk'),
      tryFind: (f) => this.inView(f, root.position, 1500, 0.9),
      animate: (dt, f) => {
        const t = f.elapsed;
        // Slow figure-of-eight drift over the lake, always well offshore
        const x = -1480 + Math.sin(t * 0.011) * 160;
        const z = 880 + Math.sin(t * 0.0067) * 260;
        root.position.set(x, 140 + Math.sin(t * 0.05) * 12, z);
        anchor.copy(root.position);
        root.rotation.y = t * 0.02;
        burner -= dt;
        if (burner < -6) burner = 1.4;
        flame.visible = burner > 0;
        flame.scale.set(1, 0.8 + Math.random() * 0.4, 1);
      }
    });
  }

  // ===========================================================================================================
  // 8. Paraglider above the southern hills (Alps side)
  // ===========================================================================================================

  private buildParaglider(): void {
    const kit = new Kit();
    const cells = 11;
    for (let i = 0; i < cells; i++) {
      const a = -0.95 + (i / (cells - 1)) * 1.9;
      const col = i % 2 === 0 ? 0xe2402f : 0xf4c531;
      kit.add(box(1.05, 0.22, 2.1), col, [Math.sin(a) * 5.2, Math.cos(a) * 5.2 - 5.2 + 6.5, 0], [0, 0, -a]);
    }
    // Lines (thin boxes) to the pilot
    for (const sx of [-1, -0.45, 0.45, 1]) {
      const top = new THREE.Vector3(Math.sin(sx * 0.9) * 5.2, Math.cos(sx * 0.9) * 5.2 - 5.2 + 6.4, 0);
      const len = top.length();
      const ang = Math.atan2(top.x, top.y);
      kit.add(box(0.025, len, 0.025), 0xdddddd, [top.x / 2, top.y / 2, 0], [0, 0, -ang]);
    }
    kit.add(box(0.45, 0.6, 0.5), 0x2a3d5c, [0, -0.1, 0]); // harness/pilot
    kit.add(sph(0.16, 8, 6), 0xf0f0f0, [0, 0.35, 0.05]); // helmet
    kit.add(box(0.2, 0.08, 0.6), 0x2a3d5c, [0, -0.4, 0.3]);
    const pg = kit.mesh(this.vcMat, false);
    const root = new THREE.Group();
    root.add(pg);
    this.scene.add(root);
    const cx = 560;
    const cz = 1260;
    const baseY = getTerrainHeight(cx, cz) + 120;
    const anchor = new THREE.Vector3(cx, baseY, cz);
    root.position.copy(anchor);
    this.addEgg({
      id: 'paraglider',
      root,
      anchor,
      drawDist: 2600,
      isActive: (f) => f.weather !== 'rain' && f.timeOfDay !== 'dusk',
      tryFind: (f) => this.inView(f, root.position, 650, 0.88),
      animate: (_dt, f) => {
        const t = f.elapsed * 0.045;
        const R = 140;
        root.position.set(cx + Math.cos(t) * R, baseY + Math.sin(f.elapsed * 0.07) * 18, cz + Math.sin(t) * R * 0.7);
        anchor.copy(root.position);
        const vx = -Math.sin(t);
        const vz = Math.cos(t) * 0.7;
        root.rotation.set(0, Math.atan2(vx, vz), 0);
        root.rotateZ(0.28);
      }
    });
  }

  // ===========================================================================================================
  // 9. A Brezn at the very top of the Münsing Maibaum
  // ===========================================================================================================

  private buildPretzel(): void {
    const mb = this.world.destructibles.find((d) => d.kind === 'maibaum');
    if (!mb) return;
    const kit = new Kit();
    addPretzel(kit, 0x9c5a22, 1.55, [0, 0, 0]);
    const pretzel = kit.mesh(this.vcMat);
    const holder = new THREE.Group();
    holder.position.y = 20.15;
    holder.add(pretzel);
    // Small spike that holds it on the crown
    const spike = new THREE.Mesh(cyl(0.04, 0.05, 1.2, 6), new THREE.MeshStandardMaterial({ color: 0x6b4a2a }));
    spike.position.y = 19.3;
    mb.standingMesh.add(holder, spike);
    const world = new THREE.Vector3();
    this.addEgg({
      id: 'pretzel',
      root: holder,
      anchor: new THREE.Vector3(),
      drawDist: 600,
      isActive: () => true,
      tryFind: (f) => {
        holder.getWorldPosition(world);
        return !mb.toppled && Math.hypot(f.player.x - world.x, f.player.z - world.z) < 40 && this.inView(f, world, 60, 0.82);
      },
      animate: (_dt, f) => {
        holder.rotation.y = f.elapsed * 0.35;
      }
    });
  }

  // ===========================================================================================================
  // 10. Tiny Scorpion toy in a sandbox in Ried
  // ===========================================================================================================

  private buildSandbox(): void {
    let spot: { x: number; z: number; face: number } | null = null;
    for (const b of this.housesNear(-285, 414, 110)) {
      spot = this.gardenSpot(b, 3.2, 2.2);
      if (spot) break;
    }
    if (!spot) return;
    const kit = new Kit();
    const wood = 0xb98a55;
    kit.add(box(2.3, 0.26, 0.12), wood, [0, 0.13, -1.1]);
    kit.add(box(2.3, 0.26, 0.12), wood, [0, 0.13, 1.1]);
    kit.add(box(0.12, 0.26, 2.3), wood, [-1.1, 0.13, 0]);
    kit.add(box(0.12, 0.26, 2.3), wood, [1.1, 0.13, 0]);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      kit.add(box(0.3, 0.06, 0.3), 0xc79a63, [sx * 1.05, 0.28, sz * 1.05]); // corner seats
    }
    kit.add(box(2.1, 0.16, 2.1), 0xe8d29a, [0, 0.12, 0]); // sand
    kit.add(sph(0.35, 8, 5), 0xdcc488, [-0.5, 0.18, 0.5], [0, 0, 0], [1.2, 0.45, 1]); // sand pile
    kit.add(cyl(0.11, 0.08, 0.18, 10), 0xd93b33, [0.6, 0.29, 0.6]); // bucket
    kit.add(new THREE.TorusGeometry(0.1, 0.01, 4, 10, Math.PI), 0x333333, [0.6, 0.38, 0.6]);
    kit.add(box(0.05, 0.02, 0.4), 0x2f7fd6, [-0.2, 0.22, -0.55], [0, 0.6, 0]); // spade
    kit.add(box(0.14, 0.02, 0.14), 0x2f7fd6, [-0.33, 0.22, -0.72], [0, 0.6, 0]);
    kit.add(cone(0.12, 0.2, 8), 0xf2c230, [0.55, 0.27, -0.45]); // sand-castle mould
    // The toy: a pocket-size Scorpion 741 (seed green, grey boom, white cab roof, red badge)
    const tx = 0.05;
    const tz = 0.1;
    const ty = 0.26;
    const s = 1.0;
    kit.add(box(0.36 * s, 0.1 * s, 0.17 * s), 0x8bbf2f, [tx, ty + 0.08, tz]);
    kit.add(box(0.13, 0.15, 0.13), 0x3f4a44, [tx - 0.05, ty + 0.2, tz + 0.03]); // cab glass
    kit.add(box(0.15, 0.02, 0.15), 0xf2f2ee, [tx - 0.05, ty + 0.285, tz + 0.03]); // roof
    kit.add(box(0.36, 0.05, 0.05), 0x8bbf2f, [tx + 0.08, ty + 0.19, tz - 0.05], [0, 0, 0.32]); // boom
    kit.add(box(0.03, 0.12, 0.12), 0x666666, [tx + 0.27, ty + 0.21, tz - 0.05]); // carriage
    kit.add(box(0.14, 0.01, 0.025), 0x666666, [tx + 0.33, ty + 0.15, tz - 0.09]); // forks
    kit.add(box(0.14, 0.01, 0.025), 0x666666, [tx + 0.33, ty + 0.15, tz - 0.01]);
    kit.add(box(0.02, 0.03, 0.06), 0xd2302a, [tx + 0.0, ty + 0.11, tz + 0.09]); // badge
    for (const [wx, wz] of [
      [-0.11, -0.1],
      [0.11, -0.1],
      [-0.11, 0.1],
      [0.11, 0.1]
    ]) {
      kit.add(cyl(0.055, 0.055, 0.045, 12), 0x1c1c1c, [tx + wx, ty + 0.05, tz + wz], [Math.PI / 2, 0, 0]);
      kit.add(cyl(0.028, 0.028, 0.05, 8), 0xb7b7b7, [tx + wx, ty + 0.05, tz + wz], [Math.PI / 2, 0, 0]);
    }
    const root = kit.mesh(this.vcMat);
    root.position.set(spot.x, getTerrainHeight(spot.x, spot.z) - 0.04, spot.z);
    root.rotation.y = spot.face + 0.4;
    this.scene.add(root);
    this.addEgg({
      id: 'toy_scorpion',
      root,
      anchor: root.position.clone(),
      drawDist: 130,
      isActive: () => true,
      tryFind: (f) => this.near(f, root.position, f.mode === 'scorpion' || f.mode === 'unimog' ? 9 : 6)
    });
  }

  // ===========================================================================================================
  // 11. Lake "monster": rarely, far out on the boat
  // ===========================================================================================================

  private buildLakeMonster(): void {
    const skin = new THREE.MeshStandardMaterial({ color: 0x2f5246, roughness: 0.45, metalness: 0.05 });
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const hump = new THREE.Mesh(sph(1.1 - i * 0.22, 14, 10), skin);
      hump.scale.set(1.6, 1, 1);
      hump.position.set(-i * 3.4, -2, 0);
      g.add(hump);
      this.monsterHumps.push(hump);
    }
    const head = new THREE.Group();
    const hk = new Kit();
    hk.add(cyl(0.38, 0.55, 3.2, 10), 0x2f5246, [0, 1.6, 0]);
    hk.add(sph(0.62, 12, 9), 0x2f5246, [0.25, 3.3, 0], [0, 0, 0], [1.4, 0.85, 0.9]);
    hk.add(sph(0.09, 6, 5), 0xf3d24a, [0.55, 3.55, 0.36]);
    hk.add(sph(0.09, 6, 5), 0xf3d24a, [0.55, 3.55, -0.36]);
    for (let k = 0; k < 4; k++) hk.add(cone(0.12, 0.35, 5), 0x6aa07c, [-0.35, 1.2 + k * 0.6, 0], [0, 0, 0.4]);
    head.add(hk.mesh(this.vcMat));
    head.position.set(3.4, -4.5, 0);
    head.rotation.z = -0.25;
    g.add(head);
    this.monsterHead = head;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32), ringMat.clone());
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(-i * 3.4 + 1.5, 0.06, 0);
      g.add(ring);
      this.monsterRings.push(ring);
    }
    g.visible = false;
    this.scene.add(g);
    this.monster = g;
  }

  private startMonster(player: THREE.Vector3, camera: THREE.Camera): void {
    if (!this.monster) return;
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(-1, 0, 0);
    fwd.normalize();
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const p = player.clone().addScaledVector(fwd, 55).addScaledVector(side, (Math.random() - 0.5) * 30);
    // Keep it on open water
    const shore = getShorelineX(p.z);
    if (p.x > shore - 40) p.x = shore - 40;
    this.monsterOrigin.set(p.x, WATER_LEVEL, p.z);
    this.monsterDir.copy(side).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
    this.monster.position.copy(this.monsterOrigin);
    this.monster.rotation.y = Math.atan2(-this.monsterDir.z, this.monsterDir.x);
    this.monster.visible = true;
    this.monsterT = 0;
  }

  private updateLakeMonster(dt: number, f: EggFrame): void {
    if (!this.monster) return;
    if (this.monsterT < 0) {
      const onOpenWater = f.mode === 'boat' && f.player.x < getShorelineX(f.player.z) - 140;
      if (onOpenWater) {
        this.monsterOpenWaterSec += dt;
        if (this.monsterOpenWaterSec > this.monsterNextAt) {
          this.monsterOpenWaterSec = 0;
          this.monsterNextAt = 150 + Math.random() * 180;
          this.startMonster(f.player, f.camera);
        }
      }
      return;
    }
    this.monsterT += dt;
    const t = this.monsterT;
    const DUR = 11;
    this.monster.position.copy(this.monsterOrigin).addScaledVector(this.monsterDir, t * 2.2);
    const rise = (start: number, end: number) =>
      THREE.MathUtils.smoothstep(t, start, start + 1.4) * (1 - THREE.MathUtils.smoothstep(t, end - 1.4, end));
    this.monsterHumps.forEach((h, i) => {
      const k = rise(1.5 + i * 0.5, 9 - i * 0.3);
      h.position.y = -2 + k * (1.75 - i * 0.12) + Math.sin(t * 2 + i) * 0.08;
    });
    if (this.monsterHead) {
      const k = rise(3.2, 8.2);
      this.monsterHead.position.y = -4.5 + k * 4.4;
      this.monsterHead.rotation.y = Math.sin(t * 0.9) * 0.6;
    }
    this.monsterRings.forEach((r, i) => {
      const ph = ((t * 0.45 + i * 0.25) % 1);
      const fade = t < DUR - 1 ? 1 : Math.max(0, DUR - t);
      r.scale.setScalar(1 + ph * 6);
      (r.material as THREE.MeshBasicMaterial).opacity = (1 - ph) * 0.45 * fade * Math.min(1, t);
    });
    if (t > 3.8 && t < 8 && !this.tracker.isSecretFound('lake_monster')) {
      const headPos = this.monsterHead ? this.monsterHead.getWorldPosition(this.tmpV2) : this.monster.position;
      if (this.inView(f, headPos, 220, 0.95)) this.reveal('lake_monster');
    }
    if (t > DUR) {
      this.monster.visible = false;
      this.monsterT = -1;
    }
  }

  // ===========================================================================================================
  // 12. Cow chorus (see onHorn)
  // ===========================================================================================================

  private updateCowBounce(dt: number): void {
    for (let i = this.cowBounce.length - 1; i >= 0; i--) {
      const b = this.cowBounce[i];
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }
      b.t += dt;
      b.obj.position.y = b.baseY + Math.abs(Math.sin(b.t * 9)) * 0.12 * Math.max(0, 1 - b.t / 1.2);
      if (b.t > 1.2) {
        b.obj.position.y = b.baseY;
        this.cowBounce.splice(i, 1);
      }
    }
  }

  private playMoo(ctx: AudioContext, out: GainNode, delay: number, pitch: number): void {
    const t0 = ctx.currentTime + delay;
    const dur = 1.25 + Math.random() * 0.4;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118 * pitch, t0);
    osc.frequency.linearRampToValueAtTime(148 * pitch, t0 + 0.28);
    osc.frequency.linearRampToValueAtTime(132 * pitch, t0 + dur * 0.7);
    osc.frequency.linearRampToValueAtTime(92 * pitch, t0 + dur);
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.setValueAtTime(59 * pitch, t0);
    osc2.frequency.linearRampToValueAtTime(74 * pitch, t0 + 0.28);
    osc2.frequency.linearRampToValueAtTime(46 * pitch, t0 + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 5;
    lp.frequency.setValueAtTime(320, t0);
    lp.frequency.linearRampToValueAtTime(980, t0 + 0.38);
    lp.frequency.linearRampToValueAtTime(520, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.16);
    g.gain.setValueAtTime(0.16, t0 + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    osc.connect(lp);
    osc2.connect(g2).connect(lp);
    lp.connect(g).connect(out);
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + dur + 0.05);
    osc2.stop(t0 + dur + 0.05);
  }

  private playClatter(ctx: AudioContext, out: GainNode, vol: number): void {
    const len = Math.floor(ctx.sampleRate * 0.012);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500;
    bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.value = vol;
    bp.connect(g).connect(out);
    const t0 = ctx.currentTime + 0.02;
    for (let i = 0; i < 18; i++) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.9 + Math.random() * 0.25;
      src.connect(bp);
      src.start(t0 + i * 0.055 + Math.random() * 0.008);
    }
  }

  // ===========================================================================================================
  // 13. The best bench in the valley
  // ===========================================================================================================

  private buildPanoramaBench(): void {
    const [x, z] = this.findOpenSpot(680, 1150, 60, 2.5, 8);
    const kit = new Kit();
    const wood = 0x9b6a3c;
    for (let i = 0; i < 3; i++) kit.add(box(1.9, 0.05, 0.13), wood, [0, 0.46, -0.15 + i * 0.15]);
    for (let i = 0; i < 2; i++) kit.add(box(1.9, 0.12, 0.04), wood, [0, 0.66 + i * 0.17, -0.28], [-0.18, 0, 0]);
    for (const sx of [-0.8, 0.8]) {
      kit.add(box(0.08, 0.46, 0.08), 0x6e4a2a, [sx, 0.23, 0.12]);
      kit.add(box(0.08, 0.86, 0.08), 0x6e4a2a, [sx, 0.43, -0.25], [-0.18, 0, 0]);
      kit.add(box(0.08, 0.06, 0.5), 0x6e4a2a, [sx, 0.62, -0.05]);
    }
    // Tiny meadow flowers around the bench feet
    for (let i = 0; i < 14; i++) {
      const a = hash(i) * Math.PI * 2;
      const r = 1.1 + hash(i + 4) * 0.9;
      kit.add(sph(0.05, 5, 4), [0xf2d13a, 0xffffff, 0x9a6ad6, 0xe0533f][i % 4], [Math.cos(a) * r, 0.12, Math.sin(a) * r]);
      kit.add(cyl(0.008, 0.008, 0.12, 3), 0x4a7a2c, [Math.cos(a) * r, 0.06, Math.sin(a) * r]);
    }
    // Sign post
    kit.add(box(0.09, 1.5, 0.09), 0x6e4a2a, [1.35, 0.75, -0.1]);
    const bench = kit.mesh(this.vcMat);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.3),
      new THREE.MeshStandardMaterial({ map: makeSignTexture(['Schöne Aussicht', 'Lake · Alps']), roughness: 0.8, side: THREE.DoubleSide })
    );
    sign.position.set(1.35, 1.32, -0.04);
    const root = new THREE.Group();
    root.add(bench, sign);
    root.position.set(x, getTerrainHeight(x, z) - 0.03, z);
    // Seated view faces south-west: lake to the right, Alps ahead
    root.rotation.y = Math.atan2(-0.55, 1);
    this.scene.add(root);
    this.addEgg({
      id: 'panorama',
      root,
      anchor: root.position.clone(),
      drawDist: 220,
      isActive: () => true,
      tryFind: (f) => this.near(f, root.position, f.mode === 'foot' || f.mode === 'bike' ? 6 : 9)
    });
  }

  // ===========================================================================================================
  // 14. Swan family below Schloss Ammerland
  // ===========================================================================================================

  private buildSwans(): void {
    const swanGeo = (adult: boolean): THREE.BufferGeometry => {
      const k = new Kit();
      const c = adult ? 0xfbfbf7 : 0x9c958c;
      k.add(sph(0.35, 10, 8), c, [0, 0.12, 0], [0, 0, 0], [0.75, 0.55, 1.3]);
      k.add(sph(0.22, 8, 6), c, [0, 0.27, -0.2], [0.3, 0, 0], [0.9, 0.6, 1.2]); // folded wings
      if (adult) {
        k.add(new THREE.TorusGeometry(0.26, 0.05, 6, 12, Math.PI * 0.9), c, [0, 0.36, 0.3], [0, Math.PI / 2, 0]);
        k.add(sph(0.08, 8, 6), c, [0, 0.62, 0.42]);
        k.add(cone(0.035, 0.16, 6), 0xec7d2c, [0, 0.6, 0.55], [Math.PI / 2, 0, 0]);
        k.add(sph(0.03, 5, 4), 0x111111, [0, 0.61, 0.48]);
      } else {
        k.add(sph(0.09, 8, 6), c, [0, 0.3, 0.3]);
        k.add(cone(0.025, 0.08, 5), 0x3a3a3a, [0, 0.29, 0.4], [Math.PI / 2, 0, 0]);
      }
      return k.build();
    };
    const adultGeo = swanGeo(true);
    const babyGeo = swanGeo(false);
    const root = new THREE.Group();
    const members: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const adult = i === 0 || i === 5;
      const m = new THREE.Mesh(adult ? adultGeo : babyGeo, this.vcMat);
      m.scale.setScalar(adult ? 1.35 : 0.75);
      m.castShadow = false;
      root.add(m);
      members.push(m);
    }
    this.scene.add(root);
    const z0 = REAL_SPOTS.schlossAmmerland.z;
    const anchor = new THREE.Vector3(getShorelineX(z0) - 30, WATER_LEVEL, z0);
    const lead = new THREE.Vector3();
    const pathAt = (s: number, out: THREE.Vector3) => {
      const z = z0 + Math.sin(s) * 75;
      out.set(getShorelineX(z) - 26 - Math.cos(s * 2) * 6, WATER_LEVEL, z);
      return out;
    };
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    this.addEgg({
      id: 'swans',
      root,
      anchor,
      drawDist: 260,
      isActive: () => true,
      tryFind: (f) => this.inView(f, lead, 55, 0.85),
      animate: (_dt, f) => {
        const s0 = f.elapsed * 0.018;
        members.forEach((m, i) => {
          const s = s0 - i * 0.022;
          pathAt(s, p);
          pathAt(s + 0.01, q);
          m.position.set(p.x + Math.sin(i * 2.1) * 0.6, WATER_LEVEL - 0.05 + Math.sin(f.elapsed * 2 + i) * 0.02, p.z);
          m.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
        });
        lead.copy(members[0].position);
        anchor.copy(lead);
      }
    });
  }

  // ===========================================================================================================
  // 15. Forgotten Brotzeit in the woods south of Weipertshausen
  // ===========================================================================================================

  private buildBrotzeit(): void {
    const [x, z] = this.findOpenSpot(184, -905, 50, 1.8, 10);
    const kit = new Kit();
    // Red & white checked blanket
    kit.add(new THREE.PlaneGeometry(2.0, 1.5, 8, 6), (c) => {
      const cx = Math.floor((c.x + 1.0) / 0.25);
      const cy = Math.floor((c.y + 0.75) / 0.25);
      return (cx + cy) % 2 === 0 ? 0xc8312c : 0xf4efe4;
    }, [0, 0.02, 0], [-Math.PI / 2, 0, 0]);
    kit.add(box(0.7, 0.04, 0.45), 0xb98552, [0.15, 0.05, 0.05]); // wooden Brotzeitbrett
    kit.add(sph(0.06, 8, 6), 0xf2f0ea, [0.0, 0.1, 0.12], [0, 0, 0], [2.2, 1, 1]); // Weißwürste
    kit.add(sph(0.06, 8, 6), 0xf2f0ea, [0.0, 0.1, -0.02], [0, 0.2, 0], [2.2, 1, 1]);
    kit.add(sph(0.07, 8, 6), 0xf4f4f4, [0.33, 0.12, 0.1]); // radish
    kit.add(sph(0.05, 6, 5), 0xd23b5a, [0.38, 0.12, -0.04]);
    kit.add(cone(0.02, 0.1, 4), 0x4f8a2a, [0.33, 0.2, 0.1]);
    kit.add(box(0.15, 0.09, 0.13), 0xf1c94c, [0.33, 0.11, -0.12], [0, 0.4, 0]); // Obatzda / cheese
    kit.add(cyl(0.05, 0.06, 0.06, 10), 0xf2e6c4, [-0.12, 0.1, -0.12]); // sweet mustard pot
    addPretzel(kit, 0x9c5a22, 0.28, [-0.55, 0.06, 0.32], [-Math.PI / 2, 0, 0.3]);
    addPretzel(kit, 0x9c5a22, 0.28, [-0.68, 0.075, 0.12], [-Math.PI / 2, 0, -0.5]);
    for (const [bx, bz, lying] of [
      [0.75, -0.45, false],
      [0.55, 0.5, true]
    ] as [number, number, boolean][]) {
      const rot: V3 = lying ? [0, 0.8, Math.PI / 2] : [0, 0, 0];
      const y = lying ? 0.07 : 0.15;
      kit.add(cyl(0.05, 0.05, 0.23, 10), 0x6b3a12, [bx, y, bz], rot);
      const off = new THREE.Vector3(0, 0.15, 0).applyEuler(new THREE.Euler(...rot));
      kit.add(cyl(0.02, 0.045, 0.08, 8), 0x6b3a12, [bx + off.x, y + off.y, bz + off.z], rot);
      kit.add(box(0.06, 0.08, 0.002), 0xf4e1a0, [bx, y, bz + (lying ? 0 : 0.051)], rot); // label
    }
    // Wicker basket with handle
    kit.add(box(0.45, 0.26, 0.32), 0xb4874b, [-0.6, 0.14, -0.42]);
    kit.add(box(0.47, 0.03, 0.34), 0x8e6634, [-0.6, 0.28, -0.42]);
    kit.add(new THREE.TorusGeometry(0.18, 0.02, 5, 12, Math.PI), 0x8e6634, [-0.6, 0.29, -0.42]);
    kit.add(new THREE.PlaneGeometry(0.4, 0.3), 0xc8312c, [-0.6, 0.3, -0.42], [-Math.PI / 2, 0, 0.2]); // napkin
    const root = kit.mesh(this.vcMat);
    root.position.set(x, getTerrainHeight(x, z) + 0.01, z);
    root.rotation.y = 0.9;
    this.scene.add(root);
    this.addEgg({
      id: 'brotzeit',
      root,
      anchor: root.position.clone(),
      drawDist: 120,
      isActive: () => true,
      tryFind: (f) => this.near(f, root.position, f.mode === 'scorpion' || f.mode === 'unimog' ? 9 : 6.5)
    });
  }

  // ===========================================================================================================
  // 16. Fireflies over the Lüßbach meadow (summer, blue hour)
  // ===========================================================================================================

  private buildFireflies(): void {
    // A stretch of the Lüßbach north of Münsing
    const brook = OSM_DATA.streams.reduce((a, b) => (b.pts.length > a.pts.length ? b : a));
    let c: [number, number] = brook.pts[0];
    let bestD = 1e9;
    for (const p of brook.pts) {
      const d = Math.abs(p[1] - 760);
      if (d < bestD) {
        bestD = d;
        c = p;
      }
    }
    const N = 70;
    const base = new Float32Array(N * 3);
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const x = c[0] + (hash(i) - 0.5) * 34;
      const z = c[1] + (hash(i + 50) - 0.5) * 46;
      base[i * 3] = x;
      base[i * 3 + 1] = getTerrainHeight(x, z) + 0.5 + hash(i + 99) * 1.8;
      base[i * 3 + 2] = z;
    }
    pos.set(base);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeBoundingSphere();
    const mat = new THREE.PointsMaterial({
      map: this.glowTex,
      color: 0xe4ff7a,
      size: 0.55,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    const anchor = new THREE.Vector3(c[0], getTerrainHeight(c[0], c[1]) + 1, c[1]);
    this.addEgg({
      id: 'fireflies',
      root: pts,
      anchor,
      drawDist: 160,
      isActive: (f) => f.weather === 'summer' && f.timeOfDay === 'dusk',
      tryFind: (f) => this.near(f, anchor, 30),
      animate: (_dt, f) => {
        const t = f.elapsed;
        for (let i = 0; i < N; i++) {
          pos[i * 3] = base[i * 3] + Math.sin(t * 0.4 + i) * 1.6;
          pos[i * 3 + 1] = base[i * 3 + 1] + Math.sin(t * 0.7 + i * 1.7) * 0.4;
          pos[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.33 + i * 0.6) * 1.6;
        }
        geo.attributes.position.needsUpdate = true;
        mat.opacity = 0.65 + Math.sin(t * 3.1) * 0.2 + Math.sin(t * 7.3) * 0.12;
      }
    });
  }
}

/** Journal section for the secrets, appended to the landmarks grid (uses the existing card styles). */
export function appendSecretsJournal(grid: HTMLElement, tracker: BavarianDiscoveryTracker): void {
  const { found, total, gnomes, gnomeTotal } = tracker.getSecretCount();
  const head = document.createElement('div');
  head.className = 'workshop-section-title';
  head.style.gridColumn = '1 / -1';
  head.style.marginTop = '8px';
  head.textContent = `✦ Secrets & Easter Eggs: ${found}/${total} found`;
  grid.appendChild(head);
  for (const def of SECRET_DEFS) {
    const isFound = tracker.isSecretFound(def.id);
    const card = document.createElement('div');
    card.className = `landmark-card${isFound ? ' found' : ''}`;
    const info = document.createElement('div');
    info.className = 'landmark-info';
    const cat = document.createElement('span');
    cat.className = 'landmark-cat';
    cat.textContent = isFound ? `✦ secret` : '? secret';
    const title = document.createElement('div');
    title.className = 'landmark-title';
    const gnomeSuffix = def.id === 'gnomes' ? ` (${gnomes}/${gnomeTotal})` : '';
    title.textContent = isFound ? `${def.icon} ${def.title}${gnomeSuffix}` : `??? ${gnomeSuffix}`.trim();
    const sub = document.createElement('div');
    sub.className = 'landmark-sub';
    sub.textContent = isFound ? def.subtitle : def.hint;
    info.append(cat, title, sub);
    card.appendChild(info);
    grid.appendChild(card);
  }
}
