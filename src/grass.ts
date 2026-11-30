import * as THREE from 'three';
import { foliageWind } from './treeKit';

/**
 * Near-player meadow grass and wildflowers.
 *
 * Tufts are only planted where the stylised aerial ground texture is green (so never on roads, yards,
 * plazas or ploughed fields), never inside buildings or water, and each tuft takes its colour from the
 * ground under it so grass and terrain blend. Placement is cached per 6 m cell and computed a few cells per
 * frame, so moving around never hitches. Tufts sway in the shared wind and shrink away at the edge of the
 * radius so there is no visible pop-in. Wildflowers (daisies, buttercups, clover, cornflowers, scabious)
 * cluster in drifts using low-frequency noise.
 */

interface GroundTile {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  w: number;
  h: number;
  data: Uint8ClampedArray | null;
}

export interface GrassObstacle {
  x: number;
  z: number;
  hw: number;
  hd: number;
  cos: number;
  sin: number;
  boundR: number;
}

const CELL = 6;
const RADIUS = 56;
const TUFTS_PER_CELL = 42;
const MAX_TUFTS = 30000;
const MAX_FLOWERS = 5000;

function hash(a: number, b: number, c = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, 9);
  const b = hash(ix + 1, iz, 9);
  const c = hash(ix, iz + 1, 9);
  const d = hash(ix + 1, iz + 1, 9);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function buildTuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nrm: number[] = [];
  const blades = 8;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + hash(i, 1) * 0.8;
    const r = 0.05 + hash(i, 2) * 0.12;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const h = 0.24 + hash(i, 3) * 0.26;
    const w = 0.04 + hash(i, 4) * 0.025;
    const lean = 0.12 + hash(i, 5) * 0.18;
    const dx = Math.cos(a) * lean;
    const dz = Math.sin(a) * lean;
    // perpendicular for blade width
    const px = -Math.sin(a) * w;
    const pz = Math.cos(a) * w;
    const base: [number, number, number][] = [
      [bx - px, 0, bz - pz],
      [bx + px, 0, bz + pz],
      [bx - px * 0.6 + dx * 0.35, h * 0.55, bz - pz * 0.6 + dz * 0.35],
      [bx + px * 0.6 + dx * 0.35, h * 0.55, bz + pz * 0.6 + dz * 0.35],
      [bx + dx, h, bz + dz]
    ];
    const shade = [0.62, 0.62, 0.86, 0.86, 1.1];
    const tris = [
      [0, 1, 2],
      [1, 3, 2],
      [2, 3, 4]
    ];
    for (const t of tris) {
      for (const k of t) {
        pos.push(...base[k]);
        col.push(shade[k], shade[k], shade[k]);
        nrm.push(0, 1, 0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function buildFlowerGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nrm: number[] = [];
  const push = (p: [number, number, number], c: [number, number, number]): void => {
    pos.push(...p);
    col.push(...c);
    nrm.push(0, 1, 0);
  };
  // stem (thin crossed triangles)
  const stemC: [number, number, number] = [0.22, 0.42, 0.16];
  push([-0.01, 0, 0], stemC);
  push([0.01, 0, 0], stemC);
  push([0, 0.36, 0], stemC);
  push([0, 0, -0.01], stemC);
  push([0, 0, 0.01], stemC);
  push([0, 0.36, 0], stemC);
  // petals: 6-point star disc slightly cupped, white so instance colour paints it
  const petals = 6;
  const y = 0.36;
  const white: [number, number, number] = [1, 1, 1];
  for (let i = 0; i < petals; i++) {
    const a0 = (i / petals) * Math.PI * 2;
    const a1 = a0 + Math.PI / petals;
    const a2 = a0 + (2 * Math.PI) / petals;
    const r = 0.075;
    push([0, y, 0], white);
    push([Math.cos(a1) * r, y + 0.012, Math.sin(a1) * r], white);
    push([Math.cos(a0) * r * 0.45, y + 0.004, Math.sin(a0) * r * 0.45], white);
    push([0, y, 0], white);
    push([Math.cos(a2) * r * 0.45, y + 0.004, Math.sin(a2) * r * 0.45], white);
    push([Math.cos(a1) * r, y + 0.012, Math.sin(a1) * r], white);
  }
  // centre
  const ctr: [number, number, number] = [0.95, 0.75, 0.15];
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * Math.PI * 2;
    const a1 = ((i + 1) / 5) * Math.PI * 2;
    push([0, y + 0.02, 0], ctr);
    push([Math.cos(a1) * 0.022, y + 0.015, Math.sin(a1) * 0.022], ctr);
    push([Math.cos(a0) * 0.022, y + 0.015, Math.sin(a0) * 0.022], ctr);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const grassUniforms = {
  uFadeRadius: { value: RADIUS },
  uSeason: { value: new THREE.Color(1, 1, 1) },
  uSpring: { value: 0 }
};

/** The live meadow (one per game) so ambient effects can find the flower drifts. */
let activeMeadow: MeadowGrass | null = null;
const seasonState = { snow: 0, autumn: 0, spring: 0 };

function applySeasonTint(): void {
  const { autumn, spring } = seasonState;
  // autumn: straw gold; spring: fresh lime
  grassUniforms.uSeason.value.setRGB(
    1 + autumn * 0.35 - spring * 0.04,
    1 - autumn * 0.08 + spring * 0.1,
    1 - autumn * 0.45 - spring * 0.25
  );
  grassUniforms.uSpring.value = spring;
}

/** Nature workstream: global season for the meadow (spring turns a share of the flowers into dandelions). */
export function setMeadowSeason(snow: number, autumn: number, spring: number): void {
  seasonState.snow = snow;
  seasonState.autumn = autumn;
  seasonState.spring = spring;
  applySeasonTint();
  activeMeadow?.setSeason(snow, autumn);
}

/**
 * Up to `max` flower positions within `radius` of (x, z), written as x,y,z triples into `out`.
 * Returns the count. Used by butterflies and bees.
 */
export function sampleFlowerSpots(x: number, z: number, radius: number, out: Float32Array, max: number): number {
  return activeMeadow ? activeMeadow.sampleFlowers(x, z, radius, out, max) : 0;
}

function grassMaterial(sway: number, flower = false): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = foliageWind.uTime;
    shader.uniforms.uWind = foliageWind.uWind;
    shader.uniforms.uFadeRadius = grassUniforms.uFadeRadius;
    shader.uniforms.uSeason = grassUniforms.uSeason;
    shader.uniforms.uSpring = grassUniforms.uSpring;
    shader.vertexShader =
      'uniform float uTime;\nuniform float uWind;\nuniform float uFadeRadius;\nuniform vec3 uSeason;\nuniform float uSpring;\n' +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec3 gwP = vec3(0.0);
          #ifdef USE_INSTANCING
            gwP = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float gwD = distance(gwP.xz, cameraPosition.xz);
          float gwFade = 1.0 - smoothstep(uFadeRadius * 0.72, uFadeRadius, gwD);
          transformed *= gwFade;
          float gwH = position.y;
          float gwPh = uTime * 1.9 + gwP.x * 0.21 + gwP.z * 0.17;
          float gwGust = 0.6 + 0.4 * sin(uTime * 0.37 + gwP.x * 0.02 + gwP.z * 0.015);
          float gwA = gwH * gwH * ${sway.toFixed(3)} * uWind * gwGust;
          transformed.x += sin(gwPh) * gwA;
          transformed.z += cos(gwPh * 0.8 + 0.6) * gwA * 0.7;`
        )
        .replace(
          '#include <color_vertex>',
          flower
            ? `#include <color_vertex>
            // Spring: most drifts become dandelion meadows (Loewenzahn), petals only (not stems).
            vec2 gwFp = vec2(0.0);
            #ifdef USE_INSTANCING
              gwFp = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
            #endif
            float gwDand = step(fract(sin(gwFp.x * 0.731 + gwFp.y * 1.37) * 4375.85), 0.62) * uSpring;
            float gwPetal = step(0.3, position.y) * step(0.5, color.r);
            vColor.rgb = mix(vColor.rgb, vec3(1.0, 0.72, 0.02), gwDand * gwPetal);
            vColor.rgb *= mix(vec3(1.0), uSeason, 0.5);`
            : '#include <color_vertex>\n  vColor.rgb *= uSeason;'
        );
  };
  mat.customProgramCacheKey = () => `grass-${sway}-${flower ? 'f' : 't'}`;
  return mat;
}

const FLOWER_COLORS = [0xffffff, 0xfff8e8, 0xf6d32c, 0xffdf3a, 0xc77fd0, 0xe39ac9, 0x5b7fe0, 0x7b6ad8, 0xffffff];

export class MeadowGrass {
  private tiles: GroundTile[] = [];
  private cells = new Map<string, Float32Array>();
  private flowerCells = new Map<string, Float32Array>();
  private tuftMesh: THREE.InstancedMesh;
  private flowerMesh: THREE.InstancedMesh;
  private obstacleGrid = new Map<string, GrassObstacle[]>();
  private lastX = 1e9;
  private lastZ = 1e9;
  private dirty = false;
  private frame = 0;
  private ready = false;
  private hidden = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    private heightAt: (x: number, z: number) => number,
    private isMeadowSurface: (x: number, z: number) => boolean,
    private waterLevel: number,
    tileDefs: { file: string; minX: number; maxX: number; minZ: number; maxZ: number }[]
  ) {
    this.tuftMesh = new THREE.InstancedMesh(buildTuftGeometry(), grassMaterial(0.55), MAX_TUFTS);
    this.flowerMesh = new THREE.InstancedMesh(buildFlowerGeometry(), grassMaterial(0.4, true), MAX_FLOWERS);
    for (const m of [this.tuftMesh, this.flowerMesh]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = true;
      scene.add(m);
    }
    void this.loadTiles(tileDefs);
    activeMeadow = this;
  }

  /** Nature workstream: nearby flower positions (from the cached drift cells) for insects. */
  public sampleFlowers(x: number, z: number, radius: number, out: Float32Array, max: number): number {
    if (this.hidden || !this.flowerMesh.visible) return 0;
    const r = Math.ceil(radius / CELL);
    const gx0 = Math.floor(x / CELL);
    const gz0 = Math.floor(z / CELL);
    const r2 = radius * radius;
    let n = 0;
    for (let dx = -r; dx <= r && n < max; dx++) {
      for (let dz = -r; dz <= r && n < max; dz++) {
        const f = this.flowerCells.get(`${gx0 + dx},${gz0 + dz}`);
        if (!f) continue;
        // one or two flowers per cell is plenty to anchor a butterfly
        for (let i = 0; i < f.length && n < max; i += 6 * 7) {
          const ddx = f[i] - x;
          const ddz = f[i + 2] - z;
          if (ddx * ddx + ddz * ddz > r2) continue;
          out[n * 3] = f[i];
          out[n * 3 + 1] = f[i + 1];
          out[n * 3 + 2] = f[i + 2];
          n++;
        }
      }
    }
    return n;
  }

  public setObstacles(obbs: GrassObstacle[]): void {
    this.obstacleGrid.clear();
    for (const o of obbs) {
      const r = o.boundR + 1;
      for (let gx = Math.floor((o.x - r) / 40); gx <= Math.floor((o.x + r) / 40); gx++) {
        for (let gz = Math.floor((o.z - r) / 40); gz <= Math.floor((o.z + r) / 40); gz++) {
          const k = `${gx},${gz}`;
          let arr = this.obstacleGrid.get(k);
          if (!arr) this.obstacleGrid.set(k, (arr = []));
          arr.push(o);
        }
      }
    }
    this.cells.clear();
    this.flowerCells.clear();
    this.lastX = 1e9;
  }

  /** autumn 0..1 turns the meadow golden; snow above ~0.35 hides the grass under the snow. */
  public setSeason(snow: number, autumn: number): void {
    this.hidden = snow > 0.35;
    this.tuftMesh.visible = !this.hidden;
    this.flowerMesh.visible = !this.hidden && autumn < 0.6;
    seasonState.snow = snow;
    seasonState.autumn = autumn;
    applySeasonTint();
  }

  private async loadTiles(defs: { file: string; minX: number; maxX: number; minZ: number; maxZ: number }[]): Promise<void> {
    await Promise.all(
      defs.map(async (d) => {
        const tile: GroundTile = { ...d, w: 0, h: 0, data: null };
        this.tiles.push(tile);
        try {
          const img = new Image();
          img.src = d.file;
          await img.decode();
          const cv = document.createElement('canvas');
          cv.width = img.width;
          cv.height = img.height;
          const ctx = cv.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(img, 0, 0);
          tile.w = img.width;
          tile.h = img.height;
          tile.data = ctx.getImageData(0, 0, img.width, img.height).data;
        } catch {
          tile.data = null;
        }
      })
    );
    this.ready = true;
    this.lastX = 1e9;
  }

  /** Ground colour (sRGB 0..1) at a world point, or null outside the textured map. */
  private groundRGB(x: number, z: number, out: number[]): boolean {
    for (const t of this.tiles) {
      if (!t.data || x < t.minX || x >= t.maxX || z < t.minZ || z >= t.maxZ) continue;
      const u = Math.floor(((x - t.minX) / (t.maxX - t.minX)) * t.w);
      const v = Math.floor(((z - t.minZ) / (t.maxZ - t.minZ)) * t.h);
      const i = (Math.min(t.h - 1, v) * t.w + Math.min(t.w - 1, u)) * 4;
      out[0] = t.data[i] / 255;
      out[1] = t.data[i + 1] / 255;
      out[2] = t.data[i + 2] / 255;
      return true;
    }
    return false;
  }

  private blocked(x: number, z: number): boolean {
    const arr = this.obstacleGrid.get(`${Math.floor(x / 40)},${Math.floor(z / 40)}`);
    if (!arr) return false;
    for (const o of arr) {
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz > (o.boundR + 0.8) * (o.boundR + 0.8)) continue;
      const lx = dx * o.cos - dz * o.sin;
      const lz = dx * o.sin + dz * o.cos;
      if (Math.abs(lx) < o.hw + 0.6 && Math.abs(lz) < o.hd + 0.6) return true;
    }
    return false;
  }

  private buildCell(cx: number, cz: number): void {
    const rgb = [0, 0, 0];
    const tufts: number[] = [];
    const flowers: number[] = [];
    const drift = vnoise(cx * 0.35, cz * 0.35);
    for (let i = 0; i < TUFTS_PER_CELL; i++) {
      const x = (cx + hash(cx, cz, i)) * CELL;
      const z = (cz + hash(cz, cx, i + 50)) * CELL;
      if (!this.groundRGB(x, z, rgb)) continue;
      const [r, g, b] = rgb;
      // meadow test: clearly green, not grey tarmac/gravel, not brown soil
      if (!(g > r * 1.06 && g > b * 1.12 && g > 0.22 && g < 0.9)) continue;
      const y = this.heightAt(x, z);
      if (y < this.waterLevel + 0.25) continue;
      if (this.blocked(x, z)) continue;
      if (!this.isMeadowSurface(x, z)) continue;
      const sc = 0.75 + hash(i, cx, cz) * 0.7;
      // brighten toward a lively grass green while keeping the ground's hue
      const tr = Math.min(1, r * 0.75 + 0.06);
      const tg = Math.min(1, g * 0.85 + 0.1);
      const tb = Math.min(1, b * 0.6 + 0.02);
      tufts.push(x, y - 0.03, z, hash(i, cz, cx) * 6.283, sc, tr, tg, tb);
      if (drift > 0.5 && hash(i, cx + 7, cz) < (drift - 0.5) * 1.1) {
        const fx = x + (hash(i, 3, cx) - 0.5) * 1.2;
        const fz = z + (hash(i, 4, cz) - 0.5) * 1.2;
        const kind = Math.floor(vnoise(cx * 0.9 + 17, cz * 0.9) * FLOWER_COLORS.length) % FLOWER_COLORS.length;
        flowers.push(fx, this.heightAt(fx, fz) - 0.02, fz, hash(i, 9, cz) * 6.283, 0.8 + hash(cx, i, 2) * 0.6, kind);
      }
    }
    this.cells.set(`${cx},${cz}`, new Float32Array(tufts));
    this.flowerCells.set(`${cx},${cz}`, new Float32Array(flowers));
  }

  public update(px: number, pz: number): void {
    if (!this.ready || this.hidden) return;
    const r = Math.ceil(RADIUS / CELL);
    const gx0 = Math.floor(px / CELL);
    const gz0 = Math.floor(pz / CELL);
    // Compute a bounded number of new cells per frame (nearest first so the player's surroundings fill fast)
    let budget = 40;
    for (let ring = 0; ring <= r && budget > 0; ring++) {
      for (let dx = -ring; dx <= ring && budget > 0; dx++) {
        for (let dz = -ring; dz <= ring && budget > 0; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const k = `${gx0 + dx},${gz0 + dz}`;
          if (this.cells.has(k)) continue;
          this.buildCell(gx0 + dx, gz0 + dz);
          budget--;
          this.dirty = true;
        }
      }
    }
    this.frame++;
    const moved = Math.hypot(px - this.lastX, pz - this.lastZ) >= 3;
    if (!moved && !(this.dirty && this.frame % 8 === 0)) return;
    this.dirty = false;
    this.lastX = px;
    this.lastZ = pz;

    const r2 = RADIUS * RADIUS;
    let n = 0;
    let nf = 0;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const k = `${gx0 + dx},${gz0 + dz}`;
        const t = this.cells.get(k);
        if (t) {
          for (let i = 0; i < t.length && n < MAX_TUFTS; i += 8) {
            const ddx = t[i] - px;
            const ddz = t[i + 2] - pz;
            const d2 = ddx * ddx + ddz * ddz;
            if (d2 > r2) continue;
            // thin out beyond ~35 m
            if (d2 > 900 && (i / 8) % 2 === 1) continue;
            this.p.set(t[i], t[i + 1], t[i + 2]);
            this.q.setFromAxisAngle(this.yAxis, t[i + 3]);
            this.s.setScalar(t[i + 4]);
            this.m.compose(this.p, this.q, this.s);
            this.tuftMesh.setMatrixAt(n, this.m);
            this.c.setRGB(t[i + 5], t[i + 6], t[i + 7], THREE.SRGBColorSpace);
            this.tuftMesh.setColorAt(n, this.c);
            n++;
          }
        }
        const f = this.flowerCells.get(k);
        if (f) {
          for (let i = 0; i < f.length && nf < MAX_FLOWERS; i += 6) {
            const ddx = f[i] - px;
            const ddz = f[i + 2] - pz;
            if (ddx * ddx + ddz * ddz > r2 * 0.7) continue;
            this.p.set(f[i], f[i + 1], f[i + 2]);
            this.q.setFromAxisAngle(this.yAxis, f[i + 3]);
            this.s.setScalar(f[i + 4]);
            this.m.compose(this.p, this.q, this.s);
            this.flowerMesh.setMatrixAt(nf, this.m);
            this.c.setHex(FLOWER_COLORS[f[i + 5] | 0], THREE.SRGBColorSpace);
            this.flowerMesh.setColorAt(nf, this.c);
            nf++;
          }
        }
      }
    }
    this.tuftMesh.count = n;
    this.flowerMesh.count = nf;
    this.tuftMesh.instanceMatrix.needsUpdate = true;
    this.flowerMesh.instanceMatrix.needsUpdate = true;
    if (this.tuftMesh.instanceColor) this.tuftMesh.instanceColor.needsUpdate = true;
    if (this.flowerMesh.instanceColor) this.flowerMesh.instanceColor.needsUpdate = true;
  }
}
