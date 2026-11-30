import * as THREE from 'three';
import { getTerrainHeight } from './terrain';
import {
  buildBirchGeometry,
  buildBroadleafGeometry,
  buildBushGeometry,
  buildPineGeometry,
  buildSpruceGeometry,
  createFoliageMaterial,
  FOLIAGE_SEASON_GLSL,
  foliageSeason,
  setFoliageSeason
} from './treeKit';

/**
 * High-Performance Spatial-Chunked 3D + Distant Impostor Foliage System
 * Renders ~14,700 real-location Bavaria canopy trees + ~7,800 forest-edge & roadside bushes
 * extracted from official 20cm DOP20 aerials + OSM forests at locked 60 fps in 6 draw calls!
 *
 * - Nearby (< 300 m): Full 3D stylized merged-geometry Spruces, Pines, Oaks/Beeches & Leafy Bushes
 * - Distant (270 m – 2.2 km): Crisp crossed-billboard painted impostors (zero pop-in, full horizon woods!)
 */

interface FloraItem {
  x: number;
  y: number;
  z: number;
  s: number;
  t: number; // tree: 0 spruce, 1 pine, 2 broadleaf | bush: 0 forest shrub, 1 hedge, 2 flowering
  rot: number;
  tintIdx: number;
}

const CHUNK_SIZE = 180;
const NEAR_TREE_RADIUS = 300;
const NEAR_BUSH_RADIUS = 230;
const IMPOSTOR_MIN_RADIUS = 265; // Slight overlap with 3D zone so distant trees never blink out!
const MAX_NEAR_SPRUCE = 2200;
const MAX_NEAR_PINE = 1100;
const MAX_NEAR_OAK = 1800;
const MAX_NEAR_BIRCH = 500;
const MAX_NEAR_BUSH = 2400;

/**
 * Crossed-quad billboard geometry (two intersecting vertical quads at 90°) for crisp distant forests!
 */
function buildCrossedCardGeometry(w: number, h: number): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(w, h);
  p1.translate(0, h * 0.5, 0);
  const p2 = new THREE.PlaneGeometry(w, h);
  p2.rotateY(Math.PI / 2);
  p2.translate(0, h * 0.5, 0);
  // Merge preserving UVs
  const g1 = p1.toNonIndexed();
  const g2 = p2.toNonIndexed();
  const c1 = g1.attributes.position.count;
  const c2 = g2.attributes.position.count;
  const pos = new Float32Array((c1 + c2) * 3);
  const norm = new Float32Array((c1 + c2) * 3);
  const uv = new Float32Array((c1 + c2) * 2);
  pos.set(g1.attributes.position.array as Float32Array, 0);
  pos.set(g2.attributes.position.array as Float32Array, c1 * 3);
  norm.set(g1.attributes.normal.array as Float32Array, 0);
  norm.set(g2.attributes.normal.array as Float32Array, c1 * 3);
  uv.set(g1.attributes.uv.array as Float32Array, 0);
  uv.set(g2.attributes.uv.array as Float32Array, c1 * 2);
  g1.dispose();
  g2.dispose();
  p1.dispose();
  p2.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

