import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { DAIRY_BARN_CENTER, DAIRY_BARN_Y, getTerrainHeight } from './terrain';

/**
 * 1:1 Survey-Accurate, Drive-Through Weipertshausen Freestall Dairy Barn
 * Built on official Bavarian LoD2 dimensions (27.10 m × 59.40 m + SW milk-room wing,
 * 5.05 m eaves, 9.96 m ridge, ~20° pitch) with open North & South roller doors so the
 * Claas Scorpion can drive straight through the 4.5 m concrete feed alley (Futtertisch).
 */

export const DAIRY_BARN_HALF_W = 13.55;
export const DAIRY_BARN_LEN = 59.4;
export const DAIRY_BARN_ROT_Y = -0.01885; // Exact survey axis alignment (-1.08°)

const EAVE_H = 5.05;
const RIDGE_H = 9.96;
const ROOF_SLOPE = (RIDGE_H - EAVE_H) / DAIRY_BARN_HALF_W;
const SW_WING_W = 6.46;
const SW_WING_EXT = 6.17;
const FEED_ALLEY_X0 = -8.1;
const FEED_ALLEY_X1 = -3.6;
const FEED_ALLEY_CX = (FEED_ALLEY_X0 + FEED_ALLEY_X1) * 0.5; // -5.85 m

function roofH(lx: number): number {
  return RIDGE_H - ROOF_SLOPE * Math.abs(lx);
}

export class WeipertshausenDairyBarn {
  public readonly root = new THREE.Group();
  private fanBlades: THREE.Object3D[] = [];
  private interiorLights: THREE.PointLight[] = [];
  private ledMat!: THREE.MeshStandardMaterial;
  private windowMat!: THREE.MeshStandardMaterial;
  private curtainMat!: THREE.MeshStandardMaterial;
  private skylightMat!: THREE.MeshStandardMaterial;

  constructor(
    scene: THREE.Scene,
    world: CANNON.World,
    groundMat: CANNON.Material,
    registerCamBox: (minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number) => void
  ) {
    const cx = DAIRY_BARN_CENTER.x;
    const cz = DAIRY_BARN_CENTER.z;
    const baseY = DAIRY_BARN_Y;

    this.root.position.set(cx, baseY, cz);
    this.root.rotation.y = DAIRY_BARN_ROT_Y;
    scene.add(this.root);

    const cosR = Math.cos(DAIRY_BARN_ROT_Y);
    const sinR = Math.sin(DAIRY_BARN_ROT_Y);
    const localToWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * cosR + lz * sinR,
      baseY + ly,
      cz - lx * sinR + lz * cosR
    ];

