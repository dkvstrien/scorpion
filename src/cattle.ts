import * as THREE from 'three';
import { getTerrainHeight } from './terrain';
import { foliageWind } from './treeKit';

/**
 * Nature workstream: Bavarian Fleckvieh (Simmental) dairy cows on the pastures.
 *
 * Red-brown and white patched coats (three baked coat variants), white faces with brown "spectacles",
 * short horns and a brass cow bell on a leather strap. Cows graze, lift their heads, amble to a new
 * patch of grass and step aside when a machine comes close. Legs swing in the vertex shader.
 *
 * Draw calls: 3 coat variants x (body + head), all instanced (replaces ~15 separate meshes per cow).
 */

export interface CowSpot {
  x: number;
  z: number;
  heading: number;
  /** pasture centre (feeding rack): cows keep a little distance from it */
  cx: number;
  cz: number;
}

/** worldDetails registers every cow it places; the herd is built lazily from this list. */
export const PASTURE_COW_SPOTS: CowSpot[] = [];

export function registerPastureCow(x: number, z: number, heading: number, cx: number, cz: number): void {
  PASTURE_COW_SPOTS.push({ x, z, heading, cx, cz });
}

type Rgb = [number, number, number];
interface Part {
  geo: THREE.BufferGeometry;
  rgb: Rgb | 'coat';
  leg?: number; // +1 / -1 diagonal gait pair
  hipZ?: number;
}

const WHITE: Rgb = [0.95, 0.93, 0.88];
const PINK: Rgb = [0.86, 0.6, 0.55];
const HOOF: Rgb = [0.2, 0.15, 0.12];
const HORN: Rgb = [0.9, 0.85, 0.72];
const HORN_TIP: Rgb = [0.25, 0.22, 0.2];
const LEATHER: Rgb = [0.3, 0.18, 0.1];
const BRASS: Rgb = [0.83, 0.64, 0.25];
const COATS: Rgb[] = [
  [0.6, 0.27, 0.12], // classic red-brown
  [0.74, 0.44, 0.2], // light "semmelfarben"
  [0.46, 0.2, 0.1] // dark chestnut
];
const HIP_Y = 0.86;

function ell(rx: number, ry: number, rz: number, x: number, y: number, z: number, seg = 12): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7)));
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

/** Cheap smooth pseudo-noise for coat patches. */
function patchNoise(x: number, y: number, z: number, seed: number): number {
  return (
    Math.sin(x * 2.3 + seed * 1.7) * Math.cos(z * 1.9 - seed * 0.9) +
    Math.sin(z * 3.1 + y * 2.2 + seed * 2.3) * 0.6 +
    Math.cos(x * 4.7 - z * 2.1 + seed) * 0.3
  );
}

function mergeParts(parts: Part[], coat: Rgb | null, seed: number): THREE.BufferGeometry {
  let total = 0;
  const flat = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    total += g.attributes.position.count;
    return { g, p };
  });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const leg = new Float32Array(total * 2);
  const c = new THREE.Color();
  const white = new THREE.Color().setRGB(...WHITE, THREE.SRGBColorSpace);
  const coatC = new THREE.Color();
  if (coat) coatC.setRGB(...coat, THREE.SRGBColorSpace);
  let o = 0;
  for (const { g, p } of flat) {
    const pa = g.attributes.position;
    const na = g.attributes.normal;
    if (p.rgb !== 'coat') c.setRGB(...p.rgb, THREE.SRGBColorSpace);
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i);
      const y = pa.getY(i);
      const z = pa.getZ(i);
      pos.set([x, y, z], (o + i) * 3);
      nor.set([na.getX(i), na.getY(i), na.getZ(i)], (o + i) * 3);
      if (p.rgb === 'coat') {
        // Fleckvieh: coloured back and flanks, white belly, legs and switch; irregular white blazes
        const belly = THREE.MathUtils.smoothstep(y, 0.78, 1.0);
        const n = patchNoise(x, y, z, seed);
        const brown = belly * (n > -0.35 ? 1 : 0) * (y > 0.7 ? 1 : 0);
        c.copy(white).lerp(coatC, brown);
      }
      col.set([c.r, c.g, c.b], (o + i) * 3);
      leg[(o + i) * 2] = p.leg ?? 0;
      leg[(o + i) * 2 + 1] = p.hipZ ?? 0;
    }
    o += pa.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aLeg', new THREE.BufferAttribute(leg, 2));
  out.computeBoundingSphere();
  return out;
}

