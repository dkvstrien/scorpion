import * as THREE from 'three';
import { OSM_DATA, getDrivableGroundY, getShorelineX, WATER_LEVEL } from './terrain';

const PAVED_ROAD_TYPES = new Set(['secondary', 'tertiary', 'unclassified', 'residential']);
const MIN_ROUTE_LENGTH_M = 280;
const MAX_ROUTES = 6;
const RIGHT_LANE_OFFSET_M = 1.55;
const UTURN_BULGE_M = 2.6;
const ROUTE_SMOOTH_WINDOW_M = 3.5;

interface RoadRoute {
  name: string;
  pts: [number, number][];
  cumDist: number[];
  totalLength: number;
  midX: number;
  midZ: number;
}

type VehicleKind = 'tractor' | 'van' | 'car' | 'cyclist';

interface RoadVehicle {
  kind: VehicleKind;
  root: THREE.Group;
  wheels: THREE.Object3D[];
  wheelRadius: number;
  routeIdx: number;
  s: number;
  dir: 1 | -1;
  baseSpeed: number;
  currentSpeed: number;
  inUturn: boolean;
  uturnProgress: number;
  uturnEndDir: 1 | -1;
  uturnPosX: number;
  uturnPosZ: number;
  uturnTanX: number;
  uturnTanZ: number;
  uturnRightX: number;
  uturnRightZ: number;
  posX: number;
  posY: number;
  posZ: number;
  fwdX: number;
  fwdZ: number;
  yaw: number;
  trailer?: THREE.Group;
  trailerWheels?: THREE.Object3D[];
  trailerWheelRadius?: number;
  trailerWorldYaw?: number;
  beaconMesh?: THREE.Mesh;
  beaconPhase?: number;
  leftLeg?: THREE.Group;
  rightLeg?: THREE.Group;
  pedalPhase?: number;
}

interface SharedMaterials {
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
  beacon: THREE.MeshStandardMaterial;
  ferryWindowGlow: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  silverRim: THREE.MeshStandardMaterial;
  orangeRim: THREE.MeshStandardMaterial;
  darkGlass: THREE.MeshStandardMaterial;
  charcoal: THREE.MeshStandardMaterial;
  tractorGreen: THREE.MeshStandardMaterial;
  woodBrown: THREE.MeshStandardMaterial;
  hayGold: THREE.MeshStandardMaterial;
  postYellow: THREE.MeshStandardMaterial;
  carSilver: THREE.MeshStandardMaterial;
  carBurgundy: THREE.MeshStandardMaterial;
  carNavy: THREE.MeshStandardMaterial;
  carForest: THREE.MeshStandardMaterial;
  bikeFrame: THREE.MeshStandardMaterial;
  riderSkin: THREE.MeshStandardMaterial;
  jerseyCoral: THREE.MeshStandardMaterial;
  jerseyTeal: THREE.MeshStandardMaterial;
  helmetYellow: THREE.MeshStandardMaterial;
  helmetCyan: THREE.MeshStandardMaterial;
  boatWhite: THREE.MeshStandardMaterial;
  bavarianBlue: THREE.MeshStandardMaterial;
  navyStripe: THREE.MeshStandardMaterial;
  teakDeck: THREE.MeshStandardMaterial;
  sailWhite: THREE.MeshStandardMaterial;
  wakeFoam: THREE.MeshBasicMaterial;
}

interface SharedGeometries {
  unitBox: THREE.BoxGeometry;
  wheelTire: THREE.CylinderGeometry;
  wheelRim: THREE.CylinderGeometry;
  lightLens: THREE.BoxGeometry;
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(from: number, to: number, t: number): number {
  return wrapAngle(from + wrapAngle(to - from) * t);
}

function createSharedMaterials(): SharedMaterials {
  const mk = (
    hex: number,
    roughness = 0.55,
    metalness = 0.08,
    extra?: Partial<THREE.MeshStandardMaterialParameters>
  ): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color().setHex(hex),
      roughness,
      metalness,
      ...extra,
    });

  return {
    headlight: mk(0xfff4d2, 0.25, 0.1, {
      emissive: new THREE.Color().setHex(0xffe8a3),
      emissiveIntensity: 0.2,
    }),
    taillight: mk(0xd92626, 0.3, 0.1, {
      emissive: new THREE.Color().setHex(0xff2a2a),
      emissiveIntensity: 0.35,
    }),
    beacon: mk(0xff9800, 0.2, 0.1, {
      emissive: new THREE.Color().setHex(0xff8c00),
      emissiveIntensity: 0.4,
    }),
    ferryWindowGlow: mk(0xffd78a, 0.3, 0.05, {
      emissive: new THREE.Color().setHex(0xffbe55),
      emissiveIntensity: 0.08,
    }),
    tire: mk(0x202226, 0.85, 0.05),
    silverRim: mk(0xd4dae0, 0.35, 0.65),
    orangeRim: mk(0xe85d1a, 0.42, 0.25),
    darkGlass: mk(0x1b2634, 0.18, 0.35),
    charcoal: mk(0x282c34, 0.72, 0.15),
    tractorGreen: mk(0x2f843a, 0.48, 0.18),
    woodBrown: mk(0x8e5b2e, 0.78, 0.04),
    hayGold: mk(0xe0b243, 0.92, 0.0),
    postYellow: mk(0xfacc15, 0.42, 0.14),
    carSilver: mk(0xc5cdd6, 0.32, 0.55),
    carBurgundy: mk(0x8a1c2e, 0.36, 0.32),
    carNavy: mk(0x1f3b63, 0.36, 0.32),
    carForest: mk(0x24543a, 0.38, 0.28),
    bikeFrame: mk(0x2563eb, 0.3, 0.55),
    riderSkin: mk(0xf0c29e, 0.68, 0.0),
    jerseyCoral: mk(0xf97316, 0.62, 0.04),
    jerseyTeal: mk(0x06b6d4, 0.62, 0.04),
    helmetYellow: mk(0xfde047, 0.35, 0.12),
    helmetCyan: mk(0x38bdf8, 0.35, 0.12),
    boatWhite: mk(0xf5f7fa, 0.36, 0.12),
    bavarianBlue: mk(0x0077c8, 0.38, 0.18),
    navyStripe: mk(0x162d4c, 0.4, 0.2),
    teakDeck: mk(0xa87644, 0.76, 0.05),
    sailWhite: mk(0xfdfcf8, 0.65, 0.02, { side: THREE.DoubleSide }),
    wakeFoam: new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHex(0xf0f8ff),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
}

function createSharedGeometries(): SharedGeometries {
  const wheelTire = new THREE.CylinderGeometry(1, 1, 1, 14);
  wheelTire.rotateZ(Math.PI / 2);

  const wheelRim = new THREE.CylinderGeometry(0.58, 0.58, 1.04, 10);
  wheelRim.rotateZ(Math.PI / 2);

  return {
    unitBox: new THREE.BoxGeometry(1, 1, 1),
    wheelTire,
    wheelRim,
    lightLens: new THREE.BoxGeometry(0.24, 0.14, 0.06),
  };
}

function makeWheel(
  radius: number,
  width: number,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  geos: SharedGeometries
): THREE.Group {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(geos.wheelTire, tireMat);
  tire.scale.set(width, radius, radius);
  tire.castShadow = true;
  g.add(tire);

  const rim = new THREE.Mesh(geos.wheelRim, rimMat);
  rim.scale.set(width, radius, radius);
  g.add(rim);
  return g;
}

