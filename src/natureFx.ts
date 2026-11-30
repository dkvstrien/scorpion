import * as THREE from 'three';
import { setFoliageSeason, foliageWind } from './treeKit';
import { setMeadowSeason, sampleFlowerSpots } from './grass';
import { getShorelineX, getTerrainHeight, WATER_LEVEL } from './terrain';

/**
 * Nature workstream: the season/time-of-day state every nature system reads, and small ambient life
 * around the player: butterflies and bees at the wildflower drifts, dragonflies along the lake shore,
 * fireflies on summer evenings and fish jumping (with spreading rings) on Starnberger See.
 *
 * Everything is a handful of instanced draws (5 meshes + 1 points cloud), only updated near the player
 * and hidden outright when the season / time of day does not call for it.
 */

export type NatureSeason = 'spring' | 'summer' | 'autumn' | 'rain' | 'winter';
export type NatureTimeOfDay = 'morning' | 'afternoon' | 'sunset' | 'dusk';

export const natureState = {
  preset: 'summer' as NatureSeason,
  tod: 'afternoon' as NatureTimeOfDay,
  snow: 0,
  autumn: 0,
  spring: 0
};

/** Called by main.ts whenever the weather preset or time of day changes. */
export function applyNatureSeason(preset: string, snow: number, autumn: number, spring: number, tod: string): void {
  natureState.preset = preset as NatureSeason;
  natureState.tod = tod as NatureTimeOfDay;
  natureState.snow = snow;
  natureState.autumn = autumn;
  natureState.spring = spring;
  setFoliageSeason(snow, autumn, spring);
  setMeadowSeason(snow, autumn, spring);
}

const BUTTERFLIES = 28;
const BEES = 36;
const DRAGONFLIES = 10;
const FIREFLIES = 320;
const FISH_SLOTS = 5;

const BUTTERFLY_COLORS = [0xf4f1e2, 0xf2e36a, 0xe8742a, 0x7fa6e6, 0xf6f3ea, 0xc94a2e];

