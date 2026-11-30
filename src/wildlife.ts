import * as THREE from 'three';
import {
  getTerrainHeight,
  getShorelineX,
  WATER_LEVEL,
  FARM_YARD_CENTER,
  DAIRY_BARN_CENTER,
  REAL_SPOTS,
  OSM_DATA
} from './terrain';
import { FleckviehHerd, PASTURE_COW_SPOTS } from './cattle'; // Nature workstream
import { NatureFx } from './natureFx'; // Nature workstream

/**
 * Stylized Cozy Bavarian Wildlife & Animal System for OpenWorld Scorpion Simulator.
 *
 * Batched into 12 InstancedMesh draw calls (frustumCulled = false) for locked 60 fps:
 * 1. Fluffy Bavarian Sheep Flocks (24 sheep across 3 scenic pastures)
 * 2. Farmyard Chickens & Roosters (18 birds around Home Farm, Dairy Barn & Ried Co-op)
 * 3. Gliding White Swans (8) & Mallard Ducks (14) with animated water ripples on Starnberger See
 * 4. Shy Woodland Roe Deer (14 Rehe: 5 antlered bucks + 9 does) near forest edges, fleeing when approached
 * 5. Soaring Alpine Buzzards (6) & Swallows (10) circling across the valley with banking & wing-flaps
 */

interface ColoredPart {
  geo: THREE.BufferGeometry;
  rgb: [number, number, number];
}

interface BuildingBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  cosR: number;
  sinR: number;
}

interface SheepAgent {
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  scale: number;
  speed: number;
  state: 'walk' | 'graze';
  timer: number;
  phase: number;
  headPitch: number;
  headYaw: number;
}

interface ChickenAgent {
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  scale: number;
  isRooster: boolean;
  state: 'hop' | 'peck';
  timer: number;
  phase: number;
  peckPitch: number;
}

interface LakeBirdAgent {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  figureEight: boolean;
  scale: number;
  dir: number;
}

interface DeerAgent {
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  scale: number;
  isBuck: boolean;
  buckIdx: number;
  doeIdx: number;
  state: 'graze' | 'alert' | 'flee';
  timer: number;
  phase: number;
  boundPhase: number;
  headPitch: number;
  headYaw: number;
}

interface SkyBirdAgent {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  altOffset: number;
  angularSpeed: number;
  phase: number;
  flapSpeed: number;
  flapPhase: number;
  glideBias: number;
  scale: number;
  figureEight: boolean;
  dir: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

/**
 * Merges multiple BufferGeometries with sRGB-to-linear vertex colors into a single lean BufferGeometry.
 */
function mergeColoredGeos(parts: ColoredPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed = parts.map(({ geo, rgb }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    totalVerts += g.attributes.position.count;
    return { g, rgb };
  });

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const linCol = new THREE.Color();
  let offset = 0;

  for (const { g, rgb } of nonIndexed) {
    linCol.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
    const p = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.normal;
    const count = p.count;
    for (let i = 0; i < count; i++) {
      const idx = (offset + i) * 3;
      pos[idx] = p.getX(i);
      pos[idx + 1] = p.getY(i);
      pos[idx + 2] = p.getZ(i);
      norm[idx] = n.getX(i);
      norm[idx + 1] = n.getY(i);
      norm[idx + 2] = n.getZ(i);
      col[idx] = linCol.r;
      col[idx + 1] = linCol.g;
      col[idx + 2] = linCol.b;
    }
    offset += count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/**
 * Fast spatial hash for OSM roads, OSM buildings, farmyard pads, and lake shoreline clearance.
 */
class SpatialGuard {
  private readonly roadCell = 60;
  private readonly bldgCell = 80;
  private roadGrid = new Map<string, [number, number, number, number][]>();
  private bldgGrid = new Map<string, BuildingBox[]>();

  constructor() {
    for (const r of OSM_DATA.roads) {
      const pts = r.pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const seg: [number, number, number, number] = [ax, az, bx, bz];
        const x0 = Math.floor((Math.min(ax, bx) - 14) / this.roadCell);
        const x1 = Math.floor((Math.max(ax, bx) + 14) / this.roadCell);
        const z0 = Math.floor((Math.min(az, bz) - 14) / this.roadCell);
        const z1 = Math.floor((Math.max(az, bz) + 14) / this.roadCell);
        for (let cx = x0; cx <= x1; cx++) {
          for (let cz = z0; cz <= z1; cz++) {
            const k = `${cx}_${cz}`;
            let arr = this.roadGrid.get(k);
            if (!arr) {
              arr = [];
              this.roadGrid.set(k, arr);
            }
            arr.push(seg);
          }
        }
      }
    }

    const addBox = (x: number, z: number, w: number, d: number, rot: number) => {
      const box: BuildingBox = {
        x,
        z,
        hw: w * 0.5,
        hd: d * 0.5,
        cosR: Math.cos(rot),
        sinR: Math.sin(rot)
      };
      const rad = Math.hypot(box.hw, box.hd) + 12;
      const x0 = Math.floor((x - rad) / this.bldgCell);
      const x1 = Math.floor((x + rad) / this.bldgCell);
      const z0 = Math.floor((z - rad) / this.bldgCell);
      const z1 = Math.floor((z + rad) / this.bldgCell);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const k = `${cx}_${cz}`;
          let arr = this.bldgGrid.get(k);
          if (!arr) {
            arr = [];
            this.bldgGrid.set(k, arr);
          }
          arr.push(box);
        }
      }
    };

    for (const b of OSM_DATA.buildings) {
      addBox(b.x, b.z, b.w, b.d, b.rot);
    }
    // Custom Dairy Barn footprint so yard chickens keep outside walls cleanly
    addBox(DAIRY_BARN_CENTER.x, DAIRY_BARN_CENTER.z, 29, 62, -0.01885);
    // Home Farm center working apron (chickens roam the courtyard fringes, not the spawn spot)
    addBox(FARM_YARD_CENTER.x, FARM_YARD_CENTER.z, 18, 18, 0);
  }

  public clearOfRoads(x: number, z: number, minDist = 6.5): boolean {
    const segs = this.roadGrid.get(`${Math.floor(x / this.roadCell)}_${Math.floor(z / this.roadCell)}`);
    if (!segs) return true;
    const minDistSq = minDist * minDist;
    for (let i = 0; i < segs.length; i++) {
      const [ax, az, bx, bz] = segs[i];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-4 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const px = x - (ax + dx * t);
      const pz = z - (az + dz * t);
      if (px * px + pz * pz < minDistSq) return false;
    }
    return true;
  }

  public clearOfBuildings(x: number, z: number, margin = 3.0): boolean {
    const boxes = this.bldgGrid.get(`${Math.floor(x / this.bldgCell)}_${Math.floor(z / this.bldgCell)}`);
    if (!boxes) return true;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const dx = x - b.x;
      const dz = z - b.z;
      const lx = dx * b.cosR - dz * b.sinR;
      const lz = dx * b.sinR + dz * b.cosR;
      if (Math.abs(lx) < b.hw + margin && Math.abs(lz) < b.hd + margin) return false;
    }
    return true;
  }

  public isValidLandSpot(x: number, z: number, roadDist = 6.5, bldgMargin = 3.0): boolean {
    if (!this.clearOfRoads(x, z, roadDist)) return false;
    if (!this.clearOfBuildings(x, z, bldgMargin)) return false;
    if (x < getShorelineX(z) + 12) return false;
    return getTerrainHeight(x, z) > WATER_LEVEL + 0.9;
  }
}

/* -------------------------------------------------------------------------- */
/*  Stylized Animal Geometry Builders (all oriented facing +Z)                */
/* -------------------------------------------------------------------------- */

function buildSheepBodyGeo(): THREE.BufferGeometry {
  const woolCream: [number, number, number] = [0.97, 0.95, 0.89];
  const woolWarm: [number, number, number] = [0.92, 0.89, 0.82];
  const hoofBrown: [number, number, number] = [0.23, 0.19, 0.16];

  const core = new THREE.SphereGeometry(0.42, 10, 8);
  core.scale(0.95, 0.88, 1.24);
  core.translate(0, 0.56, 0);

  const backPuff = new THREE.IcosahedronGeometry(0.32, 1);
  backPuff.scale(1.05, 0.85, 1.05);
  backPuff.translate(0, 0.67, -0.05);

  const shoulderPuff = new THREE.IcosahedronGeometry(0.28, 1);
  shoulderPuff.translate(0, 0.62, 0.28);

  const leftFluff = new THREE.IcosahedronGeometry(0.25, 1);
  leftFluff.translate(0.22, 0.54, 0.02);

  const rightFluff = new THREE.IcosahedronGeometry(0.25, 1);
  rightFluff.translate(-0.22, 0.54, 0.02);

  const rumpFluff = new THREE.IcosahedronGeometry(0.26, 1);
  rumpFluff.translate(0, 0.56, -0.34);

  const tail = new THREE.SphereGeometry(0.11, 6, 5);
  tail.scale(0.85, 0.9, 1.2);
  tail.translate(0, 0.54, -0.54);

  const parts: ColoredPart[] = [
    { geo: core, rgb: woolCream },
    { geo: backPuff, rgb: woolCream },
    { geo: shoulderPuff, rgb: woolCream },
    { geo: leftFluff, rgb: woolWarm },
    { geo: rightFluff, rgb: woolWarm },
    { geo: rumpFluff, rgb: woolWarm },
    { geo: tail, rgb: woolCream }
  ];

  const legOffsets: [number, number][] = [
    [0.18, 0.25],
    [-0.18, 0.25],
    [0.18, -0.25],
    [-0.18, -0.25]
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.CylinderGeometry(0.06, 0.048, 0.36, 6);
    leg.translate(lx, 0.18, lz);
    parts.push({ geo: leg, rgb: hoofBrown });
  }

  return mergeColoredGeos(parts);
}