function addBox(
  parent: THREE.Object3D,
  geo: THREE.BoxGeometry,
  mat: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  castShadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function buildRouteFromPoints(name: string, rawPts: [number, number][]): RoadRoute | null {
  const pts: [number, number][] = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (pts.length === 0) {
      pts.push([p[0], p[1]]);
    } else {
      const prev = pts[pts.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 0.5) {
        pts.push([p[0], p[1]]);
      }
    }
  }
  if (pts.length < 2) return null;

  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cumDist.push(total);
  }
  if (total < MIN_ROUTE_LENGTH_M) return null;

  const midIdx = Math.floor(pts.length / 2);
  return {
    name,
    pts,
    cumDist,
    totalLength: total,
    midX: pts[midIdx][0],
    midZ: pts[midIdx][1],
  };
}

function extractRoadRoutes(): RoadRoute[] {
  const pad = 35;
  const minX = OSM_DATA.meta.minX + pad;
  const maxX = OSM_DATA.meta.maxX - pad;
  const minZ = OSM_DATA.meta.minZ + pad;
  const maxZ = OSM_DATA.meta.maxZ - pad;
  const inBounds = (p: [number, number]): boolean =>
    p[0] >= minX && p[0] <= maxX && p[1] >= minZ && p[1] <= maxZ;

  const candidates: RoadRoute[] = [];
  for (const road of OSM_DATA.roads) {
    if (!PAVED_ROAD_TYPES.has(road.hw) || road.pts.length < 2) continue;
    let chunk: [number, number][] = [];
    for (const p of road.pts) {
      if (inBounds(p)) {
        chunk.push(p);
      } else {
        if (chunk.length >= 2) {
          const built = buildRouteFromPoints(road.name || road.hw, chunk);
          if (built) candidates.push(built);
        }
        chunk = [];
      }
    }
    if (chunk.length >= 2) {
      const built = buildRouteFromPoints(road.name || road.hw, chunk);
      if (built) candidates.push(built);
    }
  }

  // Fallback if clipped candidates ever came up empty
  if (candidates.length === 0) {
    for (const road of OSM_DATA.roads) {
      if (!PAVED_ROAD_TYPES.has(road.hw) || road.pts.length < 2) continue;
      const built = buildRouteFromPoints(road.name || road.hw, road.pts);
      if (built) candidates.push(built);
    }
  }

  candidates.sort((a, b) => b.totalLength - a.totalLength);

  // Pick up to MAX_ROUTES geographically distinct long routes first
  const selected: RoadRoute[] = [];
  for (const cand of candidates) {
    if (selected.length >= MAX_ROUTES) break;
    const tooClose = selected.some(
      (s) => Math.hypot(s.midX - cand.midX, s.midZ - cand.midZ) < 220
    );
    if (!tooClose) selected.push(cand);
  }

  // Fill remaining slots if fewer than MAX_ROUTES passed spatial separation
  if (selected.length < MAX_ROUTES) {
    for (const cand of candidates) {
      if (selected.length >= MAX_ROUTES) break;
      if (!selected.includes(cand)) selected.push(cand);
    }
  }

  if (selected.length === 0) {
    const fallback = buildRouteFromPoints('fallback', [
      [0, -200],
      [0, 200],
    ]);
    if (fallback) selected.push(fallback);
  }

  return selected;
}

function sampleRoutePoint(
  route: RoadRoute,
  s: number,
  outPos: { x: number; z: number },
  outSegTan?: { x: number; z: number }
): void {
  const clampedS = Math.max(0, Math.min(route.totalLength, s));
  const { cumDist, pts } = route;

  let lo = 0;
  let hi = cumDist.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumDist[mid] <= clampedS) lo = mid;
    else hi = mid;
  }

  const segStart = cumDist[lo];
  const segLen = Math.max(1e-4, cumDist[lo + 1] - segStart);
  const t = (clampedS - segStart) / segLen;
  const p0 = pts[lo];
  const p1 = pts[lo + 1];
  outPos.x = p0[0] + (p1[0] - p0[0]) * t;
  outPos.z = p0[1] + (p1[1] - p0[1]) * t;

  if (outSegTan) {
    const dx = p1[0] - p0[0];
    const dz = p1[1] - p0[1];
    const len = Math.max(1e-4, Math.hypot(dx, dz));
    outSegTan.x = dx / len;
    outSegTan.z = dz / len;
  }
}

const _sampleA = { x: 0, z: 0 };
const _sampleB = { x: 0, z: 0 };
const _sampleCenter = { x: 0, z: 0 };

function sampleRouteFrame(
  route: RoadRoute,
  s: number,
  dir: 1 | -1,
  outCenter: { x: number; z: number },
  outFwd: { x: number; z: number }
): void {
  sampleRoutePoint(route, s, _sampleCenter);
  outCenter.x = _sampleCenter.x;
  outCenter.z = _sampleCenter.z;

  const sBack = Math.max(0, s - ROUTE_SMOOTH_WINDOW_M);
  const sAhead = Math.min(route.totalLength, s + ROUTE_SMOOTH_WINDOW_M);
  sampleRoutePoint(route, sBack, _sampleA);
  sampleRoutePoint(route, sAhead, _sampleB);

  const dx = (_sampleB.x - _sampleA.x) * dir;
  const dz = (_sampleB.z - _sampleA.z) * dir;
  const len = Math.max(1e-4, Math.hypot(dx, dz));
  outFwd.x = dx / len;
  outFwd.z = dz / len;
}

