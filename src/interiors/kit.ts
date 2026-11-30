import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared building blocks for the walk-in interiors (quill/interiors workstream):
 * a static-mesh batcher (one draw call per material), canvas textures, and simple
 * stylised people & cows with a few animatable joints.
 */

// ---------------------------------------------------------------------------
// Room description shared by every interior
// ---------------------------------------------------------------------------

/** Axis-aligned blocker in the room's local frame (metres). */
export interface Blocker {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Raised floor area (steps, platforms) in the room's local frame. */
export interface Platform extends Blocker {
  y: number;
}

/** Something you can look at / use with [E] inside a room. */
export interface Hotspot {
  x: number;
  z: number;
  radius: number;
  label: string;
  /** Returns a toast message (or nothing). */
  action: () => string | void;
}

export interface InteriorRoom {
  scene: THREE.Scene;
  /** Walkable box (local frame). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  ceiling: number;
  /** Optional per-spot camera ceiling (e.g. low under an organ loft, high in the nave). */
  cameraCeiling?: (x: number, z: number) => number;
  blockers: Blocker[];
  platforms: Platform[];
  hotspots: Hotspot[];
  /** Where you appear after entering (local), heading 0 = facing -Z (into the room). */
  spawn: { x: number; z: number; heading: number };
  /** Inside face of the exit door (local). */
  exit: { x: number; z: number };
  /** Footstep surface while walking here. */
  surface: 'wood' | 'stone' | 'tile';
  update(dt: number, elapsed: number, player: THREE.Vector3): void;
  setDaylight(night: number): void;
}

// ---------------------------------------------------------------------------
// Static batcher: meshes added through it are baked into one mesh per material.
// ---------------------------------------------------------------------------

export class StaticBatch {
  private byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly tmpObj = new THREE.Object3D();

  /** Add a geometry with a full transform. The geometry is cloned. */
  addGeo(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1
  ): void {
    const o = this.tmpObj;
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    this.addMatrix(geo, mat, o.matrix);
  }

  addMatrix(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4): void {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {};
    let list = this.byMat.get(mat);
    if (!list) {
      list = [];
      this.byMat.set(mat, list);
    }
    list.push(g);
    g = g as THREE.BufferGeometry;
  }

  /** Box centred at (x,y,z). */
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.addGeo(unitBox, mat, x, y, z, 0, ry, 0, w, h, d);
  }

  /** Box whose bottom sits at y. */
  boxB(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.box(mat, w, h, d, x, y + h * 0.5, z, ry);
  }

  cyl(mat: THREE.Material, rTop: number, rBot: number, h: number, x: number, y: number, z: number, seg = 12, rx = 0, rz = 0): void {
    this.addGeo(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat, x, y, z, rx, 0, rz);
  }

  sphere(mat: THREE.Material, r: number, x: number, y: number, z: number, seg = 10, sy = 1): void {
    this.addGeo(new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))), mat, x, y, z, 0, 0, 0, 1, sy, 1);
  }

  /** Bake into a group of merged meshes (one per material). */
  bake(castShadow = true, receiveShadow = true): THREE.Group {
    const g = new THREE.Group();
    for (const [mat, geos] of this.byMat) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      const transparent = (mat as THREE.MeshStandardMaterial).transparent;
      mesh.castShadow = castShadow && !transparent;
      mesh.receiveShadow = receiveShadow;
      g.add(mesh);
      for (const geo of geos) geo.dispose();
    }
    this.byMat.clear();
    return g;
  }
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

// ---------------------------------------------------------------------------
// Materials & canvas textures
// ---------------------------------------------------------------------------

export function std(color: number, roughness = 0.8, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

export function glow(color: number, intensity = 1.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5 });
}

