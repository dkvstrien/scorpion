import * as THREE from 'three';
import { applyFoliageSeason } from './treeKit'; // Nature workstream
import {
  getTerrainHeight,
  getShorelineX,
  WATER_LEVEL,
  FARM_YARD_CENTER,
  DAIRY_BARN_CENTER,
  REAL_SPOTS,
  OSM_DATA,
} from './terrain';

/**
 * Cozy Bavarian Micro-Landmarks, Village Plazas, Farm Stands, Orchards &
 * Chunked Near-Player Wildflower Meadows for OpenWorld Scorpion Simulator.
 *
 * Batched into 14 total draw calls via InstancedMesh & merged vertex-colored
 * BufferGeometries for locked 60 fps performance.
 */

interface RoadSeg {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

interface BuildingOBB {
  x: number;
  z: number;
  hw: number;
  hd: number;
  cos: number;
  sin: number;
}

interface MeadowTuft {
  x: number;
  z: number;
  rot: number;
  scale: number;
  isFlower: boolean;
  colorHex: number;
}

interface BobbingInstance {
  x: number;
  baseY: number;
  z: number;
  rotY: number;
  scale: number;
  phase: number;
  ampY: number;
  ampPitch: number;
  ampRoll: number;
}

interface ColoredPart {
  geo: THREE.BufferGeometry;
  hex: number;
}

const MEADOW_CELL_SIZE = 80;
const MEADOW_RADIUS = 85;
const MEADOW_RADIUS_SQ = MEADOW_RADIUS * MEADOW_RADIUS;
const MAX_ACTIVE_GRASS = 900;
const MAX_ACTIVE_FLOWERS = 900;
const ROAD_GRID_CELL = 80;
const BLDG_GRID_CELL = 80;

const GRASS_PALETTE = [0x59a638, 0x67b542, 0x4b9132, 0x76bf46, 0x82b83e];
const FLOWER_PALETTE = [
  0xfff8e6, // Daisy white
  0xffd426, // Buttercup gold
  0x4f8eff, // Alpine blue
  0xf26ca8, // Clover pink
  0xff9636, // Arnica orange
];

const ORCHARD_APPLE_COLORS = [0xe33326, 0xcf251b, 0xf24b33];
const ORCHARD_PEAR_COLORS = [0xf2c629, 0xe3b11b, 0xc8d635];

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Merges multiple BufferGeometries into one non-indexed geometry with
 * sRGB->Linear converted vertex colors so colors stay vibrant and true.
 */
function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const prepared: { geo: THREE.BufferGeometry; hex: number }[] = [];

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    totalVerts += g.attributes.position.count;
    prepared.push({ geo: g, hex: part.hex });
    part.geo.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const tmpColor = new THREE.Color();
  let offset = 0;

  for (const item of prepared) {
    tmpColor.setHex(item.hex, THREE.SRGBColorSpace);
    const pAttr = item.geo.attributes.position;
    const nAttr = item.geo.attributes.normal;
    const count = pAttr.count;

    for (let i = 0; i < count; i++) {
      const idx = (offset + i) * 3;
      pos[idx] = pAttr.getX(i);
      pos[idx + 1] = pAttr.getY(i);
      pos[idx + 2] = pAttr.getZ(i);
      norm[idx] = nAttr.getX(i);
      norm[idx + 1] = nAttr.getY(i);
      norm[idx + 2] = nAttr.getZ(i);
      col[idx] = tmpColor.r;
      col[idx + 1] = tmpColor.g;
      col[idx + 2] = tmpColor.b;
    }

    offset += count;
    item.geo.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/**
 * Spatial clearance helper guaranteeing >= minRoadDist from every OSM road,
 * OBB building clearance, and dry-land placement (x > getShorelineX(z) + 5).
 */
class WorldClearanceIndex {
  private roadGrid = new Map<string, RoadSeg[]>();
  private bldgGrid = new Map<string, BuildingOBB[]>();

  constructor() {
    for (const r of OSM_DATA.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [x1, z1] = r.pts[i];
        const [x2, z2] = r.pts[i + 1];
        const seg: RoadSeg = { x1, z1, x2, z2 };
        const minCX = Math.floor((Math.min(x1, x2) - 40) / ROAD_GRID_CELL);
        const maxCX = Math.floor((Math.max(x1, x2) + 40) / ROAD_GRID_CELL);
        const minCZ = Math.floor((Math.min(z1, z2) - 40) / ROAD_GRID_CELL);
        const maxCZ = Math.floor((Math.max(z1, z2) + 40) / ROAD_GRID_CELL);
        for (let cx = minCX; cx <= maxCX; cx++) {
          for (let cz = minCZ; cz <= maxCZ; cz++) {
            const key = `${cx},${cz}`;
            let arr = this.roadGrid.get(key);
            if (!arr) {
              arr = [];
              this.roadGrid.set(key, arr);
            }
            arr.push(seg);
          }
        }
      }
    }

    for (const b of OSM_DATA.buildings) {
      const obb: BuildingOBB = {
        x: b.x,
        z: b.z,
        hw: b.w * 0.5,
        hd: b.d * 0.5,
        cos: Math.cos(b.rot),
        sin: Math.sin(b.rot),
      };
      const rad = Math.hypot(obb.hw, obb.hd) + 12;
      const minCX = Math.floor((b.x - rad) / BLDG_GRID_CELL);
      const maxCX = Math.floor((b.x + rad) / BLDG_GRID_CELL);
      const minCZ = Math.floor((b.z - rad) / BLDG_GRID_CELL);
      const maxCZ = Math.floor((b.z + rad) / BLDG_GRID_CELL);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const key = `${cx},${cz}`;
          let arr = this.bldgGrid.get(key);
          if (!arr) {
            arr = [];
            this.bldgGrid.set(key, arr);
          }
          arr.push(obb);
        }
      }
    }
  }

  public nearestRoadInfo(x: number, z: number): { dist: number; nx: number; nz: number } {
    const cx = Math.floor(x / ROAD_GRID_CELL);
    const cz = Math.floor(z / ROAD_GRID_CELL);
    let bestSq = Infinity;
    let bestX = x + 1;
    let bestZ = z;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const segs = this.roadGrid.get(`${cx + dx},${cz + dz}`);
        if (!segs) continue;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const sx = s.x2 - s.x1;
          const sz = s.z2 - s.z1;
          const lenSq = sx * sx + sz * sz;
          const t = lenSq < 1e-5 ? 0 : Math.max(0, Math.min(1, ((x - s.x1) * sx + (z - s.z1) * sz) / lenSq));
          const px = s.x1 + sx * t;
          const pz = s.z1 + sz * t;
          const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
          if (dSq < bestSq) {
            bestSq = dSq;
            bestX = px;
            bestZ = pz;
          }
        }
      }
    }

    return { dist: Math.sqrt(bestSq), nx: bestX, nz: bestZ };
  }

  public isRoadClear(x: number, z: number, minDist = 5.5): boolean {
    const cx = Math.floor(x / ROAD_GRID_CELL);
    const cz = Math.floor(z / ROAD_GRID_CELL);
    const minDistSq = minDist * minDist;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const segs = this.roadGrid.get(`${cx + dx},${cz + dz}`);
        if (!segs) continue;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const sx = s.x2 - s.x1;
          const sz = s.z2 - s.z1;
          const lenSq = sx * sx + sz * sz;
          const t = lenSq < 1e-5 ? 0 : Math.max(0, Math.min(1, ((x - s.x1) * sx + (z - s.z1) * sz) / lenSq));
          const px = s.x1 + sx * t;
          const pz = s.z1 + sz * t;
          const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
          if (dSq < minDistSq) return false;
        }
      }
    }
    return true;
  }

  public isBuildingsClear(x: number, z: number, pad = 3.0): boolean {
    const cx = Math.floor(x / BLDG_GRID_CELL);
    const cz = Math.floor(z / BLDG_GRID_CELL);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bldgs = this.bldgGrid.get(`${cx + dx},${cz + dz}`);
        if (!bldgs) continue;
        for (let i = 0; i < bldgs.length; i++) {
          const b = bldgs[i];
          const rx = x - b.x;
          const rz = z - b.z;
          const lx = rx * b.cos - rz * b.sin;
          const lz = rx * b.sin + rz * b.cos;
          if (Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad) return false;
        }
      }
    }
    return true;
  }

  public isDryLand(x: number, z: number, minHeightAboveWater = 0.45): boolean {
    if (x <= getShorelineX(z) + 5.05) return false;
    return getTerrainHeight(x, z) > WATER_LEVEL + minHeightAboveWater;
  }

  public isYardClear(x: number, z: number, strictCoopPads = false): boolean {
    if (Math.abs(x - FARM_YARD_CENTER.x) < 25 && Math.abs(z - FARM_YARD_CENTER.z) < 23) return false;
    // Exclude full Dairy Barn + SW milk wing + NE grain silos + East apron + NW slurry tanks!
    if (x >= 522 && x <= 604 && z >= -786 && z <= -706) return false;
    if (Math.abs(x - 165) < 34 && Math.abs(z - 622) < 34) return false;

    if (strictCoopPads) {
      if (Math.abs(x - 592) < 34 && Math.abs(z - -744) < 42) return false;
      if (Math.hypot(x - REAL_SPOTS.muensingChurch.x, z - REAL_SPOTS.muensingChurch.z) < 24) return false;
      if (Math.hypot(x - REAL_SPOTS.muensingAltwirt.x, z - REAL_SPOTS.muensingAltwirt.z) < 22) return false;
      if (Math.hypot(x - REAL_SPOTS.schlossAmmerland.x, z - REAL_SPOTS.schlossAmmerland.z) < 22) return false;
      if (Math.hypot(x - REAL_SPOTS.ried.x, z - REAL_SPOTS.ried.z) < 18) return false;
      if (Math.hypot(x - REAL_SPOTS.edeka.x, z - REAL_SPOTS.edeka.z) < 20) return false;
    }
    return true;
  }

  public findClearSpot(
    tx: number,
    tz: number,
    minRoadDist: number,
    minBldgPad: number,
    maxRadius = 55
  ): { x: number; z: number; yawToRoad: number } | null {
    for (let rad = 0; rad <= maxRadius; rad += 1.5) {
      const steps = rad === 0 ? 1 : Math.max(8, Math.ceil(rad * 1.5));
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const x = tx + Math.cos(ang) * rad;
        const z = tz + Math.sin(ang) * rad;
        if (!this.isDryLand(x, z, 0.5)) continue;
        if (!this.isRoadClear(x, z, minRoadDist)) continue;
        if (!this.isBuildingsClear(x, z, minBldgPad)) continue;
        if (!this.isYardClear(x, z, false)) continue;

        const road = this.nearestRoadInfo(x, z);
        const yawToRoad = Math.atan2(road.nx - x, road.nz - z);
        return { x, z, yawToRoad };
      }
    }
    return null;
  }
}

