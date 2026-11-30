import * as THREE from 'three';
import {
  Blocker,
  blobShadow,
  canvasTex,
  glow,
  glowSprite,
  Hotspot,
  InteriorRoom,
  makeCow,
  makePerson,
  plasterTex,
  rng,
  StaticBatch,
  std,
  tileTex,
  warmPoint
} from './kit';

/**
 * Weipertshausen dairy farm — the milking-robot room in the white SE block of the barn (quill/interiors).
 *
 * Local frame: the glazed door is at z = 0, the room runs to z = -9.5. Looking in from the door: the
 * robot milking box on the left (a cow in the stall, the robot arm under her with the four teat cups on,
 * a touch screen on the box), a wide gate in the left wall into the barn with the next cow waiting, the
 * stainless bulk milk tank with its cooling unit on the right, and the wash-up corner at the back.
 * The robot is deliberately generic: no brand, no logos.
 */

const MIN_X = -4.2;
const MAX_X = 4.2;
const MIN_Z = -9.5;
const H = 3.3;

export function buildMilkRoom(): InteriorRoom {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2520);
  scene.environmentIntensity = 0.7;

  const B = new StaticBatch();
  const blockers: Blocker[] = [];
  const hotspots: Hotspot[] = [];

  // ---------------------------------------------------------------- materials
  const floor = std(0xffffff, 0.45, 0, { map: epoxyTex() });
  const tiles = std(0xffffff, 0.35, 0, { map: tileTex(['#f4f5f3', '#eef0ee', '#f7f7f5'], '#c9ccc9', 8, 3, 61, 0.08) });
  const paint = std(0xffffff, 0.9, 0, { map: plasterTex('#eef0ec', 2, 63) });
  const ceilingMat = std(0xe4e7e6, 0.85);
  const steel = std(0xd9dde0, 0.24, 1.0);
  const brushed = std(0xc3c8cc, 0.36, 0.95);
  const galv = std(0xa9b0b2, 0.45, 0.8);
  const rubber = std(0x141516, 0.75);
  const robotWhite = std(0xf1f2f0, 0.38, 0.05);
  const robotGrey = std(0x4a5056, 0.45, 0.2);
  const darkGrey = std(0x2a2e33, 0.5, 0.1);
  const yellow = std(0xf2c21c, 0.5);
  const blue = std(0x2a64b8, 0.5);
  const red = std(0xb8262a, 0.5);
  const green = std(0x3f8a3a, 0.6);
  const concrete = std(0x8d8a84, 0.95);
  const straw = std(0xffffff, 0.95, 0, { map: strawTex() });
  const barnWood = std(0x5a4128, 0.85);
  const pane = new THREE.MeshStandardMaterial({ color: 0xdfeeff, emissive: 0xdfeeff, emissiveIntensity: 1.1, roughness: 0.2 });
  const ledMat = glow(0xf4f8ff, 2.2);
  const NIGHT_PANE = new THREE.Color(0x1c2638);

  // ---------------------------------------------------------------- shell: tiled to 2 m, painted above
  const w = MAX_X - MIN_X;
  const d = -MIN_Z;
  B.box(floor, w, 0.1, d, 0, -0.05, MIN_Z / 2);
  B.box(ceilingMat, w, 0.1, d, 0, H + 0.05, MIN_Z / 2);
  const TILE_H = 2.0;
  const wall = (len: number, x: number, z: number, ry: number) => {
    B.box(paint, len, H, 0.3, x - Math.sin(ry) * 0.15, H / 2, z - Math.cos(ry) * 0.15, ry);
    B.box(tiles, len, TILE_H, 0.02, x + Math.sin(ry) * 0.01, TILE_H / 2, z + Math.cos(ry) * 0.01, ry);
    B.box(std(0xb9bdbb, 0.5), len, 0.04, 0.04, x + Math.sin(ry) * 0.02, TILE_H, z + Math.cos(ry) * 0.02, ry);
    B.box(std(0x7d8483, 0.6), len, 0.1, 0.03, x + Math.sin(ry) * 0.02, 0.05, z + Math.cos(ry) * 0.02, ry);
  };
  wall(w, 0, MIN_Z, 0);
  wall(d, MAX_X, MIN_Z / 2, -Math.PI / 2);
  // left wall with the wide barn gate opening (z -2.3 .. -7.7, height 2.7)
  const gateZ0 = -2.3;
  const gateZ1 = -7.7;
  const gateH = 2.7;
  wall(-gateZ0, MIN_X, gateZ0 / 2, Math.PI / 2);
  wall(gateZ1 - MIN_Z, MIN_X, (gateZ1 + MIN_Z) / 2, Math.PI / 2);
  B.box(paint, 0.3, H - gateH, gateZ0 - gateZ1, MIN_X - 0.15, gateH + (H - gateH) / 2, (gateZ0 + gateZ1) / 2);
  B.box(galv, 0.12, 0.12, gateZ0 - gateZ1, MIN_X, gateH, (gateZ0 + gateZ1) / 2);
  // front wall with the glazed door
  const doorW = 1.4;
  const doorH = 2.3;
  const side = (w - doorW) / 2;
  for (const s of [-1, 1]) {
    B.box(paint, side, H, 0.3, s * (doorW / 2 + side / 2), H / 2, 0.15);
    B.box(tiles, side, TILE_H, 0.02, s * (doorW / 2 + side / 2), TILE_H / 2, -0.01);
  }
  B.box(paint, doorW, H - doorH, 0.3, 0, doorH + (H - doorH) / 2, 0.15);
  B.box(pane, doorW - 0.1, doorH - 0.1, 0.02, 0, doorH / 2, 0.29);
  for (const s of [-1, 1]) B.box(galv, 0.06, doorH, 0.12, s * (doorW / 2 - 0.03), doorH / 2, 0.0);
  B.box(galv, doorW, 0.06, 0.12, 0, doorH, 0.0);
  // high window over the tank (right wall) + one at the back
  for (const z of [-4.2, -6.6]) {
    B.box(pane, 0.02, 0.7, 1.4, MAX_X - 0.01, 2.55, z);
    B.box(galv, 0.08, 0.06, 1.5, MAX_X - 0.03, 2.2, z);
    B.box(galv, 0.08, 0.06, 1.5, MAX_X - 0.03, 2.9, z);
    B.box(galv, 0.08, 0.7, 0.05, MAX_X - 0.03, 2.55, z);
  }
  // floor drain channel
  B.box(darkGrey, 0.2, 0.012, 6.2, -0.4, 0.006, -5.2);
  for (let z = -2.2; z > -8.2; z -= 0.1) B.box(galv, 0.2, 0.014, 0.025, -0.4, 0.008, z);

  // LED tube fittings
  const ledZ = [-2.0, -4.6, -7.2];
  for (const z of ledZ) {
    for (const x of [-2.2, 1.9]) {
      B.box(galv, 0.22, 0.06, 1.6, x, H - 0.05, z);
      B.box(ledMat, 0.12, 0.03, 1.5, x, H - 0.09, z);
    }
  }

  // ---------------------------------------------------------------- the barn beyond the gate
  B.box(concrete, 6, 0.1, 9, MIN_X - 3.0, -0.05, -5);
  B.box(straw, 3.2, 0.06, 6.5, MIN_X - 3.2, 0.03, -5);
  B.box(barnWood, 0.3, 4, 9, MIN_X - 6.0, 2, -5);
  B.box(barnWood, 6, 0.2, 9, MIN_X - 3.0, 4.0, -5);
  for (const z of [-0.45, -9.55]) B.box(barnWood, 6, 4, 0.2, MIN_X - 3.0, 2, z);
  for (let x = MIN_X - 5.6; x < MIN_X; x += 1.2) B.box(std(0x3e2c1a, 0.9), 0.18, 0.24, 9, x, 3.8, -5); // rafters
  for (let z = -1.5; z > -9; z -= 1.2) {
    // cubicle loops
    B.addGeo(new THREE.TorusGeometry(0.5, 0.03, 6, 16, Math.PI), galv, MIN_X - 4.6, 0.6, z, 0, Math.PI / 2, 0);
    B.box(galv, 2.0, 0.05, 0.05, MIN_X - 5.0, 1.1, z);
  }
  // the barn gate (tubular, half open)
  for (let i = 0; i < 4; i++) B.box(galv, 0.05, 0.05, 2.6, MIN_X + 0.05, 0.35 + i * 0.35, -3.1);
  B.box(galv, 0.06, 1.4, 0.06, MIN_X + 0.05, 0.75, -1.8 - 0.05);
  B.box(galv, 0.06, 1.4, 0.06, MIN_X + 0.05, 0.75, -4.4);

  // ---------------------------------------------------------------- robot milking box
  const cowX = -2.85;
  const cowZ = -5.0;
  const rail = (x0: number, z0: number, x1: number, z1: number, y: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const geo = new THREE.CylinderGeometry(0.035, 0.035, len, 10).rotateX(Math.PI / 2);
    B.addGeo(geo, steel, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, Math.atan2(x1 - x0, z1 - z0), 0);
  };
  const post = (x: number, z: number, h = 1.45) => {
    B.cyl(steel, 0.045, 0.045, h, x, h / 2, z, 10);
    B.cyl(steel, 0.08, 0.08, 0.02, x, 0.01, z, 10);
  };
  const stallL = -3.55;
  const stallR = -2.15;
  const stallFront = -6.95;
  const stallBack = -2.9;
  for (const x of [stallL, stallR]) {
    post(x, stallFront);
    post(x, stallBack);
    post(x, -4.9);
    for (const y of [0.78, 1.18]) rail(x, stallFront, x, stallBack, y);
  }
  for (const y of [0.78, 1.18, 1.42]) rail(stallL, stallFront, stallR, stallFront, y); // exit gate
  for (const y of [0.78, 1.18]) rail(stallL, stallBack, stallR, stallBack, y); // entry gate
  rail(stallL, stallFront, stallL, stallBack, 1.45);
  rail(stallR, stallFront, stallR, stallBack, 1.45);
  // rubber stall mat + slatted platform
  B.box(rubber, 1.4, 0.04, 4.05, (stallL + stallR) / 2, 0.02, (stallFront + stallBack) / 2);
  // concentrate feeder at the front
  B.cyl(steel, 0.24, 0.16, 0.2, cowX, 0.72, stallFront + 0.28, 18);
  B.cyl(darkGrey, 0.07, 0.07, 0.62, cowX, 1.03, stallFront - 0.05, 10);
  B.box(robotGrey, 0.3, 0.42, 0.3, cowX, 1.55, stallFront - 0.1);
  B.box(std(0x8d6a3a, 0.9), 0.3, 0.05, 0.25, cowX, 0.8, stallFront + 0.28); // pellets

  // robot cabinet on the cow's right side
  const cabX = -1.45;
  const cabZ = -6.3; // ahead of the udder, so the arm is visible from the walkway
  B.boxB(robotWhite, 0.62, 1.42, 1.25, cabX, 0, cabZ);
  B.boxB(robotGrey, 0.64, 0.12, 1.27, cabX, 0, cabZ);
  B.box(darkGrey, 0.02, 0.9, 0.9, cabX + 0.32, 0.86, cabZ);
  B.box(robotGrey, 0.66, 0.08, 1.29, cabX, 1.46, cabZ);
  // milk meter jar + vacuum gauges on the side
  const jarGlass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false });
  B.cyl(jarGlass, 0.09, 0.09, 0.42, cabX + 0.12, 1.72, cabZ + 0.38, 16);
  B.cyl(steel, 0.1, 0.1, 0.05, cabX + 0.12, 1.95, cabZ + 0.38, 16);
  B.cyl(steel, 0.1, 0.1, 0.05, cabX + 0.12, 1.5, cabZ + 0.38, 16);
  const milkJarMat = std(0xfbfaf4, 0.35);
  const milkJar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 14), milkJarMat);
  milkJar.position.set(cabX + 0.12, 1.53, cabZ + 0.38);
  milkJar.scale.y = 0.15;
  scene.add(milkJar);
  for (const dz of [-0.2, 0.05]) {
    B.cyl(steel, 0.07, 0.07, 0.03, cabX + 0.33, 1.15, cabZ + dz, 16, 0, Math.PI / 2);
    B.cyl(std(0xf8f8f2, 0.4), 0.06, 0.06, 0.032, cabX + 0.335, 1.15, cabZ + dz, 16, 0, Math.PI / 2);
  }
  // status light + hose bundle to the ceiling milk line
  B.sphere(glow(0x38e05a, 2.4), 0.03, cabX + 0.2, 1.52, cabZ - 0.5, 8);
  // robot arm reaching under the cow from the right
  const armRoot = new THREE.Group();
  armRoot.position.set(cabX - 0.3, 0.42, cabZ + 0.5);
  armRoot.rotation.y = 0.98; // swing back towards the udder
  armRoot.scale.x = 1.57;
  scene.add(armRoot);
  const armBaseYaw = armRoot.rotation.y;
  const armMeshes = new StaticBatch();
  armMeshes.box(robotGrey, 0.5, 0.14, 0.2, -0.25, 0, 0);
  armMeshes.cyl(darkGrey, 0.09, 0.09, 0.24, 0, 0, 0, 14);
  armMeshes.box(robotWhite, 0.42, 0.12, 0.26, -0.6, -0.04, 0, 0);
  armMeshes.box(darkGrey, 0.16, 0.1, 0.3, -0.84, -0.06, 0.02); // gripper / hub
  armMeshes.box(darkGrey, 0.1, 0.06, 0.1, -0.7, 0.07, -0.02); // 3D camera
  armRoot.add(armMeshes.bake(false, true));
  const laser = glowSprite(0xff3030, 0.22, 0.9);
  laser.position.set(-0.7, 0.08, -0.08);
  armRoot.add(laser);

  // the cow in the box, eating pellets while the robot milks her
  const cow = makeCow();
  cow.root.position.set(cowX, 0.04, cowZ);
  scene.add(cow.root);
  cow.head.rotation.x = 0.32;
  blobShadow(B, cowX, cowZ, 1.0, 2.4, 0.045);
  // teat cups + short milk tubes to the hub, long tubes to the cabinet
  const cupGeo = new THREE.CylinderGeometry(0.036, 0.03, 0.15, 12);
  const linerGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10);
  const cups: THREE.Mesh[] = [];
  const hub = armRoot.position.clone().add(new THREE.Vector3(-Math.cos(0.98), -0.06, Math.sin(0.98)).multiplyScalar(1.3));
  cow.teats.forEach((t, i) => {
    const cx = cowX + t.x;
    const cz = cowZ + t.z;
    const cup = new THREE.Mesh(cupGeo, steel);
    cup.position.set(cx, 0.04 + t.y - 0.1, cz);
    scene.add(cup);
    cups.push(cup);
    B.addGeo(linerGeo, rubber, cx, 0.04 + t.y - 0.02, cz);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx, 0.04 + t.y - 0.18, cz),
      new THREE.Vector3(cx + 0.06, 0.2 - i * 0.01, cz + 0.02),
      hub.clone().add(new THREE.Vector3(-0.05, 0, (i - 1.5) * 0.03))
    ]);
    B.addGeo(new THREE.TubeGeometry(curve, 10, 0.012, 6), rubber, 0, 0, 0);
  });
  for (let i = 0; i < 3; i++) {
    const curve = new THREE.CatmullRomCurve3([
      hub.clone().add(new THREE.Vector3(0.1, 0, (i - 1) * 0.04)),
      new THREE.Vector3(cabX - 0.55, 0.16, cabZ + 0.9 + i * 0.05),
      new THREE.Vector3(cabX - 0.31, 0.5 + i * 0.12, cabZ + 0.55)
    ]);
    B.addGeo(new THREE.TubeGeometry(curve, 10, i === 1 ? 0.016 : 0.011, 6), i === 1 ? std(0xe8efe8, 0.3, 0, { transparent: true, opacity: 0.8 }) : rubber, 0, 0, 0);
  }
  // touch screen on a swivel arm by the box
  const scr = screenCanvas();
  const scrMat = new THREE.MeshBasicMaterial({ map: scr.tex });
  B.cyl(steel, 0.025, 0.025, 1.6, -1.95, 0.8, -2.75, 8);
  B.boxB(darkGrey, 0.46, 0.32, 0.05, -1.82, 1.32, -2.68, 0.5);
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.26), scrMat);
  screenMesh.position.set(-1.807, 1.48, -2.655);
  screenMesh.rotation.y = 0.5;
  scene.add(screenMesh);

  blockers.push({ minX: MIN_X - 1, maxX: -0.98, minZ: MIN_Z, maxZ: -2.45 });

  // the next cow waiting at the barn gate
  const cow2 = makeCow();
  cow2.root.position.set(MIN_X - 1.6, 0.0, -3.7);
  cow2.root.rotation.y = -Math.PI / 2;
  scene.add(cow2.root);

  // ---------------------------------------------------------------- bulk milk tank
  const tX = 2.95;
  const tZ = -5.5;
  const tY = 1.3;
  const tR = 0.95;
  const tL = 3.4;
  B.addGeo(new THREE.CylinderGeometry(tR, tR, tL, 40, 1, true).rotateX(Math.PI / 2), brushed, tX, tY, tZ);
  for (const s of [-1, 1]) {
    B.addGeo(new THREE.SphereGeometry(tR, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX((s * Math.PI) / 2), brushed, tX, tY, tZ + s * (tL / 2), 0, 0, 0, 1, 1, 0.28);
    B.addGeo(new THREE.TorusGeometry(tR, 0.025, 6, 40), steel, tX, tY, tZ + s * (tL / 2), 0, 0, 0);
  }
  for (const z of [tZ - 1.0, tZ + 1.0]) B.addGeo(new THREE.TorusGeometry(tR + 0.01, 0.018, 6, 40), steel, tX, tY, z);
  for (const [lx, lz] of [
    [-0.55, -1.2],
    [0.55, -1.2],
    [-0.55, 1.2],
    [0.55, 1.2]
  ]) {
    B.cyl(steel, 0.045, 0.05, tY - 0.3, tX + lx, (tY - 0.3) / 2, tZ + lz, 10);
    B.cyl(steel, 0.08, 0.08, 0.03, tX + lx, 0.015, tZ + lz, 10);
  }
  // manway lid + agitator + ladder
  B.cyl(steel, 0.3, 0.3, 0.12, tX - 0.1, tY + tR + 0.02, tZ + 0.8, 24);
  B.cyl(steel, 0.32, 0.32, 0.03, tX - 0.1, tY + tR + 0.09, tZ + 0.8, 24);
  B.box(galv, 0.12, 0.04, 0.04, tX - 0.1, tY + tR + 0.12, tZ + 0.8);
  B.cyl(robotGrey, 0.16, 0.16, 0.36, tX, tY + tR + 0.18, tZ - 0.6, 18);
  B.boxB(robotGrey, 0.24, 0.16, 0.24, tX, tY + tR + 0.36, tZ - 0.6);
  B.box(robotGrey, 0.5, 0.06, 0.3, tX, tY + tR - 0.01, tZ - 0.6);
  for (let i = 0; i < 6; i++) B.box(galv, 0.42, 0.03, 0.05, tX - 1.08, 0.3 + i * 0.32, tZ + 1.75);
  for (const s of [-1, 1]) B.box(galv, 0.04, 2.1, 0.04, tX - 1.08 + s * 0.2, 1.05, tZ + 1.75);
  // outlet valve at the door end
  B.cyl(steel, 0.06, 0.06, 0.4, tX - 0.3, 0.42, tZ + tL / 2 + 0.2, 12, Math.PI / 2);
  B.cyl(steel, 0.09, 0.09, 0.12, tX - 0.3, 0.42, tZ + tL / 2 + 0.42, 14, Math.PI / 2);
  B.box(red, 0.26, 0.04, 0.05, tX - 0.3, 0.56, tZ + tL / 2 + 0.3);
  // control panel with temperature readout on the tank end
  const tankScr = tankCanvas();
  B.boxB(robotWhite, 0.5, 0.4, 0.12, tX + 0.1, 1.55, tZ + tL / 2 + 0.25);
  const tankScrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), new THREE.MeshBasicMaterial({ map: tankScr.tex }));
  tankScrMesh.position.set(tX + 0.1, 1.8, tZ + tL / 2 + 0.315);
  scene.add(tankScrMesh);
  B.cyl(steel, 0.02, 0.02, 0.4, tX + 0.1, 1.35, tZ + tL / 2 + 0.25, 6);
  // cooling unit on the back wall + piping
  B.boxB(std(0xdfe3e2, 0.5, 0.2), 1.1, 0.9, 0.6, 3.2, 0, MIN_Z + 0.35);
  B.addGeo(new THREE.CircleGeometry(0.3, 24), std(0xffffff, 0.6, 0.3, { map: grilleTex(), transparent: true }), 3.2, 0.45, MIN_Z + 0.66);
  B.cyl(galv, 0.025, 0.025, 1.6, 2.75, 1.3, MIN_Z + 0.45, 8);
  rail(2.75, MIN_Z + 0.45, 2.75, tZ - tL / 2 - 0.1, 2.1);
  blockers.push({ minX: tX - tR - 0.15, maxX: MAX_X + 1, minZ: tZ - tL / 2 - 0.4, maxZ: tZ + tL / 2 + 0.5 });

  // stainless milk line along the ceiling from the robot to the tank
  const pipe = (pts: [number, number, number][]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = new THREE.Vector3(...pts[i]);
      const b = new THREE.Vector3(...pts[i + 1]);
      const len = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      const mat4 = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
      B.addMatrix(new THREE.CylinderGeometry(0.03, 0.03, len, 10), steel, mat4);
      B.sphere(steel, 0.04, b.x, b.y, b.z, 8);
    }
  };
  pipe([
    [cabX + 0.1, 1.5, cabZ - 0.3],
    [cabX + 0.1, 2.85, cabZ - 0.3],
    [tX - 0.3, 2.85, cabZ - 0.3],
    [tX - 0.3, 2.85, tZ - 0.2],
    [tX - 0.3, tY + tR + 0.05, tZ - 0.2]
  ]);
  pipe([
    [cabX - 0.2, 1.5, cabZ + 0.3],
    [cabX - 0.2, 3.0, cabZ + 0.3],
    [MAX_X - 0.2, 3.0, cabZ + 0.3]
  ]);

  // ---------------------------------------------------------------- wash-up corner at the back
  B.boxB(steel, 1.3, 0.12, 0.55, 0.3, 0.85, MIN_Z + 0.3);
  B.box(darkGrey, 1.1, 0.02, 0.4, 0.3, 0.965, MIN_Z + 0.3);
  for (const s of [-1, 1]) B.boxB(steel, 0.05, 0.85, 0.5, 0.3 + s * 0.6, 0, MIN_Z + 0.3);
  B.cyl(steel, 0.015, 0.015, 0.35, 0.3, 1.15, MIN_Z + 0.12, 8);
  B.cyl(steel, 0.012, 0.012, 0.2, 0.3, 1.32, MIN_Z + 0.2, 8, Math.PI / 2);
  // water heater
  B.cyl(std(0xf5f5f2, 0.4), 0.3, 0.3, 1.3, 1.65, 1.6, MIN_Z + 0.35, 20);
  B.cyl(galv, 0.02, 0.02, 0.7, 1.55, 0.6, MIN_Z + 0.35, 8);
  // detergent drums (acid / alkaline), unbranded
  B.cyl(blue, 0.2, 0.2, 0.6, -0.65, 0.3, MIN_Z + 0.35, 16);
  B.cyl(red, 0.2, 0.2, 0.6, -0.2, 0.3, MIN_Z + 0.85, 16);
  B.cyl(darkGrey, 0.05, 0.05, 0.05, -0.65, 0.63, MIN_Z + 0.35, 8);
  B.cyl(darkGrey, 0.05, 0.05, 0.05, -0.2, 0.63, MIN_Z + 0.85, 8);
  // hose reel on the wall
  B.cyl(galv, 0.3, 0.3, 0.05, 2.0, 1.4, -0.35, 20, Math.PI / 2);
  for (let i = 0; i < 5; i++) B.addGeo(new THREE.TorusGeometry(0.24 - i * 0.012, 0.018, 6, 24), green, 2.0, 1.4, -0.42 - i * 0.03);
  // boots on a rack by the door
  B.boxB(galv, 0.9, 0.04, 0.3, -1.6, 0.25, -0.35);
  for (let i = 0; i < 3; i++) {
    const bx = -1.9 + i * 0.3;
    for (const dx of [-0.06, 0.06]) {
      B.boxB(i === 1 ? std(0x2a5a2a, 0.6) : std(0x23262a, 0.6), 0.1, 0.38, 0.13, bx + dx, 0.29, -0.4);
      B.boxB(i === 1 ? std(0x2a5a2a, 0.6) : std(0x23262a, 0.6), 0.1, 0.08, 0.26, bx + dx, 0.29, -0.45);
    }
  }
  // overalls & apron on hooks
  B.box(std(0x2b4a7a, 0.9), 0.5, 0.9, 0.08, -3.3, 1.55, -0.1);
  B.box(std(0x2f6a8a, 0.8), 0.4, 0.8, 0.05, -2.7, 1.5, -0.08);
  for (const x of [-3.3, -2.7]) B.sphere(galv, 0.03, x, 2.0, -0.05, 6);
  // whiteboard with milking chart (illegible scribbles)
  B.box(std(0xffffff, 0.6, 0, { map: whiteboardTex() }), 1.2, 0.8, 0.02, -2.6, 1.6, MIN_Z + 0.01);
  B.box(galv, 1.24, 0.03, 0.06, -2.6, 1.18, MIN_Z + 0.03);
  blockers.push({ minX: -1.0, maxX: MAX_X + 1, minZ: MIN_Z - 1, maxZ: MIN_Z + 1.1 });
  blockers.push({ minX: -2.1, maxX: -1.1, minZ: -0.6, maxZ: 0 });

  // ---------------------------------------------------------------- the farmer checking the robot
  const farmer = makePerson({ top: 0x2b4a7a, bottom: 0x2b4a7a, hair: 0x6b4a2a, hat: 'cap' });
  farmer.root.position.set(-1.25, 0, -3.3);
  farmer.root.rotation.y = 2.46;
  scene.add(farmer.root);
  blockers.push({ minX: -1.55, maxX: -0.9, minZ: -3.6, maxZ: -3.0 });

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0xf4f8ff, 0x5a5a56, 1.0);
  scene.add(hemi);
  const l1 = warmPoint(0xeef4ff, 5.0, 9, -2.2, H - 0.3, -4.6);
  const l2 = warmPoint(0xeef4ff, 4.0, 9, 1.9, H - 0.3, -4.6);
  const l3 = warmPoint(0xeef4ff, 2.2, 7, 0, H - 0.3, -1.5);
  const barnLight = warmPoint(0xffd9a8, 2.4, 10, MIN_X - 2.5, 3.2, -4.5);
  scene.add(l1, l2, l3, barnLight);
  const sun = new THREE.DirectionalLight(0xfff2dc, 0.6);
  sun.position.set(8, 6, -4);
  sun.target.position.set(0, 0, -5);
  scene.add(sun, sun.target);

  scene.add(B.bake(false, true));

  // ---------------------------------------------------------------- hotspots
  hotspots.push({
    x: -0.85,
    z: -2.45,
    radius: 0.9,
    label: 'Check the robot screen',
    action: () => `Box 1: cow ${scr.state.cow}, ${scr.state.kg.toFixed(1)} kg so far this visit. She chose to come in on her own: the cows decide when to be milked, about three times a day.`
  });
  hotspots.push({
    x: tX - tR - 0.55,
    z: tZ,
    radius: 1.1,
    label: 'Look at the bulk milk tank',
    action: () => 'The bulk tank keeps the milk at 3.8 °C. The dairy tanker collects it every other day.'
  });
  hotspots.push({
    x: -0.95,
    z: -5.6,
    radius: 0.9,
    label: 'Watch the robot arm',
    action: () => 'A camera on the arm finds each teat, cleans it and puts the cup on. When a quarter is done, that cup comes off on its own.'
  });

  // ---------------------------------------------------------------- update / daylight
  let scrTimer = 0;
  const room: InteriorRoom = {
    scene,
    bounds: { minX: -0.98, maxX: MAX_X - 0.2, minZ: MIN_Z + 0.2, maxZ: -0.25 },
    ceiling: H,
    blockers,
    platforms: [],
    hotspots,
    spawn: { x: 0.2, z: -1.4, heading: 0.25 },
    exit: { x: 0, z: -0.6 },
    surface: 'tile',
    update(dt, t) {
      // cow chews her pellets, flicks ears and tail
      cow.jaw.rotation.x = 0.55 + Math.abs(Math.sin(t * 3.4)) * 0.12;
      cow.head.rotation.x = 0.32 + Math.sin(t * 0.6) * 0.05;
      cow.head.rotation.y = Math.sin(t * 0.37) * 0.08;
      cow.tail.rotation.z = Math.sin(t * 1.3) * 0.25 * (Math.sin(t * 0.21) > 0.3 ? 1 : 0.2);
      cow.earL.rotation.z = Math.sin(t * 7) * 0.2 * (Math.sin(t * 0.5) > 0.85 ? 1 : 0);
      cow.earR.rotation.z = -Math.sin(t * 6.5) * 0.2 * (Math.sin(t * 0.43 + 1) > 0.85 ? 1 : 0);
      cow2.head.rotation.y = Math.sin(t * 0.3) * 0.35;
      cow2.jaw.rotation.x = 0.55 + Math.abs(Math.sin(t * 2.9)) * 0.1;
      cow2.tail.rotation.z = Math.sin(t * 1.1 + 2) * 0.2;
      // pulsation: alternating pairs of cups twitch ~1 Hz, the arm hums
      const pulse = Math.sin(t * Math.PI * 2 * 1.0);
      cups.forEach((c, i) => (c.scale.y = 1 + (i % 2 ? pulse : -pulse) * 0.03));
      armRoot.position.y = 0.42 + Math.sin(t * 17) * 0.0015;
      armRoot.rotation.y = armBaseYaw + Math.sin(t * 0.7) * 0.015;
      laser.material.opacity = 0.65 + Math.sin(t * 23) * 0.25;
      // milk meter fills and empties into the line
      const cyc = (t % 6) / 6;
      milkJar.scale.y = 0.05 + (cyc < 0.85 ? cyc / 0.85 : 1 - (cyc - 0.85) / 0.15) * 0.32;
      milkJar.position.y = 1.53 + milkJar.scale.y / 2 - 0.03;
      // farmer swipes the touch screen now and then
      farmer.head.rotation.x = 0.12 + Math.sin(t * 0.5) * 0.06;
      farmer.head.rotation.y = Math.sin(t * 0.23) * 0.4;
      scrTimer -= dt;
      if (scrTimer <= 0) {
        scrTimer = 0.5;
        scr.draw(t);
        tankScr.draw(t);
      }
    },
    setDaylight(night) {
      pane.emissive.set(0xdfeeff).lerp(NIGHT_PANE, Math.min(1, night * 1.2));
      pane.emissiveIntensity = 1.1 - night * 0.85;
      sun.intensity = 0.6 * (1 - night);
      hemi.intensity = 1.0 - night * 0.35;
      barnLight.intensity = 2.4 + night * 0.6;
    }
  };
  return room;
}