/** Deterministic PRNG so rooms look the same every visit. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export function canvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  return t;
}

/** Wide warm floorboards. */
export function floorboardTex(base = '#8a5a32', repeatX = 4, repeatY = 4, seed = 3): THREE.CanvasTexture {
  return canvasTex(
    512,
    512,
    (ctx, w, h) => {
      const r = rng(seed);
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const boards = 6;
      const bw = w / boards;
      for (let i = 0; i < boards; i++) {
        let y = -r() * 200;
        while (y < h) {
          const len = 180 + r() * 260;
          const l = 0.82 + r() * 0.3;
          ctx.fillStyle = shade(base, l);
          ctx.fillRect(i * bw + 1, y, bw - 2, len);
          // grain
          for (let g = 0; g < 14; g++) {
            ctx.strokeStyle = `rgba(40,20,8,${0.05 + r() * 0.1})`;
            ctx.lineWidth = 1 + r() * 1.5;
            ctx.beginPath();
            const gx = i * bw + 4 + r() * (bw - 8);
            ctx.moveTo(gx, y);
            ctx.bezierCurveTo(gx + (r() - 0.5) * 10, y + len * 0.3, gx + (r() - 0.5) * 10, y + len * 0.7, gx + (r() - 0.5) * 6, y + len);
            ctx.stroke();
          }
          if (r() < 0.35) {
            ctx.fillStyle = 'rgba(50,25,10,0.35)';
            ctx.beginPath();
            ctx.ellipse(i * bw + bw * (0.3 + r() * 0.4), y + len * r(), 4 + r() * 4, 7 + r() * 6, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(25,12,4,0.65)';
          ctx.fillRect(i * bw, y + len - 2, bw, 2);
          y += len;
        }
        ctx.fillStyle = 'rgba(25,12,4,0.7)';
        ctx.fillRect(i * bw, 0, 2, h);
      }
    },
    repeatX,
    repeatY
  );
}

/** Vertical tongue-and-groove panelling (Vertäfelung). */
export function panelTex(base = '#7a4b27', repeatX = 6, seed = 5): THREE.CanvasTexture {
  return canvasTex(
    512,
    256,
    (ctx, w, h) => {
      const r = rng(seed);
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const n = 8;
      const pw = w / n;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = shade(base, 0.85 + r() * 0.3);
        ctx.fillRect(i * pw + 2, 0, pw - 4, h);
        for (let g = 0; g < 9; g++) {
          ctx.strokeStyle = `rgba(35,18,6,${0.06 + r() * 0.1})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          const gx = i * pw + 5 + r() * (pw - 10);
          ctx.moveTo(gx, 0);
          ctx.quadraticCurveTo(gx + (r() - 0.5) * 8, h * 0.5, gx + (r() - 0.5) * 4, h);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(20,10,3,0.6)';
        ctx.fillRect(i * pw, 0, 3, h);
        ctx.fillStyle = 'rgba(255,220,170,0.12)';
        ctx.fillRect(i * pw + 3, 0, 2, h);
      }
    },
    repeatX,
    1
  );
}

/** Soft limewashed plaster. */
export function plasterTex(base = '#f1e8d6', repeat = 3, seed = 9): THREE.CanvasTexture {
  return canvasTex(
    256,
    256,
    (ctx, w, h) => {
      const r = rng(seed);
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2200; i++) {
        const v = r();
        ctx.fillStyle = v > 0.5 ? `rgba(255,255,255,${r() * 0.12})` : `rgba(120,100,70,${r() * 0.07})`;
        const s = 1 + r() * 5;
        ctx.fillRect(r() * w, r() * h, s, s);
      }
    },
    repeat,
    repeat
  );
}

/** Square tiles with grout. */
export function tileTex(
  colors: string[],
  grout = '#d8d4cc',
  n = 8,
  repeat = 4,
  seed = 11,
  bevel = 0.12
): THREE.CanvasTexture {
  return canvasTex(
    512,
    512,
    (ctx, w, h) => {
      const r = rng(seed);
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, w, h);
      const s = w / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const c = colors.length === 2 ? colors[(i + j) % 2] : colors[Math.floor(r() * colors.length)];
          ctx.fillStyle = shade(c, 0.94 + r() * 0.1);
          ctx.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
          // glaze sheen
          ctx.fillStyle = `rgba(255,255,255,${bevel})`;
          ctx.fillRect(i * s + 3, j * s + 3, s - 6, 3);
          ctx.fillRect(i * s + 3, j * s + 3, 3, s - 6);
          ctx.fillStyle = `rgba(0,0,0,${bevel * 0.8})`;
          ctx.fillRect(i * s + 3, j * s + s - 6, s - 6, 3);
        }
      }
    },
    repeat,
    repeat
  );
}

/** Checkerboard stone floor (church). */
export function checkerStoneTex(a: string, b: string, n = 8, repeat = 4, seed = 13): THREE.CanvasTexture {
  return canvasTex(
    512,
    512,
    (ctx, w, h) => {
      const r = rng(seed);
      const s = w / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const c = (i + j) % 2 === 0 ? a : b;
          ctx.fillStyle = shade(c, 0.92 + r() * 0.14);
          ctx.fillRect(i * s, j * s, s, s);
          for (let k = 0; k < 30; k++) {
            ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '60,50,40'},${r() * 0.08})`;
            ctx.fillRect(i * s + r() * s, j * s + r() * s, 2 + r() * 6, 1 + r() * 2);
          }
          ctx.strokeStyle = 'rgba(60,50,40,0.35)';
          ctx.lineWidth = 2;
          ctx.strokeRect(i * s + 1, j * s + 1, s - 2, s - 2);
        }
      }
    },
    repeat,
    repeat
  );
}