function buildTractorWithWagon(
  mats: SharedMaterials,
  geos: SharedGeometries
): {
  root: THREE.Group;
  trailer: THREE.Group;
  wheels: THREE.Object3D[];
  trailerWheels: THREE.Object3D[];
  beaconMesh: THREE.Mesh;
} {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  // Chassis & green hood (-Z is front)
  addBox(root, geos.unitBox, mats.charcoal, 1.15, 0.36, 3.0, 0, 0.58, -0.05);
  addBox(root, geos.unitBox, mats.tractorGreen, 1.06, 0.72, 1.65, 0, 1.12, -0.82);
  addBox(root, geos.unitBox, mats.charcoal, 0.96, 0.45, 0.08, 0, 1.06, -1.66);

  // Exhaust pipe
  const exhaust = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.065, 0.95, 8),
    mats.charcoal
  );
  exhaust.position.set(0.42, 1.72, -1.1);
  exhaust.castShadow = true;
  root.add(exhaust);

  // Black cab frame + tinted glass + green roof cap
  addBox(root, geos.unitBox, mats.charcoal, 1.38, 1.25, 1.28, 0, 1.44, 0.58);
  addBox(root, geos.unitBox, mats.darkGlass, 1.24, 0.72, 1.14, 0, 1.6, 0.58, false);
  addBox(root, geos.unitBox, mats.tractorGreen, 1.46, 0.16, 1.38, 0, 2.12, 0.58);

  // Flashing amber roof beacon
  const beaconMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 0.2, 10),
    mats.beacon
  );
  beaconMesh.position.set(0, 2.3, 0.58);
  root.add(beaconMesh);

  // Front headlights & rear fenders
  addBox(root, geos.lightLens, mats.headlight, 0.22, 0.14, 0.06, -0.34, 0.98, -1.68, false);
  addBox(root, geos.lightLens, mats.headlight, 0.22, 0.14, 0.06, 0.34, 0.98, -1.68, false);
  addBox(root, geos.unitBox, mats.tractorGreen, 0.44, 0.14, 1.1, -0.78, 1.16, 0.75);
  addBox(root, geos.unitBox, mats.tractorGreen, 0.44, 0.14, 1.1, 0.78, 1.16, 0.75);

  // Big orange/silver rear wheels + smaller front wheels
  const wheels: THREE.Object3D[] = [];
  const rearR = 0.68;
  const frontR = 0.42;
  const wRL = makeWheel(rearR, 0.4, mats.tire, mats.orangeRim, geos);
  wRL.position.set(-0.82, rearR, 0.8);
  const wRR = makeWheel(rearR, 0.4, mats.tire, mats.orangeRim, geos);
  wRR.position.set(0.82, rearR, 0.8);
  const wFL = makeWheel(frontR, 0.28, mats.tire, mats.silverRim, geos);
  wFL.position.set(-0.74, frontR, -1.18);
  const wFR = makeWheel(frontR, 0.28, mats.tire, mats.silverRim, geos);
  wFR.position.set(0.74, frontR, -1.18);
  wheels.push(wRL, wRR, wFL, wFR);
  root.add(wRL, wRR, wFL, wFR);

  // Articulated Wooden Hay Wagon pivoted at rear hitch (0, 0, +1.55)
  const trailer = new THREE.Group();
  trailer.rotation.order = 'YXZ';
  trailer.position.set(0, 0, 1.55);
  root.add(trailer);

  // Hitch drawbar
  addBox(trailer, geos.unitBox, mats.charcoal, 0.12, 0.1, 1.25, 0, 0.5, 0.62);
  // Wagon chassis & wooden deck
  addBox(trailer, geos.unitBox, mats.charcoal, 1.45, 0.18, 3.6, 0, 0.66, 2.9);
  addBox(trailer, geos.unitBox, mats.woodBrown, 1.88, 0.14, 3.7, 0, 0.82, 2.9);
  // Slatted wooden side & end rails
  addBox(trailer, geos.unitBox, mats.woodBrown, 0.08, 0.62, 3.66, -0.9, 1.18, 2.9);
  addBox(trailer, geos.unitBox, mats.woodBrown, 0.08, 0.62, 3.66, 0.9, 1.18, 2.9);
  addBox(trailer, geos.unitBox, mats.woodBrown, 1.86, 0.62, 0.08, 0, 1.18, 1.09);
  addBox(trailer, geos.unitBox, mats.woodBrown, 1.86, 0.62, 0.08, 0, 1.18, 4.71);

  // Loaded golden hay bales (2 layers)
  addBox(trailer, geos.unitBox, mats.hayGold, 0.78, 0.52, 1.02, -0.42, 1.14, 1.85);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.78, 0.52, 1.02, 0.42, 1.14, 1.85);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.78, 0.52, 1.02, -0.42, 1.14, 2.95);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.78, 0.52, 1.02, 0.42, 1.14, 2.95);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.78, 0.52, 1.02, -0.42, 1.14, 4.02);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.78, 0.52, 1.02, 0.42, 1.14, 4.02);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.82, 0.48, 1.05, 0, 1.62, 2.35);
  addBox(trailer, geos.unitBox, mats.hayGold, 0.82, 0.48, 1.05, 0, 1.62, 3.5);

  // Trailer taillights
  addBox(trailer, geos.lightLens, mats.taillight, 0.2, 0.12, 0.06, -0.7, 0.78, 4.76, false);
  addBox(trailer, geos.lightLens, mats.taillight, 0.2, 0.12, 0.06, 0.7, 0.78, 4.76, false);

  // 4 wagon wheels
  const trailerWheels: THREE.Object3D[] = [];
  const twR = 0.36;
  const twPositions: [number, number][] = [
    [-0.86, 1.65],
    [0.86, 1.65],
    [-0.86, 4.1],
    [0.86, 4.1],
  ];
  for (const [wx, wz] of twPositions) {
    const tw = makeWheel(twR, 0.24, mats.tire, mats.silverRim, geos);
    tw.position.set(wx, twR, wz);
    trailerWheels.push(tw);
    trailer.add(tw);
  }

  return { root, trailer, wheels, trailerWheels, beaconMesh };
}

function buildPostVan(
  mats: SharedMaterials,
  geos: SharedGeometries
): { root: THREE.Group; wheels: THREE.Object3D[] } {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  // Lower bumper & chassis
  addBox(root, geos.unitBox, mats.charcoal, 1.88, 0.24, 4.68, 0, 0.36, 0);
  // Main boxy yellow cargo body
  addBox(root, geos.unitBox, mats.postYellow, 1.86, 1.56, 3.55, 0, 1.24, 0.52);
  // Front cab nose
  addBox(root, geos.unitBox, mats.postYellow, 1.84, 0.92, 1.08, 0, 0.92, -1.75);
  // Angled cab roof & windshield
  addBox(root, geos.unitBox, mats.postYellow, 1.8, 0.64, 0.9, 0, 1.68, -1.48);
  const windshield = addBox(
    root,
    geos.unitBox,
    mats.darkGlass,
    1.62,
    0.58,
    0.08,
    0,
    1.54,
    -1.94,
    false
  );
  windshield.rotation.x = -0.36;

  // Subtle dark side stripe
  addBox(root, geos.unitBox, mats.charcoal, 1.89, 0.14, 3.4, 0, 0.88, 0.52, false);
  // Cab side windows
  addBox(root, geos.unitBox, mats.darkGlass, 1.84, 0.44, 0.72, 0, 1.54, -1.5, false);

  // Headlights & red taillights
  addBox(root, geos.lightLens, mats.headlight, 0.28, 0.16, 0.06, -0.66, 0.72, -2.31, false);
  addBox(root, geos.lightLens, mats.headlight, 0.28, 0.16, 0.06, 0.66, 0.72, -2.31, false);
  addBox(root, geos.lightLens, mats.taillight, 0.22, 0.26, 0.06, -0.76, 0.88, 2.31, false);
  addBox(root, geos.lightLens, mats.taillight, 0.22, 0.26, 0.06, 0.76, 0.88, 2.31, false);

  const wheels: THREE.Object3D[] = [];
  const r = 0.36;
  const wheelCoords: [number, number][] = [
    [-0.9, -1.48],
    [0.9, -1.48],
    [-0.9, 1.48],
    [0.9, 1.48],
  ];
  for (const [wx, wz] of wheelCoords) {
    const w = makeWheel(r, 0.24, mats.tire, mats.silverRim, geos);
    w.position.set(wx, r, wz);
    wheels.push(w);
    root.add(w);
  }

  return { root, wheels };
}

function buildVillageCar(
  mats: SharedMaterials,
  geos: SharedGeometries,
  bodyMat: THREE.MeshStandardMaterial
): { root: THREE.Group; wheels: THREE.Object3D[] } {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  // Lower trim & bumpers
  addBox(root, geos.unitBox, mats.charcoal, 1.78, 0.2, 4.08, 0, 0.32, 0);
  // Lower body shell
  addBox(root, geos.unitBox, bodyMat, 1.76, 0.56, 3.98, 0, 0.68, 0);
  // Cabin & roof (estate/hatchback silhouette)
  addBox(root, geos.unitBox, bodyMat, 1.56, 0.54, 2.08, 0, 1.2, 0.26);
  // Side & rear glass
  addBox(root, geos.unitBox, mats.darkGlass, 1.59, 0.42, 1.88, 0, 1.18, 0.26, false);

  // Angled front windshield & rear hatch glass
  const frontGlass = addBox(
    root,
    geos.unitBox,
    mats.darkGlass,
    1.46,
    0.58,
    0.08,
    0,
    1.16,
    -0.84,
    false
  );
  frontGlass.rotation.x = -0.68;

  const rearGlass = addBox(
    root,
    geos.unitBox,
    mats.darkGlass,
    1.44,
    0.5,
    0.08,
    0,
    1.18,
    1.36,
    false
  );
  rearGlass.rotation.x = 0.55;

  // Headlights & red taillights
  addBox(root, geos.lightLens, mats.headlight, 0.26, 0.14, 0.06, -0.62, 0.68, -2.01, false);
  addBox(root, geos.lightLens, mats.headlight, 0.26, 0.14, 0.06, 0.62, 0.68, -2.01, false);
  addBox(root, geos.lightLens, mats.taillight, 0.26, 0.14, 0.06, -0.62, 0.72, 2.01, false);
  addBox(root, geos.lightLens, mats.taillight, 0.26, 0.14, 0.06, 0.62, 0.72, 2.01, false);

  const wheels: THREE.Object3D[] = [];
  const r = 0.32;
  const wheelCoords: [number, number][] = [
    [-0.84, -1.24],
    [0.84, -1.24],
    [-0.84, 1.24],
    [0.84, 1.24],
  ];
  for (const [wx, wz] of wheelCoords) {
    const w = makeWheel(r, 0.22, mats.tire, mats.silverRim, geos);
    w.position.set(wx, r, wz);
    wheels.push(w);
    root.add(w);
  }

  return { root, wheels };
}

