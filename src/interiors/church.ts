import * as THREE from 'three';
import {
  Blocker,
  blobShadow,
  canvasTex,
  checkerStoneTex,
  FlameSet,
  glowSprite,
  glowTexture,
  Hotspot,
  InteriorRoom,
  lightShaft,
  makePerson,
  Person,
  Platform,
  plasterTex,
  rng,
  StaticBatch,
  std,
  warmPoint
} from './kit';

/**
 * Pfarrkirche St. Mariä Himmelfahrt, Münsing — the nave (quill/interiors).
 *
 * Local frame: the west door is at z = 0 (x = 0) and the church runs east to the apse wall at z = -24
 * (local -Z = east, local +X = south, so the sunny windows are on the +X wall). Nave 10 m wide with a
 * stucco barrel vault and ceiling frescoes, organ loft over the entrance, two blocks of pews, pulpit on
 * the north wall, two side altars by the chancel arch, and the gilded baroque high altar in the chancel.
 */

const NAVE_W = 5; // half width
const NAVE_L = 18;
const NAVE_SPRING = 5.8;
const NAVE_RISE = 2.2;
const CH_W = 3.4; // chancel half width
const CH_END = -24;
const CH_SPRING = 6.0;
const CH_RISE = 2.0;
const GALLERY_Z = -3.6;
const GALLERY_Y = 3.25;