export function shade(hex: string, f: number): string {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, c.r * f);
  c.g = Math.min(1, c.g * f);
  c.b = Math.min(1, c.b * f);
  return '#' + c.getHexString();
}

/** Radial soft glow sprite texture (for lamp halos, candle flames, light pools). */
let glowTexCache: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTexCache) return glowTexCache;
  glowTexCache = canvasTex(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  glowTexCache.wrapS = glowTexCache.wrapT = THREE.ClampToEdgeWrapping;
  return glowTexCache;
}

export function glowSprite(color: number, size: number, opacity = 0.8): THREE.Sprite {
  const m = new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const s = new THREE.Sprite(m);
  s.scale.set(size, size, size);
  return s;
}

/** Candle flame: small additive teardrop sprite that flickers. */
export class FlameSet {
  readonly group = new THREE.Group();
  private flames: { s: THREE.Sprite; base: number; phase: number }[] = [];
  private mat: THREE.SpriteMaterial;
  constructor(color = 0xffc35a) {
    const tex = canvasTex(64, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h * 0.62, 1, w / 2, h * 0.6, w * 0.5);
      g.addColorStop(0, 'rgba(255,255,235,1)');
      g.addColorStop(0.35, 'rgba(255,210,120,0.95)');
      g.addColorStop(0.7, 'rgba(255,140,40,0.35)');
      g.addColorStop(1, 'rgba(255,120,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w / 2, 2);
      ctx.bezierCurveTo(w * 0.95, h * 0.45, w * 0.95, h * 0.98, w / 2, h * 0.98);
      ctx.bezierCurveTo(w * 0.05, h * 0.98, w * 0.05, h * 0.45, w / 2, 2);
      ctx.fill();
    });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    this.mat = new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  }
  add(x: number, y: number, z: number, size = 0.05): void {
    const s = new THREE.Sprite(this.mat);
    s.position.set(x, y + size, z);
    s.scale.set(size, size * 2, size);
    this.group.add(s);
    this.flames.push({ s, base: size, phase: Math.random() * 10 });
  }
  update(t: number): void {
    for (const f of this.flames) {
      const k = 1 + Math.sin(t * 13 + f.phase) * 0.08 + Math.sin(t * 7.3 + f.phase * 2) * 0.07;
      f.s.scale.set(f.base * (2 - k), f.base * 2 * k, 1);
    }
  }
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export interface PersonOpts {
  top: number; // shirt / blouse colour
  bottom: number; // trousers / skirt
  skin?: number;
  hair?: number;
  hat?: 'felt' | 'cap' | 'none';
  dress?: boolean; // Dirndl skirt instead of trousers
  apron?: number;
  vest?: number; // waistcoat / Trachtenjanker colour
  braces?: boolean; // Lederhosen braces
  beard?: number;
  bald?: boolean;
  seated?: boolean;
  scale?: number;
}

export interface Person {
  root: THREE.Group;
  body: THREE.Group; // torso pivot (lean)
  head: THREE.Group;
  armL: THREE.Group; // shoulder pivots, arm hangs along -Y
  armR: THREE.Group;
  forearmL: THREE.Group;
  forearmR: THREE.Group;
  handR: THREE.Group; // attach mugs etc.
  handL: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

const capsCache = new Map<string, THREE.BufferGeometry>();
function caps(r: number, len: number): THREE.BufferGeometry {
  const k = `${r}|${len}`;
  let g = capsCache.get(k);
  if (!g) {
    g = new THREE.CapsuleGeometry(r, len, 4, 10);
    capsCache.set(k, g);
  }
  return g;
}

const matCache = new Map<number, THREE.MeshStandardMaterial>();
export function cmat(color: number, roughness = 0.82): THREE.MeshStandardMaterial {
  const key = color * 10 + Math.round(roughness * 9);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness });
    matCache.set(key, m);
  }
  return m;
}

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/**
 * A stylised villager. Faces -Z (same as the player). Origin at floor level;
 * a seated person has hips at y = 0.47 (standard chair seat height).
 */
