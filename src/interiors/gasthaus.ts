import * as THREE from 'three';
import {
  Blocker,
  blobShadow,
  canvasTex,
  chair,
  cmat,
  floorboardTex,
  FlameSet,
  glowSprite,
  Hotspot,
  InteriorRoom,
  lightShaft,
  makeMug,
  makePerson,
  panelTex,
  Person,
  plasterTex,
  poseArmsOnTable,
  rng,
  shade,
  StaticBatch,
  std,
  table,
  warmPoint,
  windowInside
} from './kit';

/**
 * Gasthaus Zum Altwirt — the Gaststube (quill/interiors).
 *
 * Local frame: the street door is at z = 0 (x = 0), the room runs to z = -9.2. Looking in from the door:
 * bar (Schanktisch) on the left, the Herrgottswinkel with its corner bench in the back-left corner,
 * the green Kachelofen in the back-right corner and the Stammtisch with four regulars in front of it.
 */

const MIN_X = -5.6;
const MAX_X = 5.6;
const MIN_Z = -9.2;
const H = 2.75;
const NIGHT_PANE = new THREE.Color(0x22304e);

export function buildGaststube(): InteriorRoom {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a120c);
  scene.environmentIntensity = 0.32;

  const B = new StaticBatch();
  const blockers: Blocker[] = [];
  const hotspots: Hotspot[] = [];

  // ---------------------------------------------------------------- materials
  const floor = std(0xffffff, 0.78, 0, { map: floorboardTex('#8c5a30', 3, 2.4, 7) });
  const panel = std(0xffffff, 0.66, 0, { map: panelTex('#7c4a24', 7, 4) });
  const panelEnd = std(0xffffff, 0.66, 0, { map: panelTex('#7c4a24', 3, 6) });
  const plaster = std(0xffffff, 0.92, 0, { map: plasterTex('#efe3c8', 3, 2) });
  const ceilingBoards = std(0xffffff, 0.85, 0, { map: floorboardTex('#6e4424', 3, 2, 17) });
  const beam = std(0x4a2c15, 0.82);
  const oak = std(0x7a4a26, 0.6);
  const oakDark = std(0x4c2d16, 0.7);
  const tableTop = std(0xb07a46, 0.5);
  const scrubbed = std(0xc8a372, 0.62);
  const iron = std(0x232323, 0.5, 0.6);
  const brass = std(0xd8a84a, 0.28, 0.9);
  const pewter = std(0xa7aaa8, 0.35, 0.85);
  const linen = std(0xf3ecdd, 0.9);
  const checkRed = std(0xffffff, 0.9, 0, {
    map: canvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#f6efe4';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(178,32,36,0.75)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(i * 16, 0, 8, h);
        ctx.fillRect(0, i * 16, w, 8);
      }
    }, 3, 3)
  });
  const blueWhite = std(0xffffff, 0.9, 0, {
    map: canvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#f7f7f4';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#3d7fc4';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if ((i + j) % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(i * 8 + 4, j * 8);
        ctx.lineTo(i * 8 + 8, j * 8 + 4);
        ctx.lineTo(i * 8 + 4, j * 8 + 8);
        ctx.lineTo(i * 8, j * 8 + 4);
        ctx.fill();
      }
    }, 2, 1)
  });
  const pane = new THREE.MeshStandardMaterial({ color: 0xdfeeff, emissive: 0xdfeeff, emissiveIntensity: 1.25, roughness: 0.2 });
  const winFrame = std(0xf2ede2, 0.6);

  // ---------------------------------------------------------------- shell
  const w = MAX_X - MIN_X;
  const d = -MIN_Z;
  const cx = (MIN_X + MAX_X) / 2;
  const cz = MIN_Z / 2;
  B.box(floor, w, 0.1, d, cx, -0.05, cz);
  B.box(ceilingBoards, w, 0.08, d, cx, H + 0.04, cz);
  // ceiling beams running across the room + a heavy main beam (Unterzug)
  for (let z = -0.8; z > MIN_Z; z -= 1.15) B.box(beam, w, 0.14, 0.16, cx, H - 0.07, z);
  B.box(beam, 0.28, 0.26, d, cx + 0.3, H - 0.13, cz);

  // Walls: panelling to 1.25 m, plaster above, a moulded ledge between
  const wallT = 0.3;
  const PANEL_H = 1.25;
  const wallStrip = (len: number, x: number, z: number, ry: number, gaps: [number, number][] = []) => {
    // segments along the wall between gaps (gaps = [from, to] along local wall axis, full height)
    const segs: [number, number][] = [];
    let s = -len / 2;
    for (const [a, b] of gaps.sort((p, q) => p[0] - q[0])) {
      if (a > s) segs.push([s, a]);
      s = b;
    }
    if (s < len / 2) segs.push([s, len / 2]);
    const c = Math.cos(ry);
    const sn = Math.sin(ry);
    for (const [a, b] of segs) {
      const m = (a + b) / 2;
      const l = b - a;
      const px = x + m * c;
      const pz = z - m * sn;
      B.box(plaster, l, H, wallT, px - sn * wallT * 0.5, H / 2, pz - c * wallT * 0.5, ry);
      B.box(l > 2 ? panel : panelEnd, l, PANEL_H, 0.04, px + sn * 0.02, PANEL_H / 2, pz + c * 0.02, ry);
      B.box(oakDark, l, 0.07, 0.1, px + sn * 0.05, PANEL_H + 0.02, pz + c * 0.05, ry);
      B.box(oakDark, l, 0.12, 0.05, px + sn * 0.04, 0.06, pz + c * 0.04, ry); // skirting
    }
  };
  // back wall (normal +Z), left wall (normal +X), right wall (normal -X), front wall (normal -Z, with door gap)
  wallStrip(w + 0.6, cx, MIN_Z, 0);
  wallStrip(d, MIN_X, cz, Math.PI / 2);
  wallStrip(d, MAX_X, cz, -Math.PI / 2);
  // front wall pieces left/right of the door + lintel
  const doorW = 1.3;
  const doorH = 2.15;
  wallStrip(w, cx, 0, Math.PI, [[-doorW / 2, doorW / 2]]);
  B.box(plaster, doorW, H - doorH, wallT, 0, doorH + (H - doorH) / 2, wallT / 2);
  // door: oak frame, open inner door leaf swung against the wall, glimpse of daylight in the vestibule
  B.box(oakDark, doorW + 0.2, 0.12, 0.12, 0, doorH + 0.04, -0.04);
  for (const s of [-1, 1]) B.box(oakDark, 0.1, doorH, 0.12, s * (doorW / 2 + 0.05), doorH / 2, -0.04);
  B.addGeo(new THREE.BoxGeometry(1.0, 2.05, 0.06), oak, -doorW / 2 - 0.1, 1.04, -0.55, 0, -Math.PI / 2 + 0.25, 0);
  const daylight = new THREE.MeshStandardMaterial({ color: 0xfff6df, emissive: 0xfff2d6, emissiveIntensity: 1.1 });
  B.box(daylight, doorW, doorH, 0.02, 0, doorH / 2, wallT + 0.05);

  // ---------------------------------------------------------------- windows (small, deep Bavarian windows with check curtains)
  const windows: [number, number, number][] = [
    // x, z, ry (ry rotates the window so it faces into the room)
    [MAX_X - 0.02, -2.1, -Math.PI / 2],
    [MAX_X - 0.02, -5.0, -Math.PI / 2],
    [-3.3, MIN_Z + 0.02, 0],
    [MIN_X + 0.02, -7.4, Math.PI / 2],
    [3.4, -0.02, Math.PI],
    [-3.1, -0.02, Math.PI]
  ];
  const shafts: THREE.Mesh[] = [];
  for (const [x, z, ry] of windows) {
    windowInside(B, winFrame, pane, x, 1.75, z, 0.95, 0.95, ry);
    // curtains (Scheibengardinen + side drapes)
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    for (const side of [-1, 1]) {
      const lx = side * 0.62;
      B.addGeo(new THREE.BoxGeometry(0.26, 1.15, 0.03), checkRed, x + lx * c + 0.08 * s, 1.7, z - lx * s + 0.08 * c, 0, ry, 0);
    }
    B.addGeo(new THREE.BoxGeometry(1.2, 0.18, 0.03), checkRed, x + 0.09 * s, 2.25, z + 0.09 * c, 0, ry, 0);
    // geranium pot on the sill
    B.cyl(std(0xb5542e, 0.85), 0.08, 0.06, 0.13, x + 0.14 * s + 0.25 * c, 1.31, z + 0.14 * c - 0.25 * s, 10);
    B.sphere(std(0x3f7a33, 0.85), 0.11, x + 0.14 * s + 0.25 * c, 1.44, z + 0.14 * c - 0.25 * s, 8, 0.8);
    B.sphere(std(0xd8283a, 0.7), 0.06, x + 0.14 * s + 0.2 * c, 1.52, z + 0.14 * c - 0.2 * s, 6);
    // soft daylight shaft falling into the room
    if (ry !== Math.PI) {
      const shaft = lightShaft(0xfff3d6, 0.9, 2.6, 0.1);
      shaft.position.set(x + 0.05 * s, 2.15, z + 0.05 * c);
      shaft.rotation.set(0, ry, 0);
      shaft.rotateX(-0.7);
      scene.add(shaft);
      shafts.push(shaft);
    }
  }

  // ---------------------------------------------------------------- bar (Schanktisch) on the left
  const barX = -4.25;
  const barZ0 = -1.7;
  const barZ1 = -5.3;
  const barLen = barZ0 - barZ1;
  const barCz = (barZ0 + barZ1) / 2;
  B.box(std(0xffffff, 0.6, 0, { map: panelTex('#6e4020', 4, 8) }), 0.6, 1.02, barLen, barX, 0.51, barCz);
  B.box(oakDark, 0.78, 0.07, barLen + 0.12, barX, 1.06, barCz); // counter top
  B.box(brass, 0.04, 0.04, barLen, barX + 0.42, 0.2, barCz); // foot rail
  for (let z = barZ0 - 0.3; z > barZ1; z -= 0.9) B.box(brass, 0.04, 0.2, 0.04, barX + 0.42, 0.1, z);
  blockers.push({ minX: barX - 0.45, maxX: barX + 0.42, minZ: barZ1 - 0.05, maxZ: barZ0 + 0.05 });
  // beer tower with three brass taps + drip tray
  const tapZ = -2.6;
  B.box(std(0x9fa6a8, 0.25, 0.9), 0.18, 0.08, 0.6, barX + 0.08, 1.13, tapZ);
  B.cyl(brass, 0.05, 0.06, 0.42, barX - 0.02, 1.3, tapZ, 12);
  B.box(brass, 0.08, 0.08, 0.56, barX - 0.02, 1.52, tapZ);
  const tapColors = [0xe8c040, 0x6b3a1c, 0xf2e6c6];
  for (let i = 0; i < 3; i++) {
    const tz = tapZ - 0.2 + i * 0.2;
    B.cyl(brass, 0.018, 0.018, 0.14, barX + 0.07, 1.5, tz, 8, 0, Math.PI / 2);
    B.cyl(brass, 0.012, 0.014, 0.08, barX + 0.13, 1.44, tz, 8);
    B.box(std(tapColors[i], 0.4), 0.03, 0.16, 0.04, barX + 0.08, 1.66, tz);
  }
  // glasses rinser, beer mats, a tray of fresh mugs and a stack of Weißbier glasses on the counter
  B.cyl(std(0xb9c0c2, 0.3, 0.8), 0.13, 0.13, 0.04, barX + 0.05, 1.11, -3.2, 14);
  const barMugs = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const m = makeMug(i < 4 ? 0.86 : 0);
    m.position.set(barX + 0.05 + (i % 2) * 0.14, 1.095, -3.8 - Math.floor(i / 2) * 0.15);
    m.rotation.y = 1.2;
    barMugs.add(m);
  }
  scene.add(barMugs);
  // back bar: shelves with bottles & glasses, a wooden barrel on a stand, Maßkrug hooks
  const backX = MIN_X + 0.22;
  B.box(oak, 0.42, 0.95, barLen + 0.8, backX + 0.02, 0.47, barCz);
  B.box(oakDark, 0.46, 0.05, barLen + 0.86, backX + 0.02, 0.97, barCz);
  const R = rng(77);
  const bottleCols = [0x2c5e2e, 0x5a2a18, 0xd9c9a0, 0x6d1f2a, 0x1f3a5a, 0xc29a2a];
  for (const sy of [1.42, 1.86]) {
    B.box(oakDark, 0.26, 0.04, barLen + 0.4, MIN_X + 0.13, sy, barCz);
    for (let z = barZ1 - 0.1; z < barZ0 + 0.1; z += 0.13 + R() * 0.07) {
      const col = bottleCols[Math.floor(R() * bottleCols.length)];
      const bh = 0.2 + R() * 0.12;
      B.cyl(std(col, 0.15, 0.1, { transparent: false }), 0.035, 0.038, bh, MIN_X + 0.13, sy + 0.02 + bh / 2, z, 8);
      B.cyl(std(col, 0.15), 0.012, 0.03, 0.07, MIN_X + 0.13, sy + 0.05 + bh, z, 6);
    }
  }
  // barrel
  B.addGeo(new THREE.CylinderGeometry(0.3, 0.3, 0.62, 16), std(0x8a5a2e, 0.7), backX + 0.08, 1.33, -5.75, 0, 0, Math.PI / 2);
  B.addGeo(new THREE.CylinderGeometry(0.33, 0.33, 0.48, 16), std(0x8a5a2e, 0.7), backX + 0.08, 1.33, -5.75, 0, 0, Math.PI / 2);
  for (const o of [-0.25, 0, 0.25]) B.addGeo(new THREE.TorusGeometry(o === 0 ? 0.335 : 0.31, 0.012, 6, 20), iron, backX + 0.08 + o, 1.33, -5.75, 0, Math.PI / 2, 0);
  B.box(oakDark, 0.5, 1.0, 0.7, backX + 0.08, 0.5, -5.75);
  blockers.push({ minX: MIN_X, maxX: MIN_X + 0.75, minZ: -6.15, maxZ: -1.2 });
  // chalk menu board above the back bar
  const menuTex = canvasTex(256, 320, (ctx, cw, ch) => {
    ctx.fillStyle = '#1d211e';
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#8a5a2e';
    ctx.lineWidth = 14;
    ctx.strokeRect(0, 0, cw, ch);
    ctx.fillStyle = '#f4efe2';
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px Georgia, serif';
    ctx.fillText('Heute', cw / 2, 48);
    ctx.font = '19px Georgia, serif';
    const lines = ['Schweinsbraten', 'mit Knödel  13,90', 'Weißwurst-Paar  7,50', 'Obatzda & Brezn  8,20', 'Kaiserschmarrn  9,80', '', 'Helles 0,5  4,40', 'Radler 0,5  4,20'];
    lines.forEach((l, i) => ctx.fillText(l, cw / 2, 92 + i * 28));
    ctx.fillStyle = '#e8c040';
    ctx.fillText('~ Prost! ~', cw / 2, ch - 22);
  });
  menuTex.wrapS = menuTex.wrapT = THREE.ClampToEdgeWrapping;
  B.addGeo(new THREE.PlaneGeometry(0.7, 0.88), std(0xffffff, 0.9, 0, { map: menuTex }), MIN_X + 0.03, 1.72, -0.85, 0, Math.PI / 2, 0);

  // ---------------------------------------------------------------- Herrgottswinkel (back-left corner)
  const hgX = MIN_X;
  const hgZ = MIN_Z;
  // L-shaped corner bench (Eckbank) with a back and seat cushions
  const benchSeat = 0.46;
  B.box(oak, 3.0, 0.07, 0.48, hgX + 1.5, benchSeat, hgZ + 0.26);
  B.box(oak, 0.48, 0.07, 2.5, hgX + 0.26, benchSeat, hgZ + 0.48 + 1.25);
  B.box(oakDark, 3.0, benchSeat, 0.42, hgX + 1.5, benchSeat / 2, hgZ + 0.24);
  B.box(oakDark, 0.42, benchSeat, 2.5, hgX + 0.24, benchSeat / 2, hgZ + 0.48 + 1.25);
  B.addGeo(new THREE.BoxGeometry(3.0, 0.5, 0.06), oak, hgX + 1.5, benchSeat + 0.3, hgZ + 0.04, -0.15, 0, 0);
  B.addGeo(new THREE.BoxGeometry(0.06, 0.5, 2.5), oak, hgX + 0.04, benchSeat + 0.3, hgZ + 0.48 + 1.25, 0, 0, 0.15);
  B.box(blueWhite, 2.9, 0.05, 0.42, hgX + 1.5, benchSeat + 0.06, hgZ + 0.27);
  B.box(blueWhite, 0.42, 0.05, 2.4, hgX + 0.27, benchSeat + 0.06, hgZ + 0.48 + 1.25);
  const hgTx = hgX + 1.45;
  const hgTz = hgZ + 1.4;
  table(B, scrubbed, oakDark, hgTx, hgTz, 1.5, 1.0);
  B.box(checkRed, 0.6, 0.006, 0.6, hgTx + 0.1, 0.765, hgTz, 0.6); // Tischläufer
  chair(B, oak, hgTx + 1.05, hgTz, Math.PI / 2);
  blockers.push({ minX: hgX, maxX: hgTx + 1.3, minZ: hgZ, maxZ: hgTz + 0.62 });
  blockers.push({ minX: hgX, maxX: hgX + 0.55, minZ: hgZ, maxZ: hgZ + 3.0 });
  blobShadow(B, hgTx, hgTz, 2.2, 1.6);
  // corner shelf + crucifix with a little roof, dried flowers, palm fronds, candles and two votive pictures
  const cornerShelf = new THREE.Shape();
  cornerShelf.moveTo(0, 0);
  cornerShelf.lineTo(0.55, 0);
  cornerShelf.quadraticCurveTo(0.4, 0.4, 0, 0.55);
  cornerShelf.lineTo(0, 0);
  const shelfGeo = new THREE.ExtrudeGeometry(cornerShelf, { depth: 0.05, bevelEnabled: false }).rotateX(Math.PI / 2);
  B.addGeo(shelfGeo, oak, hgX + 0.01, 1.78, hgZ + 0.01, 0, 0, 0);
  const crossRy = Math.PI / 4; // faces diagonally into the room
  const crossX = hgX + 0.2;
  const crossZ = hgZ + 0.2;
  const cc = Math.cos(crossRy);
  const cs = Math.sin(crossRy);
  const along = (a: number, out: number): [number, number] => [crossX + a * cc + out * cs, crossZ - a * cs + out * cc];
  let [px, pz] = along(0, 0);
  B.box(oakDark, 0.07, 0.78, 0.05, px, 2.22, pz, crossRy);
  B.box(oakDark, 0.44, 0.07, 0.05, px, 2.4, pz, crossRy);
  // small gabled roof over the cross
  for (const sgn of [-1, 1]) {
    [px, pz] = along(sgn * 0.12, 0.05);
    B.addGeo(new THREE.BoxGeometry(0.28, 0.025, 0.14), oakDark, px, 2.66, pz, 0, crossRy, sgn * -0.5);
  }
  // corpus
  const corpus = std(0xe9dcc2, 0.5);
  [px, pz] = along(0, 0.04);
  B.box(corpus, 0.05, 0.2, 0.03, px, 2.3, pz, crossRy);
  B.sphere(corpus, 0.028, px, 2.43, pz, 8);
  B.addGeo(new THREE.BoxGeometry(0.3, 0.025, 0.025), corpus, px, 2.385, pz, 0, crossRy, 0);
  B.box(corpus, 0.04, 0.16, 0.025, px, 2.13, pz, crossRy);
  B.addGeo(new THREE.TorusGeometry(0.035, 0.005, 4, 10), std(0xd8b04a, 0.3, 0.8), px, 2.44, pz, 0, crossRy, 0);
  // dried flowers & palm fronds tucked behind
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.14;
    [px, pz] = along(a * 0.9, -0.01);
    B.addGeo(new THREE.ConeGeometry(0.035, 0.28, 5), std([0x8a9a3a, 0xc9a03a, 0xb5543a, 0x7d8a5a][i % 4], 0.9), px, 2.02 + Math.abs(a) * 0.2, pz, 0, 0, a * 1.4);
  }
  // candles on the shelf
  const flames = new FlameSet();
  for (const a of [-0.12, 0.12]) {
    [px, pz] = along(a, 0.18);
    B.cyl(std(0xf6efdc, 0.6), 0.025, 0.025, 0.16, px, 1.86, pz, 10);
    flames.add(px, 1.94, pz, 0.028);
  }
  scene.add(flames.group);
  // votive pictures either side (Hinterglasbilder)
  const votive = (seed: number) =>
    canvasTex(96, 128, (ctx, cw, ch) => {
      const r = rng(seed);
      ctx.fillStyle = '#2b3a5c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#c9a14a';
      ctx.fillRect(4, 4, cw - 8, ch - 8);
      ctx.fillStyle = seed % 2 ? '#2d4d7a' : '#7a2d2d';
      ctx.fillRect(10, 10, cw - 20, ch - 20);
      ctx.fillStyle = '#f2dfb0';
      ctx.beginPath();
      ctx.arc(cw / 2, 44, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = seed % 2 ? '#8fb3e0' : '#e8d080';
      ctx.beginPath();
      ctx.moveTo(cw / 2, 58);
      ctx.lineTo(cw / 2 + 24, ch - 16);
      ctx.lineTo(cw / 2 - 24, ch - 16);
      ctx.fill();
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = ['#d84a4a', '#f2c84a', '#ffffff'][i % 3];
        ctx.beginPath();
        ctx.arc(14 + r() * (cw - 28), 14 + r() * (ch - 28), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  B.addGeo(new THREE.PlaneGeometry(0.24, 0.32), std(0xffffff, 0.4, 0, { map: votive(3) }), hgX + 0.8, 2.05, hgZ + 0.02, 0, 0, 0);
  B.addGeo(new THREE.PlaneGeometry(0.24, 0.32), std(0xffffff, 0.4, 0, { map: votive(4) }), hgX + 0.02, 2.05, hgZ + 0.8, 0, Math.PI / 2, 0);

  // ---------------------------------------------------------------- Kachelofen (back-right corner)
  const kx = 4.25;
  const kz = -7.9;
  const kW = 1.55;
  const kD = 1.35;
  const kachel = std(0xffffff, 0.32, 0.05, { map: kachelTex() });
  const kachelSide = std(0xffffff, 0.32, 0.05, { map: kachelTex() });
  (kachelSide.map as THREE.Texture).repeat.set(2, 3);
  (kachel.map as THREE.Texture).repeat.set(3, 3);
  const stoneBase = std(0xd9d1c0, 0.8);
  B.box(stoneBase, kW + 0.12, 0.22, kD + 0.12, kx, 0.11, kz);
  B.box(kachel, kW, 1.32, kD, kx, 0.22 + 0.66, kz);
  B.box(std(0x2f5e42, 0.35), kW + 0.14, 0.12, kD + 0.14, kx, 1.6, kz); // cornice
  B.box(kachelSide, kW - 0.3, 0.55, kD - 0.3, kx, 1.94, kz); // upper tier
  B.box(std(0x2f5e42, 0.35), kW - 0.16, 0.08, kD - 0.16, kx, 2.24, kz);
  // stove door (brass) with a glowing seam
  B.box(brass, 0.36, 0.3, 0.03, kx - 0.2, 0.62, kz + kD / 2 + 0.015);
  const ember = new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff6a1a, emissiveIntensity: 2.2 });
  B.box(ember, 0.26, 0.02, 0.035, kx - 0.2, 0.5, kz + kD / 2 + 0.02);
  // Ofenbank: L-shaped wooden bench around the stove + the drying rail (Ofenstange) with a hanging tea towel
  B.box(oak, kW + 0.5, 0.06, 0.4, kx - 0.25, 0.46, kz + kD / 2 + 0.22);
  B.box(oak, 0.4, 0.06, kD + 0.2, kx - kW / 2 - 0.22, 0.46, kz + 0.1);
  for (const [bx, bz] of [
    [kx - kW / 2 - 0.4, kz + kD / 2 + 0.35],
    [kx + kW / 2 + 0.1, kz + kD / 2 + 0.35],
    [kx - kW / 2 - 0.38, kz - kD / 2 + 0.1]
  ]) B.box(oakDark, 0.06, 0.46, 0.06, bx, 0.23, bz);
  B.cyl(oak, 0.025, 0.025, kW + 0.7, kx - 0.2, 2.0, kz + kD / 2 + 0.3, 8, 0, Math.PI / 2);
  for (const sx of [kx - 0.95, kx + 0.55]) B.box(iron, 0.02, 0.62, 0.02, sx, 2.36, kz + kD / 2 + 0.3);
  B.box(checkRed, 0.38, 0.5, 0.01, kx - 0.4, 1.76, kz + kD / 2 + 0.32);
  B.box(linen, 0.3, 0.4, 0.01, kx + 0.15, 1.8, kz + kD / 2 + 0.32);
  // log basket
  B.cyl(std(0x9a7448, 0.9), 0.28, 0.24, 0.38, kx + 1.05, 0.19, kz + 1.25, 12);
  for (let i = 0; i < 5; i++) B.addGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 7), std(0x8b6a48, 0.95), kx + 0.95 + (i % 3) * 0.09, 0.42 + Math.floor(i / 3) * 0.08, kz + 1.25, Math.PI / 2, 0.3 * i, 0);
  blockers.push({ minX: kx - kW / 2 - 0.45, maxX: MAX_X, minZ: MIN_Z, maxZ: kz + kD / 2 + 0.45 });
  blobShadow(B, kx - 0.2, kz + 0.2, 2.6, 2.2);

  // ---------------------------------------------------------------- Stammtisch (centre-right) + sign
  const stX = 2.35;
  const stZ = -4.7;
  table(B, scrubbed, oakDark, stX, stZ, 2.0, 1.05);
  B.box(linen, 0.5, 0.006, 1.0, stX, 0.763, stZ);
  // wrought-iron "Stammtisch" sign on its stand
  B.cyl(iron, 0.07, 0.09, 0.03, stX, 0.775, stZ, 12);
  B.cyl(iron, 0.012, 0.012, 0.5, stX, 1.03, stZ, 6);
  const signTex = canvasTex(256, 96, (ctx, cw, ch) => {
    ctx.fillStyle = '#20140c';
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#c9a14a';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, cw - 12, ch - 12);
    ctx.fillStyle = '#f0d890';
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px Georgia, serif';
    ctx.fillText('Stammtisch', cw / 2, 64);
  });
  signTex.wrapS = signTex.wrapT = THREE.ClampToEdgeWrapping;
  const signMat = std(0xffffff, 0.45, 0.3, { map: signTex });
  B.addGeo(new THREE.BoxGeometry(0.48, 0.18, 0.012), signMat, stX, 1.34, stZ, 0, 0, 0);
  B.addGeo(new THREE.TorusGeometry(0.06, 0.008, 4, 12, Math.PI), iron, stX, 1.43, stZ, 0, 0, 0);
  // playing cards (Schafkopf) and beer mats
  const cardMat = std(0xffffff, 0.6, 0, { map: cardTex() });
  const cR = rng(5);
  for (let i = 0; i < 9; i++) {
    B.addGeo(new THREE.BoxGeometry(0.06, 0.003, 0.1), cardMat, stX - 0.25 + cR() * 0.5, 0.768 + i * 0.0015, stZ - 0.2 + cR() * 0.4, 0, cR() * 3, 0);
  }
  const matMat = std(0xffffff, 0.8, 0, {
    map: canvasTex(64, 64, (ctx, cw, ch) => {
      ctx.fillStyle = '#f4efe4';
      ctx.beginPath();
      ctx.arc(cw / 2, ch / 2, 31, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2a5ca8';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.fillStyle = '#2a5ca8';
      ctx.font = 'bold 14px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText('PROST', cw / 2, ch / 2 + 5);
    })
  });
  const seatSpots: [number, number, number][] = [
    // x, z, facing (ry) for the four regulars
    [stX - 0.5, stZ + 0.78, 0],
    [stX + 0.5, stZ + 0.78, 0],
    [stX - 0.5, stZ - 0.78, Math.PI],
    [stX + 1.38, stZ, Math.PI / 2]
  ];
  for (const [x, z, ry] of seatSpots) {
    chair(B, oak, x, z, ry);
    const mx = x - Math.sin(ry) * 0.5;
    const mz = z - Math.cos(ry) * 0.5;
    B.addGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.004, 16), matMat, mx, 0.763, mz, 0, 0, 0);
  }
  // one empty chair for the player (+ hotspot)
  chair(B, oak, stX + 0.5, stZ - 0.78, Math.PI);
  blockers.push({ minX: stX - 1.0, maxX: stX + 1.65, minZ: stZ - 1.05, maxZ: stZ + 1.05 });
  blobShadow(B, stX, stZ, 3.0, 2.3);

  // ---------------------------------------------------------------- second table in the middle (laid for dinner)
  const t2x = -1.0;
  const t2z = -6.6;
  table(B, tableTop, oakDark, t2x, t2z, 1.4, 0.9);
  B.box(checkRed, 1.38, 0.006, 0.88, t2x, 0.763, t2z);
  for (const [x, z, ry] of [
    [t2x - 0.35, t2z + 0.7, 0],
    [t2x + 0.35, t2z + 0.7, 0],
    [t2x - 0.35, t2z - 0.7, Math.PI],
    [t2x + 0.35, t2z - 0.7, Math.PI]
  ] as [number, number, number][]) {
    chair(B, oak, x, z, ry);
    const px2 = x - Math.sin(ry) * 0.48;
    const pz2 = z - Math.cos(ry) * 0.48;
    B.cyl(std(0xf7f4ee, 0.35), 0.11, 0.09, 0.02, px2, 0.775, pz2, 18); // plate
    B.box(pewter, 0.015, 0.004, 0.18, px2 - 0.15, 0.768, pz2);
    B.box(pewter, 0.015, 0.004, 0.18, px2 + 0.15, 0.768, pz2);
  }
  B.cyl(std(0xf6efdc, 0.6), 0.03, 0.03, 0.18, t2x, 0.86, t2z, 10);
  B.cyl(brass, 0.06, 0.07, 0.02, t2x, 0.775, t2z, 12);
  flames.add(t2x, 0.95, t2z, 0.03);
  B.cyl(std(0xffffff, 0.3), 0.025, 0.03, 0.08, t2x + 0.2, 0.805, t2z + 0.05, 8); // salt
  blockers.push({ minX: t2x - 0.8, maxX: t2x + 0.8, minZ: t2z - 1.0, maxZ: t2z + 1.0 });
  blobShadow(B, t2x, t2z, 2.0, 2.2);

  // ---------------------------------------------------------------- small window table near the door (right)
  const t3x = 4.6;
  const t3z = -2.2;
  table(B, tableTop, oakDark, t3x, t3z, 0.9, 1.3);
  chair(B, oak, t3x - 0.65, t3z - 0.35, -Math.PI / 2);
  chair(B, oak, t3x - 0.65, t3z + 0.35, -Math.PI / 2);
  // folded newspaper + coffee cup
  B.box(std(0xe9e5da, 0.9), 0.3, 0.015, 0.4, t3x + 0.1, 0.77, t3z + 0.25);
  B.cyl(std(0xf7f4ee, 0.3), 0.04, 0.035, 0.07, t3x - 0.1, 0.8, t3z - 0.3, 12);
  blockers.push({ minX: t3x - 0.95, maxX: MAX_X, minZ: t3z - 0.75, maxZ: t3z + 0.75 });
  blobShadow(B, t3x - 0.2, t3z, 1.6, 1.8);

  // ---------------------------------------------------------------- wall decoration: plate rail with pewter & Zinnkrüge, antlers, clock, pictures
  // plate rail along the right wall
  B.box(oakDark, 0.12, 0.04, 5.4, MAX_X - 0.08, 2.28, -3.3);
  for (let z = -1.2; z > -6.0; z -= 0.42) {
    if (Math.abs(z + 2.1) < 0.6 || Math.abs(z + 5.0) < 0.6) continue; // keep clear above the windows
    B.addGeo(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 20), pewter, MAX_X - 0.06, 2.45, z, 0, 0, Math.PI / 2 - 0.12);
  }
  for (const z of [-3.3, -3.7, -6.3]) {
    B.cyl(pewter, 0.055, 0.065, 0.2, MAX_X - 0.1, 2.4, z, 12);
    B.cyl(pewter, 0.065, 0.06, 0.02, MAX_X - 0.1, 2.51, z, 12);
  }
  // Rehgeweih (roe-deer antlers) on carved plaques
  const antler = std(0xe4d6b8, 0.7);
  const plaque = std(0x5a3418, 0.6);
  const antlerSpots: [number, number, number, number][] = [
    [MAX_X - 0.02, 1.85, -3.55, -Math.PI / 2],
    [MAX_X - 0.02, 1.85, -6.6, -Math.PI / 2],
    [0.3, 2.0, MIN_Z + 0.02, 0],
    [1.6, 1.85, MIN_Z + 0.02, 0]
  ];
  for (const [x, y, z, ry] of antlerSpots) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    B.addGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 12), plaque, x + s * 0.015, y, z + c * 0.015, Math.PI / 2, ry, 0);
    B.addGeo(new THREE.SphereGeometry(0.05, 8, 6), antler, x + s * 0.06, y + 0.02, z + c * 0.06, 0, 0, 0);
    for (const side of [-1, 1]) {
      const bx = x + side * 0.06 * c + s * 0.08;
      const bz = z - side * 0.06 * s + c * 0.08;
      B.addGeo(new THREE.CylinderGeometry(0.012, 0.02, 0.32, 6), antler, bx, y + 0.17, bz, 0, ry, side * -0.25);
      B.addGeo(new THREE.CylinderGeometry(0.008, 0.012, 0.1, 5), antler, bx + side * 0.05 * c, y + 0.2, bz - side * 0.05 * s, 0, ry, side * -1.1);
      B.addGeo(new THREE.CylinderGeometry(0.008, 0.012, 0.09, 5), antler, bx + side * 0.06 * c + s * 0.03, y + 0.3, bz - side * 0.06 * s + c * 0.03, 0.6, ry, side * -0.2);
    }
  }
  // Framed old photos & a painted landscape of the lake with the Alps
  const lakeTex = canvasTex(256, 160, (ctx, cw, ch) => {
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, '#9ec4e2');
    g.addColorStop(0.55, '#eef2ea');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#8a9bb5';
    ctx.beginPath();
    ctx.moveTo(0, 82);
    for (let x = 0; x <= cw; x += 16) ctx.lineTo(x, 60 + Math.sin(x * 0.07) * 14 + Math.sin(x * 0.19) * 8);
    ctx.lineTo(cw, 90);
    ctx.lineTo(0, 90);
    ctx.fill();
    ctx.fillStyle = '#f4f6f8';
    for (let x = 10; x < cw; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 10, 52 + Math.sin(x) * 6);
      ctx.lineTo(x + 20, 64);
      ctx.fill();
    }
    ctx.fillStyle = '#4f7f9e';
    ctx.fillRect(0, 88, cw, 30);
    ctx.fillStyle = '#5d8a3a';
    ctx.fillRect(0, 116, cw, ch - 116);
    ctx.fillStyle = '#e9e0c8';
    ctx.fillRect(170, 98, 10, 4);
  });
  const frameGold = std(0xb08a3a, 0.4, 0.6);
  B.box(frameGold, 0.86, 0.58, 0.04, -1.4, 1.95, MIN_Z + 0.03);
  B.addGeo(new THREE.PlaneGeometry(0.76, 0.48), std(0xffffff, 0.8, 0, { map: lakeTex }), -1.4, 1.95, MIN_Z + 0.055, 0, 0, 0);
  const photoTex = canvasTex(128, 96, (ctx, cw, ch) => {
    ctx.fillStyle = '#d9c8a4';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#6a5a44';
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.arc(16 + i * 16, 46, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(10 + i * 16, 52, 12, 30);
    }
    ctx.fillStyle = '#8a7a5e';
    ctx.fillRect(0, 82, cw, 14);
  });
  for (const [x, z] of [
    [MIN_X + 0.03, -6.6],
    [MIN_X + 0.03, -8.4]
  ]) {
    B.addGeo(new THREE.BoxGeometry(0.04, 0.34, 0.44), oakDark, x, 1.9, z, 0, 0, 0);
    B.addGeo(new THREE.PlaneGeometry(0.36, 0.26), std(0xffffff, 0.8, 0, { map: photoTex }), x + 0.025, 1.9, z, 0, Math.PI / 2, 0);
  }
  // Wall clock (Regulator) on the back wall by the stove
  B.box(oakDark, 0.36, 0.9, 0.12, 2.75, 1.75, MIN_Z + 0.07);
  B.addGeo(new THREE.CircleGeometry(0.13, 20), std(0xf3ecdc, 0.5), 2.75, 2.02, MIN_Z + 0.135, 0, 0, 0);
  const pendulum = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 16), brass);
  const pendGroup = new THREE.Group();
  pendGroup.position.set(2.75, 1.86, MIN_Z + 0.14);
  pendulum.rotation.x = Math.PI / 2;
  pendulum.position.y = -0.4;
  const rod = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.4, 0.005), brass);
  rod.position.y = -0.2;
  pendGroup.add(rod, pendulum);
  scene.add(pendGroup);
  const hands = new THREE.Group();
  hands.position.set(2.75, 2.02, MIN_Z + 0.14);
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07, 0.004), iron);
  hourHand.geometry.translate(0, 0.035, 0);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.11, 0.004), iron);
  minHand.geometry.translate(0, 0.055, 0);
  hands.add(hourHand, minHand);
  scene.add(hands);

  // ---------------------------------------------------------------- lamps: wrought-iron wagon-wheel chandeliers + wall sconces
  const lampShade = new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc27a, emissiveIntensity: 1.6, roughness: 0.6 });
  const chandelier = (x: number, z: number) => {
    B.cyl(iron, 0.01, 0.01, 0.6, x, H - 0.3, z, 6);
    B.addGeo(new THREE.TorusGeometry(0.42, 0.025, 6, 24), oakDark, x, H - 0.62, z, Math.PI / 2, 0, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      B.addGeo(new THREE.BoxGeometry(0.84, 0.02, 0.02), oakDark, x, H - 0.62, z, 0, a, 0);
      const lx = x + Math.cos(a) * 0.42;
      const lz = z + Math.sin(a) * 0.42;
      B.cyl(lampShade, 0.07, 0.1, 0.13, lx, H - 0.53, lz, 12);
    }
  };
  chandelier(stX, stZ);
  chandelier(t2x, t2z);
  chandelier(hgTx + 0.1, hgTz);
  const sconce = (x: number, z: number, ry: number) => {
    const s = Math.sin(ry);
    const c = Math.cos(ry);
    B.box(brass, 0.1, 0.16, 0.04, x, 1.9, z, ry);
    B.cyl(lampShade, 0.06, 0.09, 0.14, x + s * 0.16, 2.0, z + c * 0.16, 10);
  };
  sconce(-1.6, -0.17, Math.PI);
  sconce(1.6, -0.17, Math.PI);
  sconce(MAX_X - 0.17, -3.55, -Math.PI / 2);

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0xffe6c4, 0x3a2414, 0.55);
  scene.add(hemi);
  const lamps = [
    warmPoint(0xffb866, 7, 7, stX, H - 0.75, stZ),
    warmPoint(0xffb866, 5.5, 6.5, t2x, H - 0.75, t2z),
    warmPoint(0xffb066, 4.5, 5.5, hgTx + 0.2, H - 0.8, hgTz + 0.2),
    warmPoint(0xffc27a, 4.5, 6, barX + 0.4, 2.2, -3.4),
    warmPoint(0xffc88a, 3.5, 6, 0, 2.2, -1.2)
  ];
  const stoveGlow = warmPoint(0xff7a30, 1.6, 3.2, kx - 0.2, 0.55, kz + kD / 2 + 0.5);
  scene.add(...lamps, stoveGlow);
  const lampBase = lamps.map((l) => l.intensity);
  // window daylight
  const sun = new THREE.DirectionalLight(0xfff1d8, 0.7);
  sun.position.set(MAX_X + 4, 5, -3);
  sun.target.position.set(0, 0, -4);
  scene.add(sun, sun.target);
  // halos
  for (const [x, z] of [
    [stX, stZ],
    [t2x, t2z],
    [hgTx + 0.1, hgTz]
  ]) {
    const g = glowSprite(0xffc27a, 1.3, 0.22);
    g.position.set(x, H - 0.55, z);
    scene.add(g);
  }

  scene.add(B.bake(false, true));

  // ---------------------------------------------------------------- people
  const people: { p: Person; mug?: THREE.Group; phase: number; role: 'drinker' | 'talker' | 'dealer' | 'listener' }[] = [];
  const addSeated = (x: number, z: number, ry: number, opts: Parameters<typeof makePerson>[0], role: (typeof people)[number]['role']) => {
    const p = makePerson({ ...opts, seated: true });
    p.root.position.set(x, 0.0, z);
    p.root.rotation.y = ry;
    poseArmsOnTable(p);
    scene.add(p.root);
    const entry: (typeof people)[number] = { p, phase: people.length * 1.7, role };
    if (role === 'drinker' || role === 'talker') {
      const mug = makeMug(0.75 - people.length * 0.1);
      mug.position.set(0, -0.06, 0);
      p.handR.add(mug);
      entry.mug = mug;
    }
    people.push(entry);
  };
  addSeated(seatSpots[0][0], seatSpots[0][1], seatSpots[0][2], { top: 0xf2efe6, bottom: 0x5a3a1e, vest: 0x2f4a32, hat: 'felt', beard: 0x8a8580, braces: true }, 'drinker');
  addSeated(seatSpots[1][0], seatSpots[1][1], seatSpots[1][2], { top: 0x9a3a2a, bottom: 0x2e3442, bald: true, hair: 0x9a948c }, 'talker');
  addSeated(seatSpots[2][0], seatSpots[2][1], seatSpots[2][2], { top: 0x3f5c7a, bottom: 0x3a3226, hair: 0xb0aaa2, beard: 0xb0aaa2 }, 'dealer');
  addSeated(seatSpots[3][0], seatSpots[3][1], seatSpots[3][2], { top: 0xe8e2d0, bottom: 0x4a3420, vest: 0x6b2a22, hat: 'felt', hair: 0x6a5a48 }, 'listener');
  // a couple in the Herrgottswinkel
  addSeated(hgX + 0.95, hgZ + 0.38, Math.PI, { top: 0xfaf3e6, bottom: 0x2f5a3a, dress: true, apron: 0x7a2f4a, hair: 0x8a6a4a }, 'talker');
  addSeated(hgTx + 1.05, hgTz, Math.PI / 2, { top: 0x6a7a5a, bottom: 0x3a3a3a, hair: 0x3a2a1e }, 'listener');

  // the landlady (Wirtin) behind the bar, polishing a glass
  const wirtin = makePerson({ top: 0xfbf6ea, bottom: 0x1f4a6a, dress: true, apron: 0xe8d8b8, hair: 0x6a4028 });
  wirtin.root.position.set(MIN_X + 0.75, 0, -3.3);
  wirtin.root.rotation.y = -Math.PI / 2;
  wirtin.armL.rotation.set(-0.9, 0, 0.3);
  wirtin.forearmL.rotation.set(-0.9, 0, 0);
  wirtin.armR.rotation.set(-0.8, 0, -0.3);
  wirtin.forearmR.rotation.set(-1.0, 0, 0);
  const polishGlass = makeMug(0);
  polishGlass.position.set(0, -0.05, 0);
  wirtin.handL.add(polishGlass);
  scene.add(wirtin.root);

  // the waitress (Bedienung) carrying Maßkrüge between the bar and the tables
  const waitress = makePerson({ top: 0xffffff, bottom: 0x8a1f2a, dress: true, apron: 0xf4ecd8, hair: 0xc49a5a });
  waitress.armL.rotation.set(-0.5, 0, 0.15);
  waitress.forearmL.rotation.set(-0.9, 0, 0);
  waitress.armR.rotation.set(-0.5, 0, -0.15);
  waitress.forearmR.rotation.set(-0.9, 0, 0);
  for (const hand of [waitress.handL, waitress.handR]) {
    for (let i = 0; i < 2; i++) {
      const m = makeMug(0.88);
      m.position.set(i * 0.1 - 0.05, -0.08, 0.05);
      m.rotation.x = 1.4;
      hand.add(m);
    }
  }
  scene.add(waitress.root);
  const path: [number, number][] = [
    [-3.4, -2.3],
    [-2.4, -3.6],
    [0.7, -3.4],
    [0.9, -5.6],
    [0.2, -8.0],
    [-2.2, -8.1],
    [-2.6, -6.0],
    [-3.3, -4.5],
    [-3.4, -2.3]
  ];
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const l = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
    segLens.push(l);
    totalLen += l;
  }

  // ---------------------------------------------------------------- hotspots
  const regularsLines = [
    'Servus! Pull up a chair — the Stammtisch is for regulars, but today you are one. Prost!',
    '"Grüß Gott! Kannst du Schafkopf?" — the regulars deal you in.',
    'The regulars are arguing about the weather over the lake. Again.',
    '"Oans, zwoa, g\'suffa!" — four Maßkrüge clink.'
  ];
  let rl = 0;
  hotspots.push({ x: stX + 0.5, z: stZ - 1.45, radius: 1.0, label: 'Sit with the regulars', action: () => regularsLines[rl++ % regularsLines.length] });
  hotspots.push({ x: barX + 0.9, z: -2.7, radius: 0.95, label: 'Order a Helles at the bar', action: () => '"A Halbe Helles, kommt sofort!" — the Wirtin pulls a perfect head of foam. Prost!' });
  hotspots.push({
    x: hgX + 1.6,
    z: hgZ + 2.55,
    radius: 1.0,
    label: 'Look at the Herrgottswinkel',
    action: () => 'The Herrgottswinkel: crucifix, candles and dried flowers in the corner above the table — every old Bavarian Stube has one.'
  });
  hotspots.push({ x: kx - 0.6, z: kz + kD / 2 + 0.9, radius: 0.9, label: 'Warm up at the Kachelofen', action: () => 'Toasty. The green Kachelofen keeps the whole Gaststube warm all winter.' });

  // ---------------------------------------------------------------- animation
  const lampRefs = lamps;
  const shaftMats = shafts.map((s) => s.material as THREE.MeshBasicMaterial);
  const tmp = new THREE.Vector3();
  const room: InteriorRoom = {
    scene,
    bounds: { minX: MIN_X, maxX: MAX_X, minZ: MIN_Z, maxZ: -0.05 },
    ceiling: H,
    blockers,
    platforms: [],
    hotspots,
    spawn: { x: 0, z: -2.4, heading: 0 },
    exit: { x: 0, z: -0.5 },
    surface: 'wood',
    update(dt, t) {
      flames.update(t);
      pendGroup.rotation.z = Math.sin(t * Math.PI) * 0.12;
      const now = new Date();
      minHand.rotation.z = -((now.getMinutes() + now.getSeconds() / 60) / 60) * Math.PI * 2;
      hourHand.rotation.z = -(((now.getHours() % 12) + now.getMinutes() / 60) / 12) * Math.PI * 2;
      stoveGlow.intensity = 1.5 + Math.sin(t * 5.3) * 0.25 + Math.sin(t * 13.1) * 0.15;
      // regulars
      for (const e of people) {
        const p = e.p;
        const ph = t + e.phase;
        p.head.rotation.y = Math.sin(ph * 0.45) * 0.35;
        p.head.rotation.x = Math.sin(ph * 0.8) * 0.05;
        p.body.rotation.x = Math.sin(ph * 0.3) * 0.03;
        if (e.role === 'drinker' || (e.role === 'talker' && e.mug)) {
          // lift the mug every ~7 s
          const cyc = (ph % 7.5) / 7.5;
          const lift = cyc > 0.7 ? Math.sin(((cyc - 0.7) / 0.3) * Math.PI) : 0;
          p.armR.rotation.x = -0.55 - lift * 1.05;
          p.forearmR.rotation.x = -1.0 - lift * 0.9;
          if (e.mug) e.mug.rotation.x = -(p.armR.rotation.x + p.forearmR.rotation.x) - lift * 0.5;
          if (lift > 0.1) p.head.rotation.x = -lift * 0.35;
        } else if (e.role === 'dealer') {
          const cyc = Math.sin(ph * 2.4);
          p.forearmR.rotation.x = -1.0 + Math.max(0, cyc) * 0.35;
          p.armR.rotation.z = -0.12 - Math.max(0, cyc) * 0.2;
        } else {
          p.forearmL.rotation.x = -1.0 + Math.sin(ph * 0.9) * 0.15;
        }
      }
      wirtin.forearmR.rotation.z = Math.sin(t * 6) * 0.35;
      wirtin.head.rotation.y = Math.sin(t * 0.3) * 0.5;
      // waitress walks the loop at a gentle pace
      const speed = 0.85;
      let s = (t * speed) % totalLen;
      let i = 0;
      while (i < segLens.length - 1 && s > segLens[i]) {
        s -= segLens[i];
        i++;
      }
      const a = path[i];
      const b = path[i + 1];
      const f = s / segLens[i];
      tmp.set(a[0] + (b[0] - a[0]) * f, 0, a[1] + (b[1] - a[1]) * f);
      waitress.root.position.copy(tmp);
      const targetRy = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
      let dr = targetRy - waitress.root.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      waitress.root.rotation.y += dr * Math.min(1, dt * 6);
      const sw = Math.sin(t * speed * 5.2) * 0.45;
      waitress.legL.rotation.x = sw;
      waitress.legR.rotation.x = -sw;
      waitress.root.position.y = Math.abs(Math.cos(t * speed * 5.2)) * 0.025;
    },
    setDaylight(night) {
      pane.emissive.set(0xdfeeff).lerp(NIGHT_PANE, Math.min(1, night * 1.2));
      pane.emissiveIntensity = 1.25 - night * 0.9;
      daylight.emissiveIntensity = 1.1 - night * 0.9;
      sun.intensity = 0.7 * (1 - night);
      for (const m of shaftMats) m.opacity = 0.1 * (1 - night);
      lampRefs.forEach((l, i) => (l.intensity = lampBase[i] * (1 + night * 0.35)));
      hemi.intensity = 0.55 - night * 0.2;
    }
  };
  return room;
}

