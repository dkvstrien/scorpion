import * as THREE from 'three';

/**
 * Shared stylised tree & shrub kit.
 *
 * Every tree is ONE merged BufferGeometry with baked vertex colours (so an InstancedMesh draws a whole
 * forest type in a single call). Foliage clumps get "soft" normals bent away from the crown centre, which
 * gives the rounded, painterly light of hand-made stylised trees instead of faceted low-poly blobs.
 * All foliage materials share one wind uniform so the whole landscape sways together.
 */

export const foliageWind = {
  uTime: { value: 0 },
  uWind: { value: 1 }
};

/** Advance the shared wind clock (call once per frame). `strength` 1 = calm breeze, 2.5 = storm. */
export function updateFoliageWind(elapsed: number, strength = 1): void {
  foliageWind.uTime.value = elapsed;
  foliageWind.uWind.value += (strength - foliageWind.uWind.value) * 0.02;
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

interface TreePart {
  geo: THREE.BufferGeometry;
  rgb: [number, number, number];
  /** Random vertex displacement (metres) for an organic silhouette. Coincident vertices move together. */
  jitter?: number;
  /** Bend normals away from this point (crown centre) for soft stylised shading. */
  softCenter?: [number, number, number];
  softAmt?: number;
  /** Vertical light gradient: colour multiplier `lo` at yMin rising to `hi` at yMax. */
  grad?: [number, number, number, number];
  /** Per-vertex brightness noise (0..1). */
  noise?: number;
}

function buildMerged(parts: TreePart[]): THREE.BufferGeometry {
  const prepared = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    p.geo.dispose();
    const pos = g.attributes.position;
    if (p.jitter && p.jitter > 0) {
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const kx = Math.round(x * 1000) / 1000;
        const ky = Math.round(y * 1000) / 1000;
        const kz = Math.round(z * 1000) / 1000;
        pos.setXYZ(
          i,
          x + (hash3(kx, ky, kz) - 0.5) * p.jitter,
          y + (hash3(ky, kz, kx) - 0.5) * p.jitter * 0.7,
          z + (hash3(kz, kx, ky) - 0.5) * p.jitter
        );
      }
    }
    g.computeVertexNormals();
    return { g, p };
  });

  let total = 0;
  for (const { g } of prepared) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const base = new THREE.Color();
  const n = new THREE.Vector3();
  const d = new THREE.Vector3();
  let off = 0;

  for (const { g, p } of prepared) {
    base.setRGB(p.rgb[0], p.rgb[1], p.rgb[2], THREE.SRGBColorSpace);
    const P = g.attributes.position;
    const N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      n.set(N.getX(i), N.getY(i), N.getZ(i));
      if (p.softCenter) {
        d.set(x - p.softCenter[0], (y - p.softCenter[1]) * 0.8, z - p.softCenter[2]);
        if (d.lengthSq() > 1e-6) {
          d.normalize();
          n.lerp(d, p.softAmt ?? 0.7).normalize();
        }
      }
      let f = 1;
      if (p.grad) {
        const [y0, y1, lo, hi] = p.grad;
        const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
        f *= lo + (hi - lo) * t;
      }
      if (p.softCenter) f *= 0.86 + 0.22 * Math.max(0, n.y);
      if (p.noise) f *= 1 + (hash3(x * 3.1, y * 2.3, z * 4.7) - 0.5) * p.noise;
      const k = (off + i) * 3;
      pos[k] = x;
      pos[k + 1] = y;
      pos[k + 2] = z;
      norm[k] = n.x;
      norm[k + 1] = n.y;
      norm[k + 2] = n.z;
      col[k] = base.r * f;
      col[k + 1] = base.g * f;
      col[k + 2] = base.b * f;
    }
    off += P.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/** A drooping spruce skirt: a cone whose rim sags and frays. */
function sprucTier(radius: number, height: number, seg: number, rotY: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(radius, height, seg, 2, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const ang = Math.atan2(z, x);
    const k = Math.round(ang * 100) / 100;
    const fray = 0.8 + 0.38 * hash3(k, seed, 1.7);
    const rr = r * (r / radius > 0.8 ? fray : 1);
    const droop = Math.pow(r / radius, 2) * height * 0.28;
    p.setXYZ(i, Math.cos(ang) * rr, y - droop, Math.sin(ang) * rr);
  }
  g.rotateY(rotY);
  return g;
}