export function makePerson(o: PersonOpts): Person {
  const skin = cmat(o.skin ?? 0xf0c39c, 0.7);
  const top = cmat(o.top);
  const bottom = cmat(o.bottom, 0.86);
  const hairM = cmat(o.hair ?? 0x4a3222, 0.9);
  const root = new THREE.Group();
  const hipY = o.seated ? 0.47 : 0.9;

  // Legs
  const mkLeg = (side: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.1, hipY, 0);
    root.add(leg);
    if (o.seated) {
      // Thigh forward (-Z), shin down
      const thigh = part(caps(0.075, 0.36), bottom, 0, 0.02, -0.22, leg);
      thigh.rotation.x = Math.PI / 2;
      const shin = part(caps(0.065, 0.36), o.braces ? skin : bottom, 0, -0.22, -0.44, leg);
      void shin;
      const shoe = part(new THREE.BoxGeometry(0.11, 0.07, 0.24), cmat(0x2a1d14, 0.7), 0, -0.44, -0.5, leg);
      void shoe;
      void thigh;
    } else {
      part(caps(0.075, 0.68), o.braces ? bottom : bottom, 0, -0.42, 0, leg);
      if (o.braces) {
        // Lederhosen to the knee + wool socks
        part(caps(0.066, 0.3), cmat(0xe9e2d0, 0.95), 0, -0.68, 0, leg);
      }
      part(new THREE.BoxGeometry(0.11, 0.08, 0.25), cmat(0x2a1d14, 0.7), 0, -0.86, -0.05, leg);
    }
    return leg;
  };
  const legL = mkLeg(-1);
  const legR = mkLeg(1);

  // Dirndl skirt
  if (o.dress) {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, o.seated ? 0.3 : 0.34, o.seated ? 0.32 : 0.62, 14, 1, true),
      new THREE.MeshStandardMaterial({ color: o.bottom, roughness: 0.85, side: THREE.DoubleSide })
    );
    skirt.position.set(0, o.seated ? hipY - 0.02 : hipY - 0.26, o.seated ? -0.1 : 0);
    skirt.castShadow = true;
    root.add(skirt);
    if (o.apron) {
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(0.34, o.seated ? 0.3 : 0.56), cmat(o.apron));
      apron.position.set(0, o.seated ? hipY - 0.02 : hipY - 0.26, -0.27);
      apron.rotation.x = 0.18;
      root.add(apron);
    }
  }

  // Torso pivot at hips
  const body = new THREE.Group();
  body.position.set(0, hipY, 0);
  root.add(body);
  part(caps(0.19, 0.3), top, 0, 0.33, 0, body).scale.set(1, 1, 0.72);
  if (o.vest) {
    part(caps(0.195, 0.22), cmat(o.vest), 0, 0.36, 0, body).scale.set(1.02, 1, 0.75);
  }
  if (o.braces) {
    const b = cmat(0x5a3a1e, 0.9);
    for (const s of [-1, 1]) part(new THREE.BoxGeometry(0.04, 0.42, 0.02), b, s * 0.08, 0.36, -0.15, body);
    part(new THREE.BoxGeometry(0.2, 0.06, 0.02), b, 0, 0.42, -0.155, body);
    part(caps(0.17, 0.08), bottom, 0, 0.08, 0, body).scale.set(1.06, 1, 0.8);
  }
  if (o.apron && !o.dress) {
    part(new THREE.BoxGeometry(0.34, 0.5, 0.02), cmat(o.apron), 0, 0.14, -0.15, body);
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 0.7, 0);
  body.add(head);
  part(new THREE.CylinderGeometry(0.055, 0.06, 0.08, 8), skin, 0, -0.05, 0, head);
  const skull = part(new THREE.SphereGeometry(0.13, 14, 10), skin, 0, 0.1, 0, head);
  skull.scale.set(0.95, 1.08, 1);
  part(new THREE.SphereGeometry(0.025, 6, 5), skin, 0, 0.09, -0.13, head); // nose
  const eye = cmat(0x1d1712, 0.4);
  for (const s of [-1, 1]) {
    part(new THREE.SphereGeometry(0.014, 6, 5), eye, s * 0.045, 0.13, -0.118, head);
    part(new THREE.SphereGeometry(0.03, 6, 5), skin, s * 0.128, 0.1, 0, head); // ears
  }
  if (o.beard !== undefined) {
    const beard = part(new THREE.SphereGeometry(0.11, 10, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), cmat(o.beard, 0.95), 0, 0.09, -0.02, head);
    beard.scale.set(1.05, 1.1, 1.05);
    part(new THREE.BoxGeometry(0.11, 0.025, 0.03), cmat(o.beard, 0.95), 0, 0.065, -0.125, head); // moustache
  }
  if (!o.bald) {
    const hair = part(new THREE.SphereGeometry(0.138, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 0.12, 0.01, head);
    hair.scale.set(1, 1.05, 1.02);
    if (o.dress) {
      // braided bun
      part(new THREE.SphereGeometry(0.07, 8, 6), hairM, 0, 0.13, 0.13, head);
    }
  } else {
    part(new THREE.SphereGeometry(0.135, 12, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.2), hairM, 0, 0.1, 0.0, head);
  }
  if (o.hat === 'felt') {
    const hm = cmat(0x3b4a34, 0.9);
    part(new THREE.CylinderGeometry(0.2, 0.21, 0.025, 14), hm, 0, 0.2, 0, head);
    part(new THREE.CylinderGeometry(0.1, 0.13, 0.13, 12), hm, 0, 0.27, 0, head);
    part(new THREE.CylinderGeometry(0.132, 0.132, 0.03, 12), cmat(0x6b4a2a), 0, 0.225, 0, head);
    const tuft = part(new THREE.ConeGeometry(0.025, 0.14, 5), cmat(0xd8cfb8, 0.95), 0.08, 0.3, 0.06, head); // Gamsbart
    tuft.rotation.z = -0.4;
  } else if (o.hat === 'cap') {
    const cm = cmat(0x2f4d7a, 0.85);
    part(new THREE.SphereGeometry(0.142, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), cm, 0, 0.13, 0, head);
    part(new THREE.BoxGeometry(0.2, 0.015, 0.12), cm, 0, 0.15, -0.16, head);
  }

  // Arms: shoulder pivot, upper arm along -Y, elbow pivot
  const mkArm = (side: number): [THREE.Group, THREE.Group, THREE.Group] => {
    const sh = new THREE.Group();
    sh.position.set(side * 0.23, 0.55, 0);
    body.add(sh);
    part(caps(0.058, 0.2), top, 0, -0.14, 0, sh);
    const el = new THREE.Group();
    el.position.set(0, -0.29, 0);
    sh.add(el);
    part(caps(0.05, 0.18), o.braces ? top : top, 0, -0.12, 0, el);
    const hand = new THREE.Group();
    hand.position.set(0, -0.27, 0);
    el.add(hand);
    part(new THREE.SphereGeometry(0.05, 8, 6), skin, 0, 0, 0, hand);
    return [sh, el, hand];
  };
  const [armL, forearmL, handL] = mkArm(-1);
  const [armR, forearmR, handR] = mkArm(1);
  // Relaxed default pose
  armL.rotation.z = 0.08;
  armR.rotation.z = -0.08;

  if (o.scale) root.scale.setScalar(o.scale);
  return { root, body, head, armL, armR, forearmL, forearmR, handL, handR, legL, legR };
}