    const addCollider = (lx: number, ly: number, lz: number, w: number, h: number, d: number, camBlock = true): void => {
      const [wx, wy, wz] = localToWorld(lx, ly, lz);
      const body = new CANNON.Body({ mass: 0, material: groundMat });
      body.addShape(new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)));
      body.position.set(wx, wy, wz);
      body.quaternion.setFromEuler(0, DAIRY_BARN_ROT_Y, 0);
      world.addBody(body);
      if (camBlock) {
        registerCamBox(wx - w * 0.5, wx + w * 0.5, wy - h * 0.5, wy + h * 0.5, wz - d * 0.5, wz + d * 0.5);
      }
    };

    // --- Procedural Bavarian weathered larch vertical timber plank & plaster textures ---
    const makeVerticalTimberTex = (baseHex: string, plankPalette: string[], repeatX = 12, repeatY = 2): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, 256, 256);
      const cols = 12;
      const cw = 256 / cols;
      for (let i = 0; i < cols; i++) {
        ctx.fillStyle = plankPalette[i % plankPalette.length];
        ctx.fillRect(i * cw + 1.5, 0, cw - 3, 256);
        ctx.fillStyle = 'rgba(26, 16, 8, 0.48)';
        ctx.fillRect(i * cw, 0, 2.2, 256);
        for (let g = 0; g < 6; g++) {
          ctx.fillStyle = g % 2 === 0 ? 'rgba(30, 18, 8, 0.14)' : 'rgba(220, 195, 165, 0.1)';
          ctx.fillRect(i * cw + 3 + g * 2.6, 0, 1.2, 256);
        }
      }
      // Subtle horizontal nailer battens
      ctx.fillStyle = 'rgba(24, 15, 7, 0.2)';
      ctx.fillRect(0, 62, 256, 4);
      ctx.fillRect(0, 188, 256, 4);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = 4;
      return tex;
    };

    const makePlasterTex = (): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#e7e2d7';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 3000; i++) {
        const v = 205 + ((i * 37) % 34);
        ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.28)`;
        ctx.fillRect((i * 73) % 256, (i * 139) % 256, 2, 2);
      }
      // Subtle grey splash plinth near ground
      ctx.fillStyle = 'rgba(130, 126, 118, 0.32)';
      ctx.fillRect(0, 224, 256, 32);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      return tex;
    };

    const gableTimberTex = makeVerticalTimberTex('#4d3622', ['#6b4e33', '#61462d', '#74563a', '#5b4129', '#6e5136'], 0.42, 0.2);
    const darkTimberTex = makeVerticalTimberTex('#3b291a', ['#4e3824', '#46321f', '#573f2a', '#422e1c'], 10, 2);

    // --- Shared PBR Materials (lean draw calls, stylized Bavarian realism) ---
    const matConcrete = new THREE.MeshStandardMaterial({ color: 0xb0a798, roughness: 0.85 });
    const matSlats = new THREE.MeshStandardMaterial({ color: 0x5c5449, roughness: 0.92 });
    const matConcreteWall = new THREE.MeshStandardMaterial({ color: 0x8e897f, roughness: 0.86 });
    const matTimberDark = new THREE.MeshStandardMaterial({ map: darkTimberTex, roughness: 0.88 });
    const matTimberGable = new THREE.MeshStandardMaterial({ map: gableTimberTex, roughness: 0.88 });
    const matRoofOuter = new THREE.MeshStandardMaterial({ color: 0x2f333a, roughness: 0.72, metalness: 0.12 });
    const matSteelDark = new THREE.MeshStandardMaterial({ color: 0x494d52, roughness: 0.52, metalness: 0.72 });
    const matGalv = new THREE.MeshStandardMaterial({ color: 0x9aa2a8, roughness: 0.44, metalness: 0.75 });
    const matRoller = new THREE.MeshStandardMaterial({ color: 0xb7bdc2, roughness: 0.4, metalness: 0.6 });
    const matCubicleGreen = new THREE.MeshStandardMaterial({ color: 0x1b8a5a, roughness: 0.45, metalness: 0.2 });
    const matStraw = new THREE.MeshStandardMaterial({ color: 0xba9b58, roughness: 0.94 });
    const matTmr = new THREE.MeshStandardMaterial({ color: 0x8a703c, roughness: 0.96 });
    const matPlaster = new THREE.MeshStandardMaterial({ map: makePlasterTex(), roughness: 0.84 });
    const matYellow = new THREE.MeshStandardMaterial({ color: 0xcab832, roughness: 0.74 });
    const matHopper = new THREE.MeshStandardMaterial({ color: 0xd8d5ca, roughness: 0.55 });
    const matRed = new THREE.MeshStandardMaterial({ color: 0xb62b26, roughness: 0.45, metalness: 0.18 });
    const matHutch = new THREE.MeshStandardMaterial({ color: 0xeaeae6, roughness: 0.52 });
    const matBucketG = new THREE.MeshStandardMaterial({ color: 0x1f9e34, roughness: 0.4 });
    const matBucketY = new THREE.MeshStandardMaterial({ color: 0xe3be1c, roughness: 0.4 });
    const matSlurry = new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.82 });
    const matWhiteDoor = new THREE.MeshStandardMaterial({ color: 0xdce0e3, roughness: 0.48, metalness: 0.12 });
    const matGlassDark = new THREE.MeshStandardMaterial({ color: 0x2a3b4c, roughness: 0.18, metalness: 0.3 });

    this.curtainMat = new THREE.MeshStandardMaterial({
      color: 0x5d94cf,
      emissive: 0x234a78,
      emissiveIntensity: 0.22,
      roughness: 0.36,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide
    });
    this.skylightMat = new THREE.MeshStandardMaterial({
      color: 0x8ab8e6,
      emissive: 0x3d6fa8,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide
    });
    this.ledMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7ff,
      emissive: 0xf4f7ff,
      emissiveIntensity: 0.4,
      roughness: 0.2
    });
    this.windowMat = new THREE.MeshStandardMaterial({
      color: 0x4e5d6b,
      emissive: 0xffd27d,
      emissiveIntensity: 0.3,
      roughness: 0.18
    });

    const addBox = (
      lx: number,
      ly: number,
      lz: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      rx = 0,
      ry = 0,
      rz = 0,
      castShadow = false
    ): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(lx, ly, lz);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      this.root.add(m);
      return m;
    };

    // 1. DRIVE-THROUGH CONCRETE FLOOR & SLATTED COW ALLEYS
    // Main smooth concrete floor slab (flush with graded terrain)
    addBox(0, 0.02, 0, DAIRY_BARN_HALF_W * 2, 0.06, DAIRY_BARN_LEN, matConcrete);
    // Darker slatted concrete overlays in the 4 cow alleys (lz: -22.5 North to +22.5 South)
    const cowLen = 45.0;
    for (const [ax0, ax1] of [
      [-13.3, -8.1],
      [-3.6, -0.55],
      [-0.55, 2.45],
      [7.35, 10.65]
    ]) {
      addBox((ax0 + ax1) * 0.5, 0.055, 0, ax1 - ax0 - 0.08, 0.02, cowLen, matSlats);
    }

    // 2. ROOF PANELS (OUTER DARK GREY + WARM TIMBER UNDERSIDE) + TRANSLUCENT RIDGE SKYLIGHT
    const skyHalf = 1.55;
    const slopeAng = Math.atan(ROOF_SLOPE);
    const overhangEave = 0.75;
    const overhangGable = 0.65;
    const runSide = DAIRY_BARN_HALF_W + overhangEave - skyHalf;
    const slantSide = runSide / Math.cos(slopeAng);
    const roofCx = (skyHalf + DAIRY_BARN_HALF_W + overhangEave) * 0.5;
    const roofCy = roofH(roofCx) + 0.08;

    for (const side of [-1, 1]) {
      // Timber underside + dark outer roof skin
      addBox(side * roofCx, roofCy, 0, slantSide, 0.14, DAIRY_BARN_LEN + overhangGable * 2, matTimberDark, 0, 0, -side * slopeAng);
      addBox(side * roofCx, roofCy + 0.1, 0, slantSide, 0.06, DAIRY_BARN_LEN + overhangGable * 2, matRoofOuter, 0, 0, -side * slopeAng, true);
      // Translucent ridge skylight strip
      const skySlant = (skyHalf + 0.14) / Math.cos(slopeAng);
      const sx = side * (skyHalf * 0.5);
      addBox(sx, roofH(sx) + 0.22, 0, skySlant, 0.05, DAIRY_BARN_LEN - 0.5, this.skylightMat, 0, 0, -side * slopeAng);
    }

    // SW Milk-room wing roof extension (+Z south side: lz from +29.7 to +35.87)
    const runSw = DAIRY_BARN_HALF_W + overhangEave - (DAIRY_BARN_HALF_W - SW_WING_W);
    const slantSw = runSw / Math.cos(slopeAng);
    const swCx = (-(DAIRY_BARN_HALF_W + overhangEave) + -(DAIRY_BARN_HALF_W - SW_WING_W)) * 0.5;
    const swCz = DAIRY_BARN_LEN * 0.5 + SW_WING_EXT * 0.5;
    addBox(swCx, roofH(swCx) + 0.12, swCz, slantSw, 0.18, SW_WING_EXT + 0.8, matRoofOuter, 0, 0, slopeAng, true);

    // 3. INSTANCED STRUCTURAL STEEL COLUMNS & TIMBER PORTAL TRUSSES (12 bays × 4.95 m)
    const numBays = 12;
    const bayLen = DAIRY_BARN_LEN / numBays;
    const colXs = [-13.4, -3.55, 4.9, 13.4];
    const colGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 8);
    const colInst = new THREE.InstancedMesh(colGeo, matSteelDark, (numBays + 1) * colXs.length);
    const rafterGeo = new THREE.BoxGeometry(1, 0.34, 0.18);
    const rafterInst = new THREE.InstancedMesh(rafterGeo, matTimberDark, (numBays + 1) * 5);
    const dummy = new THREE.Object3D();
    let ci = 0;
    let ri = 0;
    const rafterLen = (DAIRY_BARN_HALF_W + 0.4) / Math.cos(slopeAng);

    for (let bi = 0; bi <= numBays; bi++) {
      const lz = -DAIRY_BARN_LEN * 0.5 + bi * bayLen;
      for (const lx of colXs) {
        const h = roofH(lx) - 0.22;
        dummy.position.set(lx, h * 0.5, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        colInst.setMatrixAt(ci++, dummy.matrix);
      }
      // Left & right pitched rafters
      for (const side of [-1, 1]) {
        const rx = side * (DAIRY_BARN_HALF_W + 0.4) * 0.5;
        dummy.position.set(rx, roofH(rx) - 0.22, lz);
        dummy.rotation.set(0, 0, -side * slopeAng);
        dummy.scale.set(rafterLen, 1, 1);
        dummy.updateMatrix();
        rafterInst.setMatrixAt(ri++, dummy.matrix);
      }
      // Horizontal tie beams (ridge collar + west/east spans)
      for (const [tx, ty, tw] of [
        [0, 8.65, 4.1],
        [-8.5, 5.45, 9.7],
        [9.1, 5.45, 8.4]
      ]) {
        dummy.position.set(tx, ty, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(tw, 0.65, 0.8);
        dummy.updateMatrix();
        rafterInst.setMatrixAt(ri++, dummy.matrix);
      }
    }
    colInst.instanceMatrix.needsUpdate = true;
    rafterInst.instanceMatrix.needsUpdate = true;
    this.root.add(colInst, rafterInst);

    // 4. SIDE KNEE WALLS + TRANSLUCENT BLUE SIDE CURTAINS
    const kneeH = 1.55;
    const curtH = EAVE_H - kneeH - 0.15;
    // East wall full length
    addBox(DAIRY_BARN_HALF_W, kneeH * 0.5, 0, 0.24, kneeH, DAIRY_BARN_LEN, matConcreteWall);
    addBox(DAIRY_BARN_HALF_W, kneeH + curtH * 0.5, 0, 0.06, curtH, DAIRY_BARN_LEN, this.curtainMat);
    addCollider(DAIRY_BARN_HALF_W, EAVE_H * 0.5, 0, 0.45, EAVE_H, DAIRY_BARN_LEN);

    // West wall north of SW milk-room block (lz: -29.7 to +22.2)
    const westLen = DAIRY_BARN_LEN - 7.5;
    const westCz = -DAIRY_BARN_LEN * 0.5 + westLen * 0.5;
    addBox(-DAIRY_BARN_HALF_W, kneeH * 0.5, westCz, 0.24, kneeH, westLen, matConcreteWall);
    addBox(-DAIRY_BARN_HALF_W, kneeH + curtH * 0.5, westCz, 0.06, curtH, westLen, this.curtainMat);
    addCollider(-DAIRY_BARN_HALF_W, EAVE_H * 0.5, westCz, 0.45, EAVE_H, westLen);

    // 5. SOUTH & NORTH TIMBER GABLE WALLS — BOTH WITH WIDE-OPEN 4.4 m × 4.4 m DRIVE-THROUGH DOORS!
    const doorW = 4.4;
    const doorH = 4.45;
    const doorX0 = FEED_ALLEY_CX - doorW * 0.5; // -8.05
    const doorX1 = FEED_ALLEY_CX + doorW * 0.5; // -3.65

    const buildGableWall = (lz: number, xMin: number, xMax: number): void => {
      const segs = 18;
      const dx = (xMax - xMin) / segs;
      for (let i = 0; i < segs; i++) {
        const smx = xMin + (i + 0.5) * dx;
        const topH = roofH(smx);
        if (smx > doorX0 && smx < doorX1) {
          const lh = topH - doorH;
          if (lh > 0.1) addBox(smx, doorH + lh * 0.5, lz, dx + 0.04, lh, 0.24, matTimberGable);
        } else {
          addBox(smx, topH * 0.5, lz, dx + 0.04, topH, 0.24, matTimberGable, 0, 0, 0, true);
        }
      }
      // Rolled-up silver roller door housing above open doorway
      addBox(FEED_ALLEY_CX, doorH + 0.26, lz, doorW + 0.4, 0.52, 0.48, matRoller);
      // Colliders to left and right of the open doorway (leaving the 4.4 m doorway 100% unobstructed!)
      if (doorX0 - xMin > 0.4) {
        const lw = doorX0 - xMin;
        addCollider(xMin + lw * 0.5, 2.5, lz, lw, 5.0, 0.45);
      }
      if (xMax - doorX1 > 0.4) {
        const rw = xMax - doorX1;
        addCollider(doorX1 + rw * 0.5, 2.5, lz, rw, 5.0, 0.45);
      }
    };

    // South gable (+29.7, full width above SW wing so zero sky notch!) & North gable (-29.7, full width)
    buildGableWall(DAIRY_BARN_LEN * 0.5, -DAIRY_BARN_HALF_W, DAIRY_BARN_HALF_W);
    buildGableWall(-DAIRY_BARN_LEN * 0.5, -DAIRY_BARN_HALF_W, DAIRY_BARN_HALF_W);

    // 6. SW WING: WHITE PLASTERED MILK ROOM / OFFICE BLOCK + CALF HUTCHES OUTSIDE
    const wingX0 = -DAIRY_BARN_HALF_W;
    const wingX1 = -DAIRY_BARN_HALF_W + SW_WING_W; // -7.09 m (leaves clear passage into feed alley at -8.05? Wait: push wing east edge to -8.10 inside so door is wide open!)
    const wingCx = (wingX0 + -8.1) * 0.5;
    const wingInW = 8.1 - 0.0; // -13.55 to -8.10 = 5.45 m inside
    const wingW = Math.min(SW_WING_W, DAIRY_BARN_HALF_W - 8.1); // 5.45 m (keeps full 4.4 m South door unobstructed!)
    const wingZ0 = DAIRY_BARN_LEN * 0.5 - 7.5; // +22.2 inside
    const wingZ1 = DAIRY_BARN_LEN * 0.5 + SW_WING_EXT; // +35.87 outside
    const wingLen = wingZ1 - wingZ0;
    const wingCz = (wingZ0 + wingZ1) * 0.5;
    const blockH = 3.55;

    addBox(wingX0 + wingW * 0.5, blockH * 0.5, wingCz, wingW, blockH, wingLen, matPlaster, 0, 0, 0, true);
    addCollider(wingX0 + wingW * 0.5, blockH * 0.5, wingCz, wingW, blockH, wingLen);
    // Warm milk-room windows on East exterior face of SW wing
    for (const wz of [31.6, 34.1]) {
      addBox(wingX0 + wingW + 0.03, 2.25, wz, 0.08, 1.05, 1.35, this.windowMat);
    }
    // Yellow painted milk-room wall facing north into the barn
    addBox(wingX0 + wingW * 0.5, 2.2, wingZ0 - 0.04, wingW - 0.2, 2.2, 0.08, matYellow);
    // Upper timber gable above white plaster SW wing
    addBox(wingX0 + wingW * 0.5, blockH + 1.3, wingZ1, wingW, 2.6, 0.22, matTimberGable);
    addBox(wingX0 + wingW, blockH + 1.4, DAIRY_BARN_LEN * 0.5 + SW_WING_EXT * 0.5, 0.22, 2.8, SW_WING_EXT, matTimberGable);
    addBox(wingX0, blockH + 0.75, wingCz, 0.22, 1.5, wingLen, matTimberGable);
    void wingX1;
    void wingCx;
    void wingInW;

    // 4 White Arched Calf Hutches + Metal Pens + Green/Yellow Buckets neatly lined along South gable East of open doorway
    // (leaves the entire South feed-alley entrance completely clear for driving the Scorpion straight inside!)
    for (let i = 0; i < 4; i++) {
      const hx = -1.8 + i * 1.55;
      const hz = DAIRY_BARN_LEN * 0.5 + 1.2;
      addBox(hx, 0.52, hz, 1.22, 1.04, 1.9, matHutch, 0, 0, 0, true);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.61, 0.61, 1.9, 10), matHutch);
      arch.rotation.x = Math.PI / 2;
      arch.position.set(hx, 0.9, hz);
      this.root.add(arch);
      // Metal pen extending South (+Z) into yard
      addBox(hx - 0.58, 0.52, hz + 1.65, 0.04, 0.06, 1.4, matGalv);
      addBox(hx + 0.58, 0.52, hz + 1.65, 0.04, 0.06, 1.4, matGalv);
      addBox(hx, 0.52, hz + 2.35, 1.18, 1.0, 0.04, matGalv);
      // Colorful hanging calf bucket
      const bkt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.28, 10), i % 2 === 0 ? matBucketG : matBucketY);
      bkt.position.set(hx, 0.72, hz + 2.48);
      this.root.add(bkt);
    }

    // 7. FEED CURBS, TMR SILAGE WINDROWS & INSTANCED HEADLOCK FENCES (DRIVE-THROUGH GUARDRAILS!)
    for (const [fx, sign] of [
      [FEED_ALLEY_X0, 1],
      [FEED_ALLEY_X1, -1]
    ]) {
      addBox(fx, 0.24, 0, 0.24, 0.48, cowLen, matConcreteWall);
      // Clean smooth drive-through physics curbs along the feed alley (camBlock=false so camera never snags!)
      addCollider(fx, 0.6, 0, 0.32, 1.2, cowLen, false);
      // TMR silage piles along both sides of feed alley
      addBox(fx + sign * 0.42, 0.14, 0, 0.72, 0.26, cowLen - 1.2, matTmr);
      // Top & bottom headlock rails
      addBox(fx, 0.58, 0, 0.05, 0.05, cowLen, matGalv);
      addBox(fx, 1.5, 0, 0.06, 0.06, cowLen, matGalv);
    }
    // Instanced vertical headlock stanchions along both feed rails
    const stanchionCount = 110;
    const stGeo = new THREE.BoxGeometry(0.035, 0.96, 0.035);
    const stInst = new THREE.InstancedMesh(stGeo, matGalv, stanchionCount * 2);
    let si = 0;
    for (const fx of [FEED_ALLEY_X0, FEED_ALLEY_X1]) {
      for (let i = 0; i < stanchionCount; i++) {
        const lz = -cowLen * 0.5 + 0.35 + (i / stanchionCount) * (cowLen - 0.7);
        dummy.position.set(fx, 1.04, lz);
        dummy.rotation.set(i % 2 === 0 ? 0.16 : -0.05, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stInst.setMatrixAt(si++, dummy.matrix);
      }
    }
    stInst.instanceMatrix.needsUpdate = true;
    this.root.add(stInst);

    // 8. SIGNATURE GREEN CUBICLE ROWS (DOUBLE HEAD-TO-HEAD + EAST WALL ROW) + STRAW BEDS
    const cubLen = 41.0;
    const cubCz = 1.5;
    addBox(4.9, 0.12, cubCz, 4.9, 0.24, cubLen, matConcreteWall);
    addBox(4.9, 0.25, cubCz, 4.65, 0.06, cubLen - 0.4, matStraw);
    addBox(12.0, 0.12, cubCz, 2.7, 0.24, cubLen, matConcreteWall);
    addBox(12.0, 0.25, cubCz, 2.5, 0.06, cubLen - 0.4, matStraw);

    // Concrete pen end-walls near South loft
    addBox(4.9, 0.75, 22.0, 4.9, 1.5, 0.22, matConcreteWall);
    addBox(4.9, 0.75, 18.0, 4.9, 1.5, 0.22, matConcreteWall);
    // Low galvanized divider rail between feeding alley & central slatted walkway
    addBox(-0.55, 0.95, cubCz, 0.05, 0.06, cubLen, matGalv);
    addBox(-0.55, 0.55, cubCz, 0.05, 0.05, cubLen, matGalv);

    // Instanced teal-green cubicle divider loops (30 stalls × 3 rows = 90 loops in 1 draw call!)
    const stallsPerRow = 30;
    const loopGeo = new THREE.BoxGeometry(2.05, 0.06, 0.06);
    const loopInst = new THREE.InstancedMesh(loopGeo, matCubicleGreen, stallsPerRow * 6);
    let li = 0;
    for (let i = 0; i < stallsPerRow; i++) {
      const lz = cubCz - cubLen * 0.5 + 0.7 + i * (cubLen / stallsPerRow);
      for (const [rx, rw] of [
        [3.85, 1.0],
        [5.95, 1.0],
        [12.0, 1.08]
      ]) {
        for (const ry of [0.62, 1.12]) {
          dummy.position.set(rx, ry, lz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(rw, 1, 1);
          dummy.updateMatrix();
          loopInst.setMatrixAt(li++, dummy.matrix);
        }
      }
    }
    loopInst.instanceMatrix.needsUpdate = true;
    this.root.add(loopInst);
    // Longitudinal green neck rails
    addBox(4.9, 0.98, cubCz, 0.07, 0.07, cubLen, matCubicleGreen);
    addBox(12.4, 1.15, cubCz, 0.06, 0.06, cubLen, matCubicleGreen);

    // 9. SOUTH LOFT DECK, NORTH SAWDUST BAY, 2 INDOOR FEED HOPPERS & SCRAPER ROBOT
    addBox(5.8, 3.45, 26.2, 14.6, 0.22, 6.8, matConcreteWall);
    addBox(5.8, 4.5, 22.85, 14.6, 0.06, 0.06, matGalv);
    // North concrete sawdust/bedding bunker + pile
    addBox(2.0, 1.4, -26.8, 0.24, 2.8, 5.2, matConcreteWall);
    addBox(6.5, 1.4, -26.8, 0.24, 2.8, 5.2, matConcreteWall);
    const sawPile = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.7, 12), matStraw);
    sawPile.position.set(4.25, 0.85, -27.2);
    this.root.add(sawPile);
    // Two white conical indoor feed hoppers at North end
    for (const hx of [0.8, 3.4]) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.8, 12), matHopper);
      cyl.position.set(hx, 4.4, -23.1);
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.22, 1.4, 12), matHopper);
      cone.position.set(hx, 2.8, -23.1);
      this.root.add(cyl, cone);
    }
    // Red slat scraper robot in central slatted alley
    addBox(1.0, 0.34, 4.0, 0.85, 0.56, 1.15, matRed);

    // 10. FOUR ANIMATED HANGING SQUARE BARN FANS + OVERHEAD LED HIGH-BAY FIXTURES
    const fanX = FEED_ALLEY_X1 + 0.18;
    const fanY = 4.15;
    for (const fz of [14.5, 3.5, -7.5, -18.5]) {
      const fg = new THREE.Group();
      fg.position.set(fanX, fanY, fz);
      fg.rotation.x = 0.2;
      // Square outer frame
      const barH = new THREE.BoxGeometry(1.36, 0.07, 0.42);
      const barV = new THREE.BoxGeometry(0.07, 1.36, 0.42);
      const top = new THREE.Mesh(barH, matGalv);
      top.position.y = 0.65;
      const bot = new THREE.Mesh(barH, matGalv);
      bot.position.y = -0.65;
      const lft = new THREE.Mesh(barV, matGalv);
      lft.position.x = -0.65;
      const rgt = new THREE.Mesh(barV, matGalv);
      rgt.position.x = 0.65;
      fg.add(top, bot, lft, rgt);
      // Spinning 3-blade rotor
      const rotor = new THREE.Group();
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 10), matSteelDark);
      hub.rotation.x = Math.PI / 2;
      rotor.add(hub);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.04), matSteelDark);
        const a = (b * Math.PI * 2) / 3;
        blade.position.set(Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0);
        blade.rotation.z = a;
        rotor.add(blade);
      }
      fg.add(rotor);
      this.fanBlades.push(rotor);
      // Hanging chains up to roof
      const chainH = roofH(fanX) - fanY - 0.85;
      for (const sx of [-0.6, 0.6]) {
        const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, chainH, 5), matGalv);
        ch.position.set(sx, 0.68 + chainH * 0.5, 0);
        fg.add(ch);
      }
      this.root.add(fg);
    }

    // Overhead LED fixtures (12 emitters + 4 efficient pooled PointLights for dusk/night)
    const ledGeo = new THREE.BoxGeometry(0.48, 0.08, 0.48);
    const ledInst = new THREE.InstancedMesh(ledGeo, this.ledMat, 14);
    let ledI = 0;
    for (const lx of [FEED_ALLEY_CX, 2.4]) {
      const ly = roofH(lx) - 0.5;
      for (let j = 0; j < 7; j++) {
        const lz = -24 + j * 8;
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ledInst.setMatrixAt(ledI++, dummy.matrix);
      }
    }
    ledInst.instanceMatrix.needsUpdate = true;
    this.root.add(ledInst);

    for (const lz of [18, 4, -10, -22]) {
      const pl = new THREE.PointLight(0xf6f8ff, 0, 26, 1.5);
      pl.position.set(FEED_ALLEY_CX + 1.2, 6.2, lz);
      this.root.add(pl);
      this.interiorLights.push(pl);
    }

    // 11. INSTANCED HOLSTEIN DAIRY COWS (EATING AT BOTH HEADLOCKS + RESTING IN CUBICLES)
    const cowWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.88 });
    const cowBlackMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.88 });
    const cowPositions: [number, number, number, boolean][] = [];
    for (let i = 0; i < 14; i++) {
      cowPositions.push([FEED_ALLEY_X1 + 1.15, -19.5 + i * 3.0, Math.PI / 2, false]);
    }
    for (let i = 0; i < 10; i++) {
      cowPositions.push([FEED_ALLEY_X0 - 1.15, -18.0 + i * 4.0, -Math.PI / 2, false]);
    }
    for (let i = 0; i < 12; i++) {
      cowPositions.push([3.85, -17.0 + i * 3.2, -Math.PI / 2, true]);
      cowPositions.push([5.95, -15.5 + i * 3.2, Math.PI / 2, true]);
    }
    const nCows = cowPositions.length;
    const bodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.68, 0.66, 1.62), cowWhiteMat, nCows);
    const patchInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.71, 0.52, 0.7), cowBlackMat, nCows);
    const headInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.36, 0.48), cowBlackMat, nCows);
    const legInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.82, 0.13), cowBlackMat, nCows * 4);
    let legIdx = 0;
    cowPositions.forEach(([x, z, yaw, lying], idx) => {
      const yBody = lying ? 0.56 : 1.12;
      dummy.position.set(x, yBody, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(x, yBody + 0.04, z);
      dummy.updateMatrix();
      patchInst.setMatrixAt(idx, dummy.matrix);

      const hx = x - Math.sin(yaw) * 0.96;
      const hz = z - Math.cos(yaw) * 0.96;
      dummy.position.set(hx, lying ? 0.72 : 1.05, hz);
      dummy.updateMatrix();
      headInst.setMatrixAt(idx, dummy.matrix);

      for (const lx of [-0.22, 0.22]) {
        for (const lz of [-0.55, 0.55]) {
          if (lying) {
            dummy.scale.set(0, 0, 0);
          } else {
            const wx = x + lx * Math.cos(yaw) + lz * Math.sin(yaw);
            const wz = z - lx * Math.sin(yaw) + lz * Math.cos(yaw);
            dummy.position.set(wx, 0.42, wz);
            dummy.scale.set(1, 1, 1);
          }
          dummy.updateMatrix();
          legInst.setMatrixAt(legIdx++, dummy.matrix);
        }
      }
    });
    bodyInst.instanceMatrix.needsUpdate = true;
    patchInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    legInst.instanceMatrix.needsUpdate = true;
    this.root.add(bodyInst, patchInst, headInst, legInst);

    // 12. EXTERIOR FARMYARD DETAILS (2 NE GRAIN SILOS, 2 NW SLURRY TANKS, SILAGE CLAMP, WORKSHOP DOORS)
    // Two tall corrugated galvanized exterior grain silos right outside the NE corner
    for (const sz of [-23.4, -27.6]) {
      const sx = DAIRY_BARN_HALF_W + 2.35;
      const sBody = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.65, 7.2, 16), matGalv);
      sBody.position.set(sx, 3.6, sz);
      sBody.castShadow = true;
      const sCap = new THREE.Mesh(new THREE.ConeGeometry(1.74, 1.35, 16), matGalv);
      sCap.position.set(sx, 7.85, sz);
      this.root.add(sBody, sCap);
      addCollider(sx, 3.6, sz, 3.3, 7.2, 3.3);
    }

    // Two large circular slurry tanks (Güllegruben) NW of the barn (real satellite positions!)
    for (const [tx, tz] of [
      [-31.0, -26.0],
      [-45.0, -26.5]
    ]) {
      const [wx, , wz] = localToWorld(tx, 0, tz);
      const gy = getTerrainHeight(wx, wz);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 3.2, 24), matSlurry);
      tank.position.set(wx, gy + 1.5, wz);
      tank.castShadow = true;
      tank.receiveShadow = true;
      scene.add(tank);
      const body = new CANNON.Body({ mass: 0, material: groundMat });
      body.addShape(new CANNON.Cylinder(6.2, 6.2, 3.2, 12));
      body.position.set(wx, gy + 1.5, wz);
      world.addBody(body);
    }

    // 3 White Sectional Garage Doors mounted cleanly onto the West face of the LoD2 East Workshop Hall!
    // East Workshop Hall sits around x=624.6, z=-734.9 (west wall at x ≈ 618.0)
    const wsWestX = 617.95;
    for (let i = 0; i < 3; i++) {
      const dz = -714.0 - i * 4.4;
      const gy = getTerrainHeight(wsWestX, dz);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.0, 4.0), matWhiteDoor);
      door.position.set(wsWestX, gy + 2.0, dz);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.72, 3.5), matGlassDark);
      win.position.set(wsWestX - 0.02, gy + 2.55, dz);
      scene.add(door, win);
    }
  }

  public update(dt: number, nightFactor: number): void {
    // Gently spin the 4 hanging barn ventilation fans!
    const spin = dt * 5.2;
    for (const blade of this.fanBlades) {
      blade.rotation.z += spin;
    }
    // Automatically switch on overhead barn LED high-bays & warm milk-room windows at dusk/night!
    const lightPower = THREE.MathUtils.clamp(nightFactor * 1.4, 0.08, 1.0);
    this.ledMat.emissiveIntensity = 0.25 + lightPower * 2.2;
    this.windowMat.emissiveIntensity = 0.15 + lightPower * 1.8;
    this.curtainMat.emissiveIntensity = 0.1 + (1 - nightFactor * 0.4) * 0.25;
    this.skylightMat.emissiveIntensity = 0.2 + (1 - nightFactor * 0.4) * 0.35;
    const ptIntensity = lightPower > 0.25 ? lightPower * 52 : 0;
    for (const pl of this.interiorLights) {
      pl.intensity = ptIntensity;
    }
  }
}