/** Bavarian Norway spruce (Fichte), ~11 m tall at scale 1, crown radius ~2.7 m. */
export function buildSpruceGeometry(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.32, 5.5, 6);
  trunk.translate(0, 2.75, 0);
  parts.push({ geo: trunk, rgb: [0.3, 0.2, 0.13], grad: [0, 4, 0.7, 1] });
  const tiers = 8;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const radius = 2.75 * Math.pow(1 - t, 0.85) + 0.32;
    const height = 2.5 - t * 1.0;
    const y = 1.45 + i * 1.12 + height * 0.5;
    const tier = sprucTier(radius, height, 9, i * 1.37, i);
    tier.translate(0, y, 0);
    const shade = 0.86 + t * 0.3;
    parts.push({
      geo: tier,
      rgb: [0.17 * shade, 0.38 * shade, 0.19 * shade],
      softCenter: [0, y - height * 0.15, 0],
      softAmt: 0.5,
      grad: [y - height * 0.6, y + height * 0.5, 0.72, 1.16],
      noise: 0.18
    });
  }
  const tip = new THREE.ConeGeometry(0.28, 1.3, 6);
  tip.translate(0, 1.45 + tiers * 1.12 + 0.35, 0);
  parts.push({ geo: tip, rgb: [0.24, 0.46, 0.22] });
  return buildMerged(parts);
}

/** Scots pine (Kiefer): tall bare orange trunk, flat-topped clumpy crown. */
export function buildPineGeometry(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const trunk = new THREE.CylinderGeometry(0.14, 0.33, 8.2, 6);
  trunk.translate(0, 4.1, 0);
  parts.push({ geo: trunk, rgb: [0.5, 0.31, 0.18], grad: [0, 8, 0.7, 1.1] });
  const branchA = new THREE.CylinderGeometry(0.05, 0.09, 1.8, 4);
  branchA.rotateZ(1.0);
  branchA.translate(0.7, 6.6, 0);
  const branchB = new THREE.CylinderGeometry(0.05, 0.09, 1.6, 4);
  branchB.rotateZ(-1.05);
  branchB.rotateY(2.1);
  branchB.translate(-0.4, 7.0, 0.55);
  parts.push({ geo: branchA, rgb: [0.42, 0.27, 0.16] }, { geo: branchB, rgb: [0.42, 0.27, 0.16] });
  const crown: [number, number, number, number][] = [
    [0, 8.6, 0, 1.75],
    [1.45, 7.7, 0.2, 1.3],
    [-1.2, 7.9, 0.8, 1.25],
    [0.2, 8.0, -1.4, 1.2],
    [-0.5, 9.4, -0.3, 1.1]
  ];
  crown.forEach(([x, y, z, r], i) => {
    const c = new THREE.DodecahedronGeometry(r, 0);
    c.scale(1.2, 0.62, 1.2);
    c.rotateY(i * 0.9);
    c.translate(x, y, z);
    parts.push({
      geo: c,
      rgb: i % 2 === 0 ? [0.22, 0.4, 0.2] : [0.26, 0.45, 0.22],
      jitter: r * 0.32,
      softCenter: [0, 8.2, 0],
      softAmt: 0.72,
      grad: [7, 10, 0.68, 1.15],
      noise: 0.2
    });
  });
  return buildMerged(parts);
}

