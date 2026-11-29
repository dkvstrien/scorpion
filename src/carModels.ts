import * as THREE from 'three';
import { mergeStaticMeshes } from './meshMerge';

/**
 * Car kit: distinct, generic (unbranded) vehicle shapes built from side profiles.
 *
 * Each body is a smoothed side silhouette (with real wheel-arch cut-outs) extruded across the car's width
 * with rounded bevels, so a hatchback, an estate, an SUV, a camper and a vintage roadster read as different
 * cars from any angle. Glass is a second, slightly wider extrusion of the window outline; drivers sit behind
 * tinted glass. Plates carry local district codes (TÖL, WOR, STA, M). Front is -Z, wheels touch y = 0.
 */

export type CarModelKind = 'hatch' | 'estate' | 'suv' | 'city' | 'camper' | 'pickup' | 'roadster' | 'bus';

export interface CarShared {
  headlight: THREE.Material;
  taillight: THREE.Material;
  tire: THREE.Material;
  rim: THREE.Material;
}

export interface BuiltCar {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  wheelRadius: number;
  length: number;
}

type P = [number, number]; // [z, y]

const cache: {
  glass?: THREE.MeshStandardMaterial;
  trim?: THREE.MeshStandardMaterial;
  chrome?: THREE.MeshStandardMaterial;
  skin?: THREE.MeshStandardMaterial;
  plates: Map<string, THREE.MeshStandardMaterial>;
  paints: Map<number, THREE.MeshStandardMaterial>;
} = { plates: new Map(), paints: new Map() };

function glassMat(): THREE.MeshStandardMaterial {
  return (cache.glass ??= new THREE.MeshStandardMaterial({
    color: 0x223444,
    roughness: 0.08,
    metalness: 0.6,
    transparent: true,
    opacity: 0.72
  }));
}
function trimMat(): THREE.MeshStandardMaterial {
  return (cache.trim ??= new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.7 }));
}
function chromeMat(): THREE.MeshStandardMaterial {
  return (cache.chrome ??= new THREE.MeshStandardMaterial({ color: 0xe4e9ee, roughness: 0.15, metalness: 1 }));
}
function skinMat(): THREE.MeshStandardMaterial {
  return (cache.skin ??= new THREE.MeshStandardMaterial({ color: 0xe8b996, roughness: 0.7 }));
}
export function paintMat(hex: number): THREE.MeshStandardMaterial {
  let m = cache.paints.get(hex);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.28, metalness: 0.45 });
    cache.paints.set(hex, m);
  }
  return m;
}

function plateMat(text: string): THREE.MeshStandardMaterial {
  let m = cache.plates.get(text);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 56;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4ef';
  g.fillRect(0, 0, 256, 56);
  g.strokeStyle = '#111';
  g.lineWidth = 4;
  g.strokeRect(2, 2, 252, 52);
  g.fillStyle = '#1d4fa8';
  g.fillRect(4, 4, 30, 48);
  g.fillStyle = '#f2d64b';
  g.beginPath();
  g.arc(19, 20, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 14px sans-serif';
  g.fillText('D', 13, 46);
  g.fillStyle = '#111';
  g.font = 'bold 34px "DIN Alternate", "Arial Narrow", sans-serif';
  g.fillText(text, 44, 41);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
  cache.plates.set(text, m);
  return m;
}

function chaikin(pts: P[], iterations: number): P[] {
  let out = pts;
  for (let it = 0; it < iterations; it++) {
    const next: P[] = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = out[(i + 1) % out.length];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out = next;
  }
  return out;
}

/** Bottom edge from front to back with semicircular wheel arches around each wheel centre. */
function bottomWithArches(zFront: number, zBack: number, yBottom: number, wheelZs: number[], archR: number, archY: number): P[] {
  const pts: P[] = [[zFront, yBottom]];
  for (const wz of wheelZs) {
    pts.push([wz - archR, yBottom]);
    for (let k = 0; k <= 8; k++) {
      const a = Math.PI - (k / 8) * Math.PI;
      pts.push([wz + Math.cos(a) * archR, archY + Math.sin(a) * archR]);
    }
    pts.push([wz + archR, yBottom]);
  }
  pts.push([zBack, yBottom]);
  return pts;
}

function extrudeProfile(pts: P[], width: number, bevel: number, smooth = 1): THREE.BufferGeometry {
  const sm = smooth > 0 ? chaikin(pts, smooth) : pts;
  const shape = new THREE.Shape(sm.map(([z, y]) => new THREE.Vector2(-z, y)));
  const depth = Math.max(0.05, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.6,
    bevelSegments: 3,
    curveSegments: 4
  });
  g.rotateY(Math.PI / 2);
  g.translate(-depth / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

function box(parent: THREE.Object3D, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function wheel(shared: CarShared, r: number, w: number, hubcap: boolean): THREE.Group {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2), shared.tire);
  tire.castShadow = true;
  g.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.01, 12).rotateZ(Math.PI / 2), hubcap ? chromeMat() : shared.rim);
  g.add(rim);
  // spokes so rotation is visible
  for (let k = 0; k < 5; k++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, r * 0.1, r * 1.05), trimMat());
    s.rotation.x = (k / 5) * Math.PI;
    g.add(s);
  }
  return g;
}