function buildSheepHeadGeo(): THREE.BufferGeometry {
  const faceDark: [number, number, number] = [0.22, 0.18, 0.16];
  const earDark: [number, number, number] = [0.25, 0.20, 0.18];
  const woolTuft: [number, number, number] = [0.97, 0.95, 0.89];
  const eyeDark: [number, number, number] = [0.05, 0.05, 0.06];

  const head = new THREE.SphereGeometry(0.17, 8, 7);
  head.scale(0.88, 0.84, 1.22);
  head.translate(0, -0.02, 0.16);

  const crown = new THREE.IcosahedronGeometry(0.13, 1);
  crown.scale(1.0, 0.75, 0.95);
  crown.translate(0, 0.10, 0.08);

  const earL = new THREE.SphereGeometry(0.085, 6, 5);
  earL.scale(1.45, 0.42, 0.65);
  earL.rotateZ(-0.42);
  earL.translate(0.17, 0.01, 0.09);

  const earR = new THREE.SphereGeometry(0.085, 6, 5);
  earR.scale(1.45, 0.42, 0.65);
  earR.rotateZ(0.42);
  earR.translate(-0.17, 0.01, 0.09);

  const eyeL = new THREE.SphereGeometry(0.028, 5, 4);
  eyeL.translate(0.10, 0.03, 0.24);
  const eyeR = new THREE.SphereGeometry(0.028, 5, 4);
  eyeR.translate(-0.10, 0.03, 0.24);

  return mergeColoredGeos([
    { geo: head, rgb: faceDark },
    { geo: crown, rgb: woolTuft },
    { geo: earL, rgb: earDark },
    { geo: earR, rgb: earDark },
    { geo: eyeL, rgb: eyeDark },
    { geo: eyeR, rgb: eyeDark }
  ]);
}

function buildChickenBodyGeo(): THREE.BufferGeometry {
  // Neutral white/light-cream vertex colors so per-bird instanceColor tints cleanly
  const whiteTint: [number, number, number] = [1.0, 1.0, 1.0];
  const shadeTint: [number, number, number] = [0.91, 0.89, 0.86];

  const body = new THREE.SphereGeometry(0.17, 8, 7);
  body.scale(0.9, 0.95, 1.24);
  body.translate(0, 0.25, 0);

  const wingL = new THREE.SphereGeometry(0.10, 6, 5);
  wingL.scale(0.45, 0.72, 1.12);
  wingL.translate(0.14, 0.26, -0.02);

  const wingR = new THREE.SphereGeometry(0.10, 6, 5);
  wingR.scale(0.45, 0.72, 1.12);
  wingR.translate(-0.14, 0.26, -0.02);

  const tail = new THREE.ConeGeometry(0.085, 0.22, 5);
  tail.rotateX(-0.65);
  tail.translate(0, 0.35, -0.21);

  const head = new THREE.SphereGeometry(0.105, 7, 6);
  head.translate(0, 0.42, 0.14);

  return mergeColoredGeos([
    { geo: body, rgb: whiteTint },
    { geo: wingL, rgb: shadeTint },
    { geo: wingR, rgb: shadeTint },
    { geo: tail, rgb: shadeTint },
    { geo: head, rgb: whiteTint }
  ]);
}

function buildChickenAccentGeo(): THREE.BufferGeometry {
  const combRed: [number, number, number] = [0.85, 0.15, 0.14];
  const beakOrange: [number, number, number] = [0.94, 0.62, 0.14];
  const eyeBlack: [number, number, number] = [0.06, 0.06, 0.07];

  const comb1 = new THREE.SphereGeometry(0.036, 5, 4);
  comb1.scale(0.5, 1.25, 1.0);
  comb1.translate(0, 0.52, 0.16);
  const comb2 = new THREE.SphereGeometry(0.03, 5, 4);
  comb2.scale(0.5, 1.15, 1.0);
  comb2.translate(0, 0.51, 0.11);

  const wattle = new THREE.SphereGeometry(0.024, 5, 4);
  wattle.scale(0.7, 1.2, 0.8);
  wattle.translate(0, 0.36, 0.23);

  const beak = new THREE.ConeGeometry(0.032, 0.09, 4);
  beak.rotateX(Math.PI * 0.5);
  beak.translate(0, 0.41, 0.27);

  const eyeL = new THREE.SphereGeometry(0.017, 4, 4);
  eyeL.translate(0.075, 0.44, 0.19);
  const eyeR = new THREE.SphereGeometry(0.017, 4, 4);
  eyeR.translate(-0.075, 0.44, 0.19);

  const legL = new THREE.CylinderGeometry(0.014, 0.014, 0.13, 4);
  legL.translate(0.055, 0.065, 0.01);
  const legR = new THREE.CylinderGeometry(0.014, 0.014, 0.13, 4);
  legR.translate(-0.055, 0.065, 0.01);

  return mergeColoredGeos([
    { geo: comb1, rgb: combRed },
    { geo: comb2, rgb: combRed },
    { geo: wattle, rgb: combRed },
    { geo: beak, rgb: beakOrange },
    { geo: eyeL, rgb: eyeBlack },
    { geo: eyeR, rgb: eyeBlack },
    { geo: legL, rgb: beakOrange },
    { geo: legR, rgb: beakOrange }
  ]);
}

function buildSwanGeo(): THREE.BufferGeometry {
  const white: [number, number, number] = [0.98, 0.98, 0.99];
  const softWhite: [number, number, number] = [0.92, 0.93, 0.95];
  const beakOrange: [number, number, number] = [0.95, 0.48, 0.10];
  const dark: [number, number, number] = [0.08, 0.08, 0.09];

  const body = new THREE.SphereGeometry(0.36, 9, 8);
  body.scale(0.84, 0.62, 1.45);
  body.translate(0, 0.16, 0);

  const wingL = new THREE.SphereGeometry(0.24, 7, 6);
  wingL.scale(0.52, 0.72, 1.25);
  wingL.rotateZ(-0.14);
  wingL.translate(0.16, 0.27, -0.06);

  const wingR = new THREE.SphereGeometry(0.24, 7, 6);
  wingR.scale(0.52, 0.72, 1.25);
  wingR.rotateZ(0.14);
  wingR.translate(-0.16, 0.27, -0.06);

  const tail = new THREE.ConeGeometry(0.12, 0.30, 5);
  tail.rotateX(-1.1);
  tail.translate(0, 0.25, -0.54);

  // Graceful S-curved neck
  const neck1 = new THREE.CylinderGeometry(0.065, 0.09, 0.30, 6);
  neck1.rotateX(0.25);
  neck1.translate(0, 0.38, 0.38);

  const neck2 = new THREE.CylinderGeometry(0.055, 0.065, 0.30, 6);
  neck2.rotateX(-0.22);
  neck2.translate(0, 0.63, 0.40);

  const neck3 = new THREE.CylinderGeometry(0.048, 0.055, 0.18, 6);
  neck3.rotateX(0.32);
  neck3.translate(0, 0.80, 0.40);

  const head = new THREE.SphereGeometry(0.082, 7, 6);
  head.scale(0.88, 0.86, 1.22);
  head.translate(0, 0.86, 0.46);

  const beak = new THREE.ConeGeometry(0.042, 0.14, 5);
  beak.rotateX(Math.PI * 0.52);
  beak.translate(0, 0.84, 0.59);

  const knob = new THREE.SphereGeometry(0.025, 5, 4);
  knob.translate(0, 0.88, 0.54);

  return mergeColoredGeos([
    { geo: body, rgb: white },
    { geo: wingL, rgb: softWhite },
    { geo: wingR, rgb: softWhite },
    { geo: tail, rgb: white },
    { geo: neck1, rgb: white },
    { geo: neck2, rgb: white },
    { geo: neck3, rgb: white },
    { geo: head, rgb: white },
    { geo: beak, rgb: beakOrange },
    { geo: knob, rgb: dark }
  ]);
}