/** Beech / oak / field maple: forked trunk and a full, cloudy crown (~9 m tall). */
export function buildBroadleafGeometry(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.44, 4.4, 7);
  trunk.translate(0, 2.2, 0);
  parts.push({ geo: trunk, rgb: [0.35, 0.26, 0.18], grad: [0, 4, 0.65, 1], jitter: 0.06 });
  const branchDefs: [number, number, number][] = [
    [0.75, 0.2, 2.5],
    [-0.7, 2.2, 2.3],
    [0.6, 4.2, 2.1]
  ];
  for (const [tilt, yaw, len] of branchDefs) {
    const b = new THREE.CylinderGeometry(0.07, 0.17, len, 5);
    b.translate(0, len * 0.5, 0);
    b.rotateZ(tilt);
    b.rotateY(yaw);
    b.translate(0, 3.6, 0);
    parts.push({ geo: b, rgb: [0.33, 0.25, 0.17] });
  }
  const clumps: [number, number, number, number][] = [
    [0, 6.7, 0, 2.3],
    [1.75, 5.7, 0.4, 1.8],
    [-1.6, 5.9, -0.5, 1.85],
    [0.35, 5.5, 1.75, 1.7],
    [-0.45, 5.7, -1.8, 1.7],
    [1.0, 7.5, -0.8, 1.5],
    [-1.0, 7.3, 0.9, 1.5],
    [2.0, 6.7, -1.2, 1.25],
    [-1.9, 6.6, 1.3, 1.2]
  ];
  const greens: [number, number, number][] = [
    [0.21, 0.43, 0.17],
    [0.26, 0.49, 0.19],
    [0.3, 0.53, 0.21]
  ];
  clumps.forEach(([x, y, z, r], i) => {
    const c = new THREE.DodecahedronGeometry(r, 0);
    c.scale(1, 0.86, 1);
    c.rotateY(i * 1.7);
    c.rotateX(i * 0.6);
    c.translate(x, y, z);
    parts.push({
      geo: c,
      rgb: greens[i % 3],
      jitter: r * 0.3,
      softCenter: [0, 6.3, 0],
      softAmt: 0.75,
      grad: [4.0, 9.0, 0.6, 1.2],
      noise: 0.22
    });
  });
  return buildMerged(parts);
}

/** Silver birch (Birke): slim white trunk with dark bands and a light, airy crown. */
export function buildBirchGeometry(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const trunk = new THREE.CylinderGeometry(0.11, 0.2, 7.0, 6);
  trunk.translate(0, 3.5, 0);
  parts.push({ geo: trunk, rgb: [0.88, 0.86, 0.8], noise: 0.12 });
  for (let i = 0; i < 6; i++) {
    const y = 0.6 + i * 0.95 + (i % 2) * 0.2;
    const rr = 0.2 - (y / 7) * 0.09 + 0.012;
    const band = new THREE.CylinderGeometry(rr, rr, 0.09 + (i % 3) * 0.04, 6);
    band.translate(0, y, 0);
    parts.push({ geo: band, rgb: [0.16, 0.15, 0.14] });
  }
  const clumps: [number, number, number, number][] = [
    [0, 7.4, 0, 1.35],
    [0.85, 6.3, 0.3, 1.2],
    [-0.8, 6.0, -0.35, 1.2],
    [0.2, 5.1, 0.85, 1.05],
    [-0.3, 5.3, -0.9, 1.05],
    [0.1, 8.3, 0.2, 0.9]
  ];
  clumps.forEach(([x, y, z, r], i) => {
    const c = new THREE.DodecahedronGeometry(r, 0);
    c.scale(0.9, 1.15, 0.9);
    c.rotateY(i * 2.1);
    c.translate(x, y, z);
    parts.push({
      geo: c,
      rgb: i % 2 === 0 ? [0.42, 0.6, 0.24] : [0.36, 0.55, 0.21],
      jitter: r * 0.35,
      softCenter: [0, 6.5, 0],
      softAmt: 0.72,
      grad: [4.5, 8.8, 0.68, 1.18],
      noise: 0.24
    });
  });
  return buildMerged(parts);
}