// -----------------------------------------------------------------------------
// Procedural Stylized Geometries
// -----------------------------------------------------------------------------

function buildGrassClusterGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const blades = [
    { rx: 0.24, ry: 0.0, rz: 0.16, h: 0.34, w: 0.08, ox: 0.04, oz: 0.03, hex: 0xffffff },
    { rx: -0.26, ry: 1.25, rz: 0.14, h: 0.38, w: 0.085, ox: -0.05, oz: 0.02, hex: 0xf4f9f0 },
    { rx: 0.18, ry: 2.45, rz: -0.22, h: 0.3, w: 0.075, ox: 0.02, oz: -0.05, hex: 0xe6f2dc },
    { rx: -0.18, ry: 3.75, rz: -0.18, h: 0.36, w: 0.08, ox: -0.04, oz: -0.03, hex: 0xfafdf6 },
    { rx: 0.06, ry: 5.05, rz: 0.12, h: 0.27, w: 0.07, ox: 0.0, oz: 0.04, hex: 0xdcedcf },
  ];

  for (const b of blades) {
    const blade = new THREE.ConeGeometry(b.w, b.h, 3, 1);
    blade.scale(1.0, 1.0, 0.32);
    blade.translate(0, b.h * 0.5, 0);
    blade.rotateX(b.rx);
    blade.rotateZ(b.rz);
    blade.rotateY(b.ry);
    blade.translate(b.ox, -0.02, b.oz);
    parts.push({ geo: blade, hex: b.hex });
  }
  return mergeColoredParts(parts);
}

function buildWildflowerClusterGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Low leafy base blades tinted soft sage so instanceColor keeps foliage natural
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + 0.3;
    const leaf = new THREE.ConeGeometry(0.06, 0.22, 3);
    leaf.scale(1.0, 1.0, 0.35);
    leaf.translate(0, 0.1, 0);
    leaf.rotateX(0.45);
    leaf.rotateY(ang);
    parts.push({ geo: leaf, hex: 0x9ab88a });
  }

  // 4 raised blossom heads at varying heights
  const blossoms = [
    { x: 0.0, y: 0.39, z: 0.0, r: 0.095 },
    { x: 0.11, y: 0.32, z: 0.06, r: 0.08 },
    { x: -0.1, y: 0.34, z: 0.05, r: 0.085 },
    { x: 0.02, y: 0.29, z: -0.1, r: 0.075 },
  ];

  for (const fl of blossoms) {
    const stem = new THREE.CylinderGeometry(0.012, 0.015, fl.y, 4);
    stem.translate(fl.x * 0.65, fl.y * 0.5, fl.z * 0.65);
    parts.push({ geo: stem, hex: 0x8fb07c });

    const petals = new THREE.CylinderGeometry(fl.r, fl.r * 0.38, 0.055, 6);
    petals.translate(fl.x, fl.y, fl.z);
    parts.push({ geo: petals, hex: 0xffffff });

    const disc = new THREE.SphereGeometry(fl.r * 0.42, 5, 4);
    disc.scale(1, 0.6, 1);
    disc.translate(fl.x, fl.y + 0.025, fl.z);
    parts.push({ geo: disc, hex: 0xfff5c0 });
  }

  return mergeColoredParts(parts);
}

function buildReedClusterGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.2;
    const h = 1.05 + (i % 3) * 0.24;
    const blade = new THREE.ConeGeometry(0.055, h, 3);
    blade.scale(1, 1, 0.3);
    blade.translate(0, h * 0.5, 0);
    blade.rotateX(0.14 + (i % 2) * 0.08);
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.08, -0.05, Math.sin(ang) * 0.08);
    parts.push({ geo: blade, hex: i % 2 === 0 ? 0x5c8538 : 0x8ea346 });
  }

  // Two signature Bavarian lakeside cattails
  const cattails = [
    { x: 0.06, z: 0.05, h: 1.48, tilt: 0.06 },
    { x: -0.08, z: -0.04, h: 1.28, tilt: -0.07 },
  ];
  for (const c of cattails) {
    const stalk = new THREE.CylinderGeometry(0.016, 0.022, c.h, 5);
    stalk.translate(0, c.h * 0.5, 0);
    stalk.rotateZ(c.tilt);
    stalk.translate(c.x, -0.05, c.z);
    parts.push({ geo: stalk, hex: 0x678a3e });

    const head = new THREE.CylinderGeometry(0.036, 0.036, 0.24, 6);
    head.translate(0, c.h - 0.18, 0);
    head.rotateZ(c.tilt);
    head.translate(c.x, -0.05, c.z);
    parts.push({ geo: head, hex: 0x4b2a16 });

    const tip = new THREE.ConeGeometry(0.014, 0.14, 4);
    tip.translate(0, c.h + 0.04, 0);
    tip.rotateZ(c.tilt);
    tip.translate(c.x, -0.05, c.z);
    parts.push({ geo: tip, hex: 0x9c8e4b });
  }

  return mergeColoredParts(parts);
}

function buildFountainStoneGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Stepped octagonal foundation (sunk -0.25m for slope tolerance)
  const step1 = new THREE.CylinderGeometry(2.58, 2.75, 0.44, 8);
  step1.translate(0, -0.03, 0);
  parts.push({ geo: step1, hex: 0x9d998d });

  // Basin floor (dark damp stone)
  const floor = new THREE.CylinderGeometry(1.85, 1.95, 0.2, 8);
  floor.translate(0, 0.28, 0);
  parts.push({ geo: floor, hex: 0x6d7477 });

  // 8 carved limestone trough wall slabs & coping rim
  const segCount = 8;
  const wallR = 1.92;
  for (let i = 0; i < segCount; i++) {
    const ang = ((i + 0.5) / segCount) * Math.PI * 2;
    const wall = new THREE.BoxGeometry(1.56, 0.72, 0.34);
    wall.rotateY(-ang + Math.PI / 2);
    wall.translate(Math.cos(ang) * wallR, 0.56, Math.sin(ang) * wallR);
    parts.push({ geo: wall, hex: 0xcbc3b4 });

    const coping = new THREE.BoxGeometry(1.72, 0.13, 0.44);
    coping.rotateY(-ang + Math.PI / 2);
    coping.translate(Math.cos(ang) * wallR, 0.96, Math.sin(ang) * wallR);
    parts.push({ geo: coping, hex: 0xdad3c5 });
  }

  // Central carved octagonal stone pillar
  const pBase = new THREE.CylinderGeometry(0.44, 0.52, 0.68, 8);
  pBase.translate(0, 0.62, 0);
  parts.push({ geo: pBase, hex: 0xbcb4a4 });

  const pShaft = new THREE.CylinderGeometry(0.28, 0.35, 1.32, 8);
  pShaft.translate(0, 1.56, 0);
  parts.push({ geo: pShaft, hex: 0xd4ccbd });

  const pCollar = new THREE.CylinderGeometry(0.38, 0.33, 0.16, 8);
  pCollar.translate(0, 2.24, 0);
  parts.push({ geo: pCollar, hex: 0xdfd8ca });

  const pTop = new THREE.CylinderGeometry(0.18, 0.36, 0.24, 8);
  pTop.translate(0, 2.42, 0);
  parts.push({ geo: pTop, hex: 0xcbc3b4 });

  const finial = new THREE.SphereGeometry(0.2, 8, 6);
  finial.translate(0, 2.66, 0);
  parts.push({ geo: finial, hex: 0xdad3c5 });

  // Bronze spout & rosette facing +Z
  const rosette = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8);
  rosette.rotateX(Math.PI / 2);
  rosette.translate(0, 1.44, 0.32);
  parts.push({ geo: rosette, hex: 0x6b5335 });

  const spout = new THREE.CylinderGeometry(0.032, 0.044, 0.48, 6);
  spout.rotateX(Math.PI / 2 + 0.12);
  spout.translate(0, 1.42, 0.54);
  parts.push({ geo: spout, hex: 0x7d613e });

  return mergeColoredParts(parts);
}

function buildFountainWaterGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  const pool = new THREE.CylinderGeometry(1.74, 1.74, 0.06, 8);
  pool.translate(0, 0.78, 0);
  parts.push({ geo: pool, hex: 0x45b0e6 });

  const jet = new THREE.CylinderGeometry(0.022, 0.034, 0.66, 6);
  jet.rotateX(-0.24);
  jet.translate(0, 1.1, 0.82);
  parts.push({ geo: jet, hex: 0x8ae0ff });

  const ripple = new THREE.TorusGeometry(0.22, 0.025, 5, 12);
  ripple.rotateX(Math.PI / 2);
  ripple.translate(0, 0.82, 0.9);
  parts.push({ geo: ripple, hex: 0xbaf0ff });

  return mergeColoredParts(parts);
}

function buildFarmStandGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // 4 corner timber posts (sunk -0.22m into terrain)
  const postCoords: [number, number][] = [
    [-1.08, -0.58],
    [1.08, -0.58],
    [-1.08, 0.58],
    [1.08, 0.58],
  ];
  for (const [px, pz] of postCoords) {
    const post = new THREE.BoxGeometry(0.13, 2.24, 0.13);
    post.translate(px, 0.9, pz);
    parts.push({ geo: post, hex: 0x7a5230 });
  }

  // Timber base plinth & back/side wainscoting
  const baseFloor = new THREE.BoxGeometry(2.34, 0.24, 1.34);
  baseFloor.translate(0, -0.06, 0);
  parts.push({ geo: baseFloor, hex: 0x6e5e4f });

  const backWall = new THREE.BoxGeometry(2.26, 1.72, 0.08);
  backWall.translate(0, 0.9, -0.58);
  parts.push({ geo: backWall, hex: 0x996b42 });

  const sideL = new THREE.BoxGeometry(0.08, 1.05, 1.2);
  sideL.translate(-1.08, 0.56, 0);
  parts.push({ geo: sideL, hex: 0x8f623b });

  const sideR = new THREE.BoxGeometry(0.08, 1.05, 1.2);
  sideR.translate(1.08, 0.56, 0);
  parts.push({ geo: sideR, hex: 0x8f623b });

  const frontApron = new THREE.BoxGeometry(2.22, 0.84, 0.08);
  frontApron.translate(0, 0.45, 0.54);
  parts.push({ geo: frontApron, hex: 0x8a5e38 });

  // Main counter shelf & upper display shelf
  const counter = new THREE.BoxGeometry(2.26, 0.08, 0.72);
  counter.translate(0, 0.9, 0.28);
  parts.push({ geo: counter, hex: 0xb58453 });

  const topShelf = new THREE.BoxGeometry(2.12, 0.06, 0.36);
  topShelf.translate(0, 1.34, -0.34);
  parts.push({ geo: topShelf, hex: 0xb58453 });

  // Wooden egg crates with cream/speckled eggs on counter
  for (const cx of [-0.62, -0.14]) {
    const crate = new THREE.BoxGeometry(0.38, 0.09, 0.28);
    crate.translate(cx, 0.985, 0.28);
    parts.push({ geo: crate, hex: 0xc99f6d });
    for (let ex = -1; ex <= 1; ex++) {
      for (let ez = -0.5; ez <= 0.5; ez += 1) {
        const egg = new THREE.SphereGeometry(0.042, 5, 4);
        egg.scale(1, 1.25, 1);
        egg.translate(cx + ex * 0.1, 1.045, 0.28 + ez * 0.1);
        parts.push({ geo: egg, hex: ex === 0 ? 0xd9b38c : 0xf7eed7 });
      }
    }
  }

  // Colorful honey & jam jars on counter and upper display shelf
  const jars: { x: number; y: number; z: number; hex: number; lid: number }[] = [
    { x: 0.35, y: 0.94, z: 0.26, hex: 0xf2b224, lid: 0xf7f2e6 },
    { x: 0.53, y: 0.94, z: 0.3, hex: 0xc96e14, lid: 0xd9443b },
    { x: 0.71, y: 0.94, z: 0.25, hex: 0xf2b224, lid: 0xf7f2e6 },
    { x: -0.75, y: 1.37, z: -0.34, hex: 0xd93644, lid: 0xf7f2e6 },
    { x: -0.5, y: 1.37, z: -0.34, hex: 0xf2b224, lid: 0xd9443b },
    { x: -0.25, y: 1.37, z: -0.34, hex: 0x523e96, lid: 0xf7f2e6 },
    { x: 0.02, y: 1.37, z: -0.34, hex: 0xf2b224, lid: 0xf7f2e6 },
    { x: 0.3, y: 1.37, z: -0.34, hex: 0xc96e14, lid: 0xd9443b },
    { x: 0.56, y: 1.37, z: -0.34, hex: 0xd93644, lid: 0xf7f2e6 },
    { x: 0.8, y: 1.37, z: -0.34, hex: 0xf2b224, lid: 0xf7f2e6 },
  ];
  for (const j of jars) {
    const body = new THREE.CylinderGeometry(0.055, 0.058, 0.14, 7);
    body.translate(j.x, j.y + 0.07, j.z);
    parts.push({ geo: body, hex: j.hex });

    const lid = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 7);
    lid.translate(j.x, j.y + 0.155, j.z);
    parts.push({ geo: lid, hex: j.lid });
  }

  // Pitched terracotta-tile roof with Bavarian cream gable trim
  const gableFront = new THREE.CylinderGeometry(1.0, 1.0, 0.08, 3);
  gableFront.rotateX(-Math.PI / 2);
  gableFront.scale(1.36, 0.46, 1.0);
  gableFront.translate(0, 2.06, 0.58);
  parts.push({ geo: gableFront, hex: 0xefe5d2 });

  const slopeFront = new THREE.BoxGeometry(2.74, 0.09, 1.12);
  slopeFront.rotateX(0.46);
  slopeFront.translate(0, 2.18, 0.44);
  parts.push({ geo: slopeFront, hex: 0xb54932 });

  const slopeBack = new THREE.BoxGeometry(2.74, 0.09, 1.12);
  slopeBack.rotateX(-0.46);
  slopeBack.translate(0, 2.18, -0.44);
  parts.push({ geo: slopeBack, hex: 0xa13b25 });

  const ridge = new THREE.CylinderGeometry(0.07, 0.07, 2.8, 6);
  ridge.rotateZ(Math.PI / 2);
  ridge.translate(0, 2.44, 0);
  parts.push({ geo: ridge, hex: 0x8f3320 });

  // Wrought-iron lantern bracket & hood above front eave
  const bracket = new THREE.BoxGeometry(0.05, 0.05, 0.34);
  bracket.translate(0, 1.88, 0.78);
  parts.push({ geo: bracket, hex: 0x2d3036 });

  const hood = new THREE.ConeGeometry(0.13, 0.1, 6);
  hood.translate(0, 1.83, 0.9);
  parts.push({ geo: hood, hex: 0x2d3036 });

  return mergeColoredParts(parts);
}

function createHofladenSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  // Warm parchment-wood backing
  ctx.fillStyle = '#f5ebd6';
  ctx.fillRect(0, 0, 512, 160);

  // Hand-painted dark timber border
  ctx.strokeStyle = '#5c3a1e';
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 496, 144);

  // Bavarian blue inner pinstripe
  ctx.strokeStyle = '#2466ad';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 472, 120);

  // Cute painted egg on left & honey jar on right
  ctx.fillStyle = '#e5b869';
  ctx.beginPath();
  ctx.ellipse(56, 84, 17, 23, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5c3a1e';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#eb9f1e';
  ctx.fillRect(438, 68, 32, 36);
  ctx.strokeRect(438, 68, 32, 36);
  ctx.fillStyle = '#d43a35';
  ctx.fillRect(435, 58, 38, 12);

  // Crisp lettering
  ctx.textAlign = 'center';
  ctx.fillStyle = '#205ca3';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('HOFLADEN', 256, 60);

  ctx.fillStyle = '#382110';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText('FRISCHE EIER & HONIG', 256, 114);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface TreeCanopyBlob {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  hex: number;
}

const ORCHARD_BLOBS: TreeCanopyBlob[] = [
  { x: 0.0, y: 2.65, z: 0.0, rx: 1.32, ry: 0.98, rz: 1.28, hex: 0x4c8c37 },
  { x: 0.85, y: 2.25, z: 0.35, rx: 1.05, ry: 0.82, rz: 1.02, hex: 0x5da142 },
  { x: -0.82, y: 2.3, z: 0.25, rx: 1.02, ry: 0.84, rz: 0.98, hex: 0x467f32 },
  { x: 0.15, y: 2.32, z: -0.82, rx: 1.04, ry: 0.82, rz: 1.04, hex: 0x56973c },
  { x: -0.1, y: 3.18, z: 0.1, rx: 0.92, ry: 0.72, rz: 0.9, hex: 0x64aa47 },
];

function buildOrchardTreeGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Gnarled tilted main trunk (sunk -0.25m)
  const trunk = new THREE.CylinderGeometry(0.18, 0.27, 1.85, 6);
  trunk.translate(0, 0.68, 0);
  trunk.rotateZ(0.06);
  parts.push({ geo: trunk, hex: 0x5e4028 });

  // 3 forked gnarled orchard limbs
  const limbs = [
    { rx: 0.35, rz: -0.45, len: 1.15, y: 1.75 },
    { rx: 0.22, rz: 0.52, len: 1.1, y: 1.72 },
    { rx: -0.48, rz: -0.12, len: 1.05, y: 1.74 },
  ];
  for (const lb of limbs) {
    const limb = new THREE.CylinderGeometry(0.08, 0.14, lb.len, 5);
    limb.translate(0, lb.len * 0.5, 0);
    limb.rotateX(lb.rx);
    limb.rotateZ(lb.rz);
    limb.translate(0, 1.25, 0);
    parts.push({ geo: limb, hex: 0x6b4a2f });
  }

  // Stylized broad leafy fruit-tree canopy blobs
  for (const b of ORCHARD_BLOBS) {
    const crown = new THREE.IcosahedronGeometry(1.0, 1);
    crown.scale(b.rx, b.ry, b.rz);
    crown.translate(b.x, b.y, b.z);
    parts.push({ geo: crown, hex: b.hex });
  }

  return mergeColoredParts(parts);
}

function buildRowboatGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Tapered hull sections (bright white base so instanceColor paints vivid hull colors!)
  const keel = new THREE.BoxGeometry(1.06, 0.36, 2.2);
  keel.translate(0, 0.14, 0);
  parts.push({ geo: keel, hex: 0xf7f7f7 });

  const bow = new THREE.ConeGeometry(0.68, 1.05, 4);
  bow.rotateY(Math.PI / 4);
  bow.scale(0.84, 0.54, 1.0);
  bow.rotateX(Math.PI / 2);
  bow.translate(0, 0.19, 1.54);
  parts.push({ geo: bow, hex: 0xf7f7f7 });

  const stern = new THREE.BoxGeometry(0.92, 0.38, 0.55);
  stern.translate(0, 0.17, -1.28);
  parts.push({ geo: stern, hex: 0xf7f7f7 });

  // Gunwale trim & wooden seats (lighter warm tone so tinted boat stays crisp)
  const trimL = new THREE.BoxGeometry(0.1, 0.09, 2.55);
  trimL.translate(-0.54, 0.35, -0.1);
  parts.push({ geo: trimL, hex: 0xead8be });

  const trimR = new THREE.BoxGeometry(0.1, 0.09, 2.55);
  trimR.translate(0.54, 0.35, -0.1);
  parts.push({ geo: trimR, hex: 0xead8be });

  for (const bz of [-0.45, 0.45]) {
    const bench = new THREE.BoxGeometry(1.02, 0.06, 0.28);
    bench.translate(0, 0.33, bz);
    parts.push({ geo: bench, hex: 0xe3cca6 });
  }

  // Pair of wooden oars resting neatly along the hull
  for (const side of [-1, 1]) {
    const shaft = new THREE.CylinderGeometry(0.025, 0.025, 1.85, 5);
    shaft.rotateX(Math.PI / 2);
    shaft.rotateY(side * 0.08);
    shaft.translate(side * 0.32, 0.39, 0.05);
    parts.push({ geo: shaft, hex: 0xe8d7b8 });

    const paddle = new THREE.BoxGeometry(0.13, 0.025, 0.44);
    paddle.rotateY(side * 0.08);
    paddle.translate(side * 0.26, 0.39, -0.82);
    parts.push({ geo: paddle, hex: 0xdfd0b2 });
  }

  return mergeColoredParts(parts);
}

function buildMooringPostGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const post = new THREE.CylinderGeometry(0.11, 0.13, 3.6, 7);
  post.translate(0, -0.7, 0);
  parts.push({ geo: post, hex: 0x694d34 });

  const rope = new THREE.TorusGeometry(0.125, 0.032, 5, 10);
  rope.rotateX(Math.PI / 2);
  rope.translate(0, 0.66, 0);
  parts.push({ geo: rope, hex: 0xc2a97a });

  return mergeColoredParts(parts);
}

function buildSwimBuoyGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  const lower = new THREE.CylinderGeometry(0.38, 0.24, 0.32, 10);
  lower.translate(0, -0.08, 0);
  parts.push({ geo: lower, hex: 0xd92e24 });

  const band = new THREE.CylinderGeometry(0.38, 0.38, 0.2, 10);
  band.translate(0, 0.18, 0);
  parts.push({ geo: band, hex: 0xf7f7f2 });

  const top = new THREE.ConeGeometry(0.36, 0.36, 10);
  top.translate(0, 0.46, 0);
  parts.push({ geo: top, hex: 0xd92e24 });

  const finial = new THREE.SphereGeometry(0.075, 6, 5);
  finial.translate(0, 0.67, 0);
  parts.push({ geo: finial, hex: 0xf7f7f2 });

  return mergeColoredParts(parts);
}

function buildHikingSignpostGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Stone collar & sturdy larch timber post (sunk -0.25m)
  const collar = new THREE.CylinderGeometry(0.18, 0.24, 0.26, 7);
  collar.translate(0, 0.05, 0);
  parts.push({ geo: collar, hex: 0x8e8b81 });

  const post = new THREE.BoxGeometry(0.13, 2.55, 0.13);
  post.translate(0, 1.02, 0);
  parts.push({ geo: post, hex: 0x6e4c2e });

  // Classic Bavarian pitched little rain cap on top of post
  const capL = new THREE.BoxGeometry(0.24, 0.04, 0.28);
  capL.rotateZ(0.45);
  capL.translate(-0.09, 2.34, 0);
  parts.push({ geo: capL, hex: 0x573b23 });

  const capR = new THREE.BoxGeometry(0.24, 0.04, 0.28);
  capR.rotateZ(-0.45);
  capR.translate(0.09, 2.34, 0);
  parts.push({ geo: capR, hex: 0x573b23 });

  // 3 stacked yellow Bavarian Wanderweg directional arrow planks
  const arrows = [
    { y: 2.06, yaw: 0.2 },
    { y: 1.84, yaw: 2.25 },
    { y: 1.62, yaw: -1.75 },
  ];
  for (const a of arrows) {
    const shaft = new THREE.BoxGeometry(0.68, 0.15, 0.045);
    shaft.translate(0.36, 0, 0);
    shaft.rotateY(a.yaw);
    shaft.translate(0, a.y, 0);
    parts.push({ geo: shaft, hex: 0xf5c81c });

    const tip = new THREE.ConeGeometry(0.105, 0.2, 4);
    tip.rotateZ(-Math.PI / 2);
    tip.scale(1, 1, 0.35);
    tip.translate(0.78, 0, 0);
    tip.rotateY(a.yaw);
    tip.translate(0, a.y, 0);
    parts.push({ geo: tip, hex: 0xf5c81c });

    // Red-white Bavarian trail-blaze tip stripe
    const blaze = new THREE.BoxGeometry(0.09, 0.11, 0.052);
    blaze.translate(0.6, 0, 0);
    blaze.rotateY(a.yaw);
    blaze.translate(0, a.y, 0);
    parts.push({ geo: blaze, hex: 0xd93026 });

    // Subtle dark printed-text accent bar
    const textBar = new THREE.BoxGeometry(0.36, 0.032, 0.052);
    textBar.translate(0.3, 0, 0);
    textBar.rotateY(a.yaw);
    textBar.translate(0, a.y + 0.01, 0);
    parts.push({ geo: textBar, hex: 0x2b2318 });
  }

  return mergeColoredParts(parts);
}

// -----------------------------------------------------------------------------
// Main Vignettes System Class
// -----------------------------------------------------------------------------

export class BavarianVignettes {
  private meadowCells = new Map<string, MeadowTuft[]>();
  private grassMesh: THREE.InstancedMesh;
  private flowerMesh: THREE.InstancedMesh;

  private fountainWaterMesh: THREE.InstancedMesh;
  private fountainWaterMat: THREE.MeshStandardMaterial;
  private fountainSpots: { x: number; y: number; z: number; yaw: number }[] = [];

  private lanternBulbMat: THREE.MeshStandardMaterial;

  private rowboatMesh: THREE.InstancedMesh;
  private buoyMesh: THREE.InstancedMesh;
  private bobbingBoats: BobbingInstance[] = [];
  private bobbingBuoys: BobbingInstance[] = [];

  private lastStreamX = 1e9;
  private lastStreamZ = 1e9;
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const clearance = new WorldClearanceIndex();
    const rng = createSeededRng(20261129);

    // 1. Chunked Near-Player Wildflower Meadows & Grass Tufts + Shoreline Reeds
    this.generateMeadowTufts(clearance, rng);
    const { grassMesh, flowerMesh } = this.createMeadowMeshes(scene);
    this.grassMesh = grassMesh;
    this.flowerMesh = flowerMesh;
    this.createShorelineReeds(scene, clearance, rng);

    // 2. Carved Bavarian Stone Village Fountains (Dorfbrunnen)
    const { waterMesh, waterMat } = this.createVillageFountains(scene, clearance);
    this.fountainWaterMesh = waterMesh;
    this.fountainWaterMat = waterMat;

    // 3. 4 Farm-Gate Self-Service Stands (Hofladen / Frische Eier & Honig)
    this.lanternBulbMat = this.createFarmStands(scene, clearance);

    // 4. 3 Bavarian Apple & Pear Orchards (Streuobstwiesen)
    this.createOrchards(scene, clearance, rng);