/** Pose helper: rest forearms on a table in front (seated). */
export function poseArmsOnTable(p: Person): void {
  p.armL.rotation.set(-0.55, 0, 0.12);
  p.armR.rotation.set(-0.55, 0, -0.12);
  p.forearmL.rotation.set(-1.0, 0, 0);
  p.forearmR.rotation.set(-1.0, 0, 0);
}

// ---------------------------------------------------------------------------
// Beer mug (Maßkrug, glass with dimples) — returns a small group
// ---------------------------------------------------------------------------

let mugGeos: { glass: THREE.BufferGeometry; beer: THREE.BufferGeometry; foam: THREE.BufferGeometry; handle: THREE.BufferGeometry } | null = null;
const mugMats = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0xe8f2ee, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false }),
  beer: new THREE.MeshStandardMaterial({ color: 0xe8a530, roughness: 0.25, emissive: 0x7a4a08, emissiveIntensity: 0.25 }),
  foam: new THREE.MeshStandardMaterial({ color: 0xfff8ea, roughness: 0.95 })
};
export function makeMug(fill = 0.8): THREE.Group {
  if (!mugGeos) {
    mugGeos = {
      glass: new THREE.CylinderGeometry(0.058, 0.055, 0.2, 14, 1, true),
      beer: new THREE.CylinderGeometry(0.05, 0.048, 1, 12),
      foam: new THREE.CylinderGeometry(0.052, 0.05, 0.03, 12),
      handle: new THREE.TorusGeometry(0.045, 0.012, 6, 12, Math.PI)
    };
  }
  const g = new THREE.Group();
  const glass = new THREE.Mesh(mugGeos.glass, mugMats.glass);
  glass.position.y = 0.1;
  const h = 0.18 * fill;
  const beer = new THREE.Mesh(mugGeos.beer, mugMats.beer);
  beer.scale.y = h;
  beer.position.y = 0.01 + h / 2;
  const foam = new THREE.Mesh(mugGeos.foam, mugMats.foam);
  foam.position.y = 0.01 + h + 0.012;
  const handle = new THREE.Mesh(mugGeos.handle, mugMats.glass);
  handle.position.set(0.058, 0.1, 0);
  handle.rotation.z = -Math.PI / 2;
  g.add(beer, foam, glass, handle);
  return g;
}