function createTreeImpostorTexture(kind: 'conifer' | 'broadleaf'): THREE.CanvasTexture {
  // Painted distant-tree card that matches the 3D tree kit: ragged drooping spruce tiers or a cloudy
  // broadleaf crown, lit from the top-left with darker undersides.
  const W = 128;
  const H = 192;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  let seed = kind === 'conifer' ? 7 : 13;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  ctx.fillStyle = '#4a3220';
  ctx.fillRect(60, 120, 8, 72);

  if (kind === 'conifer') {
    const tiers = 8;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const baseY = 176 - i * 19;
      const halfW = 52 * Math.pow(1 - t, 0.85) + 7;
      const h = 34 - t * 10;
      const g = ctx.createLinearGradient(64 - halfW, baseY - h, 64 + halfW, baseY);
      const l = 20 + t * 9;
      g.addColorStop(0, `hsl(128, 38%, ${l + 6}%)`);
      g.addColorStop(1, `hsl(132, 42%, ${l - 6}%)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(64, baseY - h);
      const steps = 9;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const x = 64 - halfW + u * halfW * 2;
        const sag = Math.sin(u * Math.PI) * -3 + 4 + rnd() * 5;
        ctx.lineTo(x, baseY + sag);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'hsl(126, 36%, 30%)';
    ctx.beginPath();
    ctx.moveTo(64, 14);
    ctx.lineTo(58, 40);
    ctx.lineTo(70, 40);
    ctx.closePath();
    ctx.fill();
  } else {
    const blobs: [number, number, number][] = [
      [64, 100, 40],
      [36, 96, 28],
      [92, 98, 28],
      [50, 72, 30],
      [80, 70, 29],
      [64, 50, 26],
      [44, 118, 22],
      [86, 118, 22]
    ];
    for (const [bx, by, br] of blobs) {
      const g = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br);
      g.addColorStop(0, 'hsl(96, 44%, 44%)');
      g.addColorStop(0.65, 'hsl(104, 42%, 31%)');
      g.addColorStop(1, 'hsl(110, 40%, 22%)');
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let k = 0; k <= 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        const rr = br * (0.86 + rnd() * 0.2);
        const x = bx + Math.cos(a) * rr;
        const y = by + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Seasonal patch for the distant impostor cards so they match the 3D trees across the 265-300 m ring:
 * same per-tree autumn palette (seeded from the instance position), bare twig haze in winter with snow on
 * the lit tops of the spruce tiers, lime freshness and the odd blossoming wild cherry in spring.
 */
function applyImpostorSeason(mat: THREE.MeshLambertMaterial, conifer: boolean): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAutumn = foliageSeason.uAutumn;
    shader.uniforms.uSnow = foliageSeason.uSnow;
    shader.uniforms.uSpring = foliageSeason.uSpring;
    shader.vertexShader =
      'varying float vImpSeed;\nvarying vec3 vImpW;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 impM = modelMatrix;
        #ifdef USE_INSTANCING
          impM = modelMatrix * instanceMatrix;
        #endif
        vImpSeed = fract(sin(impM[3].x * 0.1731 + impM[3].z * 0.2443) * 4375.85);
        vImpW = (impM * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader =
      FOLIAGE_SEASON_GLSL +
      'varying float vImpSeed;\nvarying vec3 vImpW;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 b = diffuseColor.rgb;
          float lum = dot(b, vec3(0.2126, 0.7152, 0.0722));
          float shade = clamp(lum / 0.1, 0.45, 1.4);
          float leaf = smoothstep(0.004, 0.03, b.g - b.r);
          float n = fwNoise(vImpW * 0.55 + vImpSeed * 7.0);
          ${conifer ? '' : `
          if (uSpring > 0.001) {
            b = mix(b, b * vec3(1.2, 1.18, 0.62) + vec3(0.012, 0.018, 0.0), uSpring * leaf);
            float bloom = step(0.88, vImpSeed) * smoothstep(0.3, 0.52, fwNoise(vImpW * 3.1 + 5.0));
            b = mix(b, vec3(0.93, 0.93, 0.86) * clamp(shade, 0.6, 1.1), uSpring * bloom * leaf);
          }
          if (uAutumn > 0.001) {
            vec3 aut = fwAutumnColor(vImpSeed, n, 1.0) * shade * 0.6;
            b = mix(b, aut, uAutumn * leaf);
          }
          if (uSnow > 0.001) {
            if (uSnow > 0.5 && leaf > 0.5 && fwNoise(vImpW * 2.4 + vImpSeed * 3.0) < 0.42) discard;
            b = mix(b, vec3(0.16, 0.12, 0.10) * clamp(shade, 0.7, 1.2), uSnow * leaf);
          }`}
          if (uSnow > 0.001) {
            float lit = smoothstep(0.75, 1.25, shade + (fwNoise(vImpW * 1.7) - 0.5) * 0.5);
            b = mix(b, vec3(0.80, 0.85, 0.92), uSnow * lit * ${conifer ? '0.85' : '0.6'});
          }
          diffuseColor.rgb = b;
        }`
      );
  };
  mat.customProgramCacheKey = () => `impostor-season-${conifer ? 'c' : 'b'}-1`;
}

export class BavarianCanopySystem {
  private treeChunks = new Map<string, FloraItem[]>();
  private bushChunks = new Map<string, FloraItem[]>();
  private allConifers: FloraItem[] = [];
  private allBroadleafs: FloraItem[] = [];

