import * as THREE from 'three';
import { Blocker, blobShadow, canvasTex, glow, Hotspot, InteriorRoom, makePerson, rng, StaticBatch, std, tileTex, warmPoint } from './kit';

/**
 * EDEKA village shop, Münsing (quill/interiors).
 *
 * Local frame: the sliding door is at z = 0, the shop runs to z = -14. Looking in: fruit & veg crates
 * on the left by the entrance, the checkout on the right, three aisles of shelves, the bakery counter
 * in the back-left corner and the dairy fridges along the back wall.
 */

const MIN_X = -6;
const MAX_X = 6;
const MIN_Z = -14;
const H = 3.4;

export function buildEdekaInterior(): InteriorRoom {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x202326);
  scene.environmentIntensity = 0.6;
  const B = new StaticBatch();
  const blockers: Blocker[] = [];
  const hotspots: Hotspot[] = [];
  const r = rng(101);

  // ---------------------------------------------------------------- materials
  const floorTex = tileTex(['#d9d6cf', '#d2cfc8', '#dcd9d2'], '#b9b5ad', 8, 1, 103, 0.05);
  floorTex.repeat.set(6, 7);
  const floor = std(0xffffff, 0.4, 0, { map: floorTex });
  const wallMat = std(0xf3f2ee, 0.9);
  const yellow = std(0xffd400, 0.55);
  const edekaBlue = std(0x1b4a9c, 0.5);
  const shelfMetal = std(0xe9ebec, 0.4, 0.3);
  const shelfDark = std(0x5b6168, 0.5, 0.3);
  const wood = std(0x9a6a3c, 0.75);
  const woodDark = std(0x6a4526, 0.8);
  const black = std(0x1c1d1f, 0.6);
  const steel = std(0xd2d6d9, 0.3, 0.9);
  const ledMat = glow(0xffffff, 1.8);
  const fridgeGlow = glow(0xeaf4ff, 1.1);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false });
  const pane = new THREE.MeshStandardMaterial({ color: 0xdfeeff, emissive: 0xdfeeff, emissiveIntensity: 1.1, roughness: 0.2 });
  const NIGHT_PANE = new THREE.Color(0x1c2638);

  // ---------------------------------------------------------------- shell
  const w = MAX_X - MIN_X;
  const d = -MIN_Z;
  B.box(floor, w, 0.1, d, 0, -0.05, MIN_Z / 2);
  B.box(std(0xf7f7f5, 0.9), w, 0.1, d, 0, H + 0.05, MIN_Z / 2);
  B.box(wallMat, w + 0.6, H, 0.3, 0, H / 2, MIN_Z - 0.15);
  for (const s of [-1, 1]) B.box(wallMat, 0.3, H, d, s * (MAX_X + 0.15), H / 2, MIN_Z / 2);
  // shop window front with the sliding door
  const doorW = 2.0;
  for (const s of [-1, 1]) {
    const sw = (w - doorW) / 2;
    const cx = s * (doorW / 2 + sw / 2);
    B.box(pane, sw, 2.5, 0.04, cx, 1.35, 0.1);
    B.box(steel, sw, 0.1, 0.12, cx, 0.05, 0.1);
    B.box(steel, sw, 0.08, 0.12, cx, 2.6, 0.1);
    for (let x = doorW / 2; x < MAX_X; x += 2.0) B.box(steel, 0.06, 2.6, 0.12, s * x, 1.3, 0.1);
  }
  B.box(pane, doorW, 2.5, 0.04, 0, 1.25, 0.6);
  B.box(wallMat, w, H - 2.65, 0.3, 0, 2.65 + (H - 2.65) / 2, 0.15);
  B.box(yellow, w, 0.45, 0.04, 0, 2.95, -0.02);
  // ceiling LED panels
  for (let x = -4; x <= 4; x += 2.7) for (let z = -1.5; z > MIN_Z + 0.5; z -= 2.6) B.box(ledMat, 1.15, 0.02, 0.55, x, H - 0.01, z);
  // yellow band + blue stripe along the walls
  for (const s of [-1, 1]) {
    B.box(yellow, 0.02, 0.5, d, s * (MAX_X - 0.01), 2.75, MIN_Z / 2);
    B.box(edekaBlue, 0.02, 0.08, d, s * (MAX_X - 0.01), 2.46, MIN_Z / 2);
  }

  // ---------------------------------------------------------------- product materials (a few shared label textures)
  const labels = ['#c8282c', '#1b4a9c', '#f2c21c', '#2e8a3e', '#f07a1a', '#7a2a8a', '#ffffff', '#3a8ac8', '#8a5a2a', '#e8a0b0'].map((c, i) =>
    std(0xffffff, 0.55, 0, { map: labelTex(c, i) })
  );
  const bottle = [std(0x2e7a3a, 0.15, 0, { transparent: true, opacity: 0.85 }), std(0x8a4a1a, 0.15, 0, { transparent: true, opacity: 0.85 }), std(0xdfeef4, 0.1, 0, { transparent: true, opacity: 0.6 })];
  const capMat = std(0xd8d8d8, 0.3, 0.8);
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];

  // ---------------------------------------------------------------- shelves (three double-sided gondolas)
  const shelfLevels = [0.18, 0.55, 0.92, 1.29, 1.66];
  const gondola = (gx: number, z0: number, z1: number, kind: 'dry' | 'drinks' | 'mixed') => {
    const len = z0 - z1;
    const cz = (z0 + z1) / 2;
    B.boxB(shelfDark, 0.12, 1.95, len, gx, 0, cz);
    B.boxB(shelfDark, 1.0, 0.12, len, gx, 0, cz);
    for (const s of [-1, 1]) {
      for (const y of shelfLevels) {
        B.box(shelfMetal, 0.44, 0.03, len, gx + s * 0.25, y, cz);
        B.box(yellow, 0.02, 0.05, len, gx + s * 0.475, y - 0.01, cz); // price rail
        // products
        let z = z1 + 0.08;
        while (z < z0 - 0.1) {
          const t = r();
          const fx = gx + s * 0.25;
          if (kind === 'drinks' || (kind === 'mixed' && t < 0.25)) {
            const m = pick(bottle);
            for (const dx of [-0.12, 0.0, 0.12]) {
              B.cyl(m, 0.04, 0.04, 0.24, fx + dx, y + 0.135, z, 6);
              B.cyl(m, 0.015, 0.035, 0.07, fx + dx, y + 0.29, z, 6);
              if (dx === 0.12) B.cyl(capMat, 0.017, 0.017, 0.02, fx + dx, y + 0.33, z, 5);
            }
            z += 0.1;
          } else if (t < 0.55) {
            const m = pick(labels);
            const bw = 0.06 + r() * 0.05;
            const bh = 0.2 + r() * 0.12;
            for (let k = 0; k < 3; k++) B.boxB(m, 0.18, bh, bw, fx + (k - 1) * 0.13, y + 0.015, z + bw / 2, 0);
            z += bw + 0.015;
          } else {
            const m = pick(labels);
            const cr = 0.035 + r() * 0.015;
            for (let k = 0; k < 3; k++) for (let st = 0; st < 2; st++) B.cyl(m, cr, cr, 0.11, fx + (k - 1) * 0.13, y + 0.07 + st * 0.115, z + cr, 7);
            z += cr * 2 + 0.01;
          }
        }
      }
    }
    // end cap with a promo stack
    B.boxB(yellow, 1.0, 0.25, 0.04, gx, 1.95, z0 + 0.02);
    blockers.push({ minX: gx - 0.55, maxX: gx + 0.55, minZ: z1 - 0.05, maxZ: z0 + 0.05 });
  };
  gondola(-1.6, -4.6, -11.0, 'dry');
  gondola(0.9, -4.6, -11.0, 'mixed');
  gondola(3.4, -4.6, -11.0, 'drinks');

  // aisle signs hanging from the ceiling
  const signs: [number, string][] = [
    [-1.6, 'Backzutaten · Müsli'],
    [0.9, 'Konserven · Nudeln'],
    [3.4, 'Getränke']
  ];
  for (const [x, text] of signs) {
    const st = signTex(text);
    const m = std(0xffffff, 0.6, 0, { map: st, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 0.25 });
    B.box(m, 1.6, 0.4, 0.04, x, 2.75, -4.3);
    for (const dx of [-0.6, 0.6]) B.cyl(steel, 0.006, 0.006, 0.45, x + dx, 3.17, -4.3, 4);
  }

  // ---------------------------------------------------------------- fruit & veg by the entrance (left)
  const fruitMats: [THREE.Material, number, number][] = [
    [std(0xc8282c, 0.45), 0.045, 1], // apples red
    [std(0x8cc43a, 0.45), 0.045, 1], // apples green
    [std(0xf28a1a, 0.6), 0.048, 1], // oranges
    [std(0xf4e04a, 0.5), 0.04, 1.25], // lemons
    [std(0x7a5a34, 0.9), 0.04, 0.85], // potatoes
    [std(0x3e8a2e, 0.8), 0.09, 0.85], // lettuce
    [std(0xd8402a, 0.4), 0.035, 1], // tomatoes
    [std(0x6a2a5a, 0.4), 0.05, 1.3] // aubergines
  ];
  const crateTable = (cx: number, cz: number, ry: number) => {
    B.boxB(woodDark, 1.4, 0.7, 1.0, cx, 0, cz, ry);
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const lx = cx + (i - 0.5) * 0.66;
        const lz = cz + (j - 0.5) * 0.48;
        const tilt = j === 0 ? 0 : 0.0;
        B.boxB(wood, 0.62, 0.16, 0.44, lx, 0.7 + j * 0.12, lz, ry);
        const [m, rad, sy] = pick(fruitMats);
        const nx = Math.floor(0.55 / (rad * 2.1));
        const nz = Math.floor(0.38 / (rad * 2.1));
        for (let a = 0; a < nx; a++)
          for (let b = 0; b < nz; b++)
            B.sphere(m, rad, lx - 0.27 + rad + a * rad * 2.1, 0.86 + j * 0.12 + rad * 0.6 + r() * 0.02, lz - 0.19 + rad + b * rad * 2.1, 7, sy);
        void tilt;
      }
    }
    blockers.push({ minX: cx - 0.75, maxX: cx + 0.75, minZ: cz - 0.55, maxZ: cz + 0.55 });
  };
  crateTable(-4.6, -2.3, 0);
  crateTable(-4.6, -4.4, 0);
  crateTable(-2.6, -2.6, 0);
  // bananas hanging on a stand
  B.cyl(steel, 0.02, 0.02, 1.5, -2.6, 0.75, -1.2, 6);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    for (let k = 0; k < 5; k++)
      B.addGeo(new THREE.CapsuleGeometry(0.022, 0.16, 3, 6), std(0xf2d23a, 0.5), -2.6 + Math.cos(a) * 0.12 + k * 0.01, 1.25, -1.2 + Math.sin(a) * 0.12, 0.4, a, 0.3 + k * 0.1);
  }
  blockers.push({ minX: -2.85, maxX: -2.35, minZ: -1.45, maxZ: -0.95 });

  // ---------------------------------------------------------------- bakery counter (back left)
  B.boxB(woodDark, 3.4, 1.0, 0.8, -4.2, 0, -12.6);
  B.boxB(glass, 3.4, 0.4, 0.6, -4.2, 1.0, -12.5);
  B.box(steel, 3.4, 0.03, 0.8, -4.2, 1.0, -12.6);
  B.boxB(wood, 3.6, 1.8, 0.4, -4.2, 0, MIN_Z + 0.2);
  for (const y of [0.6, 1.1, 1.6]) B.box(woodDark, 3.6, 0.04, 0.45, -4.2, y, MIN_Z + 0.25);
  const bread = std(0xb87a3a, 0.8);
  const crust = std(0x8a4a1e, 0.75);
  for (let i = 0; i < 10; i++) {
    B.sphere(i % 2 ? bread : crust, 0.12, -5.6 + i * 0.32, 0.72, MIN_Z + 0.28, 10, 0.6);
    B.addGeo(new THREE.CapsuleGeometry(0.06, 0.22, 4, 8), crust, -5.6 + i * 0.32, 1.18, MIN_Z + 0.28, 0, 0, Math.PI / 2);
  }
  // Brezn (pretzels) on the counter
  const brezn = new THREE.TorusKnotGeometry(0.06, 0.018, 24, 6, 2, 3);
  for (let i = 0; i < 9; i++) B.addGeo(brezn, std(0x9a4e1a, 0.6), -5.5 + i * 0.32, 1.1, -12.5 + (i % 2) * 0.12, -Math.PI / 2, 0, 0, 1.3, 1, 1);
  B.box(yellow, 3.4, 0.35, 0.04, -4.2, 2.2, MIN_Z + 0.02);
  blockers.push({ minX: MIN_X, maxX: -2.4, minZ: MIN_Z, maxZ: -12.1 });

  // ---------------------------------------------------------------- dairy fridges along the back wall
  const fx0 = -2.0;
  const fx1 = MAX_X - 0.2;
  const fcx = (fx0 + fx1) / 2;
  B.boxB(std(0xe6e8ea, 0.4, 0.2), fx1 - fx0, 2.1, 0.9, fcx, 0, MIN_Z + 0.45);
  B.box(fridgeGlow, fx1 - fx0 - 0.1, 1.7, 0.02, fcx, 1.1, MIN_Z + 0.08);
  const milkWhite = std(0xf8f8f4, 0.4);
  const yogurt = [std(0xf4e6c8, 0.5), std(0xe8b0c0, 0.5), std(0xb8d878, 0.5), std(0x8ab8e8, 0.5)];
  for (const y of [0.3, 0.75, 1.2, 1.65]) {
    B.box(std(0xdfe3e6, 0.3, 0.3), fx1 - fx0 - 0.1, 0.03, 0.7, fcx, y, MIN_Z + 0.5);
    for (let x = fx0 + 0.15; x < fx1 - 0.1; x += 0.13) {
      if (y < 0.8) {
        B.boxB(milkWhite, 0.08, 0.22, 0.08, x, y + 0.015, MIN_Z + 0.65);
        B.boxB(edekaBlue, 0.081, 0.06, 0.081, x, y + 0.1, MIN_Z + 0.65);
      } else {
        B.cyl(pick(yogurt), 0.045, 0.04, 0.09, x, y + 0.06, MIN_Z + 0.65, 10);
        B.cyl(pick(yogurt), 0.045, 0.04, 0.09, x, y + 0.16, MIN_Z + 0.65, 10);
      }
    }
  }
  B.box(glass, fx1 - fx0, 1.8, 0.02, fcx, 1.05, MIN_Z + 0.92);
  for (let x = fx0; x <= fx1; x += 1.3) B.box(steel, 0.05, 1.85, 0.05, x, 1.05, MIN_Z + 0.92);
  B.box(edekaBlue, fx1 - fx0, 0.3, 0.04, fcx, 2.25, MIN_Z + 0.9);
  blockers.push({ minX: fx0 - 0.1, maxX: MAX_X, minZ: MIN_Z, maxZ: MIN_Z + 1.0 });

  // ---------------------------------------------------------------- checkout (right, by the door)
  const cx = 3.6;
  const cz = -2.2;
  B.boxB(std(0x3a3e44, 0.6), 0.75, 0.85, 2.6, cx, 0, cz);
  B.box(black, 0.5, 0.02, 1.6, cx, 0.86, cz - 0.4); // conveyor belt
  B.box(steel, 0.75, 0.03, 0.5, cx, 0.86, cz + 0.95);
  B.boxB(black, 0.3, 0.06, 0.25, cx + 0.15, 0.86, cz + 0.55); // scanner
  B.box(glow(0xff3030, 1.2), 0.2, 0.01, 0.12, cx + 0.15, 0.93, cz + 0.55);
  B.cyl(steel, 0.02, 0.02, 0.4, cx + 0.5, 1.05, cz + 0.4, 6);
  B.boxB(black, 0.04, 0.24, 0.32, cx + 0.5, 1.25, cz + 0.4);
  B.box(glow(0x3aa0ff, 0.8), 0.005, 0.2, 0.28, cx + 0.47, 1.37, cz + 0.4);
  // candy rack at the till
  B.boxB(shelfMetal, 0.35, 1.3, 1.0, cx - 0.6, 0, cz - 1.0);
  for (const y of [0.3, 0.6, 0.9, 1.2]) for (let z = cz - 1.4; z < cz - 0.6; z += 0.08) B.boxB(pick(labels), 0.25, 0.12, 0.06, cx - 0.6, y, z);
  // cashier
  const cashier = makePerson({ top: 0xffd400, bottom: 0x2a3a5a, hair: 0x8a5a32, seated: true });
  cashier.root.position.set(cx + 0.75, 0.1, cz + 0.5);
  cashier.root.rotation.y = Math.PI / 2;
  cashier.armL.rotation.set(-0.7, 0, 0.1);
  cashier.armR.rotation.set(-0.7, 0, -0.1);
  cashier.forearmL.rotation.x = -0.7;
  cashier.forearmR.rotation.x = -0.7;
  B.cyl(black, 0.22, 0.22, 0.05, cx + 0.75, 0.55, cz + 0.5, 12);
  B.cyl(steel, 0.03, 0.03, 0.5, cx + 0.75, 0.3, cz + 0.5, 6);
  scene.add(cashier.root);
  blockers.push({ minX: cx - 0.8, maxX: MAX_X, minZ: cz - 1.6, maxZ: cz + 1.35 });

  // shopping carts by the door
  for (let i = 0; i < 3; i++) cart(B, steel, -1.3 - i * 0.18, -0.9, 0);
  blockers.push({ minX: -1.85, maxX: -0.95, minZ: -1.5, maxZ: -0.4 });

  // shoppers
  const shoppers: { p: ReturnType<typeof makePerson>; phase: number }[] = [];
  const shopper = (x: number, z: number, ry: number, o: Parameters<typeof makePerson>[0]) => {
    const p = makePerson(o);
    p.root.position.set(x, 0, z);
    p.root.rotation.y = ry;
    p.armR.rotation.set(-0.6, 0, -0.1);
    p.forearmR.rotation.x = -0.9;
    scene.add(p.root);
    blobShadow(B, x, z, 0.6, 0.6);
    shoppers.push({ p, phase: r() * 10 });
    blockers.push({ minX: x - 0.25, maxX: x + 0.25, minZ: z - 0.25, maxZ: z + 0.25 });
  };
  shopper(-0.35, -7.5, -Math.PI / 2, { top: 0x6a8a5a, bottom: 0x3a3a44, hair: 0xc8c0b8, dress: true, apron: 0x8a6a4a });
  shopper(2.15, -9.6, Math.PI / 2, { top: 0x3a5a8a, bottom: 0x2a2a2a, hair: 0x4a3222 });
  shopper(-3.6, -3.35, 0, { top: 0xb84a3a, bottom: 0x2c3448, hair: 0x2a1a12, hat: 'cap' });
  cart(B, steel, -0.35, -8.3, Math.PI);
  blockers.push({ minX: -0.7, maxX: 0.0, minZ: -8.8, maxZ: -7.9 });

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.25);
  scene.add(hemi);
  scene.add(warmPoint(0xfff8ee, 4, 12, -1, H - 0.3, -3.5), warmPoint(0xfff8ee, 4, 12, 1, H - 0.3, -9.5), warmPoint(0xffe8c8, 2.5, 7, -4.2, 2.6, -11.8));
  const sun = new THREE.DirectionalLight(0xfff2dc, 0.7);
  sun.position.set(2, 6, 8);
  sun.target.position.set(0, 0, -4);
  scene.add(sun, sun.target);

  scene.add(B.bake(false, true));

  hotspots.push({ x: -4.2, z: -11.4, radius: 1.1, label: 'Buy a Brezn', action: () => '"A Brezn, bittschön!" Warm, salty and still crisp. 0,95 €.' });
  hotspots.push({ x: 2.6, z: -1.6, radius: 1.0, label: 'Pay at the checkout', action: () => '"Sammeln Sie Punkte?" The cashier scans your Brezn and a bottle of Spezi. Schönen Tag noch!' });
  hotspots.push({ x: -3.3, z: -1.2, radius: 1.0, label: 'Pick some apples', action: () => 'Apples from Lake Constance, tomatoes from the Bavarian greenhouse down the road. You take three apples.' });

  const room: InteriorRoom = {
    scene,
    bounds: { minX: MIN_X + 0.2, maxX: MAX_X - 0.2, minZ: MIN_Z + 0.2, maxZ: -0.3 },
    ceiling: H,
    blockers,
    platforms: [],
    hotspots,
    spawn: { x: 0, z: -1.2, heading: 0 },
    exit: { x: 0, z: -0.6 },
    surface: 'tile',
    update(_dt, t) {
      for (const s of shoppers) {
        s.p.head.rotation.y = Math.sin(t * 0.4 + s.phase) * 0.5;
        s.p.head.rotation.x = 0.1 + Math.sin(t * 0.3 + s.phase) * 0.08;
        s.p.forearmR.rotation.x = -0.9 + Math.max(0, Math.sin(t * 0.5 + s.phase)) * 0.5;
      }
      const scan = Math.sin(t * 2.2);
      cashier.forearmR.rotation.z = scan * 0.3;
      cashier.head.rotation.y = Math.sin(t * 0.35) * 0.4;
    },
    setDaylight(night) {
      pane.emissive.set(0xdfeeff).lerp(NIGHT_PANE, Math.min(1, night * 1.2));
      pane.emissiveIntensity = 1.1 - night * 0.85;
      sun.intensity = 0.7 * (1 - night);
    }
  };
  return room;
}