// ---------------------------------------------------------------- live screens

function screenCanvas(): { tex: THREE.CanvasTexture; draw: (t: number) => void; state: { cow: number; kg: number } } {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 208;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const state = { cow: 214, kg: 0 };
  const VISIT = 80; // seconds per (sped-up) milking
  const rates = [0.95, 1.1, 1.25, 1.0];
  const draw = (t: number) => {
    const visit = Math.floor(t / VISIT);
    const p = (t % VISIT) / VISIT;
    state.cow = [214, 187, 233, 156][visit % 4];
    ctx.fillStyle = '#16202a';
    ctx.fillRect(0, 0, 320, 208);
    ctx.fillStyle = '#24384a';
    ctx.fillRect(0, 0, 320, 34);
    ctx.fillStyle = '#e8f2ff';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`BOX 1  ·  Cow ${state.cow}`, 12, 24);
    const phase = p < 0.08 ? 'TEAT PREP' : p < 0.9 ? 'MILKING' : 'SPRAY & RELEASE';
    ctx.fillStyle = phase === 'MILKING' ? '#6be38a' : '#ffd166';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(phase, 214, 24);
    let total = 0;
    const labels = ['LF', 'RF', 'LR', 'RR'];
    for (let i = 0; i < 4; i++) {
      const q = Math.min(1, Math.max(0, (p - 0.08) / 0.8) * rates[i]);
      const kg = q * (i < 2 ? 2.9 : 3.8);
      total += kg;
      const x = 18 + i * 74;
      ctx.fillStyle = '#2c3a48';
      ctx.fillRect(x, 54, 48, 96);
      ctx.fillStyle = q >= 1 ? '#7fb8ff' : '#6be38a';
      ctx.fillRect(x, 54 + 96 * (1 - q), 48, 96 * q);
      ctx.fillStyle = '#e8f2ff';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(labels[i], x + 14, 168);
      ctx.font = '12px sans-serif';
      ctx.fillText(kg.toFixed(1), x + 12, 186);
    }
    state.kg = total;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(`${total.toFixed(1)} kg`, 210, 202);
    ctx.fillStyle = '#9fb3c8';
    ctx.font = '12px sans-serif';
    const mins = Math.floor(p * 7);
    const secs = Math.floor((p * 7 * 60) % 60);
    ctx.fillText(`${mins}:${String(secs).padStart(2, '0')} min`, 18, 202);
    ctx.fillText(`flow ${(p > 0.08 && p < 0.9 ? 2.1 + Math.sin(t) * 0.3 : 0).toFixed(1)} kg/min`, 92, 202);
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, draw, state };
}