export function buildChurchInterior(): InteriorRoom {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14110d);
  scene.environmentIntensity = 0.55;

  const B = new StaticBatch();
  const blockers: Blocker[] = [];
  const platforms: Platform[] = [];
  const hotspots: Hotspot[] = [];

  // ---------------------------------------------------------------- materials
  const floorTex = checkerStoneTex('#ddd5c4', '#8e8173', 8, 3, 31);
  floorTex.repeat.set(3, 5.4);
  const floor = std(0xffffff, 0.5, 0, { map: floorTex });
  const chFloorTex = checkerStoneTex('#efe6d6', '#9a4b3c', 8, 2, 37);
  chFloorTex.repeat.set(2.2, 2.2);
  const chFloor = std(0xffffff, 0.38, 0, { map: chFloorTex });
  const plaster = std(0xffffff, 0.94, 0, { map: plasterTex('#f6f1e7', 3, 23) });
  const stucco = std(0xf3ecdc, 0.7);
  const stuccoPink = std(0xf0d9cf, 0.75);
  const gold = std(0xe2b24c, 0.26, 1.0);
  const goldDim = std(0xc9963c, 0.42, 0.9);
  const redMarble = std(0xffffff, 0.22, 0.05, { map: marbleTex('#8c2f28', '#d98a74', 51) });
  const greyMarble = std(0xffffff, 0.3, 0.05, { map: marbleTex('#7c7a78', '#e8e2d8', 53) });
  const pinkMarble = std(0xffffff, 0.3, 0.05, { map: marbleTex('#c79a8a', '#f3e3d8', 57) });
  const pew = std(0x6e4424, 0.58);
  const pewDark = std(0x452814, 0.66);
  const pewFloor = std(0x7b5132, 0.75);
  const iron = std(0x2a2826, 0.5, 0.6);
  const tin = std(0xdfe3e6, 0.22, 1.0);
  const wax = std(0xf8f1de, 0.6);
  const red = std(0x9b1c22, 0.5);
  const black = std(0x1c1a18, 0.7);
  const dayDoor = new THREE.MeshStandardMaterial({ color: 0xfff6df, emissive: 0xfff2d6, emissiveIntensity: 1.1 });

  const winMat = new THREE.MeshBasicMaterial({ map: windowTex(), alphaTest: 0.5, side: THREE.DoubleSide });
  const chWinMat = new THREE.MeshBasicMaterial({ map: windowTex(true), alphaTest: 0.5, side: THREE.DoubleSide });
  const DAY_WIN = new THREE.Color(0xffffff);
  const NIGHT_WIN = new THREE.Color(0x27324e);

  // ---------------------------------------------------------------- floors
  B.box(floor, NAVE_W * 2, 0.1, NAVE_L, 0, -0.05, -NAVE_L / 2);
  // chancel: one step at the arch, a second up to the high altar
  B.box(chFloor, CH_W * 2, 0.17, -CH_END - 17.4, 0, 0.085, (CH_END - 17.4) / 2);
  B.box(greyMarble, CH_W * 2, 0.03, 0.12, 0, 0.155, -17.46);
  platforms.push({ minX: -CH_W, maxX: CH_W, minZ: CH_END, maxZ: -17.4, y: 0.17 });
  B.box(chFloor, 5.2, 0.17, 2.4, 0, 0.255, -22.8);
  B.box(greyMarble, 5.2, 0.03, 0.12, 0, 0.325, -21.64);
  platforms.push({ minX: -2.6, maxX: 2.6, minZ: CH_END, maxZ: -21.6, y: 0.34 });

  // ---------------------------------------------------------------- nave walls, pilasters, cornice
  const WT = 0.4;
  for (const s of [-1, 1]) {
    B.box(plaster, WT, NAVE_SPRING + 0.05, NAVE_L, s * (NAVE_W + WT / 2), NAVE_SPRING / 2, -NAVE_L / 2);
    // cornice + gold fillet along the springing line
    B.box(stucco, 0.36, 0.26, NAVE_L, s * (NAVE_W - 0.13), NAVE_SPRING - 0.1, -NAVE_L / 2);
    B.box(gold, 0.04, 0.04, NAVE_L, s * (NAVE_W - 0.32), NAVE_SPRING - 0.24, -NAVE_L / 2);
    B.box(stucco, 0.2, 0.14, NAVE_L, s * (NAVE_W - 0.08), 0.07, -NAVE_L / 2); // skirting
    for (const z of [-3.6, -8.25, -12.75, -17.3]) {
      B.box(stuccoPink, 0.16, NAVE_SPRING - 0.6, 0.56, s * (NAVE_W - 0.08), (NAVE_SPRING - 0.6) / 2 + 0.1, z);
      B.box(stucco, 0.24, 0.5, 0.7, s * (NAVE_W - 0.1), 0.25, z); // base
      B.box(gold, 0.26, 0.34, 0.66, s * (NAVE_W - 0.12), NAVE_SPRING - 0.42, z); // capital
      B.addGeo(volute, gold, s * (NAVE_W - 0.27), NAVE_SPRING - 0.5, z - 0.22, 0, Math.PI / 2, 0, 1, 1, 1);
      B.addGeo(volute, gold, s * (NAVE_W - 0.27), NAVE_SPRING - 0.5, z + 0.22, 0, Math.PI / 2, 0, 1, 1, 1);
    }
  }
  // west wall with the door
  const doorW = 1.6;
  const doorH = 2.6;
  const westH = NAVE_SPRING + NAVE_RISE + 0.3;
  const sideW = NAVE_W - doorW / 2;
  for (const s of [-1, 1]) B.box(plaster, sideW, westH, WT, s * (doorW / 2 + sideW / 2), westH / 2, WT / 2);
  B.box(plaster, doorW, westH - doorH, WT, 0, doorH + (westH - doorH) / 2, WT / 2);
  B.box(dayDoor, doorW, doorH, 0.02, 0, doorH / 2, WT + 0.05);
  // heavy oak door leaves swung open + stone surround
  B.box(greyMarble, doorW + 0.36, 0.22, 0.12, 0, doorH + 0.11, -0.04);
  for (const s of [-1, 1]) {
    B.box(greyMarble, 0.18, doorH, 0.12, s * (doorW / 2 + 0.09), doorH / 2, -0.04);
    B.box(pewDark, 0.08, doorH - 0.05, 0.8, s * (doorW / 2 + 0.24), doorH / 2, -0.48);
  }
  // holy water stoup by the door
  B.boxB(greyMarble, 0.18, 1.0, 0.18, 1.25, 0, -0.32);
  B.cyl(greyMarble, 0.2, 0.12, 0.14, 1.25, 1.06, -0.32, 14);

  // ---------------------------------------------------------------- nave barrel vault with frescoes
  const vaultMat = std(0xffffff, 0.88, 0, { map: vaultTex(false), side: THREE.DoubleSide });
  const vaultGeo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  B.addGeo(vaultGeo, vaultMat, 0, NAVE_SPRING, -NAVE_L / 2, 0, 0, 0, NAVE_W, NAVE_RISE, NAVE_L);
  // transverse stucco bands over each pilaster pair
  const band = new THREE.TorusGeometry(1, 0.05, 6, 32, Math.PI);
  for (const z of [-3.6, -8.25, -12.75]) {
    B.addGeo(band, stucco, 0, NAVE_SPRING, z, 0, 0, 0, NAVE_W - 0.02, NAVE_RISE - 0.02, 4);
    B.addGeo(band, goldDim, 0, NAVE_SPRING, z, 0, 0, 0, NAVE_W - 0.06, NAVE_RISE - 0.06, 1.2);
  }

  // ---------------------------------------------------------------- chancel arch + chancel
  const archShape = new THREE.Shape();
  const archTop = CH_SPRING + CH_RISE + 0.4;
  archShape.moveTo(-NAVE_W - 0.4, 0);
  archShape.lineTo(-CH_W, 0);
  archShape.lineTo(-CH_W, CH_SPRING);
  archShape.absellipse(0, CH_SPRING, CH_W, 1.6, Math.PI, 0, true, 0);
  archShape.lineTo(CH_W, 0);
  archShape.lineTo(NAVE_W + 0.4, 0);
  archShape.lineTo(NAVE_W + 0.4, archTop);
  archShape.lineTo(-NAVE_W - 0.4, archTop);
  archShape.closePath();
  const archGeo = new THREE.ExtrudeGeometry(archShape, { depth: 0.6, bevelEnabled: false, curveSegments: 28 });
  B.addGeo(archGeo, plaster, 0, 0, -18.6);
  const archTrim = new THREE.TorusGeometry(1, 0.06, 6, 36, Math.PI);
  B.addGeo(archTrim, gold, 0, CH_SPRING, -17.98, 0, 0, 0, CH_W + 0.06, 1.66, 1);
  B.addGeo(archTrim, stucco, 0, CH_SPRING, -17.95, 0, 0, 0, CH_W + 0.22, 1.82, 1.6);
  for (const s of [-1, 1]) B.box(stucco, 0.32, CH_SPRING, 0.1, s * (CH_W + 0.16), CH_SPRING / 2, -17.95);
  // cartouche over the arch
  B.addGeo(new THREE.CircleGeometry(0.55, 24), gold, 0, CH_SPRING + 1.9, -17.97, 0, 0, 0, 1.4, 1, 1);
  B.addGeo(new THREE.CircleGeometry(0.45, 24), std(0x2f5f9c, 0.6), 0, CH_SPRING + 1.9, -17.96, 0, 0, 0, 1.4, 1, 1);

  // chancel walls + east wall + vault
  for (const s of [-1, 1]) B.box(plaster, WT, CH_SPRING + 0.05, -CH_END - 18.6, s * (CH_W + WT / 2), CH_SPRING / 2, (CH_END - 18.6) / 2);
  B.box(plaster, CH_W * 2 + WT * 2, CH_SPRING + CH_RISE + 0.3, WT, 0, (CH_SPRING + CH_RISE + 0.3) / 2, CH_END - WT / 2);
  for (const s of [-1, 1]) B.box(stucco, 0.3, 0.24, -CH_END - 18.6, s * (CH_W - 0.12), CH_SPRING - 0.1, (CH_END - 18.6) / 2);
  const chVaultMat = std(0xffffff, 0.88, 0, { map: vaultTex(true), side: THREE.DoubleSide });
  B.addGeo(vaultGeo, chVaultMat, 0, CH_SPRING, (CH_END - 18.6) / 2, 0, 0, 0, CH_W, CH_RISE, -CH_END - 18.6);

  // ---------------------------------------------------------------- windows (south = +X is sunlit)
  const winGeo = new THREE.PlaneGeometry(1.35, 2.9);
  const winZ = [-6.0, -10.5, -15.0];
  for (const s of [-1, 1]) {
    for (const z of winZ) {
      B.addGeo(winGeo, winMat, s * (NAVE_W - 0.02), 3.95, z, 0, -s * Math.PI / 2, 0);
      // splayed reveal hint: sill + soft stucco frame
      B.box(stucco, 0.22, 0.08, 1.6, s * (NAVE_W - 0.1), 2.48, z);
    }
    B.addGeo(winGeo, chWinMat, s * (CH_W - 0.02), 3.9, -20.4, 0, -s * Math.PI / 2, 0, 0.9, 0.9, 1);
    B.box(stucco, 0.22, 0.08, 1.2, s * (CH_W - 0.1), 2.6, -20.4);
  }
  // round window high in the west wall over the organ
  B.addGeo(new THREE.CircleGeometry(0.8, 28), winMat, 0, 7.0, -0.01, 0, Math.PI, 0);

  // sun shafts + coloured light pools from the south windows
  const shafts: THREE.Mesh[] = [];
  const pools: THREE.Mesh[] = [];
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const tints = [0xffe0a0, 0xffbfc4, 0xbcd2ff];
  winZ.forEach((z, i) => {
    const sh = lightShaft(tints[i], 1.15, 6.9, 0.11);
    sh.position.set(NAVE_W - 0.05, 4.2, z);
    sh.rotation.z = -0.92;
    scene.add(sh);
    shafts.push(sh);
    const pm = new THREE.MeshBasicMaterial({ map: glowTexture(), color: tints[i], transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending });
    const pool = new THREE.Mesh(poolGeo, pm);
    pool.position.set(-0.55, 0.012, z);
    pool.scale.set(2.6, 1, 1.5);
    pool.renderOrder = 4;
    scene.add(pool);
    pools.push(pool);
  });

  // ---------------------------------------------------------------- organ loft over the entrance
  B.box(stucco, NAVE_W * 2, 0.22, -GALLERY_Z, 0, GALLERY_Y + 0.11, GALLERY_Z / 2);
  B.box(pewFloor, NAVE_W * 2, 0.02, -GALLERY_Z, 0, GALLERY_Y + 0.23, GALLERY_Z / 2);
  // bowed centre of the balustrade
  B.box(stucco, 3.2, 0.22, 0.7, 0, GALLERY_Y + 0.11, GALLERY_Z - 0.35);
  const balTop = GALLERY_Y + 1.15;
  const balustrade = (x0: number, x1: number, z: number) => {
    B.box(stucco, x1 - x0, 0.2, 0.22, (x0 + x1) / 2, GALLERY_Y + 0.32, z);
    B.box(pinkMarble, x1 - x0, 0.1, 0.26, (x0 + x1) / 2, balTop, z);
    B.box(gold, x1 - x0, 0.03, 0.27, (x0 + x1) / 2, balTop - 0.06, z);
    for (let x = x0 + 0.15; x < x1 - 0.1; x += 0.3) {
      B.cyl(stucco, 0.05, 0.07, 0.68, x, GALLERY_Y + 0.76, z, 8);
      B.sphere(stucco, 0.065, x, GALLERY_Y + 0.62, z, 8);
    }
  };
  balustrade(-NAVE_W, -1.6, GALLERY_Z);
  balustrade(1.6, NAVE_W, GALLERY_Z);
  balustrade(-1.6, 1.6, GALLERY_Z - 0.7);
  for (const s of [-1, 1]) B.box(stucco, 0.22, 0.95, 0.7, s * 1.6, GALLERY_Y + 0.7, GALLERY_Z - 0.35);
  // marble columns carrying the loft
  for (const s of [-1, 1]) {
    const x = s * 2.6;
    B.cyl(redMarble, 0.17, 0.19, GALLERY_Y - 0.3, x, (GALLERY_Y - 0.3) / 2 + 0.15, GALLERY_Z + 0.2, 16);
    B.boxB(greyMarble, 0.46, 0.15, 0.46, x, 0, GALLERY_Z + 0.2);
    B.box(gold, 0.44, 0.16, 0.44, x, GALLERY_Y - 0.08, GALLERY_Z + 0.2);
    blockers.push({ minX: x - 0.25, maxX: x + 0.25, minZ: GALLERY_Z - 0.05, maxZ: GALLERY_Z + 0.45 });
  }
  // the organ: white & gold case with three pipe towers
  const oy = GALLERY_Y + 0.24;
  const oz = -1.1;
  B.boxB(stucco, 5.0, 1.5, 1.3, 0, oy, oz);
  B.box(gold, 5.04, 0.08, 1.34, 0, oy + 1.5, oz);
  B.box(pewDark, 1.3, 0.5, 0.3, 0, oy + 0.95, oz - 0.7); // console
  const tower = (cx: number, n: number, base: number, rise: number) => {
    const w = n * 0.17;
    B.boxB(stucco, w + 0.2, 0.25, 0.7, cx, oy + 1.5, oz - 0.1);
    for (let i = 0; i < n; i++) {
      const x = cx - w / 2 + 0.085 + i * 0.17;
      const k = 1 - Math.abs(i - (n - 1) / 2) / n;
      const h = base + rise * k;
      B.cyl(tin, 0.07, 0.07, h, x, oy + 1.75 + 0.18 + h / 2, oz - 0.3, 10);
      B.cyl(tin, 0.07, 0.015, 0.18, x, oy + 1.75 + 0.09, oz - 0.3, 10); // foot
      B.box(black, 0.08, 0.025, 0.02, x, oy + 1.75 + 0.42, oz - 0.37); // mouth
    }
    B.boxB(gold, w + 0.24, 0.16, 0.74, cx, oy + 1.75 + 0.18 + base + rise + 0.05, oz - 0.1);
    B.addGeo(volute, gold, cx, oy + 1.75 + base + rise + 0.55, oz - 0.35, 0, 0, 0, 2.4, 2.4, 1);
  };
  tower(0, 7, 1.7, 0.8);
  tower(-1.65, 5, 1.2, 0.35);
  tower(1.65, 5, 1.2, 0.35);
  for (const s of [-1, 1]) {
    // flats between the towers
    for (let i = 0; i < 4; i++) B.cyl(tin, 0.045, 0.045, 0.7 + i * 0.12, s * (0.75 + i * 0.1), oy + 1.75 + 0.4 + i * 0.06, oz - 0.2, 8);
    B.boxB(stucco, 0.9, 2.2, 1.0, s * 2.7, oy + 1.5, oz + 0.05);
    B.boxB(gold, 0.95, 0.12, 1.04, s * 2.7, oy + 3.7, oz + 0.05);
  }

  // ---------------------------------------------------------------- pews
  B.box(pewFloor, 3.85, 0.06, 11.2, -2.72, 0.03, -10.15);
  B.box(pewFloor, 3.85, 0.06, 11.2, 2.72, 0.03, -10.15);
  const pewZ: number[] = [];
  for (let j = 0; j < 11; j++) pewZ.push(-5.2 - j * 1.0);
  for (const s of [-1, 1]) {
    const x0 = s * 0.85;
    const x1 = s * 4.6;
    const cx = (x0 + x1) / 2;
    const w = Math.abs(x1 - x0);
    for (const zc of pewZ) {
      B.box(pew, w, 0.05, 0.42, cx, 0.45, zc);
      B.addGeo(unit, pew, cx, 0.76, zc + 0.25, -0.12, 0, 0, w, 0.5, 0.05);
      B.box(pewDark, w, 0.04, 0.06, cx, 1.0, zc + 0.27);
      B.box(pewDark, w, 0.07, 0.14, cx, 0.16, zc - 0.42); // kneeler
      B.box(pew, w, 0.05, 0.22, cx, 0.86, zc - 0.62); // book ledge on the next back
      for (const ex of [x0, x1]) {
        B.box(pewDark, 0.07, 0.98, 0.78, ex, 0.49, zc - 0.05);
        B.addGeo(scroll, pewDark, ex, 1.02, zc - 0.05, 0, Math.PI / 2, 0, 0.78, 1, 1);
      }
    }
    // front kneeling bench
    B.box(pewDark, w, 0.95, 0.06, cx, 0.5, pewZ[pewZ.length - 1] - 0.72);
    blockers.push({ minX: Math.min(x0, x1) - 0.05, maxX: Math.max(x0, x1) + 0.05, minZ: -15.8, maxZ: -4.7 });
  }

  // ---------------------------------------------------------------- pulpit (north wall)
  const pz = -11.6;
  const px = -NAVE_W + 0.62;
  B.addGeo(new THREE.CylinderGeometry(0.62, 0.5, 1.0, 20, 1, false, Math.PI, Math.PI), stucco, px - 0.1, 2.85, pz);
  B.addGeo(new THREE.CylinderGeometry(0.64, 0.64, 0.08, 20, 1, false, Math.PI, Math.PI), gold, px - 0.1, 3.38, pz);
  B.addGeo(new THREE.ConeGeometry(0.5, 0.8, 20, 1, false, Math.PI, Math.PI), stucco, px - 0.1, 1.95, pz, Math.PI, 0, 0);
  B.sphere(gold, 0.09, px - 0.1, 1.5, pz);
  for (const a of [-0.9, 0, 0.9]) B.addGeo(volute, gold, px - 0.1 + Math.cos(a) * 0.6, 2.85, pz + Math.sin(a) * 0.6, 0, -a + Math.PI / 2, 0, 1.2, 1.2, 1);
  B.box(pinkMarble, 0.08, 1.4, 1.1, -NAVE_W + 0.04, 4.0, pz); // back panel
  B.cyl(stucco, 0.85, 0.85, 0.16, px, 4.85, pz, 22); // sounding board
  B.cyl(gold, 0.87, 0.87, 0.05, px, 4.75, pz, 22);
  B.addGeo(new THREE.ConeGeometry(0.5, 0.7, 16), gold, px, 5.28, pz);
  B.sphere(gold, 0.12, px, 5.7, pz);
  // a dove under the sounding board
  B.addGeo(new THREE.CircleGeometry(0.16, 12), std(0xffffff, 0.6, 0, { emissive: 0xfff4d8, emissiveIntensity: 0.4 }), px, 4.76, pz, Math.PI / 2, 0, 0);

  // ---------------------------------------------------------------- side altars (by the chancel arch)
  const sideAltar = (s: number, paintTex: THREE.Texture) => {
    const x = s * 4.2;
    const z = -17.6;
    B.boxB(pinkMarble, 1.25, 0.92, 0.6, x, 0, z + 0.05);
    B.box(gold, 1.27, 0.05, 0.62, x, 0.92, z + 0.05);
    B.boxB(redMarble, 1.5, 0.6, 0.3, x, 0.95, z - 0.2);
    for (const cx of [-0.62, 0.62]) {
      B.cyl(redMarble, 0.09, 0.1, 2.1, x + cx, 2.6, z - 0.15, 12);
      B.box(gold, 0.24, 0.16, 0.24, x + cx, 3.7, z - 0.15);
    }
    B.box(stucco, 1.7, 0.25, 0.4, x, 3.9, z - 0.2);
    B.box(gold, 1.72, 0.05, 0.42, x, 3.78, z - 0.2);
    B.addGeo(new THREE.PlaneGeometry(0.9, 1.6), std(0xffffff, 0.75, 0, { map: paintTex, emissive: 0xffffff, emissiveMap: paintTex, emissiveIntensity: 0.12 }), x, 2.55, z - 0.32);
    // frame
    B.box(gold, 1.0, 0.07, 0.05, x, 3.37, z - 0.32);
    B.box(gold, 1.0, 0.07, 0.05, x, 1.73, z - 0.32);
    B.box(gold, 0.07, 1.7, 0.05, x - 0.48, 2.55, z - 0.32);
    B.box(gold, 0.07, 1.7, 0.05, x + 0.48, 2.55, z - 0.32);
    // gilded crown
    B.addGeo(sunburstGeo, sunburstMat, x, 4.45, z - 0.25, 0, 0, 0, 0.55, 0.55, 1);
    for (const cx of [-0.42, 0.42]) {
      B.cyl(gold, 0.03, 0.05, 0.3, x + cx, 1.1, z - 0.05, 8);
      B.cyl(wax, 0.025, 0.025, 0.3, x + cx, 1.4, z - 0.05, 8);
    }
    blockers.push({ minX: Math.min(x - 0.75, x + 0.75), maxX: Math.max(x - 0.75, x + 0.75), minZ: z - 0.5, maxZ: z + 0.4 });
  };
  const sunburstMat = new THREE.MeshStandardMaterial({ map: sunburstTex(), transparent: true, alphaTest: 0.08, roughness: 0.3, metalness: 0.6, emissive: 0xc8902c, emissiveIntensity: 0.35, side: THREE.DoubleSide });
  sunburstMat.emissiveMap = sunburstMat.map;
  sideAltar(-1, paintingTex('madonna'));
  sideAltar(1, paintingTex('joseph'));
  // big side-wall blockers in the chancel corners
  blockers.push({ minX: -NAVE_W - 1, maxX: -CH_W, minZ: CH_END - 1, maxZ: -18.0 });
  blockers.push({ minX: CH_W, maxX: NAVE_W + 1, minZ: CH_END - 1, maxZ: -18.0 });

  // ---------------------------------------------------------------- high altar
  const az = CH_END + 0.35; // retable face
  const ay = 0.34;
  B.boxB(greyMarble, 5.6, 1.6, 0.7, 0, ay, az);
  B.box(gold, 5.62, 0.06, 0.72, 0, ay + 1.6, az);
  // mensa + antependium
  B.boxB(pinkMarble, 2.6, 0.95, 0.95, 0, ay, -22.55);
  B.box(gold, 2.64, 0.06, 1.0, 0, ay + 0.95, -22.55);
  B.box(gold, 1.6, 0.55, 0.02, 0, ay + 0.5, -22.07);
  B.box(redMarble, 1.45, 0.42, 0.02, 0, ay + 0.5, -22.06);
  B.box(linenMat, 2.5, 0.01, 0.9, 0, ay + 0.985, -22.55);
  B.box(linenMat, 2.5, 0.18, 0.01, 0, ay + 0.9, -22.08);
  // tabernacle
  B.boxB(gold, 0.9, 0.72, 0.5, 0, ay + 0.98, -22.85);
  B.box(redMarble, 0.4, 0.5, 0.02, 0, ay + 1.32, -22.59);
  B.addGeo(new THREE.SphereGeometry(0.42, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), gold, 0, ay + 1.7, -22.85, 0, 0, 0, 1, 0.8, 0.7);
  B.box(gold, 0.04, 0.3, 0.04, 0, ay + 2.15, -22.85);
  B.box(gold, 0.18, 0.04, 0.04, 0, ay + 2.2, -22.85);
  // candlesticks
  const flames = new FlameSet();
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = s * (0.62 + i * 0.22);
      const h = 0.42 - i * 0.06;
      B.cyl(gold, 0.03, 0.07, h, x, ay + 0.98 + h / 2, -22.75, 10);
      B.cyl(wax, 0.028, 0.028, 0.34, x, ay + 0.98 + h + 0.17, -22.75, 8);
      flames.add(x, ay + 0.98 + h + 0.34, -22.75, 0.035);
    }
  }
  // columns, entablature, painting
  for (const cx of [-2.35, -1.55, 1.55, 2.35]) {
    B.boxB(greyMarble, 0.5, 0.35, 0.5, cx, ay + 1.6, az + 0.25);
    B.cyl(gold, 0.24, 0.26, 0.12, cx, ay + 2.01, az + 0.25, 16);
    B.cyl(redMarble, 0.19, 0.22, 3.6, cx, ay + 3.87, az + 0.25, 16);
    B.box(gold, 0.56, 0.36, 0.56, cx, ay + 5.85, az + 0.25);
    B.addGeo(volute, gold, cx, ay + 5.78, az + 0.54, 0, 0, 0, 1.3, 1.3, 1);
  }
  B.box(pinkMarble, 5.8, 0.42, 0.85, 0, ay + 6.24, az + 0.2);
  B.box(gold, 5.84, 0.05, 0.87, 0, ay + 6.05, az + 0.2);
  B.box(gold, 5.84, 0.05, 0.87, 0, ay + 6.44, az + 0.2);
  B.boxB(redMarble, 2.4, 4.2, 0.2, 0, ay + 1.6, az);
  const assump = paintingTex('assumption');
  B.addGeo(new THREE.PlaneGeometry(1.9, 3.3), std(0xffffff, 0.72, 0, { map: assump, emissive: 0xffffff, emissiveMap: assump, emissiveIntensity: 0.16 }), 0, ay + 3.65, az + 0.12);
  B.box(gold, 2.12, 0.12, 0.08, 0, ay + 1.95, az + 0.14);
  B.box(gold, 2.12, 0.12, 0.08, 0, ay + 5.36, az + 0.14);
  B.box(gold, 0.12, 3.5, 0.08, -1.0, ay + 3.65, az + 0.14);
  B.box(gold, 0.12, 3.5, 0.08, 1.0, ay + 3.65, az + 0.14);
  B.addGeo(volute, gold, 0, ay + 5.55, az + 0.2, 0, 0, 0, 3.2, 2.0, 1);
  // crown (Auszug): gilded glory with the dove of the Holy Spirit
  B.addGeo(sunburstGeo, sunburstMat, 0, ay + 7.25, az + 0.15, 0, 0, 0, 1.5, 1.5, 1);
  for (const s of [-1, 1]) {
    B.addGeo(volute, gold, s * 1.3, ay + 6.75, az + 0.3, 0, 0, s * 0.4, 3.0, 2.4, 1);
    B.boxB(pinkMarble, 0.5, 0.4, 0.5, s * 2.35, ay + 6.45, az + 0.25);
    B.addGeo(new THREE.ConeGeometry(0.18, 0.55, 12), gold, s * 2.35, ay + 7.12, az + 0.25); // gilded urns
    B.sphere(gold, 0.16, s * 2.35, ay + 6.95, az + 0.25, 12);
  }
  // cherub heads with gilded wings
  const skinMat = std(0xf2dcc8, 0.6);
  for (const [cx, cy] of [
    [-0.75, 5.55],
    [0.75, 5.55],
    [-1.95, 6.85],
    [1.95, 6.85],
    [0, 6.55]
  ]) {
    B.sphere(skinMat, 0.11, cx, ay + cy, az + 0.45, 12);
    for (const s of [-1, 1]) B.addGeo(wingGeo, gold, cx + s * 0.13, ay + cy + 0.02, az + 0.42, 0, 0, s * -0.4, s, 1, 1);
  }
  blockers.push({ minX: -2.9, maxX: 2.9, minZ: CH_END, maxZ: -22.0 });
  // Ewiges Licht (sanctuary lamp)
  B.cyl(iron, 0.008, 0.008, 3.6, 2.0, 5.2, -20.6, 4);
  B.addGeo(new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), gold, 2.0, 3.38, -20.6);
  B.cyl(red, 0.07, 0.06, 0.16, 2.0, 3.36, -20.6, 12);
  const eternal = glowSprite(0xff3a2a, 0.6, 0.75);
  eternal.position.set(2.0, 3.42, -20.6);
  scene.add(eternal);

  // Triumphal cross hanging in the chancel arch
  B.box(pewDark, 0.12, 2.0, 0.1, 0, CH_SPRING + 0.4, -18.3);
  B.box(pewDark, 1.3, 0.12, 0.1, 0, CH_SPRING + 0.95, -18.3);
  B.box(skinMat, 0.16, 0.7, 0.08, 0, CH_SPRING + 0.55, -18.23);
  B.box(skinMat, 1.05, 0.07, 0.07, 0, CH_SPRING + 0.95, -18.23);
  B.sphere(skinMat, 0.09, 0, CH_SPRING + 1.0, -18.22, 10);
  B.addGeo(sunburstGeo, sunburstMat, 0, CH_SPRING + 0.95, -18.36, 0, 0, 0, 0.7, 0.7, 1);
  B.cyl(iron, 0.008, 0.008, 1.0, 0, CH_SPRING + 1.9, -18.3, 4);

  // statues of saints flanking the altar (white & gold, on brackets)
  const statues: Person[] = [];
  for (const s of [-1, 1]) {
    B.boxB(stucco, 0.5, 0.12, 0.45, s * 2.95, ay + 1.86, az + 0.35);
    B.box(gold, 0.52, 0.04, 0.47, s * 2.95, ay + 1.98, az + 0.35);
    const st = makePerson({ top: 0xf4f0e6, bottom: 0xf4f0e6, skin: 0xf3ede0, hair: 0xd9ad50, dress: true, apron: 0xdcb25c, scale: 0.95 });
    st.root.position.set(s * 2.95, ay + 2.0, az + 0.35);
    st.root.rotation.y = -s * 0.35;
    st.armL.rotation.set(-0.5 - (s < 0 ? 0.6 : 0), 0, 0.2);
    st.armR.rotation.set(-0.5 - (s > 0 ? 0.6 : 0), 0, -0.2);
    st.forearmL.rotation.x = -0.6;
    st.forearmR.rotation.x = -0.6;
    st.head.rotation.x = -0.2;
    scene.add(st.root);
    statues.push(st);
  }

  // ---------------------------------------------------------------- stations of the cross under the windows
  for (const s of [-1, 1]) {
    for (const z of winZ) {
      B.box(gold, 0.04, 0.62, 0.5, s * (NAVE_W - 0.03), 1.75, z);
      B.box(stationMat, 0.02, 0.5, 0.38, s * (NAVE_W - 0.06), 1.75, z);
      B.addGeo(new THREE.ConeGeometry(0.08, 0.14, 4), gold, s * (NAVE_W - 0.05), 2.13, z);
    }
  }

  // ---------------------------------------------------------------- votive candle stand (left side altar)
  const vx = -3.3;
  const vz = -16.55;
  B.boxB(iron, 0.9, 0.06, 0.45, vx, 0.62, vz);
  B.boxB(iron, 0.9, 0.06, 0.3, vx, 0.78, vz - 0.12);
  B.boxB(iron, 0.9, 0.06, 0.18, vx, 0.94, vz - 0.2);
  for (const [lx, lz] of [
    [-0.4, -0.18],
    [0.4, -0.18],
    [-0.4, 0.18],
    [0.4, 0.18]
  ]) B.box(iron, 0.03, 0.64, 0.03, vx + lx, 0.31, vz + lz);
  B.boxB(std(0x6a4a2a, 0.6), 0.22, 0.2, 0.16, vx + 0.62, 0.0, vz); // offering box
  blockers.push({ minX: vx - 0.5, maxX: vx + 0.75, minZ: vz - 0.3, maxZ: vz + 0.28 });
  const votiveSlots: [number, number, number][] = [];
  const tiers: [number, number][] = [
    [0.68, vz + 0.12],
    [0.84, vz - 0.12],
    [1.0, vz - 0.2]
  ];
  for (const [ty, tz] of tiers) for (let i = 0; i < 7; i++) votiveSlots.push([vx - 0.36 + i * 0.12, ty, tz]);
  const votive = std(0xb3261e, 0.35, 0, { transparent: true, opacity: 0.85 });
  for (const [x, y, z] of votiveSlots) B.cyl(votive, 0.04, 0.035, 0.08, x, y + 0.04, z, 8);
  const r = rng(77);
  const order = votiveSlots.map((_, i) => i).sort(() => r() - 0.5);
  let lit = 0;
  const votiveFlames = new FlameSet();
  const lightVotive = () => {
    if (lit >= order.length) return false;
    const [x, y, z] = votiveSlots[order[lit++]];
    votiveFlames.add(x, y + 0.08, z, 0.022);
    return true;
  };
  for (let i = 0; i < 9; i++) lightVotive();
  scene.add(flames.group, votiveFlames.group);
  const votiveGlow = glowSprite(0xffb050, 1.6, 0.45);
  votiveGlow.position.set(vx, 1.05, vz);
  scene.add(votiveGlow);

  // ---------------------------------------------------------------- chandeliers
  const chandeliers: THREE.PointLight[] = [];
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd890, emissiveIntensity: 2.2 });
  const crystal = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.55, metalness: 0.2 });
  for (const z of [-7.2, -12.8]) {
    const cy = 4.7;
    B.cyl(gold, 0.012, 0.012, NAVE_SPRING + NAVE_RISE - cy - 0.6, 0, (NAVE_SPRING + NAVE_RISE + cy + 0.6) / 2, z, 4);
    B.addGeo(new THREE.TorusGeometry(0.62, 0.025, 6, 28), gold, 0, cy, z, Math.PI / 2, 0, 0);
    B.addGeo(new THREE.TorusGeometry(0.36, 0.02, 6, 20), gold, 0, cy + 0.32, z, Math.PI / 2, 0, 0);
    B.cyl(gold, 0.05, 0.08, 0.9, 0, cy + 0.2, z, 10);
    B.sphere(crystal, 0.12, 0, cy - 0.3, z, 10, 1.4);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const rr = i % 2 ? 0.36 : 0.62;
      const yy = i % 2 ? cy + 0.32 : cy;
      B.cyl(wax, 0.02, 0.02, 0.14, Math.cos(a) * rr, yy + 0.09, z + Math.sin(a) * rr, 6);
      B.sphere(bulbMat, 0.028, Math.cos(a) * rr, yy + 0.19, z + Math.sin(a) * rr, 6, 1.6);
      B.sphere(crystal, 0.03, Math.cos(a) * rr, yy - 0.1, z + Math.sin(a) * rr, 6, 1.5);
    }
    const halo = glowSprite(0xffd28a, 2.2, 0.35);
    halo.position.set(0, cy + 0.15, z);
    scene.add(halo);
    const l = warmPoint(0xffd29a, 3.2, 13, 0, cy - 0.2, z);
    scene.add(l);
    chandeliers.push(l);
  }

  // ---------------------------------------------------------------- people: a few quiet worshippers + the sexton
  const worshippers: { p: Person; phase: number }[] = [];
  const sitIn = (row: number, x: number, o: Parameters<typeof makePerson>[0]) => {
    const p = makePerson({ ...o, seated: true });
    p.root.position.set(x, 0.0, pewZ[row] + 0.06);
    p.armL.rotation.set(-0.95, 0, 0.32);
    p.armR.rotation.set(-0.95, 0, -0.32);
    p.forearmL.rotation.set(-1.15, 0, 0);
    p.forearmR.rotation.set(-1.15, 0, 0);
    p.head.rotation.x = 0.28;
    scene.add(p.root);
    blobShadow(B, x, pewZ[row], 0.6, 0.5, 0.07);
    worshippers.push({ p, phase: r() * 10 });
  };
  sitIn(2, -2.2, { top: 0x3d4a5c, bottom: 0x2c2c34, hair: 0xd6d2ca, dress: true, apron: 0x5c3a4a });
  sitIn(5, 3.1, { top: 0x5a6b4a, bottom: 0x3a3428, hair: 0x6b6156, vest: 0x2f4a2c });
  sitIn(7, -3.4, { top: 0xa83a3a, bottom: 0x2b3448, hair: 0x8a5a32 });
  const sexton = makePerson({ top: 0x1e1e22, bottom: 0x1e1e22, hair: 0xb7b3ab, apron: 0xf4f1ea });
  sexton.root.position.set(-1.4, 0.34, -22.7);
  sexton.root.rotation.y = -Math.PI / 2 + 0.25;
  scene.add(sexton.root);
  const sextonPole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 5), gold);
  sextonPole.position.set(0, -0.5, 0);
  sexton.handR.add(sextonPole);

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0xfff6ea, 0x6e5a46, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d0, 0.9);
  sun.position.set(14, 10, -10);
  sun.target.position.set(0, 0, -10);
  scene.add(sun, sun.target);
  const altarLight = warmPoint(0xffd9a0, 7.5, 11, 0, 4.2, -19.8);
  const organLight = warmPoint(0xfff0da, 2.2, 9, 0, 5.6, -3.0);
  const doorLight = warmPoint(0xfff3e0, 1.6, 6, 0, 2.0, -1.0);
  scene.add(altarLight, organLight, doorLight);
  const altarGlow = glowSprite(0xffcf70, 3.4, 0.28);
  altarGlow.position.set(0, ay + 7.25, az + 0.4);
  scene.add(altarGlow);

  scene.add(B.bake(false, true));

  // ---------------------------------------------------------------- hotspots
  hotspots.push({
    x: vx + 0.2,
    z: vz + 0.75,
    radius: 0.95,
    label: 'Light a candle',
    action: () => (lightVotive() ? 'You drop a coin in the box and light a candle. It flickers beside the others.' : 'Every candle is already burning.')
  });
  hotspots.push({
    x: 0,
    z: -20.6,
    radius: 1.3,
    label: 'Look at the high altar',
    action: () => 'The gilded baroque high altar: the painting shows Mary taken up into heaven, the feast this church is named after (15 August).'
  });
  hotspots.push({
    x: 0,
    z: -10.0,
    radius: 1.0,
    label: 'Sit for a moment',
    action: () => 'You slide into a pew. Quiet, cool air, a little incense, the tick of the tower clock somewhere above.'
  });
  hotspots.push({
    x: 0,
    z: -2.6,
    radius: 1.1,
    label: 'Look up at the organ',
    action: () => 'The organ loft: on Sundays the whole nave fills with sound. Today the organist is only practising.'
  });

  // ---------------------------------------------------------------- update / daylight
  const shaftMats = shafts.map((s) => s.material as THREE.MeshBasicMaterial);
  const poolMats = pools.map((p) => p.material as THREE.MeshBasicMaterial);
  let dayK = 1;
  const room: InteriorRoom = {
    scene,
    bounds: { minX: -NAVE_W + 0.15, maxX: NAVE_W - 0.15, minZ: CH_END + 0.2, maxZ: -0.25 },
    ceiling: NAVE_SPRING + NAVE_RISE,
    cameraCeiling: (_x, z) => (z > GALLERY_Z - 0.2 ? GALLERY_Y - 0.05 : z < -18 ? CH_SPRING + 1.2 : NAVE_SPRING + 1.5),
    blockers,
    platforms,
    hotspots,
    spawn: { x: 0, z: -2.7, heading: 0 },
    exit: { x: 0, z: -0.6 },
    surface: 'stone',
    update(dt, t) {
      flames.update(t);
      votiveFlames.update(t);
      eternal.material.opacity = 0.65 + Math.sin(t * 9) * 0.08 + Math.sin(t * 23) * 0.05;
      votiveGlow.material.opacity = 0.42 + Math.sin(t * 7.1) * 0.05;
      shaftMats.forEach((m, i) => (m.opacity = 0.11 * dayK * (0.85 + 0.15 * Math.sin(t * 0.35 + i * 1.7))));
      poolMats.forEach((m, i) => (m.opacity = 0.3 * dayK * (0.88 + 0.12 * Math.sin(t * 0.35 + i * 1.7))));
      for (const w of worshippers) {
        w.p.head.rotation.x = 0.28 + Math.sin(t * 0.4 + w.phase) * 0.06;
        w.p.body.rotation.x = Math.sin(t * 0.25 + w.phase) * 0.025;
      }
      // the sexton lights the altar candles, one after the other
      const cyc = (t % 9) / 9;
      const reach = cyc < 0.5 ? Math.sin(cyc * 2 * Math.PI) : 0;
      sexton.armR.rotation.x = -0.4 - reach * 1.6;
      sexton.forearmR.rotation.x = -0.3 - reach * 0.4;
      sexton.head.rotation.x = -0.25 * reach;
      sexton.head.rotation.y = Math.sin(t * 0.2) * 0.2;
      void dt;
    },
    setDaylight(night) {
      dayK = 1 - night;
      winMat.color.copy(DAY_WIN).lerp(NIGHT_WIN, night);
      chWinMat.color.copy(DAY_WIN).lerp(NIGHT_WIN, night);
      dayDoor.emissiveIntensity = 1.1 - night * 0.95;
      sun.intensity = 0.9 * dayK;
      hemi.intensity = 0.95 - night * 0.55;
      for (const l of chandeliers) l.intensity = 3.2 + night * 2.4;
      altarLight.intensity = 7.5 + night * 2;
      organLight.intensity = 2.2 - night * 1.2;
    }
  };
  return room;
}