function cart(B: StaticBatch, steel: THREE.Material, x: number, z: number, ry: number): void {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const P = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const red = std(0xc8282c, 0.5);
  let [px, pz] = P(0, 0);
  for (const y of [0.45, 0.95]) {
    B.box(steel, 0.5, 0.02, 0.8, px, y, pz, ry);
  }
  for (const sx of [-0.25, 0.25]) {
    [px, pz] = P(sx, 0);
    B.box(steel, 0.02, 0.5, 0.8, px, 0.7, pz, ry);
  }
  for (const sz of [-0.4, 0.4]) {
    [px, pz] = P(0, sz);
    B.box(steel, 0.5, 0.5, 0.02, px, 0.7, pz, ry);
  }
  [px, pz] = P(0, 0.48);
  B.box(red, 0.52, 0.04, 0.04, px, 1.0, pz, ry);
  for (const [lx, lz] of [
    [-0.22, -0.35],
    [0.22, -0.35],
    [-0.22, 0.35],
    [0.22, 0.35]
  ]) {
    [px, pz] = P(lx, lz);
    B.box(steel, 0.02, 0.4, 0.02, px, 0.25, pz, ry);
    B.cyl(std(0x222222, 0.7), 0.05, 0.05, 0.03, px, 0.05, pz, 8, Math.PI / 2);
  }
}

function labelTex(color: string, seed: number): THREE.CanvasTexture {
  const t = canvasTex(64, 64, (ctx, w, h) => {
    const r = rng(seed + 300);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(0, h * (0.3 + r() * 0.2), w, h * 0.18);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(w * 0.15, h * 0.65, w * 0.7, h * 0.06);
    ctx.fillStyle = r() < 0.5 ? '#ffd400' : '#ffffff';
    ctx.beginPath();
    ctx.arc(w * (0.3 + r() * 0.4), h * 0.18, w * 0.1, 0, Math.PI * 2);
    ctx.fill();
  });
  return t;
}

function signTex(text: string): THREE.CanvasTexture {
  const t = canvasTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffd400';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1b4a9c';
    ctx.fillRect(0, h - 18, w, 18);
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, 70);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