function buildCyclist(
  mats: SharedMaterials,
  geos: SharedGeometries,
  jerseyMat: THREE.MeshStandardMaterial,
  helmetMat: THREE.MeshStandardMaterial
): {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
} {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  const r = 0.34;
  const wheelGeo = new THREE.TorusGeometry(r - 0.02, 0.03, 8, 18);
  wheelGeo.rotateY(Math.PI / 2);

  const frontWheel = new THREE.Mesh(wheelGeo, mats.tire);
  frontWheel.position.set(0, r, -0.56);
  frontWheel.castShadow = true;
  const rearWheel = new THREE.Mesh(wheelGeo, mats.tire);
  rearWheel.position.set(0, r, 0.56);
  rearWheel.castShadow = true;

  // Crossbar spokes so wheel rotation is clearly visible
  const spokeMat = mats.silverRim;
  const spokeGeo = new THREE.BoxGeometry(0.015, r * 1.75, 0.02);
  for (const w of [frontWheel, rearWheel]) {
    const s1 = new THREE.Mesh(spokeGeo, spokeMat);
    const s2 = new THREE.Mesh(spokeGeo, spokeMat);
    s2.rotation.x = Math.PI / 2;
    w.add(s1, s2);
  }
  root.add(frontWheel, rearWheel);

  // Sporty road bike frame
  const topTube = addBox(root, geos.unitBox, mats.bikeFrame, 0.045, 0.045, 0.64, 0, 0.82, -0.02);
  topTube.rotation.x = 0.08;
  const downTube = addBox(root, geos.unitBox, mats.bikeFrame, 0.045, 0.045, 0.72, 0, 0.58, -0.14);
  downTube.rotation.x = -0.68;
  const seatTube = addBox(root, geos.unitBox, mats.bikeFrame, 0.045, 0.56, 0.045, 0, 0.68, 0.14);
  seatTube.rotation.x = 0.25;
  const fork = addBox(root, geos.unitBox, mats.bikeFrame, 0.06, 0.56, 0.045, 0, 0.58, -0.46);
  fork.rotation.x = 0.28;
  // Drop handlebars & saddle
  addBox(root, geos.unitBox, mats.charcoal, 0.42, 0.035, 0.06, 0, 0.9, -0.42);
  addBox(root, geos.unitBox, mats.charcoal, 0.14, 0.06, 0.24, 0, 0.96, 0.22);

  // Rider torso leaning forward
  const torso = addBox(root, geos.unitBox, jerseyMat, 0.34, 0.52, 0.22, 0, 1.24, 0.08);
  torso.rotation.x = -0.45;
  // Arms reaching handlebars
  const armL = addBox(root, geos.unitBox, jerseyMat, 0.08, 0.44, 0.08, -0.17, 1.15, -0.22);
  armL.rotation.x = 0.82;
  const armR = addBox(root, geos.unitBox, jerseyMat, 0.08, 0.44, 0.08, 0.17, 1.15, -0.22);
  armR.rotation.x = 0.82;

  // Head & helmet
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), mats.riderSkin);
  head.position.set(0, 1.54, -0.12);
  head.castShadow = true;
  root.add(head);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.135, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
    helmetMat
  );
  helmet.position.set(0, 1.56, -0.12);
  helmet.castShadow = true;
  root.add(helmet);

  // Pedaling legs pivoted at hip height
  const makeLeg = (sideX: number): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(sideX, 0.96, 0.18);
    addBox(legPivot, geos.unitBox, mats.charcoal, 0.1, 0.28, 0.1, 0, -0.14, -0.04);
    addBox(legPivot, geos.unitBox, mats.riderSkin, 0.085, 0.26, 0.085, 0, -0.36, -0.02);
    root.add(legPivot);
    return legPivot;
  };
  const leftLeg = makeLeg(-0.12);
  const rightLeg = makeLeg(0.12);

  return { root, wheels: [frontWheel, rearWheel], leftLeg, rightLeg };
}