function buildBodyGeo(coat: Rgb, seed: number): THREE.BufferGeometry {
  const parts: Part[] = [];
  // barrel, shoulders, hindquarters, neck root (+Z is forward)
  parts.push({ geo: ell(0.5, 0.42, 0.95, 0, 1.12, 0, 16), rgb: 'coat' });
  parts.push({ geo: ell(0.44, 0.44, 0.48, 0, 1.18, 0.62, 12), rgb: 'coat' });
  parts.push({ geo: ell(0.46, 0.43, 0.5, 0, 1.2, -0.7, 12), rgb: 'coat' });
  parts.push({ geo: ell(0.12, 0.1, 0.18, 0.2, 1.48, -0.95, 8), rgb: 'coat' }); // hip bones
  parts.push({ geo: ell(0.12, 0.1, 0.18, -0.2, 1.48, -0.95, 8), rgb: 'coat' });
  parts.push({ geo: ell(0.3, 0.34, 0.36, 0, 1.28, 1.02, 10), rgb: 'coat' });
  // dewlap under the chest
  parts.push({ geo: ell(0.12, 0.2, 0.3, 0, 0.86, 0.85, 8), rgb: WHITE });
  // udder + teats
  parts.push({ geo: ell(0.24, 0.17, 0.26, 0, 0.72, -0.5, 10), rgb: PINK });
  for (const tx of [-0.09, 0.09]) {
    for (const tz of [-0.6, -0.4]) {
      const t = new THREE.CylinderGeometry(0.025, 0.02, 0.1, 5);
      t.translate(tx, 0.56, tz);
      parts.push({ geo: t, rgb: PINK });
    }
  }
  // legs (diagonal pairs swing together)
  const legSpots: [number, number, number][] = [
    [0.24, 0.62, 1],
    [-0.24, 0.62, -1],
    [0.24, -0.72, -1],
    [-0.24, -0.72, 1]
  ];
  for (const [lx, lz, pair] of legSpots) {
    const upper = new THREE.CylinderGeometry(0.11, 0.08, 0.55, 7);
    upper.translate(lx, 0.68, lz);
    const lower = new THREE.CylinderGeometry(0.065, 0.06, 0.4, 6);
    lower.translate(lx, 0.25, lz);
    const hoof = new THREE.CylinderGeometry(0.07, 0.08, 0.08, 6);
    hoof.translate(lx, 0.04, lz + 0.01);
    parts.push({ geo: upper, rgb: WHITE, leg: pair, hipZ: lz });
    parts.push({ geo: lower, rgb: WHITE, leg: pair, hipZ: lz });
    parts.push({ geo: hoof, rgb: HOOF, leg: pair, hipZ: lz });
  }
  // tail with white switch
  const tail = new THREE.CylinderGeometry(0.025, 0.03, 0.85, 5);
  tail.translate(0, 1.0, -1.22);
  parts.push({ geo: tail, rgb: coat });
  parts.push({ geo: ell(0.06, 0.13, 0.06, 0, 0.55, -1.22, 6), rgb: WHITE });
  return mergeParts(parts, coat, seed);
}

/** Head + neck, pivoting at the withers (origin); nose along +Z. */
function buildHeadGeo(coat: Rgb, seed: number): THREE.BufferGeometry {
  const parts: Part[] = [];
  parts.push({ geo: ell(0.26, 0.3, 0.42, 0, -0.02, 0.22, 10), rgb: coat }); // neck in solid coat colour
  // skull frame: angled nose-down relative to the neck
  const skull = new THREE.Matrix4().makeRotationX(0.75).setPosition(0, -0.02, 0.6);
  const sp = (g: THREE.BufferGeometry, rgb: Rgb): void => {
    g.applyMatrix4(skull);
    parts.push({ geo: g, rgb });
  };
  sp(ell(0.21, 0.22, 0.27, 0, 0, 0.1, 10), WHITE);
  sp(ell(0.16, 0.14, 0.15, 0, -0.03, 0.38, 9), PINK);
  sp(ell(0.035, 0.03, 0.02, 0.07, 0.0, 0.52, 5), HOOF);
  sp(ell(0.035, 0.03, 0.02, -0.07, 0.0, 0.52, 5), HOOF);
  // brown "spectacles" around the eyes, dark eyes
  for (const s of [-1, 1]) {
    sp(ell(0.07, 0.08, 0.09, s * 0.17, 0.08, 0.06, 7), coat);
    sp(ell(0.03, 0.035, 0.035, s * 0.215, 0.09, 0.08, 6), HOOF);
    // ears
    sp(ell(0.16, 0.05, 0.08, s * 0.3, 0.12, -0.08, 7), coat);
    // short curved horns
    const horn = new THREE.ConeGeometry(0.045, 0.22, 6);
    horn.rotateZ(-s * 1.15);
    horn.translate(s * 0.22, 0.24, -0.06);
    sp(horn, HORN);
    sp(ell(0.022, 0.022, 0.022, s * 0.32, 0.3, -0.06, 4), HORN_TIP);
  }
  // white forelock blaze
  sp(ell(0.12, 0.1, 0.06, 0, 0.18, -0.06, 7), WHITE);
  // leather strap + brass bell
  const strap = new THREE.TorusGeometry(0.29, 0.035, 5, 14);
  strap.rotateY(Math.PI / 2);
  strap.rotateZ(0.0);
  strap.translate(0, -0.06, 0.3);
  parts.push({ geo: strap, rgb: LEATHER });
  const bell = new THREE.CylinderGeometry(0.06, 0.1, 0.18, 8);
  bell.translate(0, -0.43, 0.32);
  parts.push({ geo: bell, rgb: BRASS });
  parts.push({ geo: ell(0.03, 0.03, 0.03, 0, -0.53, 0.32, 4), rgb: LEATHER });
  return mergeParts(parts, coat, seed);
}