// ---------------------------------------------------------------- shared little geometries & mats

const unit = new THREE.BoxGeometry(1, 1, 1);
const linenMat = std(0xf6f2e8, 0.9);
const stationMat = std(0xffffff, 0.8, 0, {
  map: canvasTex(64, 80, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#6c7a8a');
    g.addColorStop(1, '#4a3a2c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2a1e16';
    ctx.fillRect(w * 0.45, h * 0.2, w * 0.08, h * 0.6);
    ctx.fillRect(w * 0.3, h * 0.32, w * 0.4, h * 0.06);
    ctx.fillStyle = '#b8443a';
    ctx.beginPath();
    ctx.arc(w * 0.28, h * 0.72, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3c5a8c';
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.74, 7, 0, Math.PI * 2);
    ctx.fill();
  })
});

/** Small C-scroll (volute) as a flat extruded ornament. */
const volute = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(-0.12, -0.02);
  sh.bezierCurveTo(-0.14, 0.1, 0.0, 0.14, 0.05, 0.06);
  sh.bezierCurveTo(0.08, 0.0, 0.0, -0.04, -0.02, 0.02);
  sh.bezierCurveTo(-0.03, 0.06, 0.03, 0.06, 0.02, 0.03);
  sh.lineTo(0.1, 0.05);
  sh.bezierCurveTo(0.16, -0.06, -0.02, -0.12, -0.12, -0.02);
  return new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -0.015);
})();