// ---------------------------------------------------------------------------
// Holstein cow with animatable head, jaw, tail & ears (for the milking robot)
// ---------------------------------------------------------------------------

export interface Cow {
  root: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Mesh;
  tail: THREE.Group;
  earL: THREE.Mesh;
  earR: THREE.Mesh;
  /** Local positions of the four teats (cow faces -Z, origin at floor under the belly). */
  teats: THREE.Vector3[];
}

export function holsteinTexture(seed = 21): THREE.CanvasTexture {
  return canvasTex(512, 256, (ctx, w, h) => {
    const r = rng(seed);
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#17181b';
    for (let i = 0; i < 11; i++) {
      const cx = r() * w;
      const cy = r() * h;
      const rad = 22 + r() * 46;
      ctx.beginPath();
      for (let a = 0; a <= 20; a++) {
        const ang = (a / 20) * Math.PI * 2;
        const rr = rad * (0.7 + r() * 0.45);
        const px = cx + Math.cos(ang) * rr * 1.3;
        const py = cy + Math.sin(ang) * rr;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.fill();
    }
  });
}

export function makeCow(): Cow {
  const root = new THREE.Group();
  const hide = new THREE.MeshStandardMaterial({ map: holsteinTexture(), roughness: 0.85 });
  const white = cmat(0xf1ede5, 0.85);
  const black = cmat(0x1a1b1e, 0.85);
  const pink = cmat(0xe7a9a0, 0.6);
  const hoof = cmat(0x2b2622, 0.6);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  // Barrel body (long axis along Z)
  const body = add(new THREE.CapsuleGeometry(0.42, 1.25, 6, 16), hide, 0, 1.12, 0);
  body.rotation.x = Math.PI / 2;
  body.scale.set(1, 1, 1.12);
  // Hip bones & shoulders
  add(new THREE.SphereGeometry(0.3, 10, 8), hide, 0, 1.28, 0.62).scale.set(1.3, 0.8, 1);
  add(new THREE.SphereGeometry(0.32, 10, 8), hide, 0, 1.22, -0.6).scale.set(1.1, 0.9, 1);
  // Legs
  for (const [lx, lz] of [
    [-0.24, -0.62],
    [0.24, -0.62],
    [-0.24, 0.66],
    [0.24, 0.66]
  ]) {
    add(new THREE.CylinderGeometry(0.085, 0.065, 0.82, 8), lz < 0 ? white : hide, lx, 0.46, lz);
    add(new THREE.CylinderGeometry(0.075, 0.08, 0.1, 8), hoof, lx, 0.05, lz);
  }
  // Udder
  const udder = add(new THREE.SphereGeometry(0.24, 14, 10), pink, 0, 0.66, 0.42);
  udder.scale.set(1.05, 0.8, 1.15);
  const teats: THREE.Vector3[] = [];
  for (const tx of [-0.09, 0.09]) {
    for (const tz of [0.3, 0.52]) {
      add(new THREE.CylinderGeometry(0.022, 0.018, 0.08, 6), pink, tx, 0.5, tz);
      teats.push(new THREE.Vector3(tx, 0.46, tz));
    }
  }
  // Neck + head (pivot at neck base)
  const head = new THREE.Group();
  head.position.set(0, 1.3, -0.95);
  root.add(head);
  const neck = add(new THREE.CylinderGeometry(0.2, 0.28, 0.55, 10), hide, 0, -0.05, -0.15, head);
  neck.rotation.x = 1.0;
  const skull = add(new THREE.BoxGeometry(0.3, 0.32, 0.5), black, 0, -0.08, -0.5, head);
  skull.rotation.x = 0.55;
  add(new THREE.BoxGeometry(0.2, 0.08, 0.1), white, 0, 0.06, -0.48, head).rotation.x = 0.55; // blaze
  add(new THREE.BoxGeometry(0.24, 0.18, 0.16), pink, 0, -0.3, -0.74, head).rotation.x = 0.55; // muzzle
  const jaw = add(new THREE.BoxGeometry(0.18, 0.06, 0.2), black, 0, -0.36, -0.62, head);
  jaw.rotation.x = 0.55;
  const earL = add(new THREE.BoxGeometry(0.18, 0.05, 0.1), black, -0.2, 0.04, -0.34, head);
  const earR = add(new THREE.BoxGeometry(0.18, 0.05, 0.1), black, 0.2, 0.04, -0.34, head);
  for (const s of [-1, 1]) {
    add(new THREE.SphereGeometry(0.03, 6, 5), cmat(0x0a0a0a, 0.3), s * 0.155, -0.02, -0.52, head);
  }
  // Ear tag (yellow, no numbers that identify anything)
  add(new THREE.BoxGeometry(0.05, 0.06, 0.01), cmat(0xf2c81c, 0.5), 0.27, 0.0, -0.33, head);
  // Tail
  const tail = new THREE.Group();
  tail.position.set(0, 1.32, 0.98);
  root.add(tail);
  add(new THREE.CylinderGeometry(0.025, 0.02, 0.85, 6), hide, 0, -0.42, 0.02, tail);
  add(new THREE.SphereGeometry(0.06, 6, 5), black, 0, -0.88, 0.02, tail).scale.set(1, 1.8, 1);
  // Collar with transponder (how the robot recognises her)
  const collar = add(new THREE.TorusGeometry(0.24, 0.025, 6, 14), cmat(0x2a2a2a, 0.7), 0, 1.15, -1.0);
  collar.rotation.x = 1.0;
  add(new THREE.BoxGeometry(0.1, 0.12, 0.05), cmat(0x3a4a3e, 0.5), 0, 0.92, -1.08);
  return { root, head, jaw, tail, earL, earR, teats };
}

// ---------------------------------------------------------------------------
// Light helpers
// ---------------------------------------------------------------------------

export function warmPoint(color: number, intensity: number, distance: number, x: number, y: number, z: number): THREE.PointLight {
  const l = new THREE.PointLight(color, intensity, distance, 1.6);
  l.position.set(x, y, z);
  return l;
}

/** Soft additive light shaft (a tapered box with a vertical alpha gradient). */
let shaftTex: THREE.Texture | null = null;
export function lightShaft(color: number, w: number, len: number, opacity = 0.18): THREE.Mesh {
  if (!shaftTex) {
    shaftTex = canvasTex(64, 256, (ctx, w2, h2) => {
      const g = ctx.createLinearGradient(0, 0, 0, h2);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.4)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w2, h2);
      const g2 = ctx.createLinearGradient(0, 0, w2, 0);
      g2.addColorStop(0, 'rgba(0,0,0,1)');
      g2.addColorStop(0.2, 'rgba(0,0,0,0)');
      g2.addColorStop(0.8, 'rgba(0,0,0,0)');
      g2.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w2, h2);
    });
    shaftTex.wrapS = shaftTex.wrapT = THREE.ClampToEdgeWrapping;
  }
  const geo = new THREE.BoxGeometry(w, len, w * 0.6, 1, 1, 1);
  geo.translate(0, -len / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    map: shaftTex,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 5;
  return m;
}