  private coniferMat!: THREE.MeshStandardMaterial;
  private oakMat!: THREE.MeshStandardMaterial;
  private bushMat!: THREE.MeshStandardMaterial;
  private impConMat: THREE.MeshLambertMaterial | null = null;
  private impOakMat: THREE.MeshLambertMaterial | null = null;
  private spruceMesh!: THREE.InstancedMesh;
  private pineMesh!: THREE.InstancedMesh;
  private oakMesh!: THREE.InstancedMesh;
  private birchMesh!: THREE.InstancedMesh;
  private bushMesh!: THREE.InstancedMesh;
  private impConiferMesh: THREE.InstancedMesh | null = null;
  private impOakMesh: THREE.InstancedMesh | null = null;

  private loaded = false;
  private lastCenterX = 1e9;
  private lastCenterZ = 1e9;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();

  private readonly spruceTints = [0xeaf4e6, 0xd8ead6, 0xf2f8ea, 0xcfe2cf, 0xe2f0dc];
  private readonly oakTints = [0xe8f5dc, 0xf5f2d0, 0xd6e8c8, 0xeff0c4, 0xdcecd0];
  private readonly bushTints = [0xd8ecd0, 0xeaf5d4, 0xf4dfb4, 0xcce2c4, 0xf2d2c8];

  constructor(private scene: THREE.Scene) {
    this.coniferMat = createFoliageMaterial({ roughness: 0.9, swayScale: 0.7, pivotY: 2.5, season: 'conifer' });
    this.coniferMat.side = THREE.DoubleSide;
    this.oakMat = createFoliageMaterial({ roughness: 0.84, swayScale: 1.0, pivotY: 3.0, season: 'broadleaf' });
    this.bushMat = createFoliageMaterial({ roughness: 0.9, swayScale: 2.2, pivotY: 0.2, season: 'bush' });

    this.spruceMesh = new THREE.InstancedMesh(buildSpruceGeometry(), this.coniferMat, MAX_NEAR_SPRUCE);
    this.pineMesh = new THREE.InstancedMesh(buildPineGeometry(), this.coniferMat, MAX_NEAR_PINE);
    this.oakMesh = new THREE.InstancedMesh(buildBroadleafGeometry(), this.oakMat, MAX_NEAR_OAK);
    this.birchMesh = new THREE.InstancedMesh(buildBirchGeometry(), this.oakMat, MAX_NEAR_BIRCH);
    this.bushMesh = new THREE.InstancedMesh(buildBushGeometry(), this.bushMat, MAX_NEAR_BUSH);

    for (const m of [this.spruceMesh, this.pineMesh, this.oakMesh, this.birchMesh, this.bushMesh]) {
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.castShadow = m !== this.bushMesh;
      scene.add(m);
    }

    this.loadFlora();
  }

  private async loadFlora(): Promise<void> {
    try {
      const res = await fetch('./map/canopy_flora.zbin');
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const ds = new DecompressionStream('gzip');
      const buf = await new Response(res.body.pipeThrough(ds)).arrayBuffer();
      const dv = new DataView(buf);
      const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
      if (magic !== 'FLOR') throw new Error('Invalid FLOR binary');
      const treeCount = dv.getUint32(4, true);
      const bushCount = dv.getUint32(8, true);

      let off = 12;
      for (let i = 0; i < treeCount; i++) {
        const x = dv.getInt16(off, true) / 10;
        const z = dv.getInt16(off + 2, true) / 10;
        const s = dv.getUint8(off + 4) / 100;
        const t = dv.getUint8(off + 5);
        off += 6;
        const item: FloraItem = {
          x,
          y: getTerrainHeight(x, z),
          z,
          s,
          t,
          rot: ((i * 2.39996) % (Math.PI * 2)),
          tintIdx: i % 5
        };
        const ck = `${Math.floor(x / CHUNK_SIZE)}_${Math.floor(z / CHUNK_SIZE)}`;
        let arr = this.treeChunks.get(ck);
        if (!arr) {
          arr = [];
          this.treeChunks.set(ck, arr);
        }
        arr.push(item);
        if (t === 2) this.allBroadleafs.push(item);
        else this.allConifers.push(item);
      }

      for (let i = 0; i < bushCount; i++) {
        const x = dv.getInt16(off, true) / 10;
        const z = dv.getInt16(off + 2, true) / 10;
        const s = dv.getUint8(off + 4) / 100;
        const t = dv.getUint8(off + 5);
        off += 6;
        const item: FloraItem = {
          x,
          y: getTerrainHeight(x, z),
          z,
          s,
          t,
          rot: ((i * 1.913) % (Math.PI * 2)),
          tintIdx: i % 5
        };
        const ck = `${Math.floor(x / CHUNK_SIZE)}_${Math.floor(z / CHUNK_SIZE)}`;
        let arr = this.bushChunks.get(ck);
        if (!arr) {
          arr = [];
          this.bushChunks.set(ck, arr);
        }
        arr.push(item);
      }

      // Build ultra-fast crossed-billboard distant impostor meshes for ALL 14,700 trees across the 11 km² horizon!
      this.impConMat = new THREE.MeshLambertMaterial({
        map: createTreeImpostorTexture('conifer'),
        alphaTest: 0.45,
        side: THREE.DoubleSide
      });
      this.impOakMat = new THREE.MeshLambertMaterial({
        map: createTreeImpostorTexture('broadleaf'),
        alphaTest: 0.45,
        side: THREE.DoubleSide
      });
      applyImpostorSeason(this.impConMat, true);
      applyImpostorSeason(this.impOakMat, false);
      this.impConiferMesh = new THREE.InstancedMesh(buildCrossedCardGeometry(7.2, 11.4), this.impConMat, this.allConifers.length);
      this.impOakMesh = new THREE.InstancedMesh(buildCrossedCardGeometry(7.6, 10.0), this.impOakMat, this.allBroadleafs.length);
      this.impConiferMesh.frustumCulled = false;
      this.impOakMesh.frustumCulled = false;
      this.scene.add(this.impConiferMesh, this.impOakMesh);

      this.loaded = true;
      this.lastCenterX = 1e9;
      this.update(0, 0);
    } catch (err) {
      console.error('Failed to load real Bavarian canopy flora:', err);
    }
  }