/** Carved pew-end top scroll. */
const scroll = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(-0.5, 0);
  sh.lineTo(0.5, 0);
  sh.bezierCurveTo(0.5, 0.12, 0.3, 0.14, 0.2, 0.06);
  sh.bezierCurveTo(0.05, 0.0, -0.3, 0.02, -0.5, 0.16);
  sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false, curveSegments: 6 }).translate(0, -0.02, -0.035);
})();

/** Cherub wing (flat feathered fan). */
const wingGeo = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.bezierCurveTo(0.08, 0.14, 0.22, 0.12, 0.26, 0.04);
  sh.bezierCurveTo(0.2, 0.02, 0.18, -0.04, 0.12, -0.06);
  sh.bezierCurveTo(0.08, -0.04, 0.04, -0.05, 0, 0);
  return new THREE.ShapeGeometry(sh, 6);
})();

const sunburstGeo = new THREE.PlaneGeometry(1, 1);

// ---------------------------------------------------------------- textures

function marbleTex(base: string, vein: string, seed: number): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx, w, h) => {
    const r = rng(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + r() * 0.05})`;
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 10 + r() * 40, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = vein;
    for (let i = 0; i < 9; i++) {
      ctx.globalAlpha = 0.25 + r() * 0.45;
      ctx.lineWidth = 0.6 + r() * 1.8;
      ctx.beginPath();
      let x = r() * w;
      let y = 0;
      ctx.moveTo(x, y);
      while (y < h) {
        x += (r() - 0.5) * 40;
        y += 10 + r() * 22;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

/** Round-headed leaded window; `choir` adds a stronger coloured border. Outside the arch is transparent. */
function windowTex(choir = false): THREE.CanvasTexture {
  const t = canvasTex(128, 256, (ctx, w, h) => {
    const r = rng(choir ? 91 : 93);
    ctx.clearRect(0, 0, w, h);
    const arch = () => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, w / 2);
      ctx.arc(w / 2, w / 2, w / 2, Math.PI, 0);
      ctx.lineTo(w, h);
      ctx.closePath();
    };
    ctx.save();
    arch();
    ctx.clip();
    // pale leaded glass (diamond quarries), slightly warm, brighter at the top
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#fffaf0');
    g.addColorStop(1, '#efe8d8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let y = -8; y < h + 8; y += 14) {
      for (let x = -8; x < w + 8; x += 12) {
        const tint = r();
        ctx.fillStyle = tint < 0.1 ? 'rgba(255,214,150,0.35)' : tint < 0.16 ? 'rgba(170,200,255,0.3)' : 'rgba(255,255,255,0.0)';
        ctx.beginPath();
        ctx.moveTo(x + 6, y);
        ctx.lineTo(x + 12, y + 7);
        ctx.lineTo(x + 6, y + 14);
        ctx.lineTo(x, y + 7);
        ctx.fill();
      }
    }
    ctx.strokeStyle = 'rgba(70,64,60,0.55)';
    ctx.lineWidth = 1;
    for (let k = -h; k < h + w; k += 12) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + h * 0.86, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(k + h * 0.86, 0);
      ctx.lineTo(k, h);
      ctx.stroke();
    }
    // coloured border
    const bw = choir ? 12 : 8;
    const cols = ['#c8283a', '#2f5fb8', '#e6b23a', '#3c8a4a'];
    for (let y = w / 2; y < h; y += 16) {
      for (const x of [0, w - bw]) {
        ctx.fillStyle = cols[Math.floor(r() * cols.length)];
        ctx.fillRect(x, y, bw, 14);
      }
    }
    ctx.lineWidth = bw;
    ctx.strokeStyle = choir ? '#2f5fb8' : '#c8a03a';
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w / 2 - bw / 2, Math.PI, 0);
    ctx.stroke();
    // medallion
    const my = choir ? h * 0.45 : w / 2 + 6;
    const mr = choir ? 30 : 18;
    const mg = ctx.createRadialGradient(w / 2, my, 2, w / 2, my, mr);
    mg.addColorStop(0, '#ffe9a0');
    mg.addColorStop(0.5, choir ? '#d23a48' : '#e0a83a');
    mg.addColorStop(1, '#2f5fb8');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(w / 2, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,50,40,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    // stone reveal edge
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#d8d0c0';
    arch();
    ctx.stroke();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Gilded sunburst glory with the dove of the Holy Spirit (alpha outside the rays). */
function sunburstTex(): THREE.CanvasTexture {
  const t = canvasTex(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const len = i % 2 ? w * 0.36 : w * 0.49;
      ctx.fillStyle = i % 2 ? '#c99a3a' : '#f0c860';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a - 0.05) * 20, cy + Math.sin(a - 0.05) * 20);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.lineTo(cx + Math.cos(a + 0.05) * 20, cy + Math.sin(a + 0.05) * 20);
      ctx.fill();
    }
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.22);
    g.addColorStop(0, '#fffbe8');
    g.addColorStop(0.6, '#f6d47a');
    g.addColorStop(1, '#d9a640');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.2, 0, Math.PI * 2);
    ctx.fill();
    // dove
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 9, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(cx - 34, cy - 22, cx - 40, cy + 2);
    ctx.quadraticCurveTo(cx - 20, cy + 4, cx, cy + 6);
    ctx.quadraticCurveTo(cx + 20, cy + 4, cx + 40, cy + 2);
    ctx.quadraticCurveTo(cx + 34, cy - 22, cx, cy);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy - 14, 6, 0, Math.PI * 2);
    ctx.fill();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Stylised baroque altar paintings. */
function paintingTex(kind: 'assumption' | 'madonna' | 'joseph'): THREE.CanvasTexture {
  const t = canvasTex(256, 448, (ctx, w, h) => {
    const r = rng(kind.length * 17);
    // sky: golden glory above, deep blue below
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#fff1c0');
    g.addColorStop(0.3, '#f0c070');
    g.addColorStop(0.62, '#6f8fb8');
    g.addColorStop(1, '#2a2f3e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // clouds
    for (let i = 0; i < 26; i++) {
      const y = h * (0.25 + r() * 0.45);
      ctx.fillStyle = `rgba(${230 + r() * 25},${215 + r() * 30},${200 + r() * 30},${0.35 + r() * 0.35})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, y, 22 + r() * 30, 12 + r() * 14, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const cx = w / 2;
    const fy = kind === 'assumption' ? h * 0.36 : h * 0.45;
    // halo
    const hg = ctx.createRadialGradient(cx, fy - 52, 4, cx, fy - 52, 60);
    hg.addColorStop(0, 'rgba(255,250,220,1)');
    hg.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, fy - 52, 60, 0, Math.PI * 2);
    ctx.fill();
    // figure: mantle + robe
    const mantle = kind === 'joseph' ? '#7a5a2a' : '#2f55a0';
    const robe = kind === 'joseph' ? '#3a6a4a' : '#b8323a';
    ctx.fillStyle = mantle;
    ctx.beginPath();
    ctx.moveTo(cx, fy - 40);
    ctx.bezierCurveTo(cx - 70, fy + 20, cx - 60, fy + 120, cx - 40, fy + 150);
    ctx.lineTo(cx + 46, fy + 150);
    ctx.bezierCurveTo(cx + 62, fy + 110, cx + 70, fy + 10, cx, fy - 40);
    ctx.fill();
    ctx.fillStyle = robe;
    ctx.beginPath();
    ctx.moveTo(cx - 18, fy - 30);
    ctx.lineTo(cx + 18, fy - 30);
    ctx.lineTo(cx + 24, fy + 140);
    ctx.lineTo(cx - 22, fy + 140);
    ctx.fill();
    // face + raised arms (assumption) or child (madonna) or lily (joseph)
    ctx.fillStyle = '#f2d2b4';
    ctx.beginPath();
    ctx.arc(cx, fy - 52, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kind === 'joseph' ? '#4a3220' : '#6a4426';
    ctx.beginPath();
    ctx.arc(cx, fy - 58, 15, Math.PI, 0);
    ctx.fill();
    if (kind === 'assumption') {
      ctx.strokeStyle = '#f2d2b4';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(cx - 30, fy - 12);
      ctx.lineTo(cx - 52, fy - 62);
      ctx.moveTo(cx + 30, fy - 12);
      ctx.lineTo(cx + 52, fy - 62);
      ctx.stroke();
      // apostles round the empty tomb below
      ctx.fillStyle = '#5a4a3c';
      ctx.fillRect(cx - 50, h * 0.86, 100, 30);
      for (let i = 0; i < 6; i++) {
        const x = 20 + i * ((w - 40) / 5);
        ctx.fillStyle = ['#7a2a2a', '#2a4a6a', '#6a5a2a', '#3a5a3a'][i % 4];
        ctx.beginPath();
        ctx.ellipse(x, h * 0.9, 16, 34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e0bca0';
        ctx.beginPath();
        ctx.arc(x, h * 0.83, 8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'madonna') {
      ctx.fillStyle = '#f5dcc4';
      ctx.beginPath();
      ctx.arc(cx + 14, fy + 10, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4efe6';
      ctx.beginPath();
      ctx.ellipse(cx + 10, fy + 36, 14, 20, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#5a7a3a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + 30, fy + 100);
      ctx.lineTo(cx + 36, fy - 30);
      ctx.stroke();
      ctx.fillStyle = '#fbfaf2';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(cx + 36, fy - 30 + i * 16, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // putti dabs
    for (let i = 0; i < 6; i++) {
      const x = r() * w;
      const y = h * (0.08 + r() * 0.3);
      ctx.fillStyle = '#f0cfb2';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.ellipse(x - 9, y - 2, 7, 3, 0.4, 0, Math.PI * 2);
      ctx.ellipse(x + 9, y - 2, 7, 3, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // varnish vignette
    const v = ctx.createRadialGradient(cx, h / 2, h * 0.25, cx, h / 2, h * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(30,18,8,0.45)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Stucco barrel vault with painted oval ceiling frescoes (u = across, v = along the nave). */
function vaultTex(choir: boolean): THREE.CanvasTexture {
  const t = canvasTex(1024, 1024, (ctx, w, h) => {
    const r = rng(choir ? 211 : 213);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#e9e1d0');
    g.addColorStop(0.5, '#fbf7ee');
    g.addColorStop(1, '#e9e1d0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // light stucco tracery along the edges
    ctx.strokeStyle = 'rgba(200,160,80,0.55)';
    ctx.lineWidth = 4;
    for (const x of [w * 0.16, w * 0.84]) {
      for (let y = 30; y < h; y += 90) {
        ctx.beginPath();
        ctx.arc(x, y, 26, 0.2, Math.PI * 1.6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y + 45, 14, Math.PI, Math.PI * 2.6);
        ctx.stroke();
      }
    }
    const frescoes: [number, number, number][] = choir
      ? [[h * 0.5, w * 0.27, h * 0.3]]
      : [
          [h * 0.24, w * 0.24, h * 0.16],
          [h * 0.62, w * 0.3, h * 0.22]
        ];
    for (const [fy, rx, ry] of frescoes) {
      // gilded stucco frame
      ctx.fillStyle = '#d9ad52';
      ctx.beginPath();
      ctx.ellipse(w / 2, fy, rx + 16, ry + 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f7f1e4';
      ctx.beginPath();
      ctx.ellipse(w / 2, fy, rx + 8, ry + 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(w / 2, fy, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();
      const sky = ctx.createRadialGradient(w / 2, fy, 10, w / 2, fy, Math.max(rx, ry));
      sky.addColorStop(0, '#fff3c8');
      sky.addColorStop(0.35, '#f2cf86');
      sky.addColorStop(0.7, '#8fb0d6');
      sky.addColorStop(1, '#5d7fae');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 36; i++) {
        const a = r() * Math.PI * 2;
        const d = 0.45 + r() * 0.5;
        ctx.fillStyle = `rgba(255,${240 + r() * 15},${225 + r() * 25},${0.35 + r() * 0.4})`;
        ctx.beginPath();
        ctx.ellipse(w / 2 + Math.cos(a) * rx * d, fy + Math.sin(a) * ry * d, 30 + r() * 40, 18 + r() * 20, a, 0, Math.PI * 2);
        ctx.fill();
      }
      // figures on clouds
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + r() * 0.3;
        const x = w / 2 + Math.cos(a) * rx * 0.68;
        const y = fy + Math.sin(a) * ry * 0.68;
        ctx.fillStyle = ['#b8323a', '#2f55a0', '#d9a640', '#3c7a4a', '#f4efe6'][i % 5];
        ctx.beginPath();
        ctx.ellipse(x, y, 14, 24, a + Math.PI / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#efcdb0';
        ctx.beginPath();
        ctx.arc(x - Math.cos(a) * 22, y - Math.sin(a) * 22, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      // central figure in glory
      ctx.fillStyle = '#2f55a0';
      ctx.beginPath();
      ctx.ellipse(w / 2, fy + 10, 26, 46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff8e0';
      ctx.beginPath();
      ctx.arc(w / 2, fy - 38, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