    // 5. Lakeside Rowboats, Mooring Pilings, Swim Buoys & 8 Wanderweg Signposts
    const lake = this.createLakesideProps(scene);
    this.rowboatMesh = lake.rowboatMesh;
    this.buoyMesh = lake.buoyMesh;
    this.createHikingSignposts(scene, clearance);
  }

  public update(_dt: number, elapsed: number, playerPos: THREE.Vector3, nightAmount: number): void {
    // 1. Stream nearest <= 900 grass tufts & wildflowers within < 85m of playerPos
    const movedSq =
      (playerPos.x - this.lastStreamX) * (playerPos.x - this.lastStreamX) +
      (playerPos.z - this.lastStreamZ) * (playerPos.z - this.lastStreamZ);
    if (movedSq >= 6.25) {
      this.streamMeadowAroundPlayer(playerPos.x, playerPos.z);
      this.lastStreamX = playerPos.x;
      this.lastStreamZ = playerPos.z;
    }

    // 2. Animate shimmering village fountain water
    this.fountainWaterMat.emissiveIntensity = 0.24 + 0.14 * Math.sin(elapsed * 3.2);
    for (let i = 0; i < this.fountainSpots.length; i++) {
      const f = this.fountainSpots[i];
      const ripple = 1.0 + 0.015 * Math.sin(elapsed * 4.4 + i * 1.9);
      this.dummy.position.set(f.x, f.y + 0.008 * Math.sin(elapsed * 3.6 + i), f.z);
      this.dummy.rotation.set(0, f.yaw + 0.02 * Math.sin(elapsed * 1.7 + i), 0);
      this.dummy.scale.set(ripple, 1.0 + 0.03 * Math.sin(elapsed * 5.2 + i), ripple);
      this.dummy.updateMatrix();
      this.fountainWaterMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.fountainWaterMesh.instanceMatrix.needsUpdate = true;

    // 3. Warm dusk lantern glow on all 4 farm stands
    const flicker = 1.0 + 0.04 * Math.sin(elapsed * 7.3) + 0.025 * Math.cos(elapsed * 11.1);
    this.lanternBulbMat.emissiveIntensity = (0.15 + nightAmount * 3.5) * flicker;

    // 4. Gently bob moored rowboats & swim buoys at WATER_LEVEL
    this.updateBobbingMesh(this.rowboatMesh, this.bobbingBoats, elapsed);
    this.updateBobbingMesh(this.buoyMesh, this.bobbingBuoys, elapsed);
  }

  private updateBobbingMesh(mesh: THREE.InstancedMesh, items: BobbingInstance[], elapsed: number): void {
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      const dy = b.ampY * Math.sin(elapsed * 1.55 + b.phase);
      const pitch = b.ampPitch * Math.sin(elapsed * 1.18 + b.phase * 1.2);
      const roll = b.ampRoll * Math.cos(elapsed * 1.38 + b.phase * 0.9);
      this.dummy.position.set(b.x, b.baseY + dy, b.z);
      this.dummy.rotation.set(pitch, b.rotY, roll);
      this.dummy.scale.setScalar(b.scale);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------
  // 1. Chunked Meadow Flora & Shoreline Reeds
  // ---------------------------------------------------------------------------

  private isInsideForest(x: number, z: number): boolean {
    for (const f of OSM_DATA.forests) {
      if (Math.abs(x - f.x) < f.w * 0.52 && Math.abs(z - f.z) < f.d * 0.52) return true;
    }
    return false;
  }

  private addMeadowTuft(
    x: number,
    z: number,
    clearance: WorldClearanceIndex,
    rng: () => number,
    flowerChance: number
  ): boolean {
    if (!clearance.isDryLand(x, z, 0.45)) return false;
    if (!clearance.isRoadClear(x, z, 5.6)) return false;
    if (!clearance.isBuildingsClear(x, z, 2.2)) return false;
    if (!clearance.isYardClear(x, z, true)) return false;
    if (this.isInsideForest(x, z)) return false;

    const isFlower = rng() < flowerChance;
    const palette = isFlower ? FLOWER_PALETTE : GRASS_PALETTE;
    const colorHex = palette[Math.floor(rng() * palette.length)];
    const tuft: MeadowTuft = {
      x,
      z,
      rot: rng() * Math.PI * 2,
      scale: isFlower ? 0.85 + rng() * 0.48 : 0.8 + rng() * 0.55,
      isFlower,
      colorHex,
    };

    const cx = Math.floor(x / MEADOW_CELL_SIZE);
    const cz = Math.floor(z / MEADOW_CELL_SIZE);
    const key = `${cx},${cz}`;
    let bucket = this.meadowCells.get(key);
    if (!bucket) {
      bucket = [];
      this.meadowCells.set(key, bucket);
    }
    bucket.push(tuft);
    return true;
  }

  private generateMeadowTufts(clearance: WorldClearanceIndex, rng: () => number): void {
    let total = 0;

    // A) Roadside wildflower & grass verges (~2,400 tufts along OSM_DATA.roads)
    let vergeAttempts = 0;
    while (total < 2400 && vergeAttempts < 14000) {
      vergeAttempts++;
      const road = OSM_DATA.roads[Math.floor(rng() * OSM_DATA.roads.length)];
      if (road.pts.length < 2) continue;
      const segIdx = Math.floor(rng() * (road.pts.length - 1));
      const [ax, az] = road.pts[segIdx];
      const [bx, bz] = road.pts[segIdx + 1];
      const t = rng();
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      const side = rng() < 0.5 ? -1 : 1;
      const dist = 6.2 + rng() * 19.0;
      const x = px + nx * side * dist + (rng() - 0.5) * 3.0;
      const z = pz + nz * side * dist + (rng() - 0.5) * 3.0;
      if (this.addMeadowTuft(x, z, clearance, rng, 0.44)) total++;
    }

    // B) Open farmlands & meadows (~2,600 tufts across OSM_DATA.farmlands)
    const farmlands = OSM_DATA.farmlands ?? [];
    let fieldAttempts = 0;
    while (total < 5000 && farmlands.length > 0 && fieldAttempts < 14000) {
      fieldAttempts++;
      const fm = farmlands[Math.floor(rng() * farmlands.length)];
      const x = fm.x + (rng() - 0.5) * fm.w * 0.92;
      const z = fm.z + (rng() - 0.5) * fm.d * 0.92;
      const flowerRate = fm.kind === 'meadow' ? 0.48 : 0.34;
      if (this.addMeadowTuft(x, z, clearance, rng, flowerRate)) total++;
    }

    // C) Scenic village & lakeside pasture pockets (~1,500 tufts -> ~6,500 total)
    const pockets: [number, number, number][] = [
      [REAL_SPOTS.farm.x - 10, REAL_SPOTS.farm.z - 55, 110],
      [REAL_SPOTS.wimpasing.x - 40, REAL_SPOTS.wimpasing.z + 40, 120],
      [REAL_SPOTS.ried.x + 50, REAL_SPOTS.ried.z - 30, 130],
      [REAL_SPOTS.schlossAmmerland.x + 65, REAL_SPOTS.schlossAmmerland.z - 40, 120],
      [REAL_SPOTS.sebaldPier.x + 60, REAL_SPOTS.sebaldPier.z + 20, 110],
      [REAL_SPOTS.muensingChurch.x - 60, REAL_SPOTS.muensingChurch.z - 70, 125],
      [REAL_SPOTS.edeka.x - 50, REAL_SPOTS.edeka.z + 80, 120],
      [REAL_SPOTS.weipertshausen.x + 50, REAL_SPOTS.weipertshausen.z + 60, 130],
      [DAIRY_BARN_CENTER.x - 55, DAIRY_BARN_CENTER.z - 60, 130],
    ];
    let pocketAttempts = 0;
    while (total < 6500 && pocketAttempts < 10000) {
      pocketAttempts++;
      const [cx, cz, rad] = pockets[Math.floor(rng() * pockets.length)];
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * rad;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (this.addMeadowTuft(x, z, clearance, rng, 0.46)) total++;
    }
  }

  private createMeadowMeshes(scene: THREE.Scene): {
    grassMesh: THREE.InstancedMesh;
    flowerMesh: THREE.InstancedMesh;
  } {
    const grassGeo = buildGrassClusterGeo();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, MAX_ACTIVE_GRASS);
    grassMesh.count = 0;
    grassMesh.castShadow = false;
    grassMesh.receiveShadow = true;
    grassMesh.frustumCulled = false;
    scene.add(grassMesh);

    const flowerGeo = buildWildflowerClusterGeo();
    const flowerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, MAX_ACTIVE_FLOWERS);
    flowerMesh.count = 0;
    flowerMesh.castShadow = false;
    flowerMesh.receiveShadow = true;
    flowerMesh.frustumCulled = false;
    scene.add(flowerMesh);

    return { grassMesh, flowerMesh };
  }

  private streamMeadowAroundPlayer(px: number, pz: number): void {
    const pCellX = Math.floor(px / MEADOW_CELL_SIZE);
    const pCellZ = Math.floor(pz / MEADOW_CELL_SIZE);

    const grassCandidates: { t: MeadowTuft; dSq: number }[] = [];
    const flowerCandidates: { t: MeadowTuft; dSq: number }[] = [];

    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const bucket = this.meadowCells.get(`${pCellX + dx},${pCellZ + dz}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const t = bucket[i];
          const dSq = (t.x - px) * (t.x - px) + (t.z - pz) * (t.z - pz);
          if (dSq > MEADOW_RADIUS_SQ) continue;
          if (t.isFlower) {
            flowerCandidates.push({ t, dSq });
          } else {
            grassCandidates.push({ t, dSq });
          }
        }
      }
    }

    if (grassCandidates.length > MAX_ACTIVE_GRASS) {
      grassCandidates.sort((a, b) => a.dSq - b.dSq);
    }
    if (flowerCandidates.length > MAX_ACTIVE_FLOWERS) {
      flowerCandidates.sort((a, b) => a.dSq - b.dSq);
    }

    const gCount = Math.min(MAX_ACTIVE_GRASS, grassCandidates.length);
    for (let i = 0; i < gCount; i++) {
      const t = grassCandidates[i].t;
      const y = getTerrainHeight(t.x, t.z);
      this.dummy.position.set(t.x, y, t.z);
      this.dummy.rotation.set(0, t.rot, 0);
      this.dummy.scale.setScalar(t.scale);
      this.dummy.updateMatrix();
      this.grassMesh.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.setHex(t.colorHex, THREE.SRGBColorSpace);
      this.grassMesh.setColorAt(i, this.tmpColor);
    }
    this.grassMesh.count = gCount;
    this.grassMesh.instanceMatrix.needsUpdate = true;
    if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;

    const fCount = Math.min(MAX_ACTIVE_FLOWERS, flowerCandidates.length);
    for (let i = 0; i < fCount; i++) {
      const t = flowerCandidates[i].t;
      const y = getTerrainHeight(t.x, t.z);
      this.dummy.position.set(t.x, y, t.z);
      this.dummy.rotation.set(0, t.rot, 0);
      this.dummy.scale.setScalar(t.scale);
      this.dummy.updateMatrix();
      this.flowerMesh.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.setHex(t.colorHex, THREE.SRGBColorSpace);
      this.flowerMesh.setColorAt(i, this.tmpColor);
    }
    this.flowerMesh.count = fCount;
    this.flowerMesh.instanceMatrix.needsUpdate = true;
    if (this.flowerMesh.instanceColor) this.flowerMesh.instanceColor.needsUpdate = true;
  }

  private createShorelineReeds(
    scene: THREE.Scene,
    clearance: WorldClearanceIndex,
    rng: () => number
  ): void {
    const spots: { x: number; y: number; z: number; rot: number; scale: number }[] = [];

    for (let z = 552; z <= 1048; z += 2.6) {
      // Leave clear swim/pier gap around Sebald Pier
      if (Math.abs(z - REAL_SPOTS.sebaldPier.z) < 9.5) continue;

      const shoreX = getShorelineX(z);
      const countInBand = rng() < 0.55 ? 1 : 2;
      for (let k = 0; k < countInBand; k++) {
        const x = shoreX + 5.15 + rng() * 4.4;
        const zPos = z + (rng() - 0.5) * 2.1;
        if (!clearance.isRoadClear(x, zPos, 5.5)) continue;
        if (!clearance.isBuildingsClear(x, zPos, 2.0)) continue;
        const y = getTerrainHeight(x, zPos);
        if (y < WATER_LEVEL - 0.35 || y > WATER_LEVEL + 2.8) continue;

        spots.push({
          x,
          y,
          z: zPos,
          rot: rng() * Math.PI * 2,
          scale: 0.78 + rng() * 0.52,
        });
      }
    }

    if (spots.length === 0) return;

    const reedGeo = buildReedClusterGeo();
    const reedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const reedMesh = new THREE.InstancedMesh(reedGeo, reedMat, spots.length);
    reedMesh.castShadow = false;
    reedMesh.receiveShadow = true;
    reedMesh.frustumCulled = false;

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.rot, 0);
      this.dummy.scale.setScalar(s.scale);
      this.dummy.updateMatrix();
      reedMesh.setMatrixAt(i, this.dummy.matrix);
    }
    reedMesh.instanceMatrix.needsUpdate = true;
    scene.add(reedMesh);
  }

  // ---------------------------------------------------------------------------
  // 2. Carved Bavarian Stone Village Fountains (Dorfbrunnen)
  // ---------------------------------------------------------------------------

  private createVillageFountains(
    scene: THREE.Scene,
    clearance: WorldClearanceIndex
  ): { waterMesh: THREE.InstancedMesh; waterMat: THREE.MeshStandardMaterial } {
    const targets: [number, number][] = [
      [1415, 1020], // Münsing village plaza near Church / Altwirt
      [475, -1195], // Weipertshausen village center
    ];

    for (const [tx, tz] of targets) {
      const spot = clearance.findClearSpot(tx, tz, 6.8, 4.2, 55);
      if (!spot) continue;
      const y = getTerrainHeight(spot.x, spot.z);
      this.fountainSpots.push({ x: spot.x, y, z: spot.z, yaw: spot.yawToRoad });
    }

    const stoneGeo = buildFountainStoneGeo();
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.04,
    });
    const stoneMesh = new THREE.InstancedMesh(stoneGeo, stoneMat, Math.max(1, this.fountainSpots.length));
    stoneMesh.count = this.fountainSpots.length;
    stoneMesh.castShadow = true;
    stoneMesh.receiveShadow = true;
    stoneMesh.frustumCulled = false;

    const waterGeo = buildFountainWaterGeo();
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x1a6894,
      emissiveIntensity: 0.24,
      roughness: 0.1,
      metalness: 0.16,
      transparent: true,
      opacity: 0.86,
    });
    const waterMesh = new THREE.InstancedMesh(waterGeo, waterMat, Math.max(1, this.fountainSpots.length));
    waterMesh.count = this.fountainSpots.length;
    waterMesh.castShadow = false;
    waterMesh.receiveShadow = true;
    waterMesh.frustumCulled = false;

    for (let i = 0; i < this.fountainSpots.length; i++) {
      const f = this.fountainSpots[i];
      this.dummy.position.set(f.x, f.y, f.z);
      this.dummy.rotation.set(0, f.yaw, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      stoneMesh.setMatrixAt(i, this.dummy.matrix);
      waterMesh.setMatrixAt(i, this.dummy.matrix);
    }
    stoneMesh.instanceMatrix.needsUpdate = true;
    waterMesh.instanceMatrix.needsUpdate = true;

    scene.add(stoneMesh);
    scene.add(waterMesh);
    return { waterMesh, waterMat };
  }

  // ---------------------------------------------------------------------------
  // 3. 4 Farm-Gate Self-Service Stands (Hofladen / Frische Eier & Honig)
  // ---------------------------------------------------------------------------

  private createFarmStands(scene: THREE.Scene, clearance: WorldClearanceIndex): THREE.MeshStandardMaterial {
    const targets: [number, number][] = [
      [-272, 916],  // Home Farm lane entrance
      [612, -714],  // Dairy Barn yard entrance
      [-250, 385],  // Ried village
      [496, -1165], // Weipertshausen
    ];

    const spots: { x: number; y: number; z: number; yaw: number }[] = [];
    for (const [tx, tz] of targets) {
      const spot = clearance.findClearSpot(tx, tz, 6.0, 3.6, 50);
      if (!spot) continue;
      spots.push({
        x: spot.x,
        y: getTerrainHeight(spot.x, spot.z),
        z: spot.z,
        yaw: spot.yawToRoad,
      });
    }

    const standGeo = buildFarmStandGeo();
    const standMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    const standMesh = new THREE.InstancedMesh(standGeo, standMat, Math.max(1, spots.length));
    standMesh.count = spots.length;
    standMesh.castShadow = true;
    standMesh.receiveShadow = true;
    standMesh.frustumCulled = false;

    const signGeo = new THREE.BoxGeometry(1.74, 0.48, 0.05);
    const signTex = createHofladenSignTexture();
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.72,
    });
    const signMesh = new THREE.InstancedMesh(signGeo, signMat, Math.max(1, spots.length));
    signMesh.count = spots.length;
    signMesh.castShadow = false;
    signMesh.receiveShadow = true;
    signMesh.frustumCulled = false;

    const bulbGeo = new THREE.SphereGeometry(0.085, 8, 6);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: 0xffb84d,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });
    const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, Math.max(1, spots.length));
    bulbMesh.count = spots.length;
    bulbMesh.castShadow = false;
    bulbMesh.frustumCulled = false;

    const localOffset = new THREE.Vector3();
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      standMesh.setMatrixAt(i, this.dummy.matrix);

      // Sign mounted cleanly on front counter apron
      localOffset.set(0, 0.55, 0.61).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
      this.dummy.position.set(s.x + localOffset.x, s.y + localOffset.y, s.z + localOffset.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      signMesh.setMatrixAt(i, this.dummy.matrix);

      // Warm hanging lantern bulb under front eave
      localOffset.set(0, 1.74, 0.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
      this.dummy.position.set(s.x + localOffset.x, s.y + localOffset.y, s.z + localOffset.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      bulbMesh.setMatrixAt(i, this.dummy.matrix);
    }

    standMesh.instanceMatrix.needsUpdate = true;
    signMesh.instanceMatrix.needsUpdate = true;
    bulbMesh.instanceMatrix.needsUpdate = true;

    scene.add(standMesh);
    scene.add(signMesh);
    scene.add(bulbMesh);
    return bulbMat;
  }

  // ---------------------------------------------------------------------------
  // 4. 3 Bavarian Apple & Pear Orchards (Streuobstwiesen)
  // ---------------------------------------------------------------------------

  private createOrchards(
    scene: THREE.Scene,
    clearance: WorldClearanceIndex,
    rng: () => number
  ): void {
    const centers: [number, number][] = [
      [-355, 865], // Wimpasing
      [1515, 970], // East Münsing
      [505, -812], // Weipertshausen hillside (clear of Dairy Barn & NW slurry tanks!)
    ];

    const trees: { x: number; y: number; z: number; rot: number; scale: number; isPear: boolean }[] = [];

    for (const [cx, cz] of centers) {
      let placed = 0;
      for (let gx = -28; gx <= 28 && placed < 9; gx += 10.5) {
        for (let gz = -28; gz <= 28 && placed < 9; gz += 10.5) {
          const x = cx + gx + (rng() - 0.5) * 3.4;
          const z = cz + gz + (rng() - 0.5) * 3.4;
          if (!clearance.isDryLand(x, z, 0.5)) continue;
          if (!clearance.isRoadClear(x, z, 6.2)) continue;
          if (!clearance.isBuildingsClear(x, z, 4.2)) continue;
          if (!clearance.isYardClear(x, z, false)) continue;

          // Keep comfortable spacing from neighboring orchard trees
          let tooClose = false;
          for (const prev of trees) {
            if (Math.hypot(x - prev.x, z - prev.z) < 7.2) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          trees.push({
            x,
            y: getTerrainHeight(x, z),
            z,
            rot: rng() * Math.PI * 2,
            scale: 0.88 + rng() * 0.24,
            isPear: rng() < 0.4,
          });
          placed++;
        }
      }
    }

    if (trees.length === 0) return;

    const treeGeo = buildOrchardTreeGeo();
    const treeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.85,
    });
    applyFoliageSeason(treeMat, 'fruit', { treeSeed: 'instance' }); // Nature workstream: seasons for orchard trees
    const treeMesh = new THREE.InstancedMesh(treeGeo, treeMat, trees.length);
    treeMesh.castShadow = true;
    treeMesh.receiveShadow = true;
    treeMesh.frustumCulled = false;

    const fruitDots: { x: number; y: number; z: number; hex: number; isPear: boolean }[] = [];
    const upAxis = new THREE.Vector3(0, 1, 0);
    const localFruit = new THREE.Vector3();

    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      this.dummy.position.set(tr.x, tr.y, tr.z);
      this.dummy.rotation.set(0, tr.rot, 0);
      this.dummy.scale.setScalar(tr.scale);
      this.dummy.updateMatrix();
      treeMesh.setMatrixAt(i, this.dummy.matrix);

      // Subtle per-tree leaf tint variation
      this.tmpColor.setHex(i % 2 === 0 ? 0xffffff : 0xf4fae8, THREE.SRGBColorSpace);
      treeMesh.setColorAt(i, this.tmpColor);

      // Generate ~18 fruit dots speckled on outer canopy blobs
      const palette = tr.isPear ? ORCHARD_PEAR_COLORS : ORCHARD_APPLE_COLORS;
      for (let f = 0; f < 18; f++) {
        const blob = ORCHARD_BLOBS[f % ORCHARD_BLOBS.length];
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(0.15 + rng() * 0.75); // mostly upper/mid outer crown
        localFruit.set(
          blob.x + Math.sin(phi) * Math.cos(theta) * blob.rx * 0.94,
          blob.y + Math.cos(phi) * blob.ry * 0.92,
          blob.z + Math.sin(phi) * Math.sin(theta) * blob.rz * 0.94
        );
        localFruit.multiplyScalar(tr.scale).applyAxisAngle(upAxis, tr.rot);
        fruitDots.push({
          x: tr.x + localFruit.x,
          y: tr.y + localFruit.y,
          z: tr.z + localFruit.z,
          hex: palette[Math.floor(rng() * palette.length)],
          isPear: tr.isPear,
        });
      }
    }
    treeMesh.instanceMatrix.needsUpdate = true;
    if (treeMesh.instanceColor) treeMesh.instanceColor.needsUpdate = true;
    scene.add(treeMesh);

    const fruitGeo = new THREE.IcosahedronGeometry(0.125, 0);
    const fruitMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.04,
    });
    const fruitMesh = new THREE.InstancedMesh(fruitGeo, fruitMat, Math.max(1, fruitDots.length));
    fruitMesh.count = fruitDots.length;
    fruitMesh.castShadow = false;
    fruitMesh.receiveShadow = true;
    fruitMesh.frustumCulled = false;

    for (let i = 0; i < fruitDots.length; i++) {
      const fd = fruitDots[i];
      this.dummy.position.set(fd.x, fd.y, fd.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1.0, fd.isPear ? 1.32 : 0.96, 1.0);
      this.dummy.updateMatrix();
      fruitMesh.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.setHex(fd.hex, THREE.SRGBColorSpace);
      fruitMesh.setColorAt(i, this.tmpColor);
    }
    fruitMesh.instanceMatrix.needsUpdate = true;
    if (fruitMesh.instanceColor) fruitMesh.instanceColor.needsUpdate = true;
    scene.add(fruitMesh);
  }

  // ---------------------------------------------------------------------------
  // 5. Lakeside Rowboats, Mooring Pilings, Swim Buoys & Wanderweg Signposts
  // ---------------------------------------------------------------------------

  private createLakesideProps(scene: THREE.Scene): {
    rowboatMesh: THREE.InstancedMesh;
    buoyMesh: THREE.InstancedMesh;
  } {
    const boatConfigs = [
      // 2 moored along Sebald Pier
      { x: -1056, z: REAL_SPOTS.sebaldPier.z - 10.5, rotY: 0.14, hex: 0x3b86cc, postDx: 0.9, postDz: 1.5 },
      { x: -1066, z: REAL_SPOTS.sebaldPier.z + 10.5, rotY: -0.22, hex: 0xc94438, postDx: -0.9, postDz: -1.5 },
      // 2 moored off Schloss Ammerland shore
      { x: getShorelineX(836) - 22, z: 836, rotY: 0.35, hex: 0x2f8f6b, postDx: 1.0, postDz: 1.3 },
      { x: getShorelineX(868) - 25, z: 868, rotY: -0.18, hex: 0xde9d24, postDx: 1.0, postDz: -1.3 },
    ];

    const boatGeo = buildRowboatGeo();
    const boatMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.65,
      metalness: 0.05,
    });
    const rowboatMesh = new THREE.InstancedMesh(boatGeo, boatMat, boatConfigs.length);
    rowboatMesh.castShadow = true;
    rowboatMesh.receiveShadow = true;
    rowboatMesh.frustumCulled = false;

    const postGeo = buildMooringPostGeo();
    const postMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
    });
    const postMesh = new THREE.InstancedMesh(postGeo, postMat, boatConfigs.length);
    postMesh.castShadow = true;
    postMesh.receiveShadow = true;
    postMesh.frustumCulled = false;

    for (let i = 0; i < boatConfigs.length; i++) {
      const bc = boatConfigs[i];
      this.bobbingBoats.push({
        x: bc.x,
        baseY: WATER_LEVEL - 0.06,
        z: bc.z,
        rotY: bc.rotY,
        scale: 1.0,
        phase: i * 1.65,
        ampY: 0.045,
        ampPitch: 0.024,
        ampRoll: 0.042,
      });

      this.tmpColor.setHex(bc.hex, THREE.SRGBColorSpace);
      rowboatMesh.setColorAt(i, this.tmpColor);

      this.dummy.position.set(bc.x + bc.postDx, WATER_LEVEL, bc.z + bc.postDz);
      this.dummy.rotation.set(0, bc.rotY, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      postMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (rowboatMesh.instanceColor) rowboatMesh.instanceColor.needsUpdate = true;
    postMesh.instanceMatrix.needsUpdate = true;
    scene.add(rowboatMesh);
    scene.add(postMesh);

    // 12 red/white floating swim buoys curving along Starnberger See bay
    const buoyZList = [605, 635, 665, 735, 765, 795, 825, 855, 885, 915, 945, 975];
    const buoyGeo = buildSwimBuoyGeo();
    const buoyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.45,
      metalness: 0.05,
    });
    const buoyMesh = new THREE.InstancedMesh(buoyGeo, buoyMat, buoyZList.length);
    buoyMesh.castShadow = true;
    buoyMesh.receiveShadow = true;
    buoyMesh.frustumCulled = false;

    for (let i = 0; i < buoyZList.length; i++) {
      const z = buoyZList[i];
      const arcOffset = Math.sin(((i + 0.5) / buoyZList.length) * Math.PI) * 24;
      const x = getShorelineX(z) - 42 - arcOffset;
      this.bobbingBuoys.push({
        x,
        baseY: WATER_LEVEL,
        z,
        rotY: i * 0.8,
        scale: 1.0,
        phase: i * 0.92 + 0.5,
        ampY: 0.065,
        ampPitch: 0.055,
        ampRoll: 0.065,
      });
    }
    scene.add(buoyMesh);
    this.updateBobbingMesh(rowboatMesh, this.bobbingBoats, 0);
    this.updateBobbingMesh(buoyMesh, this.bobbingBuoys, 0);

    return { rowboatMesh, buoyMesh };
  }

  private createHikingSignposts(scene: THREE.Scene, clearance: WorldClearanceIndex): void {
    const trailheads: [number, number][] = [
      [-285, 932],  // Home Farm / Wimpasing trailhead
      [-1005, 718], // Sebald Pier lakeside promenade
      [-1038, 862], // Schloss Ammerland lake trail
      [-275, 428],  // Ried village crossroads
      [132, 628],   // Old Farmstead / ridge trail
      [1398, 1005], // Münsing Church / Altwirt plaza
      [1540, 955],  // East Münsing / Am Kirchberg
      [465, -1202], // Weipertshausen village trailhead
    ];

    const spots: { x: number; y: number; z: number; yaw: number }[] = [];
    for (const [tx, tz] of trailheads) {
      const spot = clearance.findClearSpot(tx, tz, 5.8, 2.8, 45);
      if (!spot) continue;
      spots.push({
        x: spot.x,
        y: getTerrainHeight(spot.x, spot.z),
        z: spot.z,
        yaw: spot.yawToRoad,
      });
    }

    if (spots.length === 0) return;

    const signGeo = buildHikingSignpostGeo();
    const signMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
    });
    const signpostMesh = new THREE.InstancedMesh(signGeo, signMat, spots.length);
    signpostMesh.castShadow = true;
    signpostMesh.receiveShadow = true;
    signpostMesh.frustumCulled = false;

    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      this.dummy.position.set(sp.x, sp.y, sp.z);
      this.dummy.rotation.set(0, sp.yaw, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      signpostMesh.setMatrixAt(i, this.dummy.matrix);
    }
    signpostMesh.instanceMatrix.needsUpdate = true;
    scene.add(signpostMesh);
  }

  public setSeason(snowAmount: number): void {
    const showSummerFlora = snowAmount < 0.45;
    if (this.grassMesh) this.grassMesh.visible = showSummerFlora;
    if (this.flowerMesh) this.flowerMesh.visible = showSummerFlora;
  }
}