function buildExcursionFerry(
  mats: SharedMaterials,
  geos: SharedGeometries
): {
  root: THREE.Group;
  wakeMesh: THREE.Group;
} {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  // Sleek pointed 22m x 5.2m hull in 2D Shape; rotateX(-PI/2) aligns +y bow to -Z
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 11.0);
  hullShape.lineTo(2.05, 6.2);
  hullShape.lineTo(2.6, 1.2);
  hullShape.lineTo(2.6, -9.2);
  hullShape.lineTo(2.05, -11.0);
  hullShape.lineTo(-2.05, -11.0);
  hullShape.lineTo(-2.6, -9.2);
  hullShape.lineTo(-2.6, 1.2);
  hullShape.lineTo(-2.05, 6.2);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.55,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.translate(0, -0.35, 0);

  const hull = new THREE.Mesh(hullGeo, mats.boatWhite);
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  // Bavarian-blue waterline stripe hugging the pointed hull
  const stripeGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.34,
    bevelEnabled: false,
  });
  stripeGeo.rotateX(-Math.PI / 2);
  stripeGeo.scale(1.016, 1, 1.008);
  stripeGeo.translate(0, 0.14, 0);
  const stripe = new THREE.Mesh(stripeGeo, mats.bavarianBlue);
  root.add(stripe);

  // Main deck surface
  const deckGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.1,
    bevelEnabled: false,
  });
  deckGeo.rotateX(-Math.PI / 2);
  deckGeo.scale(0.95, 1, 0.96);
  deckGeo.translate(0, 1.24, 0);
  const deck = new THREE.Mesh(deckGeo, mats.teakDeck);
  deck.receiveShadow = true;
  root.add(deck);

  const box = geos.unitBox;

  // Lower passenger cabin with dark panoramic windows + warm night interior glow
  addBox(root, box, mats.boatWhite, 4.1, 2.05, 13.6, 0, 2.3, 0.9);
  addBox(root, box, mats.darkGlass, 4.16, 0.92, 11.4, 0, 2.42, 0.6, false);
  addBox(root, box, mats.ferryWindowGlow, 4.18, 0.72, 10.8, 0, 2.4, 0.6, false);

  // Upper open sun-deck
  addBox(root, box, mats.boatWhite, 4.35, 0.18, 14.4, 0, 3.38, 0.9);
  addBox(root, box, mats.teakDeck, 4.05, 0.06, 13.8, 0, 3.49, 0.9);

  // Sun-deck railings (white posts + blue top rail)
  addBox(root, box, mats.bavarianBlue, 0.08, 0.08, 13.8, -2.06, 4.05, 0.9, false);
  addBox(root, box, mats.bavarianBlue, 0.08, 0.08, 13.8, 2.06, 4.05, 0.9, false);
  addBox(root, box, mats.bavarianBlue, 4.2, 0.08, 0.08, 0, 4.05, 7.8, false);
  addBox(root, box, mats.bavarianBlue, 4.2, 0.08, 0.08, 0, 4.05, -6.0, false);
  for (let pz = -6.0; pz <= 7.8; pz += 2.3) {
    addBox(root, box, mats.boatWhite, 0.07, 0.56, 0.07, -2.06, 3.76, pz, false);
    addBox(root, box, mats.boatWhite, 0.07, 0.56, 0.07, 2.06, 3.76, pz, false);
  }

  // Sun-deck benches
  for (const bz of [1.2, 3.8, 6.1]) {
    addBox(root, box, mats.teakDeck, 1.1, 0.34, 0.55, -1.1, 3.68, bz);
    addBox(root, box, mats.teakDeck, 1.1, 0.34, 0.55, 1.1, 3.68, bz);
  }

  // Elevated wheelhouse forward
  addBox(root, box, mats.boatWhite, 3.0, 1.45, 3.1, 0, 4.2, -3.5);
  addBox(root, box, mats.darkGlass, 3.06, 0.62, 2.65, 0, 4.4, -3.65, false);
  addBox(root, box, mats.ferryWindowGlow, 3.08, 0.44, 2.4, 0, 4.4, -3.65, false);
  addBox(root, box, mats.bavarianBlue, 3.25, 0.14, 3.35, 0, 4.98, -3.5);

  // Tall Bavarian-blue & white funnel aft
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.56, 2.2, 12),
    mats.boatWhite
  );
  funnel.position.set(0, 4.55, 4.2);
  funnel.castShadow = true;
  root.add(funnel);

  const funnelBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.51, 0.65, 12),
    mats.bavarianBlue
  );
  funnelBand.position.set(0, 5.2, 4.2);
  root.add(funnelBand);

  // Flat trailing white V-wake behind stern (+Z)
  const wakeMesh = new THREE.Group();
  const wakeArmGeo = new THREE.PlaneGeometry(1.15, 16.5);
  wakeArmGeo.rotateX(-Math.PI / 2);

  const leftWake = new THREE.Mesh(wakeArmGeo, mats.wakeFoam);
  leftWake.position.set(-2.9, 0.16, 19.2);
  leftWake.rotation.y = 0.29;
  const rightWake = new THREE.Mesh(wakeArmGeo, mats.wakeFoam);
  rightWake.position.set(2.9, 0.16, 19.2);
  rightWake.rotation.y = -0.29;
  const centerWash = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 11.0), mats.wakeFoam);
  centerWash.rotation.x = -Math.PI / 2;
  centerWash.position.set(0, 0.15, 16.5);

  wakeMesh.add(leftWake, rightWake, centerWash);
  root.add(wakeMesh);

  return { root, wakeMesh };
}

function buildSailingYacht(mats: SharedMaterials, geos: SharedGeometries): THREE.Group {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  // ~8m pointed white hull; rotateX(-PI/2) puts bow at -Z
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 4.1);
  hullShape.lineTo(0.88, 1.8);
  hullShape.lineTo(1.15, -0.8);
  hullShape.lineTo(0.95, -3.5);
  hullShape.lineTo(0.65, -4.0);
  hullShape.lineTo(-0.65, -4.0);
  hullShape.lineTo(-0.95, -3.5);
  hullShape.lineTo(-1.15, -0.8);
  hullShape.lineTo(-0.88, 1.8);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.9,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.translate(0, -0.22, 0);

  const hull = new THREE.Mesh(hullGeo, mats.boatWhite);
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  // Navy stripe along waterline
  const stripeGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.2,
    bevelEnabled: false,
  });
  stripeGeo.rotateX(-Math.PI / 2);
  stripeGeo.scale(1.02, 1, 1.01);
  stripeGeo.translate(0, 0.28, 0);
  root.add(new THREE.Mesh(stripeGeo, mats.navyStripe));

  // Teak deck & low coachroof
  const box = geos.unitBox;
  addBox(root, box, mats.teakDeck, 1.5, 0.08, 5.4, 0, 0.72, 0.2);
  addBox(root, box, mats.boatWhite, 1.25, 0.42, 2.3, 0, 0.95, -0.15);
  addBox(root, box, mats.darkGlass, 1.28, 0.18, 1.55, 0, 1.02, -0.15, false);

  // Tall mast & boom
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.085, 8.6, 8),
    mats.silverRim
  );
  mast.position.set(0, 5.0, -0.45);
  mast.castShadow = true;
  root.add(mast);

  const boom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.055, 3.6, 8),
    mats.silverRim
  );
  boom.rotation.x = Math.PI / 2;
  boom.position.set(0, 1.72, 1.35);
  root.add(boom);

  // Triangular white mainsail (with subtle wind curve offset)
  const mainSailGeo = new THREE.BufferGeometry();
  mainSailGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        0, 9.1, -0.42,
        0.16, 1.78, -0.42,
        0.22, 1.78, 3.05,
      ]),
      3
    )
  );
  mainSailGeo.computeVertexNormals();
  const mainSail = new THREE.Mesh(mainSailGeo, mats.sailWhite);
  mainSail.castShadow = true;
  root.add(mainSail);

  // Triangular white jib
  const jibGeo = new THREE.BufferGeometry();
  jibGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        0, 8.2, -0.52,
        0.14, 1.15, -3.85,
        0.18, 1.32, -0.75,
      ]),
      3
    )
  );
  jibGeo.computeVertexNormals();
  const jibSail = new THREE.Mesh(jibGeo, mats.sailWhite);
  jibSail.castShadow = true;
  root.add(jibSail);

  return root;
}

export class BavarianTrafficSystem {
  private readonly scene: THREE.Scene;
  private readonly mats: SharedMaterials;
  private readonly geos: SharedGeometries;
  private readonly routes: RoadRoute[];
  private readonly vehicles: RoadVehicle[] = [];

  private readonly ferry: {
    root: THREE.Group;
    wakeMesh: THREE.Group;
    s: number;
    speed: number;
    loopLength: number;
  };

  private readonly yachts: {
    root: THREE.Group;
    mode: 'figure8' | 'ellipse';
    phase: number;
    speed: number;
    heelSign: number;
    zCenter: number;
    zAmp: number;
  }[] = [];

  // Reusable scratch objects (zero per-frame allocations)
  private readonly _center = { x: 0, z: 0 };
  private readonly _fwd = { x: 0, z: 0 };
  private readonly _boatPos = { x: 0, z: 0 };
  private readonly _boatAhead = { x: 0, z: 0 };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.mats = createSharedMaterials();
    this.geos = createSharedGeometries();
    this.routes = extractRoadRoutes();