function buildDuckGeo(): THREE.BufferGeometry {
  const mallardGreen: [number, number, number] = [0.09, 0.44, 0.24];
  const breastBrown: [number, number, number] = [0.46, 0.23, 0.15];
  const bodyGrey: [number, number, number] = [0.64, 0.62, 0.58];
  const backDark: [number, number, number] = [0.36, 0.31, 0.26];
  const collarWhite: [number, number, number] = [0.96, 0.96, 0.97];
  const billYellow: [number, number, number] = [0.92, 0.74, 0.18];

  const body = new THREE.SphereGeometry(0.20, 8, 7);
  body.scale(0.88, 0.68, 1.38);
  body.translate(0, 0.10, -0.02);

  const back = new THREE.SphereGeometry(0.16, 7, 6);
  back.scale(0.85, 0.55, 1.25);
  back.translate(0, 0.17, -0.04);

  const breast = new THREE.SphereGeometry(0.15, 7, 6);
  breast.scale(0.85, 0.8, 0.85);
  breast.translate(0, 0.14, 0.14);

  const collar = new THREE.CylinderGeometry(0.072, 0.082, 0.04, 7);
  collar.translate(0, 0.24, 0.18);

  const head = new THREE.SphereGeometry(0.095, 7, 6);
  head.scale(0.92, 0.95, 1.12);
  head.translate(0, 0.33, 0.20);

  const bill = new THREE.BoxGeometry(0.072, 0.028, 0.11);
  bill.translate(0, 0.31, 0.32);

  const tail = new THREE.ConeGeometry(0.06, 0.14, 4);
  tail.rotateX(-0.95);
  tail.translate(0, 0.17, -0.30);

  return mergeColoredGeos([
    { geo: body, rgb: bodyGrey },
    { geo: back, rgb: backDark },
    { geo: breast, rgb: breastBrown },
    { geo: collar, rgb: collarWhite },
    { geo: head, rgb: mallardGreen },
    { geo: bill, rgb: billYellow },
    { geo: tail, rgb: backDark }
  ]);
}

function buildRippleGeo(): THREE.BufferGeometry {
  const inner = new THREE.RingGeometry(0.42, 0.49, 20);
  inner.rotateX(-Math.PI / 2);
  const outer = new THREE.RingGeometry(0.66, 0.72, 20);
  outer.rotateX(-Math.PI / 2);
  return mergeColoredGeos([
    { geo: inner, rgb: [0.95, 0.98, 1.0] },
    { geo: outer, rgb: [0.92, 0.97, 1.0] }
  ]);
}

function buildDeerBodyGeo(): THREE.BufferGeometry {
  const coatWarm: [number, number, number] = [0.72, 0.40, 0.22];
  const coatLeg: [number, number, number] = [0.64, 0.35, 0.19];
  const bellyCream: [number, number, number] = [0.91, 0.84, 0.72];
  const rumpWhite: [number, number, number] = [0.98, 0.97, 0.94];
  const hoofDark: [number, number, number] = [0.16, 0.14, 0.13];

  const torso = new THREE.CylinderGeometry(0.22, 0.24, 0.82, 8);
  torso.rotateX(Math.PI / 2);
  torso.scale(0.88, 1.04, 1.0);
  torso.translate(0, 0.80, 0);

  const chest = new THREE.SphereGeometry(0.23, 8, 7);
  chest.scale(0.88, 1.02, 0.95);
  chest.translate(0, 0.80, 0.34);

  const haunch = new THREE.SphereGeometry(0.24, 8, 7);
  haunch.scale(0.88, 1.02, 0.95);
  haunch.translate(0, 0.81, -0.34);

  const belly = new THREE.SphereGeometry(0.20, 7, 6);
  belly.scale(0.78, 0.55, 1.65);
  belly.translate(0, 0.66, 0.0);

  const rump = new THREE.SphereGeometry(0.16, 7, 6);
  rump.scale(0.92, 1.05, 0.55);
  rump.translate(0, 0.81, -0.52);

  const tail = new THREE.SphereGeometry(0.055, 5, 4);
  tail.scale(0.8, 1.1, 1.2);
  tail.translate(0, 0.90, -0.56);

  const parts: ColoredPart[] = [
    { geo: torso, rgb: coatWarm },
    { geo: chest, rgb: coatWarm },
    { geo: haunch, rgb: coatWarm },
    { geo: belly, rgb: bellyCream },
    { geo: rump, rgb: rumpWhite },
    { geo: tail, rgb: rumpWhite }
  ];

  const legOffsets: [number, number][] = [
    [0.13, 0.34],
    [-0.13, 0.34],
    [0.13, -0.34],
    [-0.13, -0.34]
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.CylinderGeometry(0.048, 0.034, 0.64, 6);
    leg.translate(lx, 0.36, lz);
    const hoof = new THREE.CylinderGeometry(0.036, 0.04, 0.07, 6);
    hoof.translate(lx, 0.035, lz);
    parts.push({ geo: leg, rgb: coatLeg }, { geo: hoof, rgb: hoofDark });
  }

  return mergeColoredGeos(parts);
}

function buildDeerHeadGeo(withAntlers: boolean): THREE.BufferGeometry {
  const coatWarm: [number, number, number] = [0.72, 0.40, 0.22];
  const earInner: [number, number, number] = [0.92, 0.82, 0.72];
  const muzzlePale: [number, number, number] = [0.85, 0.76, 0.65];
  const dark: [number, number, number] = [0.09, 0.08, 0.08];
  const antlerBone: [number, number, number] = [0.88, 0.82, 0.68];

  // Neck base at (0, 0, 0) so pitching X dips the head smoothly to graze
  const neck = new THREE.CylinderGeometry(0.095, 0.135, 0.44, 7);
  neck.rotateX(0.32);
  neck.translate(0, 0.18, 0.08);

  const head = new THREE.SphereGeometry(0.135, 8, 7);
  head.scale(0.84, 0.88, 1.32);
  head.translate(0, 0.40, 0.22);

  const snout = new THREE.CylinderGeometry(0.048, 0.078, 0.18, 6);
  snout.rotateX(Math.PI * 0.53);
  snout.translate(0, 0.36, 0.38);

  const nose = new THREE.SphereGeometry(0.032, 5, 4);
  nose.translate(0, 0.36, 0.47);

  const eyeL = new THREE.SphereGeometry(0.025, 5, 4);
  eyeL.translate(0.095, 0.43, 0.26);
  const eyeR = new THREE.SphereGeometry(0.025, 5, 4);
  eyeR.translate(-0.095, 0.43, 0.26);

  const earL = new THREE.ConeGeometry(0.06, 0.18, 5);
  earL.scale(0.65, 1.0, 0.45);
  earL.rotateZ(-0.52);
  earL.rotateX(-0.22);
  earL.translate(0.13, 0.54, 0.12);

  const earR = new THREE.ConeGeometry(0.06, 0.18, 5);
  earR.scale(0.65, 1.0, 0.45);
  earR.rotateZ(0.52);
  earR.rotateX(-0.22);
  earR.translate(-0.13, 0.54, 0.12);

  const earInL = new THREE.ConeGeometry(0.038, 0.12, 4);
  earInL.scale(0.65, 1.0, 0.35);
  earInL.rotateZ(-0.52);
  earInL.rotateX(-0.22);
  earInL.translate(0.13, 0.54, 0.13);

  const earInR = new THREE.ConeGeometry(0.038, 0.12, 4);
  earInR.scale(0.65, 1.0, 0.35);
  earInR.rotateZ(0.52);
  earInR.rotateX(-0.22);
  earInR.translate(-0.13, 0.54, 0.13);

  const parts: ColoredPart[] = [
    { geo: neck, rgb: coatWarm },
    { geo: head, rgb: coatWarm },
    { geo: snout, rgb: muzzlePale },
    { geo: nose, rgb: dark },
    { geo: eyeL, rgb: dark },
    { geo: eyeR, rgb: dark },
    { geo: earL, rgb: coatWarm },
    { geo: earR, rgb: coatWarm },
    { geo: earInL, rgb: earInner },
    { geo: earInR, rgb: earInner }
  ];

  if (withAntlers) {
    for (const side of [-1, 1]) {
      const mainBeam = new THREE.CylinderGeometry(0.015, 0.022, 0.28, 5);
      mainBeam.rotateZ(-side * 0.22);
      mainBeam.rotateX(-0.18);
      mainBeam.translate(side * 0.075, 0.62, 0.15);

      const frontTine = new THREE.CylinderGeometry(0.009, 0.014, 0.12, 4);
      frontTine.rotateX(0.62);
      frontTine.rotateZ(-side * 0.14);
      frontTine.translate(side * 0.085, 0.66, 0.20);

      const backTine = new THREE.CylinderGeometry(0.008, 0.013, 0.11, 4);
      backTine.rotateX(-0.55);
      backTine.rotateZ(-side * 0.18);
      backTine.translate(side * 0.095, 0.70, 0.11);

      parts.push(
        { geo: mainBeam, rgb: antlerBone },
        { geo: frontTine, rgb: antlerBone },
        { geo: backTine, rgb: antlerBone }
      );
    }
  }

  return mergeColoredGeos(parts);
}