// ---------------------------------------------------------------- textures

/** Green glazed Schüsselkacheln (bowl tiles) with a relief rim. */
function kachelTex(): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx, w, h) => {
    const n = 2;
    const s = w / n;
    ctx.fillStyle = '#d8cfba';
    ctx.fillRect(0, 0, w, h);
    const r = rng(41);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x0 = i * s + 3;
        const y0 = j * s + 3;
        const base = shade('#2f6e4c', 0.9 + r() * 0.2);
        ctx.fillStyle = base;
        ctx.fillRect(x0, y0, s - 6, s - 6);
        const g = ctx.createRadialGradient(x0 + s * 0.42, y0 + s * 0.4, 4, x0 + s / 2, y0 + s / 2, s * 0.5);
        g.addColorStop(0, 'rgba(190,240,200,0.55)');
        g.addColorStop(0.35, 'rgba(60,130,90,0.15)');
        g.addColorStop(0.75, 'rgba(10,40,25,0.35)');
        g.addColorStop(1, 'rgba(10,30,20,0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x0 + (s - 6) / 2, y0 + (s - 6) / 2, (s - 6) * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(200,240,210,0.35)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x0 + 6, y0 + 6, s - 18, s - 18);
        ctx.strokeStyle = 'rgba(0,20,10,0.4)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 1, y0 + 1, s - 8, s - 8);
      }
    }
  });
}

/** Bavarian-pattern playing card back/face hint. */
function cardTex(): THREE.CanvasTexture {
  return canvasTex(64, 96, (ctx, w, h) => {
    ctx.fillStyle = '#f7f2e4';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#c0282c';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2 - 8, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b7a2a';
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2 + 4);
    ctx.lineTo(w / 2 + 10, h / 2 + 22);
    ctx.lineTo(w / 2 - 10, h / 2 + 22);
    ctx.fill();
  });
}

// keep cmat referenced for future tweaks (people use it internally)
void cmat;