function rand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Two wings hinged on the body axis (+Z forward); vertices with |x| > 0 flap in the shader. */
function buildWingGeo(span: number, chord: number, hindChord: number): THREE.BufferGeometry {
  const v: number[] = [];
  for (const s of [-1, 1]) {
    // fore wing
    v.push(0, 0, 0.02, s * span, 0, chord * 0.55, s * span * 0.9, 0, -chord * 0.1);
    v.push(0, 0, 0.02, s * span * 0.9, 0, -chord * 0.1, 0, 0, -0.01);
    // hind wing
    v.push(0, 0, -0.005, s * span * 0.7, 0, -hindChord * 0.35, s * span * 0.35, 0, -hindChord);
    v.push(0, 0, -0.005, s * span * 0.35, 0, -hindChord, 0, 0, -hindChord * 0.55);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** Shader-flapped wings: per-instance phase comes from the instance's world position. */
function flapMaterial(color: number, rate: number, amp: number, opacity = 1): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = foliageWind.uTime;
    shader.vertexShader =
      'uniform float uTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float nfPh = 0.0;
        #ifdef USE_INSTANCING
          nfPh = instanceMatrix[3][0] * 3.1 + instanceMatrix[3][2] * 1.7;
        #endif
        float nfA = (0.25 + 0.75 * (0.5 + 0.5 * sin(uTime * ${rate.toFixed(2)} + nfPh))) * ${amp.toFixed(2)};
        float nfX = transformed.x;
        transformed.x = nfX * cos(nfA);
        transformed.y += abs(nfX) * sin(nfA);`
      );
  };
  mat.customProgramCacheKey = () => `natureflap-${rate}-${amp}-${opacity}`;
  return mat;
}

interface Flier {
  ax: number;
  ay: number;
  az: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
  timer: number;
  tx: number;
  ty: number;
  tz: number;
}

interface FishJump {
  x: number;
  z: number;
  t: number; // seconds since the jump, < 0 = idle
  heading: number;
}

export class NatureFx {
  private readonly root = new THREE.Group();
  private readonly dummy = new THREE.Object3D();

  private butterflyMesh: THREE.InstancedMesh;
  private beeMesh: THREE.InstancedMesh;
  private beeWingMesh: THREE.InstancedMesh;
  private dragonMesh: THREE.InstancedMesh;
  private dragonWingMesh: THREE.InstancedMesh;
  private fishMesh: THREE.InstancedMesh;
  private ringMesh: THREE.InstancedMesh;
  private ringAge: THREE.InstancedBufferAttribute;
  private fireflies: THREE.Points;
  private fireflyPos: Float32Array;
  private fireflyAttr: THREE.BufferAttribute;

  private butterflies: Flier[] = [];
  private bees: Flier[] = [];
  private dragons: Flier[] = [];
  private fish: FishJump[] = [];
  private flowerBuf = new Float32Array(64 * 3);
  private flowerCount = 0;
  private lastSampleX = 1e9;
  private lastSampleZ = 1e9;
  private sampleTimer = 0;
  private fishTimer = 2;
  private fireflyCx = 1e9;
  private fireflyCz = 1e9;
  private seed = 1;

  constructor(scene: THREE.Scene) {
    this.root.name = 'NatureFx';
    this.dummy.rotation.order = 'YXZ';

    // --- butterflies: coloured wings, dark body
    const bGeo = buildWingGeo(0.12, 0.12, 0.1);
    this.butterflyMesh = new THREE.InstancedMesh(bGeo, flapMaterial(0xffffff, 17, 1.15), BUTTERFLIES);
    const c = new THREE.Color();
    for (let i = 0; i < BUTTERFLIES; i++) {
      c.setHex(BUTTERFLY_COLORS[i % BUTTERFLY_COLORS.length]);
      this.butterflyMesh.setColorAt(i, c);
      this.butterflies.push(this.newFlier(i));
    }

    // --- bees: fuzzy amber body + glassy blurred wings
    const beeBody = new THREE.SphereGeometry(1, 6, 4);
    beeBody.scale(0.022, 0.02, 0.036);
    this.beeMesh = new THREE.InstancedMesh(beeBody, new THREE.MeshLambertMaterial({ color: 0xd8a02a }), BEES);
    this.beeWingMesh = new THREE.InstancedMesh(buildWingGeo(0.04, 0.03, 0.02), flapMaterial(0xe8f2ff, 70, 0.9, 0.55), BEES);
    for (let i = 0; i < BEES; i++) this.bees.push(this.newFlier(i + 100));

    // --- dragonflies: long teal body + four clear wings held flat
    const dBody = new THREE.CylinderGeometry(0.006, 0.009, 0.075, 5);
    dBody.rotateX(Math.PI / 2);
    const dHead = new THREE.SphereGeometry(0.012, 6, 4);
    dHead.translate(0, 0, 0.042);
    const dGeo = mergeSimple([dBody, dHead]);
    this.dragonMesh = new THREE.InstancedMesh(dGeo, new THREE.MeshLambertMaterial({ color: 0x1f8fa0 }), DRAGONFLIES);
    this.dragonWingMesh = new THREE.InstancedMesh(
      buildWingGeo(0.06, 0.025, 0.02),
      flapMaterial(0x9fd2f0, 55, 0.35, 0.7),
      DRAGONFLIES
    );
    for (let i = 0; i < DRAGONFLIES; i++) this.dragons.push(this.newFlier(i + 300));

    // --- fish: a silver whitefish (Renke) arcing out of the water, plus two spreading rings
    const fGeo = new THREE.SphereGeometry(1, 8, 5);
    fGeo.scale(0.045, 0.06, 0.2);
    const tail = new THREE.ConeGeometry(0.06, 0.09, 4);
    tail.rotateX(-Math.PI / 2);
    tail.scale(0.3, 1, 1);
    tail.translate(0, 0, -0.22);
    this.fishMesh = new THREE.InstancedMesh(
      mergeSimple([fGeo, tail]),
      new THREE.MeshStandardMaterial({ color: 0xb9c4c8, roughness: 0.3, metalness: 0.6 }),
      FISH_SLOTS
    );
    const ringGeo = new THREE.RingGeometry(0.91, 1, 40, 1);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringAge = new THREE.InstancedBufferAttribute(new Float32Array(FISH_SLOTS * 2), 1);
    this.ringAge.setUsage(THREE.DynamicDrawUsage);
    ringGeo.setAttribute('aAge', this.ringAge);
    const ringMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {},
      vertexShader: `
        attribute float aAge;
        varying float vAge;
        varying vec2 vUv;
        void main() {
          vAge = aAge;
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying float vAge;
        void main() {
          float a = (1.0 - smoothstep(0.0, 1.0, vAge)) * step(0.0, vAge) * 0.55;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.93, 0.97, 1.0, a);
        }`
    });
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, FISH_SLOTS * 2);
    for (let i = 0; i < FISH_SLOTS; i++) this.fish.push({ x: 0, z: 0, t: -1, heading: 0 });

    // --- fireflies: additive glowing points that pulse in the shader
    this.fireflyPos = new Float32Array(FIREFLIES * 3);
    const phase = new Float32Array(FIREFLIES);
    for (let i = 0; i < FIREFLIES; i++) phase[i] = rand(i + 0.5) * 50;
    const ffGeo = new THREE.BufferGeometry();
    this.fireflyAttr = new THREE.BufferAttribute(this.fireflyPos, 3);
    this.fireflyAttr.setUsage(THREE.DynamicDrawUsage);
    ffGeo.setAttribute('position', this.fireflyAttr);
    ffGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const ffMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: foliageWind.uTime },
      vertexShader: `
        uniform float uTime;
        attribute float aPhase;
        varying float vGlow;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.7 + aPhase) * 0.6;
          p.y += sin(uTime * 0.9 + aPhase * 1.3) * 0.35;
          p.z += cos(uTime * 0.6 + aPhase * 0.7) * 0.6;
          float blink = sin(uTime * 1.3 + aPhase);
          vGlow = 0.25 + 0.75 * smoothstep(0.3, 1.0, blink);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = min(72.0, (4.0 + 26.0 * vGlow) * (34.0 / max(1.0, -mv.z)));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vGlow;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          float halo = smoothstep(0.5, 0.0, r);
          float core = smoothstep(0.16, 0.0, r);
          float a = (halo * halo * 0.55 + core) * vGlow;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.8, 1.0, 0.3) * a * 2.2, a);
        }`
    });
    this.fireflies = new THREE.Points(ffGeo, ffMat);

    for (const m of [
      this.butterflyMesh,
      this.beeMesh,
      this.beeWingMesh,
      this.dragonMesh,
      this.dragonWingMesh,
      this.fishMesh,
      this.ringMesh,
      this.fireflies
    ]) {
      m.frustumCulled = false;
      m.visible = false;
      this.root.add(m);
    }
    this.ringMesh.renderOrder = 2;
    this.fireflies.renderOrder = 3;
    scene.add(this.root);
  }

  private newFlier(i: number): Flier {
    return { ax: 0, ay: 0, az: 0, x: 0, y: -100, z: 0, heading: rand(i) * 6.28, phase: rand(i + 7) * 100, timer: 0, tx: 0, ty: 0, tz: 0 };
  }

  private rnd(): number {
    this.seed++;
    return rand(this.seed * 0.618);
  }

  public update(dt: number, elapsed: number, player: THREE.Vector3): void {
    const { preset, tod } = natureState;
    const warm = preset === 'spring' || preset === 'summer';
    const daylight = tod !== 'dusk';
    const shoreX = getShorelineX(player.z);
    const shoreDist = player.x - shoreX; // > 0 on land, < 0 on the lake
    const nearLake = shoreDist < 260;

    this.updateInsects(dt, elapsed, player, warm && daylight);
    this.updateDragonflies(dt, elapsed, player, warm && daylight && nearLake && shoreDist > -150);
    this.updateFish(dt, player, preset !== 'winter' && nearLake);
    this.updateFireflies(player, preset === 'summer' && tod === 'dusk');
  }

  /* ---------------- butterflies & bees ---------------- */

  private updateInsects(dt: number, elapsed: number, p: THREE.Vector3, on: boolean): void {
    this.sampleTimer -= dt;
    if (on && (this.sampleTimer <= 0 || Math.hypot(p.x - this.lastSampleX, p.z - this.lastSampleZ) > 10)) {
      this.sampleTimer = 1.2;
      this.lastSampleX = p.x;
      this.lastSampleZ = p.z;
      this.flowerCount = sampleFlowerSpots(p.x, p.z, 26, this.flowerBuf, 64);
    }
    const show = on && this.flowerCount > 0;
    this.butterflyMesh.visible = show;
    this.beeMesh.visible = show;
    this.beeWingMesh.visible = show;
    if (!show) return;

    const n = this.flowerCount;
    const fb = this.flowerBuf;
    // butterflies: lazy loops between flowers, occasionally landing for a moment
    for (let i = 0; i < BUTTERFLIES; i++) {
      const b = this.butterflies[i];
      b.timer -= dt;
      const far = Math.hypot(b.ax - p.x, b.az - p.z) > 45;
      if (b.timer <= 0 || far || b.y < -50) {
        const k = Math.floor(this.rnd() * n) % n;
        b.ax = fb[k * 3];
        b.ay = fb[k * 3 + 1];
        b.az = fb[k * 3 + 2];
        b.timer = 4 + this.rnd() * 7;
        if (far || b.y < -50) {
          b.x = b.ax + (this.rnd() - 0.5) * 3;
          b.z = b.az + (this.rnd() - 0.5) * 3;
          b.y = b.ay + 0.8;
        }
      }
      const t = elapsed * 0.9 + b.phase;
      const landing = b.timer < 1.2;
      b.tx = b.ax + (landing ? 0 : Math.sin(t) * 1.4 + Math.sin(t * 2.3) * 0.5);
      b.tz = b.az + (landing ? 0 : Math.cos(t * 0.8) * 1.4);
      b.ty = b.ay + (landing ? 0.55 : 0.95 + Math.sin(t * 1.7) * 0.4 + Math.abs(Math.sin(t * 7.0)) * 0.15);
      const k2 = Math.min(1, dt * 2.2);
      const dx = (b.tx - b.x) * k2;
      const dz = (b.tz - b.z) * k2;
      b.x += dx;
      b.z += dz;
      b.y += (b.ty - b.y) * Math.min(1, dt * 3.5);
      if (dx * dx + dz * dz > 1e-6) b.heading = Math.atan2(dx, dz);
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(-0.25, b.heading, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.butterflyMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.butterflyMesh.instanceMatrix.needsUpdate = true;

    // bees: quick zig-zags hugging the flower heads
    for (let i = 0; i < BEES; i++) {
      const b = this.bees[i];
      b.timer -= dt;
      if (b.timer <= 0 || Math.hypot(b.ax - p.x, b.az - p.z) > 45) {
        const k = Math.floor(this.rnd() * n) % n;
        b.ax = fb[k * 3] + (this.rnd() - 0.5) * 2;
        b.ay = fb[k * 3 + 1];
        b.az = fb[k * 3 + 2] + (this.rnd() - 0.5) * 2;
        b.timer = 1.5 + this.rnd() * 3;
      }
      const t = elapsed * 2.6 + b.phase;
      const x = b.ax + Math.sin(t * 1.3) * 0.45 + Math.sin(t * 5.1) * 0.08;
      const z = b.az + Math.cos(t * 1.1) * 0.45 + Math.cos(t * 4.3) * 0.08;
      const y = b.ay + 0.5 + Math.sin(t * 2.2) * 0.12;
      const h = Math.atan2(x - b.x, z - b.z);
      b.x = x;
      b.y = y;
      b.z = z;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, h, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.beeMesh.setMatrixAt(i, this.dummy.matrix);
      this.dummy.position.y += 0.02;
      this.dummy.updateMatrix();
      this.beeWingMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.beeMesh.instanceMatrix.needsUpdate = true;
    this.beeWingMesh.instanceMatrix.needsUpdate = true;
  }

  /* ---------------- dragonflies over the shallows ---------------- */

  private updateDragonflies(dt: number, elapsed: number, p: THREE.Vector3, on: boolean): void {
    this.dragonMesh.visible = on;
    this.dragonWingMesh.visible = on;
    if (!on) return;
    for (let i = 0; i < DRAGONFLIES; i++) {
      const d = this.dragons[i];
      d.timer -= dt;
      const far = Math.hypot(d.x - p.x, d.z - p.z) > 70;
      if (far) {
        // patrol a stretch of shore near the player
        d.az = p.z + (this.rnd() - 0.5) * 80;
        d.ax = getShorelineX(d.az) - 2 - this.rnd() * 10;
        d.x = d.ax;
        d.z = d.az;
        d.y = WATER_LEVEL + 0.6;
        d.tx = d.x;
        d.ty = d.y;
        d.tz = d.z;
      }
      if (d.timer <= 0) {
        // hover, then dart to a new point a few metres away
        d.timer = 0.6 + this.rnd() * 1.8;
        d.tz = d.az + (this.rnd() - 0.5) * 16;
        d.tx = getShorelineX(d.tz) - 1 - this.rnd() * 9;
        d.ty = WATER_LEVEL + 0.35 + this.rnd() * 1.1;
      }
      const k = Math.min(1, dt * 6);
      const dx = (d.tx - d.x) * k;
      const dz = (d.tz - d.z) * k;
      d.x += dx;
      d.z += dz;
      d.y += (d.ty - d.y) * k + Math.sin(elapsed * 9 + d.phase) * 0.004;
      if (dx * dx + dz * dz > 1e-5) d.heading = Math.atan2(dx, dz);
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(0, d.heading, 0);
      this.dummy.scale.setScalar(1.3);
      this.dummy.updateMatrix();
      this.dragonMesh.setMatrixAt(i, this.dummy.matrix);
      this.dummy.position.y += 0.008;
      this.dummy.updateMatrix();
      this.dragonWingMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.dragonMesh.instanceMatrix.needsUpdate = true;
    this.dragonWingMesh.instanceMatrix.needsUpdate = true;
  }

  /* ---------------- fish jumping on the lake ---------------- */

  private updateFish(dt: number, p: THREE.Vector3, on: boolean): void {
    this.fishMesh.visible = on;
    this.ringMesh.visible = on;
    if (!on) {
      for (const f of this.fish) f.t = -1;
      return;
    }
    this.fishTimer -= dt;
    if (this.fishTimer <= 0) {
      this.fishTimer = 1.2 + this.rnd() * 3.2;
      const slot = this.fish.find((f) => f.t < 0 || f.t > 4.5);
      if (slot) {
        const z = p.z + (this.rnd() - 0.5) * 140;
        const sx = getShorelineX(z);
        const x = Math.min(p.x + (this.rnd() - 0.5) * 120, sx - 12 - this.rnd() * 60);
        if (x < sx - 10 && getTerrainHeight(x, z) < WATER_LEVEL - 0.4) {
          slot.x = x;
          slot.z = z;
          slot.t = 0;
          slot.heading = this.rnd() * 6.28;
        }
      }
    }
    for (let i = 0; i < FISH_SLOTS; i++) {
      const f = this.fish[i];
      if (f.t >= 0) f.t += dt;
      const active = f.t >= 0 && f.t < 6;
      // fish arc: 0.55 s leap
      const jt = f.t / 0.55;
      if (active && jt < 1) {
        const fwd = (jt - 0.5) * 0.7;
        this.dummy.position.set(
          f.x + Math.sin(f.heading) * fwd,
          WATER_LEVEL - 0.1 + Math.sin(jt * Math.PI) * 0.55,
          f.z + Math.cos(f.heading) * fwd
        );
        this.dummy.rotation.set((jt - 0.5) * 2.2, f.heading, 0);
        this.dummy.scale.setScalar(1);
      } else {
        this.dummy.position.set(0, -50, 0);
        this.dummy.scale.setScalar(0.001);
      }
      this.dummy.updateMatrix();
      this.fishMesh.setMatrixAt(i, this.dummy.matrix);
      // two rings: one at take-off, one where it lands
      for (let r = 0; r < 2; r++) {
        const rt = f.t - r * 0.55;
        const idx = i * 2 + r;
        if (active && rt >= 0) {
          const age = rt / 4.0;
          const rad = 0.25 + Math.sqrt(rt) * 1.25;
          const off = r === 0 ? -0.35 : 0.35;
          this.dummy.position.set(f.x + Math.sin(f.heading) * off, WATER_LEVEL + 0.03, f.z + Math.cos(f.heading) * off);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.set(rad, 1, rad);
          this.ringAge.setX(idx, age);
        } else {
          this.dummy.position.set(0, -50, 0);
          this.dummy.scale.setScalar(0.001);
          this.ringAge.setX(idx, 2);
        }
        this.dummy.updateMatrix();
        this.ringMesh.setMatrixAt(idx, this.dummy.matrix);
      }
    }
    this.fishMesh.instanceMatrix.needsUpdate = true;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.ringAge.needsUpdate = true;
  }

  /* ---------------- fireflies on summer evenings ---------------- */

  private updateFireflies(p: THREE.Vector3, on: boolean): void {
    this.fireflies.visible = on;
    if (!on) {
      this.fireflyCx = 1e9;
      return;
    }
    // re-scatter only when the player has moved on (positions are static; the shader does the drifting)
    if (Math.hypot(p.x - this.fireflyCx, p.z - this.fireflyCz) < 30) return;
    this.fireflyCx = p.x;
    this.fireflyCz = p.z;
    const pos = this.fireflyPos;
    for (let i = 0; i < FIREFLIES; i++) {
      const a = rand(i * 1.37 + Math.floor(p.x / 30) * 0.13) * Math.PI * 2;
      const r = 3 + Math.sqrt(rand(i * 2.71 + Math.floor(p.z / 30) * 0.17)) * 48;
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r;
      const gy = getTerrainHeight(x, z);
      const overWater = x < getShorelineX(z) || gy < WATER_LEVEL + 0.2;
      pos[i * 3] = x;
      pos[i * 3 + 1] = overWater ? -100 : gy + 0.4 + rand(i * 5.3) * 2.2;
      pos[i * 3 + 2] = z;
    }
    this.fireflyAttr.needsUpdate = true;
  }
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