function cowMaterial(legs: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  if (!legs) return mat;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = foliageWind.uTime;
    shader.vertexShader =
      'attribute vec2 aLeg;\nattribute vec2 aWalk;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aLeg.x != 0.0 && aWalk.y > 0.001) {
          float cwA = sin(aWalk.x) * aLeg.x * 0.42 * aWalk.y;
          float cwDy = transformed.y - ${HIP_Y.toFixed(2)};
          float cwDz = transformed.z - aLeg.y;
          float cwC = cos(cwA);
          float cwS = sin(cwA);
          transformed.y = ${HIP_Y.toFixed(2)} + cwDy * cwC - cwDz * cwS;
          transformed.z = aLeg.y + cwDy * cwS + cwDz * cwC;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'fleckvieh-legs';
  return mat;
}

interface Cow {
  homeX: number;
  homeZ: number;
  cx: number;
  cz: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  scale: number;
  state: 'graze' | 'walk' | 'look';
  timer: number;
  phase: number;
  gait: number;
  walkAmt: number;
  headPitch: number;
  headYaw: number;
  variant: number;
  slot: number;
}

export class FleckviehHerd {
  private cows: Cow[] = [];
  private bodies: THREE.InstancedMesh[] = [];
  private walkAttrs: THREE.InstancedBufferAttribute[] = [];
  private heads: THREE.InstancedMesh[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly headDummy = new THREE.Object3D();
  private firstPass = true;

  constructor(
    root: THREE.Object3D,
    spots: CowSpot[],
    private isValid: (x: number, z: number) => boolean
  ) {
    this.dummy.rotation.order = 'YXZ';
    this.headDummy.rotation.order = 'YXZ';
    const perVariant = [0, 0, 0];
    spots.forEach((s, i) => {
      const variant = Math.abs(i * 7 + Math.floor(s.x * 0.37)) % 3;
      const r = Math.abs(Math.sin(i * 12.9898 + s.z * 0.11) * 43758.5453) % 1;
      this.cows.push({
        homeX: s.x,
        homeZ: s.z,
        cx: s.cx,
        cz: s.cz,
        x: s.x,
        z: s.z,
        tx: s.x,
        tz: s.z,
        heading: s.heading,
        scale: 0.94 + r * 0.12,
        state: r > 0.3 ? 'graze' : 'look',
        timer: 2 + r * 8,
        phase: r * 6.283,
        gait: 0,
        walkAmt: 0,
        headPitch: 1.0,
        headYaw: 0,
        variant,
        slot: perVariant[variant]++
      });
    });
    for (let v = 0; v < 3; v++) {
      const geo = buildBodyGeo(COATS[v], 1.3 + v * 2.1);
      const n = Math.max(1, perVariant[v]);
      const walk = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      walk.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aWalk', walk);
      const mesh = new THREE.InstancedMesh(geo, cowMaterial(true), n);
      mesh.count = perVariant[v];
      this.bodies.push(mesh);
      this.walkAttrs.push(walk);
    }
    const headMat = cowMaterial(false);
    for (let v = 0; v < 3; v++) {
      const h = new THREE.InstancedMesh(buildHeadGeo(COATS[v], 4.1 + v), headMat, Math.max(1, perVariant[v]));
      h.count = perVariant[v];
      this.heads.push(h);
    }
    for (const m of [...this.bodies, ...this.heads]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = 'FleckviehHerd';
      root.add(m);
    }
  }

  private okSpot(c: Cow, x: number, z: number): boolean {
    const dcx = x - c.cx;
    const dcz = z - c.cz;
    if (dcx * dcx + dcz * dcz < 30) return false; // keep off the hay rack and trough
    const dhx = x - c.homeX;
    const dhz = z - c.homeZ;
    if (dhx * dhx + dhz * dhz > 110) return false; // stay on this cow's patch of pasture
    return this.isValid(x, z);
  }

  public update(dt: number, elapsed: number, player: THREE.Vector3): void {
    for (let i = 0; i < this.cows.length; i++) {
      const c = this.cows[i];
      const pdx = c.x - player.x;
      const pdz = c.z - player.z;
      const pd2 = pdx * pdx + pdz * pdz;
      // far herds are frozen (they are tiny on screen); near ones animate every frame
      if (pd2 > 380 * 380 && !this.firstPass) continue;
      c.timer -= dt;
      if (pd2 < 110 && pd2 > 0.01) {
        const pd = Math.sqrt(pd2);
        const fx = c.x + (pdx / pd) * 6;
        const fz = c.z + (pdz / pd) * 6;
        if (c.state !== 'walk' && this.okSpot(c, fx, fz)) {
          c.tx = fx;
          c.tz = fz;
          c.state = 'walk';
          c.timer = 4;
        }
      } else if (c.timer <= 0) {
        if (c.state === 'walk') {
          c.state = 'graze';
          c.timer = 6 + ((i * 3) % 7);
        } else if (c.state === 'graze' && (i + Math.floor(elapsed / 9)) % 3 === 0) {
          c.state = 'look';
          c.timer = 3 + (i % 4);
        } else {
          const ang = c.phase + elapsed * 0.37 + i;
          const d = 2 + ((i * 5 + Math.floor(elapsed)) % 7);
          const nx = c.homeX + Math.cos(ang) * d;
          const nz = c.homeZ + Math.sin(ang) * d;
          if (this.okSpot(c, nx, nz)) {
            c.tx = nx;
            c.tz = nz;
            c.state = 'walk';
            c.timer = 14;
          } else {
            c.state = 'graze';
            c.timer = 4;
          }
        }
      }

      let moving = false;
      if (c.state === 'walk') {
        const dx = c.tx - c.x;
        const dz = c.tz - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.3) {
          c.state = 'graze';
          c.timer = 6 + (i % 6);
        } else {
          c.heading = lerpAngle(c.heading, Math.atan2(dx, dz), Math.min(1, dt * 1.6));
          const speed = pd2 < 110 ? 1.2 : 0.55;
          const mv = Math.min(dist, speed * dt);
          c.x += Math.sin(c.heading) * mv;
          c.z += Math.cos(c.heading) * mv;
          c.gait += dt * speed * 4.2;
          moving = true;
        }
      }
      c.walkAmt += ((moving ? 1 : 0) - c.walkAmt) * Math.min(1, dt * 4);

      const gy = getTerrainHeight(c.x, c.z);
      const bob = Math.abs(Math.sin(c.gait)) * 0.03 * c.walkAmt;
      this.dummy.position.set(c.x, gy - 0.03 + bob, c.z);
      this.dummy.rotation.set(0, c.heading, Math.sin(c.gait) * 0.02 * c.walkAmt);
      this.dummy.scale.setScalar(c.scale);
      this.dummy.updateMatrix();
      this.bodies[c.variant].setMatrixAt(c.slot, this.dummy.matrix);
      const wa = this.walkAttrs[c.variant];
      wa.setXY(c.slot, c.gait, c.walkAmt);

      // head: low and chewing while grazing, up and turning when looking around or walking
      const chew = Math.sin(elapsed * 5 + c.phase) * 0.04;
      const targetPitch = c.state === 'graze' ? 1.05 + chew : c.state === 'look' ? -0.05 : 0.22;
      const lookYaw = c.state === 'look' ? Math.sin(elapsed * 0.6 + c.phase) * 0.5 : Math.sin(elapsed * 0.9 + c.phase) * 0.12;
      c.headPitch += (targetPitch - c.headPitch) * Math.min(1, dt * 2.2);
      c.headYaw += (lookYaw - c.headYaw) * Math.min(1, dt * 2.0);
      const s = c.scale;
      const nx = c.x + Math.sin(c.heading) * 1.08 * s;
      const nz = c.z + Math.cos(c.heading) * 1.08 * s;
      this.headDummy.position.set(nx, gy - 0.03 + bob + 1.36 * s, nz);
      this.headDummy.rotation.set(c.headPitch, c.heading + c.headYaw, 0);
      this.headDummy.scale.setScalar(s);
      this.headDummy.updateMatrix();
      this.heads[c.variant].setMatrixAt(c.slot, this.headDummy.matrix);
    }
    for (const m of this.bodies) m.instanceMatrix.needsUpdate = true;
    for (const w of this.walkAttrs) w.needsUpdate = true;
    for (const h of this.heads) h.instanceMatrix.needsUpdate = true;
    this.firstPass = false;
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