/** Apple / pear orchard tree (Streuobstwiese): short trunk, wide low crown with a few red fruit. */
export function buildFruitTreeGeometry(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const trunk = new THREE.CylinderGeometry(0.13, 0.24, 2.0, 6);
  trunk.translate(0, 1.0, 0);
  parts.push({ geo: trunk, rgb: [0.36, 0.27, 0.2], jitter: 0.05 });
  const clumps: [number, number, number, number][] = [
    [0, 3.2, 0, 1.55],
    [1.2, 2.8, 0.3, 1.2],
    [-1.15, 2.9, -0.3, 1.2],
    [0.2, 2.7, 1.15, 1.1],
    [-0.25, 2.8, -1.15, 1.1],
    [0.3, 3.9, 0.1, 1.0]
  ];
  clumps.forEach(([x, y, z, r], i) => {
    const c = new THREE.DodecahedronGeometry(r, 0);
    c.scale(1.05, 0.8, 1.05);
    c.rotateY(i * 1.3);
    c.translate(x, y, z);
    parts.push({
      geo: c,
      rgb: i % 2 === 0 ? [0.3, 0.5, 0.2] : [0.34, 0.55, 0.22],
      jitter: r * 0.3,
      softCenter: [0, 3.0, 0],
      softAmt: 0.75,
      grad: [2.0, 4.6, 0.62, 1.18],
      noise: 0.2
    });
  });
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 1.55 + (i % 3) * 0.25;
    const fruit = new THREE.IcosahedronGeometry(0.11, 0);
    fruit.translate(Math.cos(a) * r, 2.35 + (i % 4) * 0.4, Math.sin(a) * r);
    parts.push({ geo: fruit, rgb: i % 3 === 0 ? [0.85, 0.62, 0.16] : [0.78, 0.13, 0.1] });
  }
  return buildMerged(parts);
}

/** Leafy shrub / hedge clump (~1.6 m tall at scale 1). */
export function buildBushGeometry(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const clumps: [number, number, number, number][] = [
    [0, 0.75, 0, 1.0],
    [0.75, 0.55, 0.25, 0.75],
    [-0.7, 0.58, -0.2, 0.78],
    [0.15, 0.5, 0.72, 0.68],
    [-0.2, 0.52, -0.72, 0.7],
    [0.1, 1.25, -0.1, 0.62]
  ];
  clumps.forEach(([x, y, z, r], i) => {
    const c = new THREE.DodecahedronGeometry(r, 0);
    c.scale(1, 0.85, 1);
    c.rotateY(i * 1.1);
    c.translate(x, y, z);
    parts.push({
      geo: c,
      rgb: i % 2 === 0 ? [0.22, 0.44, 0.19] : [0.27, 0.5, 0.21],
      jitter: r * 0.32,
      softCenter: [0, 0.55, 0],
      softAmt: 0.78,
      grad: [0, 1.7, 0.6, 1.18],
      noise: 0.22
    });
  });
  return buildMerged(parts);
}

/* -------------------------------------------------------------------------- */
/*  Seasons (Nature workstream)                                               */
/* -------------------------------------------------------------------------- */

/**
 * Global season state shared by every foliage material (canopy trees, groves, hedgerow trees, hedges,
 * bushes, orchards and the distant impostors). 0..1 each; normally only one is non-zero.
 */
export const foliageSeason = {
  uAutumn: { value: 0 },
  uSnow: { value: 0 },
  uSpring: { value: 0 }
};

export function setFoliageSeason(snow: number, autumn: number, spring: number): void {
  foliageSeason.uSnow.value = snow;
  foliageSeason.uAutumn.value = autumn;
  foliageSeason.uSpring.value = spring;
}

/** What a foliage material is, for its seasonal look. */
export type FoliageSeasonKind = 'conifer' | 'broadleaf' | 'bush' | 'fruit';
const KIND_ID: Record<FoliageSeasonKind, number> = { conifer: 0, broadleaf: 1, bush: 2, fruit: 3 };

/**
 * GLSL shared by the 3D foliage and the impostor cards: hashing, value noise and the seasonal palettes.
 * All colours are linear (vertex colours are stored linear).
 */