function tankCanvas(): { tex: THREE.CanvasTexture; draw: (t: number) => void } {
  const c = document.createElement('canvas');
  c.width = 200;
  c.height = 100;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = (t: number) => {
    ctx.fillStyle = '#0d1a10';
    ctx.fillRect(0, 0, 200, 100);
    ctx.fillStyle = '#7dff9a';
    ctx.font = 'bold 40px monospace';
    ctx.fillText(`${(3.8 + Math.sin(t * 0.05) * 0.1).toFixed(1)}°C`, 12, 50);
    ctx.font = '18px monospace';
    ctx.fillText(`${Math.floor(4830 + t * 0.4)} L`, 14, 82);
    ctx.fillText(Math.sin(t * 0.8) > 0 ? 'COOL ●' : 'COOL ○', 110, 82);
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, draw };
}

// ---------------------------------------------------------------- textures

function epoxyTex(): THREE.CanvasTexture {
  return canvasTex(
    256,
    256,
    (ctx, w, h) => {
      const r = rng(71);
      ctx.fillStyle = '#8f9893';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
      ctx.strokeStyle = 'rgba(40,50,45,0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, w, h);
    },
    4,
    4
  );
}

function strawTex(): THREE.CanvasTexture {
  return canvasTex(
    256,
    256,
    (ctx, w, h) => {
      const r = rng(73);
      ctx.fillStyle = '#b89a52';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 700; i++) {
        ctx.strokeStyle = r() < 0.5 ? 'rgba(240,214,140,0.7)' : 'rgba(120,90,40,0.5)';
        ctx.lineWidth = 1 + r();
        const x = r() * w;
        const y = r() * h;
        const a = r() * Math.PI;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
        ctx.stroke();
      }
    },
    3,
    5
  );
}

function grilleTex(): THREE.CanvasTexture {
  const t = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#2a2e33';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b8bec4';
    ctx.lineWidth = 3;
    for (let r = 12; r < w / 2; r += 10) {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function whiteboardTex(): THREE.CanvasTexture {
  const t = canvasTex(256, 170, (ctx, w, h) => {
    const r = rng(79);
    ctx.fillStyle = '#fbfbf8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2a4a9a';
    ctx.lineWidth = 1.5;
    for (let row = 0; row < 7; row++) {
      ctx.beginPath();
      ctx.moveTo(10, 22 + row * 20);
      ctx.lineTo(w - 10, 22 + row * 20);
      ctx.stroke();
    }
    ctx.strokeStyle = '#1a1a1a';
    for (let row = 0; row < 6; row++) {
      let x = 14;
      ctx.beginPath();
      ctx.moveTo(x, 36 + row * 20);
      while (x < w * (0.4 + r() * 0.5)) {
        x += 3 + r() * 5;
        ctx.lineTo(x, 36 + row * 20 - r() * 8);
      }
      ctx.stroke();
    }
    ctx.fillStyle = '#c0282c';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('Klauenpflege Do.', 120, 160);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