function buildBuzzardGeo(): THREE.BufferGeometry {
  const bodyBrown: [number, number, number] = [0.42, 0.29, 0.19];
  const breastCream: [number, number, number] = [0.85, 0.78, 0.66];
  const wingBrown: [number, number, number] = [0.48, 0.34, 0.22];
  const wingTipDark: [number, number, number] = [0.22, 0.16, 0.12];
  const beakGold: [number, number, number] = [0.92, 0.72, 0.16];

  const body = new THREE.SphereGeometry(0.16, 7, 6);
  body.scale(0.85, 0.78, 2.2);

  const breast = new THREE.SphereGeometry(0.14, 6, 5);
  breast.scale(0.82, 0.65, 1.5);
  breast.translate(0, -0.04, 0.06);

  const head = new THREE.SphereGeometry(0.10, 6, 5);
  head.translate(0, 0.03, 0.36);

  const beak = new THREE.ConeGeometry(0.036, 0.10, 4);
  beak.rotateX(Math.PI * 0.5);
  beak.translate(0, 0.01, 0.48);

  // Broad fanned raptor tail
  const tail = new THREE.BoxGeometry(0.36, 0.025, 0.38);
  tail.translate(0, 0.0, -0.44);

  const parts: ColoredPart[] = [
    { geo: body, rgb: bodyBrown },
    { geo: breast, rgb: breastCream },
    { geo: head, rgb: bodyBrown },
    { geo: beak, rgb: beakGold },
    { geo: tail, rgb: wingBrown }
  ];

  // Segmented wings along +/-X so shader wing-flex bends smoothly from shoulder outward
  for (const side of [-1, 1]) {
    const innerWing = new THREE.BoxGeometry(0.46, 0.032, 0.36);
    innerWing.rotateY(side * 0.12);
    innerWing.translate(side * 0.30, 0.02, 0.04);

    const midWing = new THREE.BoxGeometry(0.42, 0.026, 0.30);
    midWing.rotateY(side * 0.20);
    midWing.translate(side * 0.69, 0.03, -0.04);

    const tipWing = new THREE.BoxGeometry(0.28, 0.020, 0.20);
    tipWing.rotateY(side * 0.30);
    tipWing.translate(side * 0.99, 0.04, -0.14);

    parts.push(
      { geo: innerWing, rgb: wingBrown },
      { geo: midWing, rgb: wingBrown },
      { geo: tipWing, rgb: wingTipDark }
    );
  }

  return mergeColoredGeos(parts);
}

function buildSwallowGeo(): THREE.BufferGeometry {
  const slateBlue: [number, number, number] = [0.16, 0.24, 0.38];
  const bellyCream: [number, number, number] = [0.95, 0.91, 0.84];
  const throatRust: [number, number, number] = [0.72, 0.30, 0.18];

  const body = new THREE.SphereGeometry(0.085, 6, 5);
  body.scale(0.85, 0.78, 2.1);

  const belly = new THREE.SphereGeometry(0.075, 6, 5);
  belly.scale(0.80, 0.65, 1.6);
  belly.translate(0, -0.025, 0.03);

  const throat = new THREE.SphereGeometry(0.055, 5, 4);
  throat.translate(0, 0.0, 0.18);

  // Classic forked swallow tail streamers
  const tailL = new THREE.BoxGeometry(0.04, 0.015, 0.26);
  tailL.rotateY(-0.24);
  tailL.translate(0.045, 0, -0.24);
  const tailR = new THREE.BoxGeometry(0.04, 0.015, 0.26);
  tailR.rotateY(0.24);
  tailR.translate(-0.045, 0, -0.24);

  const parts: ColoredPart[] = [
    { geo: body, rgb: slateBlue },
    { geo: belly, rgb: bellyCream },
    { geo: throat, rgb: throatRust },
    { geo: tailL, rgb: slateBlue },
    { geo: tailR, rgb: slateBlue }
  ];

  // Swept pointed swallow wings
  for (const side of [-1, 1]) {
    const innerWing = new THREE.BoxGeometry(0.26, 0.018, 0.16);
    innerWing.rotateY(side * 0.26);
    innerWing.translate(side * 0.19, 0.01, 0.02);

    const outerWing = new THREE.BoxGeometry(0.26, 0.014, 0.10);
    outerWing.rotateY(side * 0.42);
    outerWing.translate(side * 0.41, 0.02, -0.08);

    parts.push({ geo: innerWing, rgb: slateBlue }, { geo: outerWing, rgb: slateBlue });
  }

  return mergeColoredGeos(parts);
}

/**
 * Creates a MeshStandardMaterial with per-instance sinusoidal wing flex via `aFlapAngle`.
 */
function createFlappingBirdMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFlapAngle;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wingAbsX = abs(transformed.x);
        if (wingAbsX > 0.08) {
          float wingSide = sign(transformed.x);
          float flex = smoothstep(0.08, 0.24, wingAbsX);
          float wingAng = aFlapAngle * wingSide * flex;
          float cw = cos(wingAng);
          float sw = sin(wingAng);
          float rx = transformed.x - wingSide * 0.08;
          float ry = transformed.y;
          transformed.x = wingSide * 0.08 + rx * cw - ry * sw;
          transformed.y = rx * sw + ry * cw;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'bavarian_wildlife_bird_flap_v1';
  return mat;
}

/* -------------------------------------------------------------------------- */
/*  BavarianWildlife Main System                                              */
/* -------------------------------------------------------------------------- */

export class BavarianWildlife {
  private readonly root = new THREE.Group();
  private readonly guard = new SpatialGuard();

  // 12 InstancedMeshes total
  private sheepBodyMesh!: THREE.InstancedMesh;
  private sheepHeadMesh!: THREE.InstancedMesh;
  private chickenBodyMesh!: THREE.InstancedMesh;
  private chickenAccentMesh!: THREE.InstancedMesh;
  private swanMesh!: THREE.InstancedMesh;
  private duckMesh!: THREE.InstancedMesh;
  private rippleMesh!: THREE.InstancedMesh;
  private deerBodyMesh!: THREE.InstancedMesh;
  private deerBuckHeadMesh!: THREE.InstancedMesh;
  private deerDoeHeadMesh!: THREE.InstancedMesh;
  private buzzardMesh!: THREE.InstancedMesh;
  private swallowMesh!: THREE.InstancedMesh;

  private buzzardFlapAttr!: THREE.InstancedBufferAttribute;
  private swallowFlapAttr!: THREE.InstancedBufferAttribute;

  private sheep: SheepAgent[] = [];
  private chickens: ChickenAgent[] = [];
  private swans: LakeBirdAgent[] = [];
  private ducks: LakeBirdAgent[] = [];
  private deer: DeerAgent[] = [];
  private buzzards: SkyBirdAgent[] = [];
  private swallows: SkyBirdAgent[] = [];

  // Reusable scratch objects (zero per-frame allocations)
  private readonly dummy = new THREE.Object3D();
  private readonly headDummy = new THREE.Object3D();
  // Nature workstream: instanced Fleckvieh herd (built lazily once worldDetails has registered the pastures)
  private herd: FleckviehHerd | null = null;
  private readonly natureFx: NatureFx;

  constructor(scene: THREE.Scene) {
    this.root.name = 'BavarianWildlife';
    this.dummy.rotation.order = 'YXZ';
    this.headDummy.rotation.order = 'YXZ';

    this.initSheep();
    this.initChickens();
    this.initLakeBirds();
    this.initDeer();
    this.initSkyBirds();

    scene.add(this.root);
    this.natureFx = new NatureFx(scene);

    // Initial grounding pass
    this.update(0, 0, new THREE.Vector3(FARM_YARD_CENTER.x, 0, FARM_YARD_CENTER.z));
  }

  private pickValidAround(
    cx: number,
    cz: number,
    minR: number,
    maxR: number,
    rng: () => number,
    roadDist = 6.5,
    bldgMargin = 3.0
  ): [number, number] {
    for (let attempt = 0; attempt < 96; attempt++) {
      const a = rng() * Math.PI * 2;
      const expand = attempt > 64 ? 1.35 : 1.0;
      const r = minR + Math.sqrt(rng()) * (maxR * expand - minR);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (this.guard.isValidLandSpot(x, z, roadDist, bldgMargin)) {
        return [x, z];
      }
    }
    return [cx, cz];
  }