export const FOLIAGE_SEASON_GLSL = /* glsl */ `
uniform float uAutumn;
uniform float uSnow;
uniform float uSpring;
float fwHash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float fwNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(fwHash3(i), fwHash3(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(fwHash3(i + vec3(0.0, 1.0, 0.0)), fwHash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(fwHash3(i + vec3(0.0, 0.0, 1.0)), fwHash3(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(fwHash3(i + vec3(0.0, 1.0, 1.0)), fwHash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
// Per-tree autumn colour: butter yellow, amber, orange, scarlet, russet, and a few late green-gold trees.
vec3 fwAutumnColor(float s, float n, float kind) {
  vec3 yellow = vec3(0.80, 0.50, 0.035);
  vec3 amber  = vec3(0.78, 0.33, 0.018);
  vec3 orange = vec3(0.72, 0.17, 0.012);
  vec3 red    = vec3(0.50, 0.035, 0.012);
  vec3 russet = vec3(0.33, 0.13, 0.03);
  vec3 late   = vec3(0.30, 0.33, 0.035);
  // Hedges and shrubs run redder (hawthorn, dogwood, field maple); trees run yellower (beech, birch, lime).
  float t = fract(s + (kind > 1.5 && kind < 2.5 ? 0.38 : 0.0));
  vec3 a; vec3 b;
  if (t < 0.26) { a = yellow; b = amber; }
  else if (t < 0.48) { a = amber; b = orange; }
  else if (t < 0.64) { a = orange; b = red; }
  else if (t < 0.76) { a = red; b = russet; }
  else if (t < 0.88) { a = yellow; b = late; }
  else { a = russet; b = amber; }
  return mix(a, b, smoothstep(0.25, 0.85, n));
}
`;

/**
 * Foliage material: vertex-coloured standard material plus a shared wind sway in the vertex shader.
 * Sway grows with height above `pivotY`, so trunks stay put and crowns move. Phase comes from the
 * instance position, so neighbouring trees never move in lock-step.
 *
 * Seasons: see `applyFoliageSeason`.
 */
export function createFoliageMaterial(
  opts: {
    roughness?: number;
    swayScale?: number;
    pivotY?: number;
    season?: FoliageSeasonKind;
    allLeaf?: boolean;
    vertexColors?: boolean;
  } = {}
): THREE.MeshStandardMaterial {
  const vertexColors = opts.vertexColors ?? true;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors,
    roughness: opts.roughness ?? 0.86,
    metalness: 0.0
  });
  // Existing callers don't name their kind: conifers use the stiff 0.7 sway, hedges/shrubs pivot at the ground.
  const kind: FoliageSeasonKind =
    opts.season ?? ((opts.swayScale ?? 1) <= 0.75 ? 'conifer' : (opts.pivotY ?? 2) <= 0.5 ? 'bush' : 'broadleaf');
  applyFoliageSeason(mat, kind, {
    allLeaf: opts.allLeaf || !vertexColors,
    swayScale: opts.swayScale ?? 1,
    pivotY: opts.pivotY ?? 2.0
  });
  return mat;
}

/**
 * Give any MeshStandardMaterial the shared foliage seasons (and optionally the wind sway), so older
 * hand-built shrubs, hedges and orchard crowns turn with the rest of the landscape:
 * - autumn: leaves turn per-tree yellow / amber / orange / red / russet (conifers stay green);
 * - winter: broadleaf crowns go bare (a lacy grey-brown twig haze), snow settles on upward-facing surfaces;
 * - spring: fresh lime greens; fruit trees, a few wild cherries and blackthorn/hawthorn shrubs blossom.
 * `allLeaf` = the whole surface is foliage (no vertex colours to tell leaves from trunks).
 */