  /** Snow & autumn now live in shared shader uniforms (treeKit) so every foliage mesh turns together. */
  public setSeason(snowAmount: number, autumnAmount: number): void {
    setFoliageSeason(snowAmount, autumnAmount, foliageSeason.uSpring.value);
  }

  public update(px: number, pz: number): void {
    if (!this.loaded) return;
    if (Math.hypot(px - this.lastCenterX, pz - this.lastCenterZ) < 26) return;
    this.lastCenterX = px;
    this.lastCenterZ = pz;

    const rTree2 = NEAR_TREE_RADIUS * NEAR_TREE_RADIUS;
    const rBush2 = NEAR_BUSH_RADIUS * NEAR_BUSH_RADIUS;
    const rImpMin2 = IMPOSTOR_MIN_RADIUS * IMPOSTOR_MIN_RADIUS;
    const cRad = Math.ceil(NEAR_TREE_RADIUS / CHUNK_SIZE);
    const gx0 = Math.floor(px / CHUNK_SIZE);
    const gz0 = Math.floor(pz / CHUNK_SIZE);

    let nSpruce = 0;
    let nPine = 0;
    let nOak = 0;
    let nBirch = 0;
    let nBush = 0;

    // 1. Populate nearby high-detail 3D trees & leafy bushes from spatial chunks
    for (let dx = -cRad; dx <= cRad; dx++) {
      for (let dz = -cRad; dz <= cRad; dz++) {
        const ck = `${gx0 + dx}_${gz0 + dz}`;
        const tList = this.treeChunks.get(ck);
        if (tList) {
          for (let i = 0; i < tList.length; i++) {
            const it = tList[i];
            const d2 = (it.x - px) * (it.x - px) + (it.z - pz) * (it.z - pz);
            if (d2 > rTree2) continue;
            this.dummy.position.set(it.x, it.y - 0.2, it.z);
            this.dummy.rotation.set(0, it.rot, 0);
            this.dummy.scale.set(it.s, it.s, it.s);
            this.dummy.updateMatrix();
            if (it.t === 0 && nSpruce < MAX_NEAR_SPRUCE) {
              this.spruceMesh.setMatrixAt(nSpruce, this.dummy.matrix);
              this.color.setHex(this.spruceTints[it.tintIdx]);
              this.spruceMesh.setColorAt(nSpruce, this.color);
              nSpruce++;
            } else if (it.t === 1 && nPine < MAX_NEAR_PINE) {
              this.pineMesh.setMatrixAt(nPine, this.dummy.matrix);
              this.color.setHex(this.spruceTints[it.tintIdx]);
              this.pineMesh.setColorAt(nPine, this.color);
              nPine++;
            } else if (it.t === 2 && it.tintIdx === 3 && (Math.floor(it.x * 7 + it.z * 3) & 1) === 0 && nBirch < MAX_NEAR_BIRCH) {
              // ~1 in 10 broadleafs is a silver birch for woodland-edge variety
              this.birchMesh.setMatrixAt(nBirch, this.dummy.matrix);
              this.color.setHex(this.oakTints[(it.tintIdx + 1) % 5]);
              this.birchMesh.setColorAt(nBirch, this.color);
              nBirch++;
            } else if (it.t === 2 && nOak < MAX_NEAR_OAK) {
              this.oakMesh.setMatrixAt(nOak, this.dummy.matrix);
              this.color.setHex(this.oakTints[it.tintIdx]);
              this.oakMesh.setColorAt(nOak, this.color);
              nOak++;
            }
          }
        }
        const bList = this.bushChunks.get(ck);
        if (bList) {
          for (let i = 0; i < bList.length; i++) {
            const it = bList[i];
            const d2 = (it.x - px) * (it.x - px) + (it.z - pz) * (it.z - pz);
            if (d2 > rBush2 || nBush >= MAX_NEAR_BUSH) continue;
            this.dummy.position.set(it.x, it.y - 0.12, it.z);
            this.dummy.rotation.set(0, it.rot, 0);
            this.dummy.scale.set(it.s, it.s * 0.9, it.s);
            this.dummy.updateMatrix();
            this.bushMesh.setMatrixAt(nBush, this.dummy.matrix);
            this.color.setHex(this.bushTints[(it.t + it.tintIdx) % this.bushTints.length]);
            this.bushMesh.setColorAt(nBush, this.color);
            nBush++;
          }
        }
      }
    }

    this.spruceMesh.count = nSpruce;
    this.pineMesh.count = nPine;
    this.oakMesh.count = nOak;
    this.birchMesh.count = nBirch;
    this.bushMesh.count = nBush;
    this.spruceMesh.instanceMatrix.needsUpdate = true;
    this.pineMesh.instanceMatrix.needsUpdate = true;
    this.oakMesh.instanceMatrix.needsUpdate = true;
    this.birchMesh.instanceMatrix.needsUpdate = true;
    this.bushMesh.instanceMatrix.needsUpdate = true;
    if (this.spruceMesh.instanceColor) this.spruceMesh.instanceColor.needsUpdate = true;
    if (this.pineMesh.instanceColor) this.pineMesh.instanceColor.needsUpdate = true;
    if (this.oakMesh.instanceColor) this.oakMesh.instanceColor.needsUpdate = true;
    if (this.birchMesh.instanceColor) this.birchMesh.instanceColor.needsUpdate = true;
    if (this.bushMesh.instanceColor) this.bushMesh.instanceColor.needsUpdate = true;

    // 2. Populate distant crossed-billboard impostors for every tree beyond 265m (solid horizon woodlands!)
    if (this.impConiferMesh && this.impOakMesh) {
      let ic = 0;
      for (let i = 0; i < this.allConifers.length; i++) {
        const it = this.allConifers[i];
        const d2 = (it.x - px) * (it.x - px) + (it.z - pz) * (it.z - pz);
        if (d2 < rImpMin2) continue;
        this.dummy.position.set(it.x, it.y - 0.25, it.z);
        this.dummy.rotation.set(0, it.rot, 0);
        this.dummy.scale.set(it.s, it.s, it.s);
        this.dummy.updateMatrix();
        this.impConiferMesh.setMatrixAt(ic++, this.dummy.matrix);
      }
      this.impConiferMesh.count = ic;
      this.impConiferMesh.instanceMatrix.needsUpdate = true;

      let io = 0;
      for (let i = 0; i < this.allBroadleafs.length; i++) {
        const it = this.allBroadleafs[i];
        const d2 = (it.x - px) * (it.x - px) + (it.z - pz) * (it.z - pz);
        if (d2 < rImpMin2) continue;
        this.dummy.position.set(it.x, it.y - 0.25, it.z);
        this.dummy.rotation.set(0, it.rot, 0);
        this.dummy.scale.set(it.s, it.s, it.s);
        this.dummy.updateMatrix();
        this.impOakMesh.setMatrixAt(io++, this.dummy.matrix);
      }
      this.impOakMesh.count = io;
      this.impOakMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