/** Common room shell: floor, walls (with a doorway gap in the z = 0 wall), ceiling. */
export function roomShell(
  batch: StaticBatch,
  opts: {
    minX: number;
    maxX: number;
    minZ: number;
    height: number;
    floor: THREE.Material;
    wall: THREE.Material;
    ceiling: THREE.Material | null;
    doorW: number;
    doorH: number;
    wallT?: number;
  }
): void {
  const { minX, maxX, minZ, height, floor, wall, ceiling, doorW, doorH } = opts;
  const t = opts.wallT ?? 0.3;
  const w = maxX - minX;
  const d = -minZ;
  const cx = (minX + maxX) / 2;
  const cz = minZ / 2;
  batch.box(floor, w, 0.1, d, cx, -0.05, cz);
  if (ceiling) batch.box(ceiling, w, 0.1, d, cx, height + 0.05, cz);
  // back + side walls
  batch.box(wall, w + t * 2, height, t, cx, height / 2, minZ - t / 2);
  batch.box(wall, t, height, d, minX - t / 2, height / 2, cz);
  batch.box(wall, t, height, d, maxX + t / 2, height / 2, cz);
  // front wall with doorway
  const lw = -doorW / 2 - minX;
  const rw = maxX - doorW / 2;
  batch.box(wall, lw + t, height, t, minX - t + (lw + t) / 2, height / 2, t / 2);
  batch.box(wall, rw + t, height, t, doorW / 2 + (rw + t) / 2, height / 2, t / 2);
  batch.box(wall, doorW, height - doorH, t, 0, doorH + (height - doorH) / 2, t / 2);
}

// ---------------------------------------------------------------------------
// Furniture & set-dressing helpers (all go through a StaticBatch → few draw calls)
// ---------------------------------------------------------------------------