export function applyFoliageSeason(
  mat: THREE.MeshStandardMaterial,
  kind: FoliageSeasonKind,
  opts: {
    allLeaf?: boolean;
    swayScale?: number;
    pivotY?: number;
    /**
     * How a crown made of several meshes/instances gets ONE colour per tree: 'instance' seeds from the
     * instance index (parallel InstancedMeshes, one per lobe), a number seeds from a grid of that size (m).
     */
    treeSeed?: 'instance' | number;
  } = {}
): THREE.MeshStandardMaterial {
  const allLeaf = !!opts.allLeaf || !mat.vertexColors;
  const sway = opts.swayScale ?? 0;
  const swayScale = sway.toFixed(3);
  const pivot = (opts.pivotY ?? 2.0).toFixed(2);
  mat.defines = {
    ...(mat.defines ?? {}),
    FW_KIND: KIND_ID[kind],
    ...(allLeaf ? { FW_ALL_LEAF: '' } : {}),
    ...(sway > 0 ? { FW_SWAY: '' } : {}),
    ...(opts.treeSeed === 'instance' ? { FW_SEED_INSTANCE: '' } : {}),
    ...(typeof opts.treeSeed === 'number' ? { FW_SEED_GRID: opts.treeSeed.toFixed(2) } : {})
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = foliageWind.uTime;
    shader.uniforms.uWind = foliageWind.uWind;
    shader.uniforms.uAutumn = foliageSeason.uAutumn;
    shader.uniforms.uSnow = foliageSeason.uSnow;
    shader.uniforms.uSpring = foliageSeason.uSpring;
    shader.vertexShader =
      'uniform float uTime;\nuniform float uWind;\nvarying vec3 vFwW;\nvarying float vFwUp;\nvarying float vFwLeaf;\nvarying float vFwFruit;\nvarying float vFwSeed;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 fwP = vec2(0.0);
        mat4 fwM = modelMatrix;
        #ifdef USE_INSTANCING
          fwP = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          fwM = modelMatrix * instanceMatrix;
        #endif
        #ifdef FW_SWAY
          float fwH = max(position.y - ${pivot}, 0.0);
          float fwA = fwH * fwH * 0.0042 * uWind * ${swayScale};
          float fwPh = uTime * 1.1 + fwP.x * 0.043 + fwP.y * 0.031;
          transformed.x += (sin(fwPh) * 0.8 + sin(fwPh * 2.7 + position.y * 0.7 + position.z) * 0.22 * uWind) * fwA;
          transformed.z += (cos(fwPh * 0.83 + 1.3) * 0.6 + sin(fwPh * 3.3 + position.x) * 0.18 * uWind) * fwA;
        #endif
        vec3 fwOrigin = fwM[3].xyz;
        #if defined(FW_SEED_INSTANCE) && defined(USE_INSTANCING)
          vFwSeed = fract(sin(float(gl_InstanceID) * 12.9898 + 4.1) * 43758.5453);
        #elif defined(FW_SEED_GRID)
          vec2 fwCell = floor(fwOrigin.xz / FW_SEED_GRID);
          vFwSeed = fract(sin(fwCell.x * 17.31 + fwCell.y * 24.43) * 4375.85);
        #else
          vFwSeed = fract(sin(fwOrigin.x * 0.1731 + fwOrigin.z * 0.2443) * 4375.85);
        #endif
        vFwW = (fwM * vec4(transformed, 1.0)).xyz;
        vFwUp = normalize(mat3(fwM) * objectNormal).y;
        #ifdef FW_ALL_LEAF
          vFwLeaf = 1.0;
          vFwFruit = 0.0;
        #else
          vFwLeaf = smoothstep(0.004, 0.03, color.g - color.r);
          vFwFruit = step(0.2, color.r - color.g);
        #endif`
      );
    shader.fragmentShader =
      FOLIAGE_SEASON_GLSL +
      'varying vec3 vFwW;\nvarying float vFwUp;\nvarying float vFwLeaf;\nvarying float vFwFruit;\nvarying float vFwSeed;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 fwBase = diffuseColor.rgb;
          float fwLeaf = vFwLeaf;
          float fwLum = dot(fwBase, vec3(0.2126, 0.7152, 0.0722));
          float fwShade = clamp(fwLum / 0.15, 0.45, 1.35);
          float fwN = fwNoise(vFwW * 0.55 + vFwSeed * 7.0);
          #if FW_KIND != 0
          if (uSpring > 0.001) {
            vec3 fresh = fwBase * vec3(1.2, 1.18, 0.62) + vec3(0.012, 0.018, 0.0);
            fwBase = mix(fwBase, fresh, uSpring * fwLeaf);
            // Blossom: every fruit tree, ~30% of shrubs (blackthorn, hawthorn), ~12% of broadleafs (wild cherry).
            float fwBloomOn = 0.0;
            float fwCover = 0.0;
            #if FW_KIND == 3
              fwBloomOn = 1.0; fwCover = 0.66;
            #elif FW_KIND == 2
              fwBloomOn = step(vFwSeed, 0.3); fwCover = 0.58;
            #else
              fwBloomOn = step(0.88, vFwSeed); fwCover = 0.72;
            #endif
            // Two octaves: clusters of blossom with small leafy gaps between them.
            float fwPetalN = fwNoise(vFwW * 9.0 + 5.0) * 0.45 + fwNoise(vFwW * 3.2 + 9.0) * 0.35 + fwNoise(vFwW * 1.1 + 2.0) * 0.2;
            float fwBloom = fwBloomOn * smoothstep(1.0 - fwCover - 0.1, 1.0 - fwCover + 0.1, fwPetalN);
            vec3 fwPetal = fract(vFwSeed * 13.7) < 0.45 ? vec3(0.92, 0.66, 0.72) : vec3(0.90, 0.87, 0.80);
            // Petals pick up the crown's light and a faint pink blush in the shade.
            fwPetal *= clamp(fwShade * 0.75 + 0.2, 0.55, 1.05);
            fwPetal = mix(fwPetal * vec3(0.92, 0.84, 0.9), fwPetal, smoothstep(0.6, 1.1, fwShade));
            fwBase = mix(fwBase, fwPetal, uSpring * max(fwBloom * fwLeaf, fwBloomOn * vFwFruit));
          }
          if (uAutumn > 0.001) {
            vec3 fwAut = fwAutumnColor(vFwSeed, fwN, float(FW_KIND)) * fwShade * 0.82;
            // Inner, shaded leaves hang on to a little green a bit longer.
            fwAut = mix(fwAut, fwBase, 0.22 * (1.0 - smoothstep(0.35, 0.8, fwN)) * (1.0 - smoothstep(0.6, 1.0, fwShade)));
            fwBase = mix(fwBase, fwAut, uAutumn * fwLeaf);
          }
          if (uSnow > 0.001) {
            // Bare winter crowns: a lacy grey-brown twig haze you can see the branches through.
            // Fine lace (many small holes) reads as twigs; big holes read as torn paper.
            float fwKeep = fwNoise(vFwW * 7.5 + vFwSeed * 3.0) * 0.65 + fwNoise(vFwW * 2.2) * 0.35;
            vec3 fwTwig = mix(vec3(0.12, 0.08, 0.065), vec3(0.22, 0.15, 0.11), fwKeep) * clamp(fwShade, 0.75, 1.2);
            #if FW_KIND == 2 && defined(FW_ALL_LEAF)
              // Solid hedge/shrub blobs: no holes (they are closed shells), just a dense brown twig mass
              // with dark gaps between the twigs.
              float fwCut = -1.0;
              fwTwig *= mix(0.45, 1.0, smoothstep(0.32, 0.5, fwKeep));
            #else
              float fwCut = FW_KIND == 2 ? 0.4 : 0.52;
            #endif
            if (uSnow > 0.5 && max(fwLeaf, vFwFruit) > 0.5 && fwKeep < fwCut) discard;
            fwBase = mix(fwBase, fwTwig, uSnow * max(fwLeaf, vFwFruit));
          }
          #else
          if (uSnow > 0.001) fwBase *= mix(1.0, 0.82, uSnow);
          #endif
          if (uSnow > 0.001) {
            float fwSn = fwNoise(vFwW * 1.7 + 3.0);
            float fwThresh = FW_KIND == 0 ? 0.18 : 0.42;
            float fwSnowMask = smoothstep(fwThresh, fwThresh + 0.3, vFwUp + (fwSn - 0.5) * 0.55);
            vec3 fwSnowCol = vec3(0.80, 0.85, 0.92) * (0.82 + 0.18 * clamp(vFwUp, 0.0, 1.0));
            fwBase = mix(fwBase, fwSnowCol, uSnow * fwSnowMask * (FW_KIND == 0 ? 0.95 : 0.85));
          }
          diffuseColor.rgb = fwBase;
        }`
      );
  };
  mat.customProgramCacheKey = () => `foliage-${swayScale}-${pivot}-${kind}-${allLeaf ? 1 : 0}-${opts.treeSeed ?? 'o'}-s4`;
  return mat;
}