  private initSheep(): void {
    const rng = mulberry32(202611);
    const pastures: { x: number; z: number; count: number; radius: number }[] = [
      // (a) Rolling meadow between Wimpasing & Ried
      { x: -160, z: 620, count: 8, radius: 24 },
      // (b) Sunny east hillside near Münsing
      { x: 1080, z: 790, count: 8, radius: 24 },
      // (c) Scenic field near Weipertshausen
      { x: 410, z: -960, count: 8, radius: 24 }
    ];

    for (const p of pastures) {
      for (let i = 0; i < p.count; i++) {
        const [x, z] = this.pickValidAround(p.x, p.z, 3, p.radius, rng, 6.8, 4.0);
        const [tx, tz] = this.pickValidAround(p.x, p.z, 3, p.radius, rng, 6.8, 4.0);
        this.sheep.push({
          homeX: p.x,
          homeZ: p.z,
          x,
          z,
          tx,
          tz,
          heading: rng() * Math.PI * 2,
          scale: 0.92 + rng() * 0.22,
          speed: 0.65 + rng() * 0.30,
          state: rng() > 0.35 ? 'graze' : 'walk',
          timer: 1.5 + rng() * 5.0,
          phase: rng() * Math.PI * 2,
          headPitch: 0.4,
          headYaw: 0
        });
      }
    }

    const woolMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0
    });
    const faceMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.0
    });

    this.sheepBodyMesh = new THREE.InstancedMesh(buildSheepBodyGeo(), woolMat, this.sheep.length);
    this.sheepHeadMesh = new THREE.InstancedMesh(buildSheepHeadGeo(), faceMat, this.sheep.length);
    for (const m of [this.sheepBodyMesh, this.sheepHeadMesh]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }
  }

  private initChickens(): void {
    const rng = mulberry32(847291);
    const coops: { x: number; z: number; minR: number; maxR: number; count: number }[] = [
      // Home Farm yard fringes
      { x: FARM_YARD_CENTER.x, z: FARM_YARD_CENTER.z, minR: 13, maxR: 26, count: 6 },
      // Weipertshausen Dairy Barn courtyard outskirts
      { x: 606, z: -720, minR: 12, maxR: 34, count: 6 },
      // Ried Co-op yard fringes
      { x: -276, z: 422, minR: 10, maxR: 30, count: 6 }
    ];

    const henColors = [0xc95d38, 0xe6ab48, 0xf7f0e2, 0xa84d2f, 0xdfb87c];
    const roosterColors = [0xb84122, 0xd46a28, 0xf2e4cc];
    const tmpColor = new THREE.Color();

    const bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.0
    });
    const accentMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.65,
      metalness: 0.0
    });

    const totalChickens = coops.reduce((acc, c) => acc + c.count, 0);
    this.chickenBodyMesh = new THREE.InstancedMesh(buildChickenBodyGeo(), bodyMat, totalChickens);
    this.chickenAccentMesh = new THREE.InstancedMesh(buildChickenAccentGeo(), accentMat, totalChickens);
    for (const m of [this.chickenBodyMesh, this.chickenAccentMesh]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }

    let idx = 0;
    for (const coop of coops) {
      for (let i = 0; i < coop.count; i++) {
        const isRooster = i === 0 || (i === 3 && rng() > 0.45);
        const [x, z] = this.pickValidAround(coop.x, coop.z, coop.minR, coop.maxR, rng, 6.5, 2.8);
        const [tx, tz] = this.pickValidAround(coop.x, coop.z, coop.minR, coop.maxR, rng, 6.5, 2.8);
        this.chickens.push({
          homeX: coop.x,
          homeZ: coop.z,
          x,
          z,
          tx,
          tz,
          heading: rng() * Math.PI * 2,
          scale: isRooster ? 1.18 + rng() * 0.08 : 0.92 + rng() * 0.14,
          isRooster,
          state: rng() > 0.4 ? 'peck' : 'hop',
          timer: 0.8 + rng() * 3.0,
          phase: rng() * Math.PI * 2,
          peckPitch: 0
        });

        const hex = isRooster
          ? roosterColors[idx % roosterColors.length]
          : henColors[Math.floor(rng() * henColors.length)];
        tmpColor.setHex(hex, THREE.SRGBColorSpace);
        this.chickenBodyMesh.setColorAt(idx, tmpColor);
        idx++;
      }
    }
    if (this.chickenBodyMesh.instanceColor) {
      this.chickenBodyMesh.instanceColor.needsUpdate = true;
    }
  }

  private initLakeBirds(): void {
    const rng = mulberry32(492817);

    // Swans (8): 4 around Fischerei Sebald Pier coves (z ~ 640..760, clearing the pier), 4 off Schloss Ammerland (z ~ 800..940)
    const swanZones: { z: number; offX: number; rx: number; rz: number; fig8: boolean }[] = [
      { z: 658, offX: 46, rx: 14, rz: 16, fig8: false },
      { z: 672, offX: 62, rx: 16, rz: 14, fig8: true },
      { z: 736, offX: 48, rx: 15, rz: 16, fig8: false },
      { z: 752, offX: 68, rx: 18, rz: 15, fig8: true },
      { z: 822, offX: 44, rx: 16, rz: 18, fig8: true },
      { z: 856, offX: 64, rx: 18, rz: 16, fig8: false },
      { z: 892, offX: 48, rx: 15, rz: 18, fig8: true },
      { z: 924, offX: 66, rx: 17, rz: 15, fig8: false }
    ];
    for (const sz of swanZones) {
      this.swans.push({
        cx: getShorelineX(sz.z) - sz.offX,
        cz: sz.z,
        rx: sz.rx,
        rz: sz.rz,
        speed: 0.085 + rng() * 0.045,
        phase: rng() * Math.PI * 2,
        figureEight: sz.fig8,
        scale: 1.0 + rng() * 0.14,
        dir: rng() > 0.5 ? 1 : -1
      });
    }

    // Mallard Ducks (14): 7 around Sebald Pier coves (z ~ 640..760), 7 off Schloss Ammerland (z ~ 800..940)
    const duckCenterZs = [648, 662, 675, 728, 740, 750, 760, 808, 828, 848, 868, 888, 912, 932];
    for (let i = 0; i < duckCenterZs.length; i++) {
      const z = duckCenterZs[i];
      const offX = 32 + (i % 3) * 14 + rng() * 8;
      this.ducks.push({
        cx: getShorelineX(z) - offX,
        cz: z,
        rx: 8 + rng() * 7,
        rz: 9 + rng() * 7,
        speed: 0.14 + rng() * 0.09,
        phase: rng() * Math.PI * 2,
        figureEight: i % 2 === 0,
        scale: 0.92 + rng() * 0.16,
        dir: i % 2 === 0 ? 1 : -1
      });
    }

    const birdMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.65,
      metalness: 0.0
    });
    const rippleMat = new THREE.MeshBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    this.swanMesh = new THREE.InstancedMesh(buildSwanGeo(), birdMat, this.swans.length);
    this.duckMesh = new THREE.InstancedMesh(buildDuckGeo(), birdMat, this.ducks.length);
    this.rippleMesh = new THREE.InstancedMesh(
      buildRippleGeo(),
      rippleMat,
      this.swans.length + this.ducks.length
    );

    this.swanMesh.frustumCulled = false;
    this.swanMesh.castShadow = true;
    this.duckMesh.frustumCulled = false;
    this.duckMesh.castShadow = true;
    this.rippleMesh.frustumCulled = false;
    this.rippleMesh.castShadow = false;
    this.rippleMesh.receiveShadow = false;

    this.root.add(this.swanMesh, this.duckMesh, this.rippleMesh);
  }

  private initDeer(): void {
    const rng = mulberry32(615243);
    // Real woodland edge hubs across the valley
    const woodlandEdges: { x: number; z: number; count: number; rad: number }[] = [
      { x: 1245, z: 765, count: 2, rad: 22 },   // East of Münsing woods
      { x: 1480, z: 620, count: 2, rad: 24 },   // Southeast Münsing forest edge
      { x: -140, z: 710, count: 2, rad: 22 },   // North of Ried woodland edge
      { x: -495, z: 780, count: 2, rad: 22 },   // Wimpasing western forest edge
      { x: 140, z: -860, count: 2, rad: 24 },   // Weipertshausen west woods
      { x: 660, z: -1060, count: 2, rad: 24 },  // Weipertshausen northeast woods
      { x: -880, z: 725, count: 1, rad: 20 },   // West wooded hills above Ammerland
      { x: -960, z: 480, count: 1, rad: 20 }    // Ammerland lakeside wooded slope
    ];

    let buckIdx = 0;
    let doeIdx = 0;
    let totalIdx = 0;

    for (const edge of woodlandEdges) {
      for (let i = 0; i < edge.count; i++) {
        const isBuck = totalIdx % 3 === 0 && buckIdx < 5;
        const [x, z] = this.pickValidAround(edge.x, edge.z, 2, edge.rad, rng, 7.0, 4.5);
        const [tx, tz] = this.pickValidAround(edge.x, edge.z, 2, edge.rad, rng, 7.0, 4.5);
        this.deer.push({
          homeX: edge.x,
          homeZ: edge.z,
          x,
          z,
          tx,
          tz,
          heading: rng() * Math.PI * 2,
          scale: isBuck ? 1.06 + rng() * 0.08 : 0.94 + rng() * 0.08,
          isBuck,
          buckIdx: isBuck ? buckIdx++ : -1,
          doeIdx: isBuck ? -1 : doeIdx++,
          state: 'graze',
          timer: 2.0 + rng() * 5.0,
          phase: rng() * Math.PI * 2,
          boundPhase: 0,
          headPitch: 0.65,
          headYaw: 0
        });
        totalIdx++;
      }
    }

    const deerMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.0
    });

    this.deerBodyMesh = new THREE.InstancedMesh(buildDeerBodyGeo(), deerMat, this.deer.length);
    this.deerBuckHeadMesh = new THREE.InstancedMesh(buildDeerHeadGeo(true), deerMat, buckIdx);
    this.deerDoeHeadMesh = new THREE.InstancedMesh(buildDeerHeadGeo(false), deerMat, doeIdx);

    for (const m of [this.deerBodyMesh, this.deerBuckHeadMesh, this.deerDoeHeadMesh]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }
  }

  private initSkyBirds(): void {
    const rng = mulberry32(931755);

    // 6 Alpine Buzzards circling lazily on broad valley thermals
    const buzzardCenters: [number, number][] = [
      [REAL_SPOTS.muensingChurch.x - 40, REAL_SPOTS.muensingChurch.z - 60],
      [REAL_SPOTS.sebaldPier.x - 140, REAL_SPOTS.sebaldPier.z + 50],
      [REAL_SPOTS.wimpasing.x + 110, REAL_SPOTS.wimpasing.z - 160],
      [REAL_SPOTS.weipertshausen.x + 40, REAL_SPOTS.weipertshausen.z + 240],
      [REAL_SPOTS.ried.x + 90, REAL_SPOTS.ried.z + 110],
      [REAL_SPOTS.schlossAmmerland.x - 110, REAL_SPOTS.schlossAmmerland.z + 40]
    ];
    for (let i = 0; i < buzzardCenters.length; i++) {
      const [cx, cz] = buzzardCenters[i];
      this.buzzards.push({
        cx,
        cz,
        rx: 75 + rng() * 65,
        rz: 75 + rng() * 65,
        altOffset: 38 + rng() * 17,
        angularSpeed: 0.09 + rng() * 0.05,
        phase: rng() * Math.PI * 2,
        flapSpeed: 3.1 + rng() * 0.8,
        flapPhase: rng() * Math.PI * 2,
        glideBias: 0.45 + rng() * 0.25,
        scale: 1.35 + rng() * 0.30,
        figureEight: false,
        dir: i % 2 === 0 ? 1 : -1
      });
    }

    // 10 Swallows swooping across meadows, village roofs, and lake shore
    const swallowCenters: [number, number][] = [
      [FARM_YARD_CENTER.x + 15, FARM_YARD_CENTER.z - 10],
      [REAL_SPOTS.wimpasing.x - 30, REAL_SPOTS.wimpasing.z + 30],
      [REAL_SPOTS.ried.x + 10, REAL_SPOTS.ried.z - 20],
      [REAL_SPOTS.sebaldPier.x - 45, REAL_SPOTS.sebaldPier.z + 15],
      [REAL_SPOTS.schlossAmmerland.x - 35, REAL_SPOTS.schlossAmmerland.z - 10],
      [REAL_SPOTS.muensingAltwirt.x - 40, REAL_SPOTS.muensingAltwirt.z - 30],
      [REAL_SPOTS.muensingChurch.x + 25, REAL_SPOTS.muensingChurch.z + 45],
      [REAL_SPOTS.edeka.x - 60, REAL_SPOTS.edeka.z - 40],
      [DAIRY_BARN_CENTER.x + 10, DAIRY_BARN_CENTER.z + 20],
      [REAL_SPOTS.weipertshausen.x - 25, REAL_SPOTS.weipertshausen.z + 120]
    ];
    for (let i = 0; i < swallowCenters.length; i++) {
      const [cx, cz] = swallowCenters[i];
      this.swallows.push({
        cx,
        cz,
        rx: 38 + rng() * 38,
        rz: 34 + rng() * 36,
        altOffset: 28 + rng() * 16,
        angularSpeed: 0.22 + rng() * 0.14,
        phase: rng() * Math.PI * 2,
        flapSpeed: 6.4 + rng() * 1.8,
        flapPhase: rng() * Math.PI * 2,
        glideBias: 0.15,
        scale: 1.05 + rng() * 0.22,
        figureEight: i % 2 === 0,
        dir: i % 2 === 0 ? 1 : -1
      });
    }

    const skyMat = createFlappingBirdMaterial();

    const buzzardGeo = buildBuzzardGeo();
    const buzzardFlaps = new Float32Array(this.buzzards.length);
    this.buzzardFlapAttr = new THREE.InstancedBufferAttribute(buzzardFlaps, 1);
    buzzardGeo.setAttribute('aFlapAngle', this.buzzardFlapAttr);
    this.buzzardMesh = new THREE.InstancedMesh(buzzardGeo, skyMat, this.buzzards.length);
    this.buzzardMesh.frustumCulled = false;
    this.buzzardMesh.castShadow = false;

    const swallowGeo = buildSwallowGeo();
    const swallowFlaps = new Float32Array(this.swallows.length);
    this.swallowFlapAttr = new THREE.InstancedBufferAttribute(swallowFlaps, 1);
    swallowGeo.setAttribute('aFlapAngle', this.swallowFlapAttr);
    this.swallowMesh = new THREE.InstancedMesh(swallowGeo, skyMat, this.swallows.length);
    this.swallowMesh.frustumCulled = false;
    this.swallowMesh.castShadow = false;

    this.root.add(this.buzzardMesh, this.swallowMesh);
  }

  /* ------------------------------------------------------------------------ */
  /*  Per-Frame Update                                                        */
  /* ------------------------------------------------------------------------ */

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    const stepDt = Math.min(Math.max(dt, 0), 0.1);
    this.updateSheep(stepDt, elapsed, playerPos);
    this.updateChickens(stepDt, elapsed, playerPos);
    this.updateLakeBirds(elapsed);
    this.updateDeer(stepDt, elapsed, playerPos);
    this.updateSkyBirds(elapsed);
    if (!this.herd && PASTURE_COW_SPOTS.length > 0) {
      this.herd = new FleckviehHerd(this.root, PASTURE_COW_SPOTS, (x, z) => this.guard.isValidLandSpot(x, z, 7.5, 3.5));
    }
    this.herd?.update(stepDt, elapsed, playerPos);
    this.natureFx.update(stepDt, elapsed, playerPos);
  }

  private updateSheep(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    for (let i = 0; i < this.sheep.length; i++) {
      const s = this.sheep[i];
      s.timer -= dt;

      const pdx = s.x - playerPos.x;
      const pdz = s.z - playerPos.z;
      const pDistSq = pdx * pdx + pdz * pdz;

      if (pDistSq < 81 && pDistSq > 0.01) {
        // Gentle sidestep if tractor/scorpion approaches within 9m
        const pDist = Math.sqrt(pDistSq);
        const fleeX = s.x + (pdx / pDist) * 14;
        const fleeZ = s.z + (pdz / pDist) * 14;
        if (this.guard.isValidLandSpot(fleeX, fleeZ, 6.5, 3.5)) {
          s.tx = fleeX;
          s.tz = fleeZ;
          s.state = 'walk';
          s.timer = 2.2;
        }
      } else if (s.timer <= 0) {
        if (s.state === 'graze') {
          const ang = Math.sin(elapsed * 1.7 + s.phase * 7.3) * Math.PI + s.phase;
          const dist = 5 + ((i * 7 + Math.floor(elapsed)) % 14);
          const nx = s.homeX + Math.cos(ang) * Math.min(24, dist);
          const nz = s.homeZ + Math.sin(ang) * Math.min(24, dist);
          if (this.guard.isValidLandSpot(nx, nz, 6.8, 3.8)) {
            s.tx = nx;
            s.tz = nz;
            s.state = 'walk';
            s.timer = 4.0 + (i % 4);
          } else {
            s.timer = 2.5;
          }
        } else {
          s.state = 'graze';
          s.timer = 3.5 + (i % 5) * 0.9;
        }
      }

      let walkBob = 0;
      let walkRoll = 0;
      if (s.state === 'walk') {
        const dx = s.tx - s.x;
        const dz = s.tz - s.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.45) {
          s.state = 'graze';
          s.timer = 4.0 + (i % 4);
        } else {
          const targetH = Math.atan2(dx, dz);
          s.heading = lerpAngle(s.heading, targetH, Math.min(1, dt * 3.5));
          const move = Math.min(dist, s.speed * (pDistSq < 81 ? 2.1 : 1.0) * dt);
          const nx = s.x + Math.sin(s.heading) * move;
          const nz = s.z + Math.cos(s.heading) * move;
          if (this.guard.isValidLandSpot(nx, nz, 6.5, 3.5)) {
            s.x = nx;
            s.z = nz;
          } else {
            s.state = 'graze';
            s.timer = 2.5;
          }
          walkBob = Math.abs(Math.sin(elapsed * 7.0 + s.phase)) * 0.045;
          walkRoll = Math.sin(elapsed * 7.0 + s.phase) * 0.055;
        }
      }

      const groundY = getTerrainHeight(s.x, s.z);
      this.dummy.position.set(s.x, groundY + walkBob, s.z);
      this.dummy.rotation.set(0, s.heading, walkRoll);
      this.dummy.scale.setScalar(s.scale);
      this.dummy.updateMatrix();
      this.sheepBodyMesh.setMatrixAt(i, this.dummy.matrix);

      // Dip head to graze (+X pitches +Z nose downward in YXZ order)
      const targetPitch =
        s.state === 'graze' ? 0.68 + Math.sin(elapsed * 7.5 + s.phase) * 0.11 : Math.sin(elapsed * 1.8 + s.phase) * 0.05;
      const targetYaw = s.state === 'graze' ? Math.sin(elapsed * 1.4 + s.phase) * 0.18 : 0;
      s.headPitch += (targetPitch - s.headPitch) * Math.min(1, dt * 6.0);
      s.headYaw += (targetYaw - s.headYaw) * Math.min(1, dt * 4.0);

      const hx = s.x + Math.sin(s.heading) * 0.40 * s.scale;
      const hz = s.z + Math.cos(s.heading) * 0.40 * s.scale;
      this.headDummy.position.set(hx, groundY + walkBob + 0.58 * s.scale, hz);
      this.headDummy.rotation.set(s.headPitch, s.heading + s.headYaw, walkRoll * 0.4);
      this.headDummy.scale.setScalar(s.scale);
      this.headDummy.updateMatrix();
      this.sheepHeadMesh.setMatrixAt(i, this.headDummy.matrix);
    }

    this.sheepBodyMesh.instanceMatrix.needsUpdate = true;
    this.sheepHeadMesh.instanceMatrix.needsUpdate = true;
  }

  private updateChickens(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    for (let i = 0; i < this.chickens.length; i++) {
      const c = this.chickens[i];
      c.timer -= dt;

      const pdx = c.x - playerPos.x;
      const pdz = c.z - playerPos.z;
      const pDistSq = pdx * pdx + pdz * pdz;

      if (pDistSq < 49 && pDistSq > 0.01) {
        const pDist = Math.sqrt(pDistSq);
        const fx = c.x + (pdx / pDist) * 7.5;
        const fz = c.z + (pdz / pDist) * 7.5;
        if (this.guard.isValidLandSpot(fx, fz, 6.5, 2.8)) {
          c.tx = fx;
          c.tz = fz;
          c.state = 'hop';
          c.timer = 1.4;
        }
      } else if (c.timer <= 0) {
        if (c.state === 'peck') {
          const ang = Math.sin(elapsed * 2.3 + c.phase * 5.1) * Math.PI + c.phase;
          const dist = 3.0 + (i % 6) * 1.4;
          const nx = c.homeX + Math.cos(ang) * (13 + (dist % 12));
          const nz = c.homeZ + Math.sin(ang) * (13 + (dist % 12));
          if (this.guard.isValidLandSpot(nx, nz, 6.5, 2.8)) {
            c.tx = nx;
            c.tz = nz;
            c.state = 'hop';
            c.timer = 1.8 + (i % 3) * 0.7;
          } else {
            c.timer = 1.4;
          }
        } else {
          c.state = 'peck';
          c.timer = 1.6 + (i % 4) * 0.6;
        }
      }

      let hopY = 0;
      let targetPeck = 0;
      if (c.state === 'hop') {
        const dx = c.tx - c.x;
        const dz = c.tz - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.25) {
          c.state = 'peck';
          c.timer = 1.6 + (i % 3) * 0.6;
        } else {
          c.heading = lerpAngle(c.heading, Math.atan2(dx, dz), Math.min(1, dt * 6.5));
          const speed = pDistSq < 49 ? 2.4 : 1.05;
          const step = Math.min(dist, speed * dt);
          const nx = c.x + Math.sin(c.heading) * step;
          const nz = c.z + Math.cos(c.heading) * step;
          if (this.guard.isValidLandSpot(nx, nz, 6.5, 2.8)) {
            c.x = nx;
            c.z = nz;
          } else {
            c.state = 'peck';
            c.timer = 1.4;
          }
          hopY = Math.abs(Math.sin(elapsed * 12.0 + c.phase)) * 0.085;
        }
      } else {
        // Quick double/triple pecking bob
        const peckWave = Math.max(0, Math.sin(elapsed * 10.5 + c.phase));
        targetPeck = peckWave * 0.56;
      }

      c.peckPitch += (targetPeck - c.peckPitch) * Math.min(1, dt * 14.0);
      const groundY = getTerrainHeight(c.x, c.z);

      this.dummy.position.set(c.x, groundY + hopY, c.z);
      this.dummy.rotation.set(c.peckPitch, c.heading, 0);
      this.dummy.scale.setScalar(c.scale);
      this.dummy.updateMatrix();

      this.chickenBodyMesh.setMatrixAt(i, this.dummy.matrix);
      this.chickenAccentMesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.chickenBodyMesh.instanceMatrix.needsUpdate = true;
    this.chickenAccentMesh.instanceMatrix.needsUpdate = true;
  }

  private updateLakeBirds(elapsed: number): void {
    const updatePath = (
      b: LakeBirdAgent,
      mesh: THREE.InstancedMesh,
      idx: number,
      rippleIdx: number,
      rippleBaseScale: number
    ) => {
      const t = elapsed * b.speed * b.dir + b.phase;
      let px: number;
      let pz: number;
      let vx: number;
      let vz: number;

      if (b.figureEight) {
        px = b.cx + Math.sin(t) * b.rx;
        pz = b.cz + Math.sin(t * 2) * b.rz * 0.55;
        vx = Math.cos(t) * b.rx * b.speed * b.dir;
        vz = Math.cos(t * 2) * b.rz * 1.1 * b.speed * b.dir;
      } else {
        px = b.cx + Math.cos(t) * b.rx;
        pz = b.cz + Math.sin(t) * b.rz;
        vx = -Math.sin(t) * b.rx * b.speed * b.dir;
        vz = Math.cos(t) * b.rz * b.speed * b.dir;
      }

      // Strictly keep offshore west of shoreline - 18m
      const maxLakeX = getShorelineX(pz) - 18.5;
      if (px > maxLakeX) px = maxLakeX;

      const heading = Math.atan2(vx, vz);
      const bobY = Math.sin(elapsed * 2.1 + b.phase) * 0.022;
      const roll = Math.sin(elapsed * 1.6 + b.phase) * 0.04;

      this.dummy.position.set(px, WATER_LEVEL + 0.05 + bobY, pz);
      this.dummy.rotation.set(0, heading, roll);
      this.dummy.scale.setScalar(b.scale);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(idx, this.dummy.matrix);

      // Gentle expanding circular water ripple ring beneath each bird
      const pulse = (elapsed * 0.55 + b.phase * 0.37) % 1;
      const rScale = rippleBaseScale * b.scale * (0.78 + pulse * 0.72);
      this.dummy.position.set(px, WATER_LEVEL + 0.025, pz);
      this.dummy.rotation.set(0, elapsed * 0.15 + b.phase, 0);
      this.dummy.scale.set(rScale, 1, rScale);
      this.dummy.updateMatrix();
      this.rippleMesh.setMatrixAt(rippleIdx, this.dummy.matrix);
    };

    for (let i = 0; i < this.swans.length; i++) {
      updatePath(this.swans[i], this.swanMesh, i, i, 1.18);
    }
    for (let i = 0; i < this.ducks.length; i++) {
      updatePath(this.ducks[i], this.duckMesh, i, this.swans.length + i, 0.72);
    }

    this.swanMesh.instanceMatrix.needsUpdate = true;
    this.duckMesh.instanceMatrix.needsUpdate = true;
    this.rippleMesh.instanceMatrix.needsUpdate = true;
  }

  private updateDeer(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    for (let i = 0; i < this.deer.length; i++) {
      const d = this.deer[i];
      d.timer -= dt;

      const pdx = d.x - playerPos.x;
      const pdz = d.z - playerPos.z;
      const pDistSq = pdx * pdx + pdz * pdz;

      // Shy woodland roe deer perk up and bound gracefully away when player enters 26 m
      if (pDistSq < 26 * 26 && pDistSq > 0.01) {
        if (d.state !== 'flee') {
          d.state = 'flee';
          d.timer = 3.8 + (i % 3) * 0.7;
          d.boundPhase = 0;
        }
        const pDist = Math.sqrt(pDistSq);
        const awayX = pdx / pDist;
        const awayZ = pdz / pDist;
        // Blend away direction with slight drift toward woodland home so they don't flee into the lake
        const hx = d.homeX - d.x;
        const hz = d.homeZ - d.z;
        const hLen = Math.hypot(hx, hz) || 1;
        const homeWeight = hLen > 55 ? 0.45 : 0.12;
        const dirX = awayX + (hx / hLen) * homeWeight;
        const dirZ = awayZ + (hz / hLen) * homeWeight;
        const dLen = Math.hypot(dirX, dirZ) || 1;
        d.tx = d.x + (dirX / dLen) * 24;
        d.tz = d.z + (dirZ / dLen) * 24;
      } else if (d.timer <= 0) {
        if (d.state === 'flee') {
          d.state = 'alert';
          d.timer = 2.4 + (i % 3) * 0.5;
        } else if (d.state === 'alert') {
          d.state = 'graze';
          d.timer = 4.5 + (i % 4) * 1.1;
        } else {
          // Occasionally step slowly to a nearby forest-edge patch
          const ang = Math.sin(elapsed * 0.9 + d.phase * 4.2) * Math.PI + d.phase;
          const nx = d.homeX + Math.cos(ang) * 18;
          const nz = d.homeZ + Math.sin(ang) * 18;
          if (this.guard.isValidLandSpot(nx, nz, 6.8, 4.0)) {
            d.tx = nx;
            d.tz = nz;
          }
          d.state = 'alert';
          d.timer = 2.8 + (i % 3);
        }
      }

      let boundY = 0;
      let bodyPitch = 0;
      if (d.state === 'flee') {
        const dx = d.tx - d.x;
        const dz = d.tz - d.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.5) {
          d.heading = lerpAngle(d.heading, Math.atan2(dx, dz), Math.min(1, dt * 6.5));
          const speed = 7.4;
          const step = Math.min(dist, speed * dt);
          const nx = d.x + Math.sin(d.heading) * step;
          const nz = d.z + Math.cos(d.heading) * step;
          if (this.guard.isValidLandSpot(nx, nz, 6.5, 3.5)) {
            d.x = nx;
            d.z = nz;
          } else {
            // Try gentle turn away from obstacle/road
            const altH = d.heading + (i % 2 === 0 ? 0.8 : -0.8);
            const ax = d.x + Math.sin(altH) * step;
            const az = d.z + Math.cos(altH) * step;
            if (this.guard.isValidLandSpot(ax, az, 6.5, 3.5)) {
              d.heading = altH;
              d.x = ax;
              d.z = az;
            }
          }
        }
        d.boundPhase += dt * 10.5;
        boundY = Math.abs(Math.sin(d.boundPhase)) * 0.44;
        bodyPitch = Math.cos(d.boundPhase) * 0.20;
      } else if (d.state === 'alert') {
        const dx = d.tx - d.x;
        const dz = d.tz - d.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.0) {
          d.heading = lerpAngle(d.heading, Math.atan2(dx, dz), Math.min(1, dt * 2.5));
          const step = Math.min(dist, 1.15 * dt);
          const nx = d.x + Math.sin(d.heading) * step;
          const nz = d.z + Math.cos(d.heading) * step;
          if (this.guard.isValidLandSpot(nx, nz, 6.8, 3.8)) {
            d.x = nx;
            d.z = nz;
            boundY = Math.abs(Math.sin(elapsed * 6.0 + d.phase)) * 0.04;
          }
        }
      }

      const groundY = getTerrainHeight(d.x, d.z);
      this.dummy.position.set(d.x, groundY + boundY, d.z);
      this.dummy.rotation.set(bodyPitch, d.heading, 0);
      this.dummy.scale.setScalar(d.scale);
      this.dummy.updateMatrix();
      this.deerBodyMesh.setMatrixAt(i, this.dummy.matrix);

      // Head posture: grazing dips down, alert perks up looking around, flee holds steady forward
      const targetPitch =
        d.state === 'graze'
          ? 0.92 + Math.sin(elapsed * 5.2 + d.phase) * 0.09
          : d.state === 'alert'
            ? -0.06
            : 0.06 + bodyPitch * 0.4;
      const targetYaw =
        d.state === 'alert' ? Math.sin(elapsed * 1.7 + d.phase) * 0.42 : d.state === 'graze' ? Math.sin(elapsed * 1.1 + d.phase) * 0.16 : 0;

      d.headPitch += (targetPitch - d.headPitch) * Math.min(1, dt * 7.0);
      d.headYaw += (targetYaw - d.headYaw) * Math.min(1, dt * 5.0);

      // Neck base pivot at local (0, 0.88, 0.36) pitched with body (+X rotation)
      const neckZ = 0.36 * Math.cos(bodyPitch) + 0.88 * Math.sin(bodyPitch);
      const neckY = 0.88 * Math.cos(bodyPitch) - 0.36 * Math.sin(bodyPitch);
      const hx = d.x + Math.sin(d.heading) * neckZ * d.scale;
      const hz = d.z + Math.cos(d.heading) * neckZ * d.scale;

      this.headDummy.position.set(hx, groundY + boundY + neckY * d.scale, hz);
      this.headDummy.rotation.set(d.headPitch, d.heading + d.headYaw, 0);
      this.headDummy.scale.setScalar(d.scale);
      this.headDummy.updateMatrix();

      if (d.isBuck) {
        this.deerBuckHeadMesh.setMatrixAt(d.buckIdx, this.headDummy.matrix);
      } else {
        this.deerDoeHeadMesh.setMatrixAt(d.doeIdx, this.headDummy.matrix);
      }
    }

    this.deerBodyMesh.instanceMatrix.needsUpdate = true;
    this.deerBuckHeadMesh.instanceMatrix.needsUpdate = true;
    this.deerDoeHeadMesh.instanceMatrix.needsUpdate = true;
  }

  private updateSkyBirds(elapsed: number): void {
    const updateFlock = (
      birds: SkyBirdAgent[],
      mesh: THREE.InstancedMesh,
      flapAttr: THREE.InstancedBufferAttribute
    ) => {
      const flapArr = flapAttr.array as Float32Array;

      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const t = elapsed * b.angularSpeed * b.dir + b.phase;

        let x: number;
        let z: number;
        let vx: number;
        let vz: number;
        let ax: number;
        let az: number;

        if (b.figureEight) {
          x = b.cx + Math.sin(t) * b.rx;
          z = b.cz + Math.sin(t * 2) * b.rz * 0.55;
          const w = b.angularSpeed * b.dir;
          vx = Math.cos(t) * b.rx * w;
          vz = Math.cos(t * 2) * b.rz * 1.1 * w;
          ax = -Math.sin(t) * b.rx * w * w;
          az = -Math.sin(t * 2) * b.rz * 2.2 * w * w;
        } else {
          x = b.cx + Math.cos(t) * b.rx;
          z = b.cz + Math.sin(t) * b.rz;
          const w = b.angularSpeed * b.dir;
          vx = -Math.sin(t) * b.rx * w;
          vz = Math.cos(t) * b.rz * w;
          ax = -Math.cos(t) * b.rx * w * w;
          az = -Math.sin(t) * b.rz * w * w;
        }

        const groundY = Math.max(WATER_LEVEL, getTerrainHeight(x, z));
        const y = groundY + b.altOffset + Math.sin(elapsed * 0.45 + b.phase) * 2.6;
        const vy = Math.cos(elapsed * 0.45 + b.phase) * 1.17;

        const heading = Math.atan2(vx, vz);
        const hSpeed = Math.hypot(vx, vz) || 1;
        const pitch = -Math.atan2(vy, hSpeed) * 0.65;

        // Lateral acceleration determines inward bank angle (signed for left/right turn)
        const crossTurn = (vx * az - vz * ax) / (hSpeed * hSpeed);
        const bank = Math.max(-0.48, Math.min(0.48, crossTurn * 6.5));

        this.dummy.position.set(x, y, z);
        this.dummy.rotation.set(pitch, heading, bank);
        this.dummy.scale.setScalar(b.scale);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);

        // Smooth sinusoidal wing-flapping with periodic soaring glides
        const glideEnvelope = Math.max(0, Math.sin(elapsed * 0.35 + b.flapPhase) - (b.glideBias - 0.35)) / (1.35 - b.glideBias);
        const flapAmp = 0.06 + Math.min(1, glideEnvelope) * 0.48;
        flapArr[i] = Math.sin(elapsed * b.flapSpeed + b.flapPhase) * flapAmp + 0.07;
      }

      mesh.instanceMatrix.needsUpdate = true;
      flapAttr.needsUpdate = true;
    };

    updateFlock(this.buzzards, this.buzzardMesh, this.buzzardFlapAttr);
    updateFlock(this.swallows, this.swallowMesh, this.swallowFlapAttr);
  }
}