    this.spawnRoadVehicles();
    this.ferry = this.spawnFerry();
    this.spawnYachts();
  }

  private spawnRoadVehicles(): void {
    const specs: {
      kind: VehicleKind;
      speedMin: number;
      speedMax: number;
      carMat?: THREE.MeshStandardMaterial;
      jerseyMat?: THREE.MeshStandardMaterial;
      helmetMat?: THREE.MeshStandardMaterial;
    }[] = [
      { kind: 'tractor', speedMin: 18 / 3.6, speedMax: 22 / 3.6 },
      { kind: 'van', speedMin: 36 / 3.6, speedMax: 42 / 3.6 },
      { kind: 'car', speedMin: 38 / 3.6, speedMax: 46 / 3.6, carMat: this.mats.carSilver },
      { kind: 'cyclist', speedMin: 16 / 3.6, speedMax: 20 / 3.6, jerseyMat: this.mats.jerseyCoral, helmetMat: this.mats.helmetYellow },
      { kind: 'car', speedMin: 38 / 3.6, speedMax: 46 / 3.6, carMat: this.mats.carBurgundy },
      { kind: 'tractor', speedMin: 18 / 3.6, speedMax: 22 / 3.6 },
      { kind: 'car', speedMin: 38 / 3.6, speedMax: 46 / 3.6, carMat: this.mats.carNavy },
      { kind: 'van', speedMin: 36 / 3.6, speedMax: 42 / 3.6 },
      { kind: 'car', speedMin: 38 / 3.6, speedMax: 46 / 3.6, carMat: this.mats.carForest },
      { kind: 'cyclist', speedMin: 16 / 3.6, speedMax: 20 / 3.6, jerseyMat: this.mats.jerseyTeal, helmetMat: this.mats.helmetCyan },
    ];

    const routeCount = this.routes.length;
    const perRouteSlots = new Array<number>(routeCount).fill(0);

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const routeIdx = i % routeCount;
      const route = this.routes[routeIdx];
      const slot = perRouteSlots[routeIdx]++;
      const dir: 1 | -1 = slot % 2 === 0 ? 1 : -1;

      // Distribute vehicles cleanly along the route away from ends
      const frac = 0.14 + ((slot * 0.29 + (i * 0.07)) % 0.72);
      const s = route.totalLength * frac;
      const baseSpeed = spec.speedMin + ((i * 0.37) % 1) * (spec.speedMax - spec.speedMin);

      sampleRouteFrame(route, s, dir, this._center, this._fwd);
      const rightX = -this._fwd.z;
      const rightZ = this._fwd.x;
      const posX = this._center.x + rightX * RIGHT_LANE_OFFSET_M;
      const posZ = this._center.z + rightZ * RIGHT_LANE_OFFSET_M;
      const posY = getDrivableGroundY(posX, posZ);
      const yaw = Math.atan2(-this._fwd.x, -this._fwd.z);

      let vehicle: RoadVehicle;
      if (spec.kind === 'tractor') {
        const built = buildTractorWithWagon(this.mats, this.geos);
        built.root.position.set(posX, posY, posZ);
        built.root.rotation.y = yaw;
        this.scene.add(built.root);
        vehicle = {
          kind: 'tractor',
          root: built.root,
          wheels: built.wheels,
          wheelRadius: 0.56,
          routeIdx,
          s,
          dir,
          baseSpeed,
          currentSpeed: baseSpeed,
          inUturn: false,
          uturnProgress: 0,
          uturnEndDir: dir,
          uturnPosX: posX,
          uturnPosZ: posZ,
          uturnTanX: this._fwd.x,
          uturnTanZ: this._fwd.z,
          uturnRightX: rightX,
          uturnRightZ: rightZ,
          posX,
          posY,
          posZ,
          fwdX: this._fwd.x,
          fwdZ: this._fwd.z,
          yaw,
          trailer: built.trailer,
          trailerWheels: built.trailerWheels,
          trailerWheelRadius: 0.36,
          trailerWorldYaw: yaw,
          beaconMesh: built.beaconMesh,
          beaconPhase: i * 1.3,
        };
      } else if (spec.kind === 'van') {
        const built = buildPostVan(this.mats, this.geos);
        built.root.position.set(posX, posY, posZ);
        built.root.rotation.y = yaw;
        this.scene.add(built.root);
        vehicle = {
          kind: 'van',
          root: built.root,
          wheels: built.wheels,
          wheelRadius: 0.36,
          routeIdx,
          s,
          dir,
          baseSpeed,
          currentSpeed: baseSpeed,
          inUturn: false,
          uturnProgress: 0,
          uturnEndDir: dir,
          uturnPosX: posX,
          uturnPosZ: posZ,
          uturnTanX: this._fwd.x,
          uturnTanZ: this._fwd.z,
          uturnRightX: rightX,
          uturnRightZ: rightZ,
          posX,
          posY,
          posZ,
          fwdX: this._fwd.x,
          fwdZ: this._fwd.z,
          yaw,
        };
      } else if (spec.kind === 'car') {
        const built = buildVillageCar(this.mats, this.geos, spec.carMat ?? this.mats.carSilver);
        built.root.position.set(posX, posY, posZ);
        built.root.rotation.y = yaw;
        this.scene.add(built.root);
        vehicle = {
          kind: 'car',
          root: built.root,
          wheels: built.wheels,
          wheelRadius: 0.32,
          routeIdx,
          s,
          dir,
          baseSpeed,
          currentSpeed: baseSpeed,
          inUturn: false,
          uturnProgress: 0,
          uturnEndDir: dir,
          uturnPosX: posX,
          uturnPosZ: posZ,
          uturnTanX: this._fwd.x,
          uturnTanZ: this._fwd.z,
          uturnRightX: rightX,
          uturnRightZ: rightZ,
          posX,
          posY,
          posZ,
          fwdX: this._fwd.x,
          fwdZ: this._fwd.z,
          yaw,
        };
      } else {
        const built = buildCyclist(
          this.mats,
          this.geos,
          spec.jerseyMat ?? this.mats.jerseyCoral,
          spec.helmetMat ?? this.mats.helmetYellow
        );
        built.root.position.set(posX, posY, posZ);
        built.root.rotation.y = yaw;
        this.scene.add(built.root);
        vehicle = {
          kind: 'cyclist',
          root: built.root,
          wheels: built.wheels,
          wheelRadius: 0.34,
          routeIdx,
          s,
          dir,
          baseSpeed,
          currentSpeed: baseSpeed,
          inUturn: false,
          uturnProgress: 0,
          uturnEndDir: dir,
          uturnPosX: posX,
          uturnPosZ: posZ,
          uturnTanX: this._fwd.x,
          uturnTanZ: this._fwd.z,
          uturnRightX: rightX,
          uturnRightZ: rightZ,
          posX,
          posY,
          posZ,
          fwdX: this._fwd.x,
          fwdZ: this._fwd.z,
          yaw,
          leftLeg: built.leftLeg,
          rightLeg: built.rightLeg,
          pedalPhase: i * 1.1,
        };
      }

      this.vehicles.push(vehicle);
    }
  }

  private spawnFerry(): {
    root: THREE.Group;
    wakeMesh: THREE.Group;
    s: number;
    speed: number;
    loopLength: number;
  } {
    const built = buildExcursionFerry(this.mats, this.geos);
    // Elongated North-South stadium loop along Starnberger See (z: -1100 to +1250)
    const straightLen = 2190;
    const turnArcLen = Math.PI * 80;
    const loopLength = straightLen * 2 + turnArcLen * 2;
    const initialS = 540;

    this.sampleFerryTrack(initialS, loopLength, this._boatPos);
    built.root.position.set(this._boatPos.x, WATER_LEVEL, this._boatPos.z);
    this.scene.add(built.root);

    return {
      root: built.root,
      wakeMesh: built.wakeMesh,
      s: initialS,
      speed: 4.2,
      loopLength,
    };
  }

  private sampleFerryTrack(s: number, loopLength: number, out: { x: number; z: number }): void {
    const straightLen = 2190; // z from -1020 to +1170
    const turnRadiusZ = 80;
    const turnArcLen = Math.PI * turnRadiusZ;
    let d = s % loopLength;
    if (d < 0) d += loopLength;

    let z = 0;
    let xOffset = -180;

    if (d < straightLen) {
      // Southbound cruise near x = shoreline - 180
      const t = d / straightLen;
      z = -1020 + t * straightLen;
      xOffset = -180;
    } else if (d < straightLen + turnArcLen) {
      // Southern turn westward to -290 (z peaks at +1250)
      const a = ((d - straightLen) / turnArcLen) * Math.PI;
      z = 1170 + Math.sin(a) * turnRadiusZ;
      xOffset = -235 + Math.cos(a) * 55;
    } else if (d < straightLen * 2 + turnArcLen) {
      // Northbound cruise near x = shoreline - 290
      const t = (d - straightLen - turnArcLen) / straightLen;
      z = 1170 - t * straightLen;
      xOffset = -290;
    } else {
      // Northern turn eastward back to -180 (z peaks at -1100)
      const a = ((d - straightLen * 2 - turnArcLen) / turnArcLen) * Math.PI;
      z = -1020 - Math.sin(a) * turnRadiusZ;
      xOffset = -235 - Math.cos(a) * 55;
    }

    const shoreX = getShorelineX(z);
    out.z = z;
    out.x = Math.min(shoreX + xOffset, shoreX - 65);
  }

  private spawnYachts(): void {
    const configs: {
      mode: 'figure8' | 'ellipse';
      phase: number;
      speed: number;
      heelSign: number;
      zCenter: number;
      zAmp: number;
    }[] = [
      { mode: 'figure8', phase: 0.4, speed: 3.3, heelSign: 1, zCenter: -220, zAmp: 620 },
      { mode: 'ellipse', phase: 2.3, speed: 3.7, heelSign: -1, zCenter: 340, zAmp: 580 },
    ];

    for (const cfg of configs) {
      const root = buildSailingYacht(this.mats, this.geos);
      this.sampleYachtCourse(cfg.mode, cfg.phase, cfg.zCenter, cfg.zAmp, this._boatPos);
      root.position.set(this._boatPos.x, WATER_LEVEL, this._boatPos.z);
      this.scene.add(root);
      this.yachts.push({ root, ...cfg });
    }
  }

  private sampleYachtCourse(
    mode: 'figure8' | 'ellipse',
    phase: number,
    zCenter: number,
    zAmp: number,
    out: { x: number; z: number }
  ): void {
    const z = zCenter + Math.sin(phase) * zAmp;
    const xOff =
      mode === 'figure8'
        ? -235 + Math.sin(phase * 2) * 120
        : -235 + Math.cos(phase) * 120;
    const shoreX = getShorelineX(z);
    out.z = z;
    out.x = Math.min(shoreX + xOff, shoreX - 65);
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3, playerSpeed: number): void {
    const stepDt = Math.min(Math.max(dt, 0), 0.1);
    if (stepDt <= 0) return;

    this.updateRoadVehicles(stepDt, elapsed, playerPos, playerSpeed);
    this.updateBoats(stepDt, elapsed);
  }

  private updateRoadVehicles(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    _playerSpeed: number
  ): void {
    // Flash shared amber tractor roof beacon
    this.mats.beacon.emissiveIntensity = 0.35 + (0.5 + 0.5 * Math.sin(elapsed * 7.5)) * 2.1;

    // 1. Evaluate yielding & advance positions
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      let shouldStop = false;
      let targetSpeed = v.inUturn ? Math.min(v.baseSpeed, 5.5) : v.baseSpeed;

      // Polite yield to player vehicle / scorpion
      const pdx = playerPos.x - v.posX;
      const pdy = playerPos.y - v.posY;
      const pdz = playerPos.z - v.posZ;
      const pDistSq = pdx * pdx + pdy * pdy + pdz * pdz;

      if (pDistSq < 6.5 * 6.5) {
        shouldStop = true;
      } else if (pDistSq < 18.0 * 18.0) {
        const horizDist = Math.hypot(pdx, pdz);
        if (horizDist > 0.001) {
          const dot = (pdx * v.fwdX + pdz * v.fwdZ) / horizDist;
          if (dot > 0.35) shouldStop = true;
        }
      }

      // Yield to other AI vehicles ahead on the same route & direction
      if (!shouldStop && !v.inUturn) {
        const route = this.routes[v.routeIdx];
        for (let j = 0; j < this.vehicles.length; j++) {
          if (i === j) continue;
          const other = this.vehicles[j];
          if (other.routeIdx !== v.routeIdx) continue;

          // Distance along route in v's travel direction
          const aheadS = (other.s - v.s) * v.dir;
          const sameDir = other.dir === v.dir;
          const minSafeGap = other.kind === 'tractor' ? 14.5 : 10.5;
          const slowGap = other.kind === 'tractor' ? 23.0 : 18.5;

          if (sameDir && aheadS > 0 && aheadS < slowGap) {
            if (aheadS < minSafeGap) {
              shouldStop = true;
              break;
            }
            targetSpeed = Math.min(targetSpeed, other.currentSpeed * 0.95);
          } else if (other.inUturn && aheadS >= -2 && aheadS < 16) {
            shouldStop = true;
            break;
          } else if (!sameDir) {
            // Avoid clipping during rare lane overlap near U-turn ends
            const dSq =
              (other.posX - v.posX) * (other.posX - v.posX) +
              (other.posZ - v.posZ) * (other.posZ - v.posZ);
            if (dSq < 4.8 * 4.8 && aheadS > 0) {
              const horiz = Math.sqrt(dSq);
              const dot =
                ((other.posX - v.posX) * v.fwdX + (other.posZ - v.posZ) * v.fwdZ) /
                Math.max(0.01, horiz);
              if (dot > 0.5) {
                shouldStop = true;
                break;
              }
            }
          }
        }
        // Keep unused reference clean in case route length checks are added
        void route;
      }

      const desiredSpeed = shouldStop ? 0 : targetSpeed;
      const rate = shouldStop ? 13.5 : 5.2;
      if (v.currentSpeed < desiredSpeed) {
        v.currentSpeed = Math.min(desiredSpeed, v.currentSpeed + rate * dt);
      } else {
        v.currentSpeed = Math.max(desiredSpeed, v.currentSpeed - rate * dt);
      }

      const route = this.routes[v.routeIdx];
      const moveDist = v.currentSpeed * dt;

      if (!v.inUturn) {
        v.s += v.dir * moveDist;
        const endMargin = 3.5;

        if (v.dir === 1 && v.s >= route.totalLength - endMargin) {
          v.s = route.totalLength - endMargin;
          sampleRouteFrame(route, v.s, 1, this._center, this._fwd);
          v.inUturn = true;
          v.uturnProgress = 0;
          v.uturnEndDir = -1;
          v.uturnPosX = this._center.x;
          v.uturnPosZ = this._center.z;
          v.uturnTanX = this._fwd.x;
          v.uturnTanZ = this._fwd.z;
          v.uturnRightX = -this._fwd.z;
          v.uturnRightZ = this._fwd.x;
        } else if (v.dir === -1 && v.s <= endMargin) {
          v.s = endMargin;
          sampleRouteFrame(route, v.s, -1, this._center, this._fwd);
          v.inUturn = true;
          v.uturnProgress = 0;
          v.uturnEndDir = 1;
          v.uturnPosX = this._center.x;
          v.uturnPosZ = this._center.z;
          v.uturnTanX = this._fwd.x;
          v.uturnTanZ = this._fwd.z;
          v.uturnRightX = -this._fwd.z;
          v.uturnRightZ = this._fwd.x;
        }
      }

      if (v.inUturn) {
        const uturnArcLen = Math.PI * 2.15;
        v.uturnProgress += moveDist / uturnArcLen;
        if (v.uturnProgress >= 1) {
          v.inUturn = false;
          v.dir = v.uturnEndDir;
          sampleRouteFrame(route, v.s, v.dir, this._center, this._fwd);
          const rx = -this._fwd.z;
          const rz = this._fwd.x;
          v.posX = this._center.x + rx * RIGHT_LANE_OFFSET_M;
          v.posZ = this._center.z + rz * RIGHT_LANE_OFFSET_M;
          v.fwdX = this._fwd.x;
          v.fwdZ = this._fwd.z;
        } else {
          const angle = v.uturnProgress * Math.PI;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          v.posX =
            v.uturnPosX +
            v.uturnRightX * (RIGHT_LANE_OFFSET_M * cosA) +
            v.uturnTanX * (UTURN_BULGE_M * sinA);
          v.posZ =
            v.uturnPosZ +
            v.uturnRightZ * (RIGHT_LANE_OFFSET_M * cosA) +
            v.uturnTanZ * (UTURN_BULGE_M * sinA);

          const dx = -RIGHT_LANE_OFFSET_M * v.uturnRightX * sinA + UTURN_BULGE_M * v.uturnTanX * cosA;
          const dz = -RIGHT_LANE_OFFSET_M * v.uturnRightZ * sinA + UTURN_BULGE_M * v.uturnTanZ * cosA;
          const dLen = Math.max(1e-4, Math.hypot(dx, dz));
          v.fwdX = dx / dLen;
          v.fwdZ = dz / dLen;
        }
      } else {
        sampleRouteFrame(route, v.s, v.dir, this._center, this._fwd);
        const rightX = -this._fwd.z;
        const rightZ = this._fwd.x;
        v.posX = this._center.x + rightX * RIGHT_LANE_OFFSET_M;
        v.posZ = this._center.z + rightZ * RIGHT_LANE_OFFSET_M;
        v.fwdX = this._fwd.x;
        v.fwdZ = this._fwd.z;
      }

      // Ground Y & smooth terrain pitch
      v.posY = getDrivableGroundY(v.posX, v.posZ);
      const yAhead = getDrivableGroundY(v.posX + v.fwdX * 1.5, v.posZ + v.fwdZ * 1.5);
      const yBehind = getDrivableGroundY(v.posX - v.fwdX * 1.5, v.posZ - v.fwdZ * 1.5);
      const targetPitch = Math.atan2(yAhead - yBehind, 3.0);
      const targetYaw = Math.atan2(-v.fwdX, -v.fwdZ);

      v.yaw = lerpAngle(v.yaw, targetYaw, Math.min(1, dt * 10));
      v.root.position.set(v.posX, v.posY, v.posZ);
      v.root.rotation.y = v.yaw;
      v.root.rotation.x += (targetPitch - v.root.rotation.x) * Math.min(1, dt * 10);

      // Spin wheels proportionally to currentSpeed * dt
      const spinDelta = -(v.currentSpeed * dt) / v.wheelRadius;
      for (let w = 0; w < v.wheels.length; w++) {
        v.wheels[w].rotation.x += spinDelta;
      }

      // Tractor-specific trailer articulation
      if (v.kind === 'tractor') {
        if (v.trailer && v.trailerWorldYaw !== undefined) {
          const diff = wrapAngle(v.yaw - v.trailerWorldYaw);
          v.trailerWorldYaw = wrapAngle(
            v.trailerWorldYaw + diff * Math.min(1, (v.currentSpeed * dt) / 2.6)
          );
          const localAngle = Math.max(-0.85, Math.min(0.85, wrapAngle(v.trailerWorldYaw - v.yaw)));
          v.trailer.rotation.y = localAngle;

          if (v.trailerWheels && v.trailerWheelRadius) {
            const tSpin = -(v.currentSpeed * dt) / v.trailerWheelRadius;
            for (let tw = 0; tw < v.trailerWheels.length; tw++) {
              v.trailerWheels[tw].rotation.x += tSpin;
            }
          }
        }
      }

      // Cyclist pedaling leg animation
      if (v.kind === 'cyclist' && v.leftLeg && v.rightLeg && v.pedalPhase !== undefined) {
        if (v.currentSpeed > 0.15) {
          v.pedalPhase += (v.currentSpeed * dt) / 0.28;
          v.leftLeg.rotation.x = Math.sin(v.pedalPhase) * 0.52 - 0.32;
          v.rightLeg.rotation.x = Math.sin(v.pedalPhase + Math.PI) * 0.52 - 0.32;
        } else {
          v.leftLeg.rotation.x += (-0.25 - v.leftLeg.rotation.x) * Math.min(1, dt * 6);
          v.rightLeg.rotation.x += (0.15 - v.rightLeg.rotation.x) * Math.min(1, dt * 6);
        }
      }
    }
  }

  private updateBoats(dt: number, elapsed: number): void {
    // Update MS Starnberg excursion ferry
    const f = this.ferry;
    f.s = (f.s + f.speed * dt) % f.loopLength;
    this.sampleFerryTrack(f.s, f.loopLength, this._boatPos);
    this.sampleFerryTrack(f.s + 2.5, f.loopLength, this._boatAhead);

    const fdx = this._boatAhead.x - this._boatPos.x;
    const fdz = this._boatAhead.z - this._boatPos.z;
    const fYaw = Math.atan2(-fdx, -fdz);

    f.root.position.set(
      this._boatPos.x,
      WATER_LEVEL + 0.04 + Math.sin(elapsed * 1.1) * 0.07,
      this._boatPos.z
    );
    f.root.rotation.y = fYaw;
    f.root.rotation.x = Math.sin(elapsed * 0.9) * 0.015;
    f.root.rotation.z = Math.cos(elapsed * 1.25) * 0.022;

    const wakePulse = 0.94 + 0.08 * Math.sin(elapsed * 2.4);
    f.wakeMesh.scale.set(1, 1, wakePulse);

    // Update 2 sailing yachts at steady cruising speeds
    for (let i = 0; i < this.yachts.length; i++) {
      const y = this.yachts[i];
      this.sampleYachtCourse(y.mode, y.phase, y.zCenter, y.zAmp, this._boatPos);
      this.sampleYachtCourse(y.mode, y.phase + 0.01, y.zCenter, y.zAmp, this._boatAhead);

      const dsPerRad =
        Math.hypot(this._boatAhead.x - this._boatPos.x, this._boatAhead.z - this._boatPos.z) / 0.01;
      y.phase += (y.speed * dt) / Math.max(1.0, dsPerRad);

      this.sampleYachtCourse(y.mode, y.phase, y.zCenter, y.zAmp, this._boatPos);
      this.sampleYachtCourse(y.mode, y.phase + 0.01, y.zCenter, y.zAmp, this._boatAhead);

      const dx = this._boatAhead.x - this._boatPos.x;
      const dz = this._boatAhead.z - this._boatPos.z;
      const yaw = Math.atan2(-dx, -dz);

      y.root.position.set(
        this._boatPos.x,
        WATER_LEVEL + 0.02 + Math.sin(elapsed * 1.45 + i * 2.1) * 0.06,
        this._boatPos.z
      );
      y.root.rotation.y = yaw;
      y.root.rotation.x = Math.sin(elapsed * 1.2 + i) * 0.024;
      y.root.rotation.z = y.heelSign * (0.08 + Math.sin(elapsed * 0.75 + i) * 0.018);
    }
  }

  public setNightMode(nightAmount: number): void {
    const n = Math.max(0, Math.min(1, nightAmount));
    this.mats.headlight.emissiveIntensity = 0.2 + n * (2.8 - 0.2);
    this.mats.taillight.emissiveIntensity = 0.35 + n * (1.8 - 0.35);
    this.mats.ferryWindowGlow.emissiveIntensity = 0.08 + n * 1.6;
  }
}