function driver(parent: THREE.Object3D, x: number, y: number, z: number, shirt: number): void {
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), skinMat());
  head.position.set(x, y + 0.36, z);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.2, 3, 8), paintMat(shirt));
  body.position.set(x, y + 0.08, z + 0.04);
  parent.add(head, body);
}

const PLATES = ['TÖL MS 74', 'WOR AK 12', 'STA L 309', 'TÖL K 1918', 'M SB 482', 'WOR E 77', 'STA SE 22', 'TÖL AH 5'];

interface Spec {
  len: number;
  width: number;
  wheelR: number;
  wheelZ: [number, number];
  body: P[]; // upper silhouette from rear-bottom corner over the roof to front-bottom corner
  glass: P[] | null; // window outline (closed)
  bevel: number;
  yBottom: number;
  hubcap?: boolean;
  twoToneTop?: number; // y above which the camper is painted white
}

function spec(kind: CarModelKind): Spec {
  switch (kind) {
    case 'hatch':
      return {
        len: 4.2,
        width: 1.78,
        wheelR: 0.32,
        wheelZ: [-1.32, 1.3],
        yBottom: 0.24,
        bevel: 0.1,
        body: [[2.08, 0.3], [2.12, 0.62], [2.05, 0.98], [1.86, 1.34], [1.55, 1.46], [-0.2, 1.47], [-0.5, 1.42], [-1.15, 1.0], [-1.95, 0.86], [-2.12, 0.7], [-2.12, 0.34]],
        glass: [[-1.08, 1.03], [-0.48, 1.405], [-0.2, 1.43], [1.52, 1.42], [1.8, 1.31], [1.96, 1.04]]
      };
    case 'estate':
      return {
        len: 4.78,
        width: 1.83,
        wheelR: 0.33,
        wheelZ: [-1.5, 1.4],
        yBottom: 0.24,
        bevel: 0.1,
        body: [[2.36, 0.3], [2.4, 0.62], [2.36, 1.0], [2.28, 1.4], [2.1, 1.48], [-0.25, 1.5], [-0.55, 1.45], [-1.25, 1.02], [-2.2, 0.88], [-2.39, 0.7], [-2.39, 0.34]],
        glass: [[-1.18, 1.05], [-0.53, 1.43], [-0.25, 1.46], [2.08, 1.44], [2.24, 1.36], [2.3, 1.06]]
      };
    case 'suv':
      return {
        len: 4.62,
        width: 1.9,
        wheelR: 0.38,
        wheelZ: [-1.42, 1.38],
        yBottom: 0.36,
        bevel: 0.12,
        body: [[2.28, 0.42], [2.32, 0.78], [2.28, 1.16], [2.18, 1.58], [1.98, 1.7], [-0.3, 1.72], [-0.62, 1.66], [-1.25, 1.2], [-2.12, 1.08], [-2.3, 0.9], [-2.3, 0.46]],
        glass: [[-1.18, 1.23], [-0.6, 1.65], [-0.3, 1.68], [1.95, 1.66], [2.13, 1.56], [2.21, 1.22]]
      };
    case 'city':
      return {
        len: 3.6,
        width: 1.66,
        wheelR: 0.29,
        wheelZ: [-1.16, 1.12],
        yBottom: 0.22,
        bevel: 0.14,
        body: [[1.78, 0.28], [1.82, 0.6], [1.76, 1.0], [1.62, 1.42], [1.3, 1.52], [-0.3, 1.53], [-0.62, 1.46], [-1.18, 1.0], [-1.7, 0.86], [-1.82, 0.66], [-1.82, 0.32]],
        glass: [[-1.1, 1.03], [-0.6, 1.44], [-0.3, 1.49], [1.28, 1.48], [1.56, 1.38], [1.7, 1.04]]
      };
    case 'camper':
      return {
        len: 4.95,
        width: 1.92,
        wheelR: 0.34,
        wheelZ: [-1.62, 1.55],
        yBottom: 0.28,
        bevel: 0.13,
        twoToneTop: 1.08,
        body: [[2.44, 0.34], [2.48, 0.7], [2.46, 1.9], [2.3, 2.02], [-1.9, 2.02], [-2.3, 1.85], [-2.44, 1.2], [-2.48, 0.7], [-2.48, 0.36]],
        glass: [[-2.36, 1.24], [-2.22, 1.8], [-1.9, 1.86], [-0.1, 1.86], [-0.1, 1.3], [0.2, 1.3], [0.2, 1.86], [2.2, 1.86], [2.36, 1.78], [2.39, 1.3]]
      };
    case 'pickup':
      return {
        len: 5.25,
        width: 1.9,
        wheelR: 0.39,
        wheelZ: [-1.65, 1.6],
        yBottom: 0.38,
        bevel: 0.11,
        body: [[2.6, 0.44], [2.62, 1.12], [0.5, 1.12], [0.42, 1.78], [-0.4, 1.8], [-0.75, 1.72], [-1.35, 1.24], [-2.4, 1.1], [-2.62, 0.92], [-2.62, 0.48]],
        glass: [[-1.27, 1.27], [-0.73, 1.69], [-0.4, 1.74], [0.36, 1.73], [0.42, 1.27]]
      };
    case 'roadster':
      return {
        len: 4.05,
        width: 1.7,
        wheelR: 0.33,
        wheelZ: [-1.32, 1.3],
        yBottom: 0.22,
        bevel: 0.16,
        hubcap: true,
        body: [[2.0, 0.3], [2.04, 0.62], [1.9, 0.92], [1.2, 0.98], [0.2, 0.96], [-0.15, 0.98], [-1.2, 0.96], [-1.9, 0.82], [-2.04, 0.6], [-2.04, 0.34]],
        glass: null
      };
    case 'bus':
      return {
        len: 12.0,
        width: 2.55,
        wheelR: 0.5,
        wheelZ: [-3.75, 2.55],
        yBottom: 0.34,
        bevel: 0.14,
        body: [[5.98, 0.4], [6.0, 2.95], [5.85, 3.1], [-5.85, 3.1], [-6.0, 2.95], [-6.02, 0.4]],
        glass: [[-5.97, 1.05], [-5.95, 2.78], [5.6, 2.78], [5.6, 1.25], [-4.6, 1.25], [-4.6, 1.05]]
      };
  }
}