/** Soft dark contact shadow decal (fakes ambient occlusion under furniture and people). */
let blobTex: THREE.Texture | null = null;
let blobMat: THREE.MeshBasicMaterial | null = null;
export function blobShadowMat(): THREE.MeshBasicMaterial {
  if (!blobMat) {
    blobTex = canvasTex(128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.55)');
      g.addColorStop(0.55, 'rgba(0,0,0,0.3)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    blobTex.wrapS = blobTex.wrapT = THREE.ClampToEdgeWrapping;
    blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.8 });
    blobMat.polygonOffset = true;
    blobMat.polygonOffsetFactor = -2;
  }
  return blobMat;
}
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export function blobShadow(batch: StaticBatch, x: number, z: number, w: number, d: number, y = 0.004): void {
  batch.addGeo(blobGeo, blobShadowMat(), x, y, z, 0, 0, 0, w, 1, d);
}

/** Simple wooden chair facing -Z by default (ry rotates). */
export function chair(batch: StaticBatch, wood: THREE.Material, x: number, z: number, ry = 0, heart = true): void {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const P = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  let [px, pz] = P(0, 0);
  batch.box(wood, 0.44, 0.05, 0.42, px, 0.46, pz, ry);
  for (const [lx, lz] of [
    [-0.17, -0.16],
    [0.17, -0.16],
    [-0.17, 0.16],
    [0.17, 0.16]
  ]) {
    [px, pz] = P(lx, lz);
    batch.box(wood, 0.045, 0.46, 0.045, px, 0.23, pz, ry);
  }
  // Backrest plank (Bavarian "Stabelle" style) on the +Z side
  [px, pz] = P(0, 0.19);
  batch.addGeo(unitBox, wood, px, 0.78, pz, -0.12, ry, 0, 0.4, 0.5, 0.04);
  if (heart) {
    // a darker "cut-out" heart hint
    batch.addGeo(heartGeo, darkCut, px - s * 0.026, 0.84, pz - c * 0.026, -0.12, ry, 0, 1, 1, 1);
  }
}
const darkCut = new THREE.MeshStandardMaterial({ color: 0x1e120a, roughness: 1 });
const heartGeo = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.05);
  sh.bezierCurveTo(-0.07, 0.0, -0.06, 0.06, 0, 0.035);
  sh.bezierCurveTo(0.06, 0.06, 0.07, 0.0, 0, -0.05);
  const g = new THREE.ShapeGeometry(sh, 6);
  return g;
})();

/** Rectangular table: top w×d at height h. */
export function table(batch: StaticBatch, top: THREE.Material, legs: THREE.Material, x: number, z: number, w: number, d: number, h = 0.76, ry = 0): void {
  batch.box(top, w, 0.05, d, x, h - 0.025, z, ry);
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  // apron
  batch.box(legs, w - 0.12, 0.1, d - 0.12, x, h - 0.1, z, ry);
  for (const [lx, lz] of [
    [-w / 2 + 0.08, -d / 2 + 0.08],
    [w / 2 - 0.08, -d / 2 + 0.08],
    [-w / 2 + 0.08, d / 2 - 0.08],
    [w / 2 - 0.08, d / 2 - 0.08]
  ]) {
    batch.box(legs, 0.07, h - 0.05, 0.07, x + lx * c + lz * s, (h - 0.05) / 2, z - lx * s + lz * c, ry);
  }
}

/** Wall window seen from inside: deep reveal, frame with cross bars, glowing pane. Wall normal points +inward. */
export function windowInside(
  batch: StaticBatch,
  frame: THREE.Material,
  pane: THREE.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  ry: number,
  bars = true
): void {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const off = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  let [px, pz] = off(0, -0.02);
  batch.box(pane, w, h, 0.02, px, y, pz, ry);
  // frame
  [px, pz] = off(0, 0.0);
  batch.box(frame, w + 0.12, 0.07, 0.07, px, y + h / 2, pz, ry);
  batch.box(frame, w + 0.12, 0.07, 0.07, px, y - h / 2, pz, ry);
  [px, pz] = off(-w / 2, 0);
  batch.box(frame, 0.07, h, 0.07, px, y, pz, ry);
  [px, pz] = off(w / 2, 0);
  batch.box(frame, 0.07, h, 0.07, px, y, pz, ry);
  if (bars) {
    [px, pz] = off(0, 0.0);
    batch.box(frame, 0.045, h, 0.05, px, y, pz, ry);
    batch.box(frame, w, 0.045, 0.05, px, y + h * 0.12, pz, ry);
  }
  // sill
  [px, pz] = off(0, 0.1);
  batch.box(frame, w + 0.25, 0.05, 0.22, px, y - h / 2 - 0.03, pz, ry);
}

export { unitBox };