export function buildCarModel(kind: CarModelKind, paintHex: number, shared: CarShared, seed = 0): BuiltCar {
  const sp = spec(kind);
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const half = sp.len / 2;
  const archR = sp.wheelR + 0.07;
  const bottom = bottomWithArches(-half, half, sp.yBottom, sp.wheelZ, archR, sp.wheelR);
  // body outline: bottom (front->back) then upper silhouette (back->front)
  const outline: P[] = [...bottom, ...sp.body];
  const paint = paintMat(paintHex);
  const bodyGeo = extrudeProfile(outline, sp.width, sp.bevel, 2);
  root.add(mesh(bodyGeo, paint));

  if (sp.twoToneTop !== undefined) {
    // white upper half for the camper: a slightly wider extrusion of the top part
    const top: P[] = [[half + 0.005, sp.twoToneTop], ...sp.body.filter(([, y]) => y > sp.twoToneTop!), [-half - 0.005, sp.twoToneTop]];
    root.add(mesh(extrudeProfile(top, sp.width + 0.012, sp.bevel, 1), paintMat(0xf3f1ea)));
  }

  if (sp.glass) {
    const g = mesh(extrudeProfile(sp.glass, sp.width + 0.03, sp.bevel * 0.5, kind === 'bus' || kind === 'camper' ? 0 : 1), glassMat(), false);
    root.add(g);
  }

  // Lower trim strip & bumpers
  box(root, trimMat(), sp.width + 0.02, 0.12, sp.len * 0.98, 0, sp.yBottom + 0.1, 0);
  box(root, trimMat(), sp.width * 0.96, 0.16, 0.12, 0, sp.yBottom + 0.2, -half - 0.02);
  box(root, trimMat(), sp.width * 0.96, 0.16, 0.12, 0, sp.yBottom + 0.2, half + 0.02);

  // Lights
  const headY = kind === 'bus' ? 0.75 : kind === 'camper' ? 0.95 : sp.yBottom + 0.5;
  const tailY = kind === 'bus' ? 1.0 : kind === 'camper' ? 1.0 : sp.yBottom + 0.62;
  const lw = sp.width / 2 - 0.22;
  for (const sx of [-1, 1]) {
    if (kind === 'roadster' || kind === 'camper') {
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 14).rotateX(Math.PI / 2), shared.headlight);
      hl.position.set(sx * lw, headY, -half - 0.03);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 6, 16), chromeMat());
      ring.position.set(sx * lw, headY, -half - 0.05);
      root.add(hl, ring);
    } else {
      box(root, shared.headlight, 0.34, 0.12, 0.06, sx * lw, headY, -half - 0.02);
    }
    box(root, shared.taillight, 0.26, kind === 'estate' || kind === 'suv' ? 0.3 : 0.14, 0.06, sx * lw, tailY, half + 0.02);
    // mirrors
    if (kind !== 'bus') {
      const my = kind === 'roadster' ? 0.98 : sp.glass ? sp.glass[0][1] + 0.08 : 1.0;
      const mz = kind === 'roadster' ? -0.6 : sp.glass ? sp.glass[0][0] + 0.25 : -0.6;
      box(root, paint, 0.16, 0.1, 0.08, sx * (sp.width / 2 + 0.07), my, mz);
    }
  }
  // grille
  if (kind !== 'bus') box(root, trimMat(), sp.width * 0.42, 0.14, 0.04, 0, headY - 0.02, -half - 0.03);
  // number plates
  const plate = plateMat(PLATES[seed % PLATES.length]);
  const pf = box(root, plate, 0.52, 0.11, 0.01, 0, sp.yBottom + 0.22, -half - 0.09);
  pf.rotation.y = Math.PI;
  box(root, plate, 0.52, 0.11, 0.01, 0, sp.yBottom + 0.42, half + 0.09);

  // Kind-specific details
  if (kind === 'bus') {
    box(root, glassMat(), sp.width * 0.9, 1.75, 0.03, 0, 1.95, -half - 0.06);
  }
  if (kind === 'camper') {
    const ws = box(root, glassMat(), sp.width * 0.86, 0.62, 0.03, 0, 1.55, -half + 0.04);
    ws.rotation.x = -0.18;
  }
  if (kind === 'suv') {
    for (const sx of [-1, 1]) box(root, chromeMat(), 0.04, 0.04, 2.3, sx * 0.72, 1.76, 0.4);
  }
  if (kind === 'camper') {
    // spare wheel on the nose, side stripe, roof rack
    const spare = wheel(shared, 0.3, 0.18, false);
    spare.rotation.y = Math.PI / 2;
    spare.position.set(0, 0.95, -half - 0.14);
    root.add(spare);
    for (const sx of [-1, 1]) box(root, paintMat(0xe08a2a), 0.02, 0.08, sp.len * 0.9, sx * (sp.width / 2 + 0.005), 1.04, 0);
    box(root, chromeMat(), 1.5, 0.05, 2.6, 0, 2.08, 0.3);
  }
  if (kind === 'pickup') {
    // open load bed walls + a few hay bales or a toolbox
    const bedMat = trimMat();
    box(root, bedMat, sp.width - 0.1, 0.06, 2.0, 0, 0.98, 1.55);
    const bale = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.5), new THREE.MeshStandardMaterial({ color: 0xd8b452, roughness: 0.95 }));
    bale.position.set(-0.4, 1.25, 1.3);
    bale.rotation.y = 0.2;
    root.add(bale);
  }
  if (kind === 'roadster') {
    // windscreen frame, cream leather seats, chrome bumpers
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.34, 0.02), glassMat());
    ws.position.set(0, 1.15, -0.45);
    ws.rotation.x = -0.35;
    root.add(ws);
    box(root, chromeMat(), 1.44, 0.03, 0.04, 0, 1.31, -0.39);
    const leather = new THREE.MeshStandardMaterial({ color: 0xd9c9a8, roughness: 0.6 });
    for (const sx of [-1, 1]) {
      box(root, leather, 0.5, 0.12, 0.5, sx * 0.36, 0.86, 0.15);
      box(root, leather, 0.5, 0.42, 0.12, sx * 0.36, 1.05, 0.42);
    }
    box(root, chromeMat(), sp.width * 0.98, 0.07, 0.07, 0, 0.42, -half - 0.08);
    box(root, chromeMat(), sp.width * 0.98, 0.07, 0.07, 0, 0.42, half + 0.08);
    driver(root, -0.36, 0.9, 0.12, 0x9b2c2c);
  } else if (kind === 'bus') {
    // destination display, doors, skirt stripe, roof AC pod
    const dest = document.createElement('canvas');
    dest.width = 512;
    dest.height = 64;
    const g = dest.getContext('2d')!;
    g.fillStyle = '#111';
    g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#ffb21a';
    g.font = 'bold 40px "Arial Narrow", sans-serif';
    g.fillText('974  Münsing – Wolfratshausen', 12, 46);
    const dt = new THREE.CanvasTexture(dest);
    dt.colorSpace = THREE.SRGBColorSpace;
    const dm = new THREE.MeshStandardMaterial({ map: dt, emissive: 0xffffff, emissiveMap: dt, emissiveIntensity: 0.6 });
    const dp = box(root, dm, 2.0, 0.26, 0.02, 0, 2.86, -half - 0.03);
    dp.rotation.y = Math.PI;
    for (const dz of [-4.3, 0.6]) {
      box(root, glassMat(), 0.02, 2.0, 1.2, sp.width / 2 + 0.03, 1.4, dz);
      box(root, chromeMat(), 0.03, 2.0, 0.04, sp.width / 2 + 0.04, 1.4, dz);
    }
    for (const sx of [-1, 1]) box(root, paintMat(0x1d5fa8), 0.02, 0.28, sp.len * 0.96, sx * (sp.width / 2 + 0.012), 0.75, 0);
    // window pillars along both sides
    for (let z = -4.0; z <= 5.4; z += 1.35) {
      for (const sx of [-1, 1]) box(root, trimMat(), 0.03, 1.5, 0.09, sx * (sp.width / 2 + 0.025), 2.02, z);
    }
    box(root, paintMat(0xe9ecef), 1.6, 0.25, 3.0, 0, 3.2, 1.0);
    driver(root, -0.75, 1.15, -half + 0.85, 0x2b3f6a);
    for (let i = 0; i < 5; i++) {
      const px = i % 2 === 0 ? -0.7 : 0.7;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), skinMat());
      head.position.set(px, 1.75, -2.5 + i * 1.6);
      root.add(head);
    }
  } else {
    // driver behind the tinted glass (left-hand drive)
    const seatZ = sp.glass ? sp.glass[1][0] + 0.55 : 0;
    driver(root, -0.38, (sp.glass ? sp.glass[0][1] : 1.0) - 0.15, seatZ, [0x3a5a8c, 0x8c3a3a, 0x556b2f, 0x444444][seed % 4]);
  }

  // Wheels: both axles; the bus gets a wider rear track
  const wheels: THREE.Object3D[] = [];
  const tw = kind === 'bus' ? 0.32 : kind === 'suv' || kind === 'pickup' ? 0.26 : 0.22;
  for (const wz of sp.wheelZ) {
    for (const sx of [-1, 1]) {
      const w = wheel(shared, sp.wheelR, tw, !!sp.hubcap);
      w.position.set(sx * (sp.width / 2 - tw / 2 + 0.02), sp.wheelR, wz);
      root.add(w);
      wheels.push(w);
    }
    // dark wheel-well liner so you can't see through the arches
    const liner = new THREE.Mesh(
      new THREE.CylinderGeometry(archR - 0.01, archR - 0.01, sp.width - 0.3, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.9, side: THREE.DoubleSide })
    );
    liner.position.set(0, sp.wheelR, wz);
    root.add(liner);
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material !== glassMat()) (o as THREE.Mesh).castShadow = true;
  });
  // Bake fixed parts per material (wheels stay separate groups so they still spin): ~45 meshes -> ~12
  mergeStaticMeshes(root);
  return { root, wheels, wheelRadius: sp.wheelR, length: sp.len };
}
