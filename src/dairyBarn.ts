import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { DAIRY_BARN_CENTER, DAIRY_BARN_Y, getTerrainHeight } from './terrain';
import { mergeStaticMeshes } from './meshMerge';

/**
 * 1:1 Survey-Accurate, Drive-Through Weipertshausen Freestall Dairy Barn
 * Built on official Bavarian LoD2 dimensions (27.10 m × 59.40 m + SW timber hay wing, SE milk-room block,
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
  private cowBrushes: THREE.Object3D[] = [];
  private interiorLights: THREE.PointLight[] = [];
  private entranceLights: THREE.PointLight[] = [];
  private ledMat!: THREE.MeshStandardMaterial;
  private sconceBulbMat!: THREE.MeshStandardMaterial;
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
    const matBucketPink = new THREE.MeshStandardMaterial({ color: 0xd8418c, roughness: 0.4 });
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
    this.sconceBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe8b8,
      emissive: 0xffc66e,
      emissiveIntensity: 0.45,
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

    // West wall full length (the old interior milk-room block in the SW corner is gone; calf pens sit there)
    const westLen = DAIRY_BARN_LEN;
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

    // 6. LAYOUT FROM THE 29 NOV 2026 WALKTHROUGH (matches the Blender walkthrough model):
    //    SW wing = dark-timber hay & straw bay with a half-open sliding door on its east face;
    //    SE corner = white-plastered milk room / workshop / office block with its real doors and windows;
    //    8 calf hutches along the south yard.
    const southZ = DAIRY_BARN_LEN * 0.5; // +29.7 (south gable)
    const wingX0 = -DAIRY_BARN_HALF_W;
    const wingW = Math.min(SW_WING_W, DAIRY_BARN_HALF_W - 8.1); // 5.45 m keeps the 4.4 m south door clear
    const wingX1 = wingX0 + wingW;
    const wingZ0 = southZ;
    const wingZ1 = southZ + SW_WING_EXT; // +35.87
    const wingCz = (wingZ0 + wingZ1) * 0.5;
    const wallH = 4.2;
    // west & south timber walls (solid), east face: lintel + jamb + half-open sliding door
    addBox(wingX0 + 0.11, wallH * 0.5, wingCz, 0.22, wallH, SW_WING_EXT, matTimberGable, 0, 0, 0, true);
    addBox(wingX0 + wingW * 0.5, wallH * 0.5, wingZ1 - 0.11, wingW, wallH, 0.22, matTimberGable, 0, 0, 0, true);
    addBox(wingX1 - 0.11, 3.95, wingCz, 0.22, 0.5, SW_WING_EXT, matTimberGable, 0, 0, 0, true);
    addBox(wingX1 - 0.11, 1.85, wingZ0 + 0.6, 0.22, 3.7, 1.2, matTimberGable, 0, 0, 0, true);
    addBox(wingX1 + 0.03, 2.4, wingZ0 + 0.6, 0.06, 0.55, 0.55, matGlassDark);
    // sliding door panel, slid halfway north so the bales show through the opening
    addBox(wingX1 + 0.16, 1.8, wingZ0 + 2.2, 0.1, 3.6, 2.9, matTimberDark, 0, 0, 0, true);
    addBox(wingX1 + 0.2, 3.82, wingCz, 0.14, 0.18, SW_WING_EXT + 0.2, matGalv);
    addCollider(wingX0 + 0.11, wallH * 0.5, wingCz, 0.22, wallH, SW_WING_EXT);
    addCollider(wingX0 + wingW * 0.5, wallH * 0.5, wingZ1 - 0.11, wingW, wallH, 0.22);
    addCollider(wingX1 - 0.11, 1.85, wingZ0 + 0.6, 0.22, 3.7, 1.2);
    // stacked round hay & straw bales inside, plus a loose hay mound and a fluorescent tube
    for (let tier = 0; tier < 2; tier++) {
      for (let k = 0; k < 3; k++) {
        const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 1.2, 16), matStraw);
        bale.rotation.z = Math.PI / 2;
        bale.position.set(wingX0 + 1.0 + tier * 0.1, 0.72 + tier * 1.4, wingZ0 + 1.3 + k * 1.55);
        bale.castShadow = true;
        this.root.add(bale);
      }
    }
    const mound = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.2, 12), matStraw);
    mound.position.set(wingX1 - 1.6, 0.6, wingZ1 - 1.6);
    this.root.add(mound);
    addBox(wingX0 + wingW * 0.5, 3.55, wingZ1 - 1.4, 0.12, 0.07, 1.35, this.windowMat);

    // SE white-plastered block (x 6.30..13.55, from the south gable 14.5 m north)
    const seX0 = 6.3;
    const seX1 = DAIRY_BARN_HALF_W;
    const seZ0 = southZ - 14.5; // +15.2
    const seW = seX1 - seX0;
    const seCx = (seX0 + seX1) * 0.5;
    const seCz = (seZ0 + southZ) * 0.5;
    const coreH = 3.6;
    // south & east outer plaster walls, interior partition walls and a flat top so nothing shows inside
    addBox(seCx, coreH * 0.5, southZ + 0.14, seW, coreH, 0.26, matPlaster, 0, 0, 0, true);
    addBox(seX1 + 0.14, coreH * 0.5, seCz, 0.26, coreH, 14.5, matPlaster, 0, 0, 0, true);
    addBox(seCx, coreH * 0.5, seZ0, seW, coreH, 0.22, matPlaster);
    addBox(seX0, 0.85, seCz, 0.22, 1.7, 14.5, matConcreteWall);
    addBox(seX0, 2.65, seCz, 0.22, 1.9, 14.5, matYellow);
    addBox(seCx, coreH + 0.05, seCz, seW, 0.12, 14.5, matConcreteWall);
    addCollider(seCx, coreH * 0.5, seCz, seW, coreH, 14.5);
    // south windows behind the hutches
    for (const wx of [8.6, 11.4]) addBox(wx, 2.05, southZ + 0.29, 1.15, 1.2, 0.06, this.windowMat);
    // east face (from south to north): brown double milk-tanker doors, half-glazed workshop door,
    // tall double doors with upper glazing, small office window, white plastic barrel
    const eastX = seX1 + 0.29;
    const zFromSouth = (d: number): number => southZ - d;
    addBox(eastX, 1.15, zFromSouth(2.6), 0.06, 2.25, 2.15, matTimberDark);
    addBox(eastX + 0.01, 1.15, zFromSouth(2.6), 0.03, 2.25, 0.06, matGalv);
    addBox(eastX, 0.65, zFromSouth(5.15), 0.06, 1.25, 1.0, matTimberDark);
    addBox(eastX, 1.72, zFromSouth(5.15), 0.06, 0.8, 0.96, matGlassDark);
    addBox(eastX, 0.85, zFromSouth(8.8), 0.06, 1.65, 2.58, matTimberDark);
    for (const d of [8.15, 9.45]) addBox(eastX, 2.28, zFromSouth(d), 0.06, 1.05, 1.16, this.windowMat);
    addBox(eastX, 1.85, zFromSouth(12.1), 0.06, 1.05, 1.25, this.windowMat);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.04, 14), matHopper);
    barrel.position.set(eastX + 0.5, 0.52, zFromSouth(3.85));
    barrel.castShadow = true;
    this.root.add(barrel);

    // 8 white arched calf hutches with pens & buckets: four in front of the timber gable, four in front of the SE block
    const hutchXs = [-1.8, -0.25, 1.3, 2.85, 7.3, 8.85, 10.4, 11.95];
    hutchXs.forEach((hx, i) => {
      const hz = southZ + 1.2;
      addBox(hx, 0.52, hz, 1.22, 1.04, 1.9, matHutch, 0, 0, 0, true);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.61, 0.61, 1.9, 10), matHutch);
      arch.rotation.x = Math.PI / 2;
      arch.position.set(hx, 0.9, hz);
      this.root.add(arch);
      addBox(hx - 0.58, 0.52, hz + 1.65, 0.04, 0.06, 1.4, matGalv);
      addBox(hx + 0.58, 0.52, hz + 1.65, 0.04, 0.06, 1.4, matGalv);
      addBox(hx, 0.52, hz + 2.35, 1.18, 1.0, 0.04, matGalv);
      const bucketMat = i >= 6 ? matBucketPink : i % 2 === 0 ? matBucketG : matBucketY;
      const bkt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.28, 10), bucketMat);
      bkt.position.set(hx, 0.72, hz + 2.48);
      this.root.add(bkt);
    });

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

    const localGroundY = (lx: number, lz: number): number => {
      const [wx, , wz] = localToWorld(lx, 0, lz);
      return getTerrainHeight(wx, wz) - baseY;
    };

    // 13. PARKED STYLIZED GREEN BAVARIAN TRACTOR + COUPLED RED VERTICAL-AUGER TMR FEED MIXER WAGON
    // Placed cleanly on the East-Southeast apron (lx = +17.5, lz = +12.5), well clear of feed alley & workshop doors.
    const matTractorGreen = new THREE.MeshStandardMaterial({ color: 0x3b8c26, roughness: 0.42, metalness: 0.16 });
    const matTire = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.9 });
    const matBeaconAmber = new THREE.MeshStandardMaterial({
      color: 0xff9a1a,
      emissive: 0xff8400,
      emissiveIntensity: 0.45,
      roughness: 0.25
    });

    const rigBaseY = localGroundY(17.5, 12.5);
    const rigGroup = new THREE.Group();
    rigGroup.position.set(17.5, rigBaseY, 12.5);
    this.root.add(rigGroup);

    const addRigPart = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
      castShadow = false
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      rigGroup.add(m);
      return m;
    };

    const makeWheelGeos = (r: number, w: number) => ({
      tire: new THREE.CylinderGeometry(r, r, w, 16),
      rim: new THREE.CylinderGeometry(r * 0.56, r * 0.56, w + 0.03, 12),
      hub: new THREE.CylinderGeometry(r * 0.22, r * 0.22, w + 0.07, 10)
    });
    const addWheel = (
      x: number,
      y: number,
      z: number,
      geos: ReturnType<typeof makeWheelGeos>,
      rimMat: THREE.Material
    ): void => {
      addRigPart(geos.tire, matTire, x, y, z, 0, 0, Math.PI / 2, true);
      addRigPart(geos.rim, rimMat, x, y, z, 0, 0, Math.PI / 2);
      addRigPart(geos.hub, matGalv, x, y, z, 0, 0, Math.PI / 2);
    };

    // Tractor chassis, axles & green hood (facing North / -Z)
    addRigPart(new THREE.BoxGeometry(0.84, 0.28, 3.3), matSteelDark, 0, 0.72, -0.15, 0, 0, 0, true);
    addRigPart(new THREE.BoxGeometry(1.74, 0.16, 0.22), matSteelDark, 0, 0.58, -1.35);
    addRigPart(new THREE.CylinderGeometry(0.18, 0.18, 1.95, 10), matSteelDark, 0, 0.86, 0.85, 0, 0, Math.PI / 2);
    addRigPart(new THREE.BoxGeometry(1.12, 0.84, 1.85), matTractorGreen, 0, 1.32, -1.12, 0, 0, 0, true);
    addRigPart(new THREE.BoxGeometry(1.04, 0.74, 0.24), matTractorGreen, 0, 1.28, -2.06);
    addRigPart(new THREE.BoxGeometry(0.84, 0.54, 0.06), matSteelDark, 0, 1.26, -2.17);
    const headlightGeo = new THREE.BoxGeometry(0.2, 0.14, 0.06);
    for (const sx of [-0.36, 0.36]) {
      addRigPart(headlightGeo, this.windowMat, sx, 1.2, -2.18);
    }
    // Exhaust stack
    addRigPart(new THREE.CylinderGeometry(0.055, 0.065, 1.25, 8), matSteelDark, 0.58, 2.02, -0.52);
    addRigPart(new THREE.CylinderGeometry(0.048, 0.055, 0.22, 8), matSteelDark, 0.62, 2.66, -0.48, 0.25, 0, -0.2);

    // Glazed cab, rear fenders, steps & amber roof beacon
    addRigPart(new THREE.BoxGeometry(1.42, 1.34, 1.4), matGlassDark, 0, 2.02, 0.42);
    const pillarGeo = new THREE.BoxGeometry(0.09, 1.4, 0.09);
    const fenderTopGeo = new THREE.BoxGeometry(0.58, 0.12, 1.42);
    const fenderDropGeo = new THREE.BoxGeometry(0.58, 0.12, 0.78);
    const stepGeo = new THREE.BoxGeometry(0.28, 0.07, 0.44);
    for (const px of [-0.71, 0.71]) {
      for (const pz of [-0.27, 1.11]) {
        addRigPart(pillarGeo, matSteelDark, px, 2.02, pz);
      }
      addRigPart(fenderTopGeo, matTractorGreen, px > 0 ? 0.96 : -0.96, 1.76, 0.8);
      addRigPart(fenderDropGeo, matTractorGreen, px > 0 ? 0.96 : -0.96, 1.44, 1.48, 0.65, 0, 0);
      addRigPart(stepGeo, matGalv, px > 0 ? 0.72 : -0.72, 0.6, -0.12);
    }
    addRigPart(new THREE.BoxGeometry(1.62, 0.16, 1.64), matTractorGreen, 0, 2.76, 0.42, 0, 0, 0, true);
    addRigPart(new THREE.CylinderGeometry(0.09, 0.1, 0.18, 10), matBeaconAmber, 0, 2.93, -0.15);

    // Big rear ribbed tires & smaller front tires with red rims + silver hubs
    const rearWheelGeos = makeWheelGeos(0.86, 0.54);
    const frontWheelGeos = makeWheelGeos(0.6, 0.4);
    for (const sx of [-1, 1]) {
      addWheel(sx * 0.98, 0.86, 0.85, rearWheelGeos, matRed);
      addWheel(sx * 0.92, 0.6, -1.35, frontWheelGeos, matRed);
    }

    // Steel drawbar, parking jack & yellow PTO shaft coupling tractor to TMR wagon
    addRigPart(new THREE.BoxGeometry(0.24, 0.12, 0.46), matSteelDark, 0, 0.62, 1.62);
    const drawbarArmGeo = new THREE.BoxGeometry(0.1, 0.12, 1.55);
    for (const sx of [-1, 1]) {
      addRigPart(drawbarArmGeo, matSteelDark, sx * 0.32, 0.64, 2.45, 0, sx * -0.2, 0);
    }
    addRigPart(new THREE.BoxGeometry(0.08, 0.64, 0.08), matGalv, 0, 0.32, 2.85);
    addRigPart(new THREE.CylinderGeometry(0.06, 0.06, 1.45, 8), matBucketY, 0, 0.78, 2.45, Math.PI / 2, 0, 0);

    // Coupled Red Vertical-Auger TMR Feed Mixer Wagon (~4.2 m hopper bin)
    addRigPart(new THREE.BoxGeometry(1.45, 0.22, 4.2), matSteelDark, 0, 0.68, 5.25);
    const tandemWheelGeos = makeWheelGeos(0.48, 0.36);
    for (const sx of [-1, 1]) {
      addWheel(sx * 0.98, 0.48, 4.75, tandemWheelGeos, matGalv);
      addWheel(sx * 0.98, 0.48, 5.85, tandemWheelGeos, matGalv);
    }
    addRigPart(new THREE.BoxGeometry(1.78, 0.84, 3.85), matRed, 0, 1.22, 5.25, 0, 0, 0, true);
    addRigPart(new THREE.BoxGeometry(2.14, 0.92, 4.2), matRed, 0, 1.98, 5.25, 0, 0, 0, true);
    addRigPart(new THREE.BoxGeometry(2.24, 0.1, 4.3), matRed, 0, 2.46, 5.25);
    const ribGeo = new THREE.BoxGeometry(2.22, 0.96, 0.09);
    for (const rz of [3.85, 4.8, 5.75, 6.7]) {
      addRigPart(ribGeo, matRed, 0, 1.96, rz);
    }
    // Dark interior mixed-ration silage mound & twin vertical auger spires
    addRigPart(new THREE.BoxGeometry(1.94, 0.24, 3.95), matTmr, 0, 2.38, 5.25);
    const moundGeo = new THREE.ConeGeometry(0.86, 0.52, 12);
    const augerGeo = new THREE.CylinderGeometry(0.1, 0.16, 0.55, 8);
    for (const az of [4.35, 6.15]) {
      addRigPart(moundGeo, matTmr, 0, 2.66, az);
      addRigPart(augerGeo, matSteelDark, 0, 2.68, az);
    }
    // Side discharge chute & front inspection ladder
    addRigPart(new THREE.BoxGeometry(0.14, 0.58, 0.88), matSteelDark, -1.02, 1.15, 4.35);
    addRigPart(new THREE.BoxGeometry(0.64, 0.08, 0.84), matGalv, -1.32, 0.98, 4.35, 0, 0, 0.28);
    addRigPart(new THREE.BoxGeometry(0.06, 0.34, 0.84), matTire, -1.58, 0.84, 4.35);
    const railGeo = new THREE.BoxGeometry(0.05, 1.15, 0.05);
    for (const rx of [0.28, 0.62]) {
      addRigPart(railGeo, matGalv, rx, 1.9, 3.12);
    }
    const rungGeo = new THREE.BoxGeometry(0.36, 0.04, 0.04);
    for (let r = 0; r < 4; r++) {
      addRigPart(rungGeo, matGalv, 0.45, 1.48 + r * 0.28, 3.12);
    }

    // Tight physics colliders around the parked tractor and TMR mixer wagon
    addCollider(17.5, rigBaseY + 1.5, 12.1, 2.5, 3.0, 4.2);
    addCollider(17.5, rigBaseY + 1.4, 17.7, 2.35, 2.8, 4.5);

    // 14. INTERIOR GALVANIZED COW DRINKING TROUGHS (6) + SPINNING YELLOW COW BACK-SCRATCHER BRUSHES (2)
    // Positioned cleanly in the East cubicle walkway (lx = +8.8) and West aisle (lx = -11.4), clear of feed alley.
    const matWater = new THREE.MeshStandardMaterial({
      color: 0x3b9ee8,
      emissive: 0x0b2a45,
      emissiveIntensity: 0.16,
      roughness: 0.08,
      metalness: 0.28
    });
    const troughCoords: [number, number][] = [];
    for (const tx of [-11.4, 8.8]) {
      for (const tz of [-14, 0, 14]) {
        troughCoords.push([tx, tz]);
      }
    }
    const nTroughs = troughCoords.length;
    const trBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 0.34, 2.0), matGalv, nTroughs);
    const trRimInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.06, 2.06), matGalv, nTroughs);
    const trWaterInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.03, 1.88), matWater, nTroughs);
    const trLegInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), matSteelDark, nTroughs * 4);
    let trLegIdx = 0;
    troughCoords.forEach(([tx, tz], idx) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);

      dummy.position.set(tx, 0.56, tz);
      dummy.updateMatrix();
      trBodyInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, 0.74, tz);
      dummy.updateMatrix();
      trRimInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, 0.7, tz);
      dummy.updateMatrix();
      trWaterInst.setMatrixAt(idx, dummy.matrix);

      for (const lxOff of [-0.22, 0.22]) {
        for (const lzOff of [-0.82, 0.82]) {
          dummy.position.set(tx + lxOff, 0.26, tz + lzOff);
          dummy.updateMatrix();
          trLegInst.setMatrixAt(trLegIdx++, dummy.matrix);
        }
      }
    });
    trBodyInst.instanceMatrix.needsUpdate = true;
    trRimInst.instanceMatrix.needsUpdate = true;
    trWaterInst.instanceMatrix.needsUpdate = true;
    trLegInst.instanceMatrix.needsUpdate = true;
    this.root.add(trBodyInst, trRimInst, trWaterInst, trLegInst);

    // 2 Yellow automated spinning cow back-scratcher brushes along East cubicle passage (lx = +7.4, lz = -6, +10)
    const bristleMainGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.62, 14);
    const bristleRibGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.08, 14);
    for (const bz of [-6, 10]) {
      const bg = new THREE.Group();
      bg.position.set(7.4, 0.065, bz);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.08, 0.1), matGalv);
      post.position.set(0, 1.04, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.09, 0.09), matGalv);
      arm.position.set(0.32, 1.98, 0);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.06), matSteelDark);
      brace.position.set(0.22, 1.78, 0);
      brace.rotation.z = 0.72;
      bg.add(post, arm, brace);

      const pivot = new THREE.Group();
      pivot.position.set(0.62, 1.56, 0);
      pivot.rotation.z = 0.24;
      const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.82, 8), matSteelDark);
      pivot.add(spindle);

      const rotor = new THREE.Group();
      rotor.add(new THREE.Mesh(bristleMainGeo, matBucketY));
      for (const ry of [-0.22, 0, 0.22]) {
        const rib = new THREE.Mesh(bristleRibGeo, matYellow);
        rib.position.y = ry;
        rotor.add(rib);
      }
      pivot.add(rotor);
      bg.add(pivot);
      this.cowBrushes.push(rotor);
      this.root.add(bg);
    }

    // 15. STACKED WRAPPED WHITE & MINT-GREEN SILAGE BALES (NW) + HAY SHELTER RACK (EAST) + MINERAL LICK TUBS
    const matBaleWhite = new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.44 });
    const matBaleMint = new THREE.MeshStandardMaterial({ color: 0xbfe0cb, roughness: 0.46 });
    const baleGeo = new THREE.CylinderGeometry(0.65, 0.65, 1.24, 16);
    const nwBaleGroundY = localGroundY(-17.5, -12.0);
    const baleSpecs: [number, number, boolean][] = [];
    // 4-3-2 pyramid along lz = -14.025..-9.975 (cradled cleanly along NW farmyard wall)
    for (let i = 0; i < 4; i++) {
      baleSpecs.push([nwBaleGroundY + 0.65, -14.025 + i * 1.35, i % 2 === 0]);
    }
    for (let i = 0; i < 3; i++) {
      baleSpecs.push([nwBaleGroundY + 1.76, -13.35 + i * 1.35, i % 2 === 1]);
    }
    for (let i = 0; i < 2; i++) {
      baleSpecs.push([nwBaleGroundY + 2.87, -12.675 + i * 1.35, i % 2 === 0]);
    }
    const whiteBales = baleSpecs.filter(([, , w]) => w);
    const mintBales = baleSpecs.filter(([, , w]) => !w);
    const whiteInst = new THREE.InstancedMesh(baleGeo, matBaleWhite, whiteBales.length);
    const mintInst = new THREE.InstancedMesh(baleGeo, matBaleMint, mintBales.length);
    whiteInst.castShadow = true;
    whiteInst.receiveShadow = true;
    mintInst.castShadow = true;
    mintInst.receiveShadow = true;
    whiteBales.forEach(([by, bz], idx) => {
      dummy.position.set(-17.5, by, bz);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      whiteInst.setMatrixAt(idx, dummy.matrix);
    });
    mintBales.forEach(([by, bz], idx) => {
      dummy.position.set(-17.5, by, bz);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mintInst.setMatrixAt(idx, dummy.matrix);
    });
    whiteInst.instanceMatrix.needsUpdate = true;
    mintInst.instanceMatrix.needsUpdate = true;
    this.root.add(whiteInst, mintInst);
    addCollider(-17.5, nwBaleGroundY + 1.75, -12.0, 1.45, 3.5, 5.6);

    // Low wooden shelter rack of 4 round dry golden hay bales near East apron (lx = +17.8, lz = -10..-2)
    const rackGroundY = localGroundY(17.8, -6.0);
    for (const rz of [-9.0, -6.0, -3.0]) {
      addBox(17.05, rackGroundY + 1.16, rz, 0.14, 2.32, 0.14, matTimberDark, 0, 0, 0, true);
      addBox(18.55, rackGroundY + 1.02, rz, 0.14, 2.04, 0.14, matTimberDark, 0, 0, 0, true);
    }
    // Pallet skids + back/side rails + sloped dark metal shed roof
    for (const sx of [17.45, 18.15]) {
      addBox(sx, rackGroundY + 0.1, -6.0, 0.14, 0.18, 6.2, matTimberDark);
    }
    addBox(18.58, rackGroundY + 0.95, -6.0, 0.06, 0.72, 6.2, matTimberGable);
    addBox(17.8, rackGroundY + 2.22, -6.0, 2.05, 0.08, 6.7, matRoofOuter, 0, 0, -0.18, true);

    const hayInst = new THREE.InstancedMesh(baleGeo, matStraw, 4);
    hayInst.castShadow = true;
    hayInst.receiveShadow = true;
    for (let i = 0; i < 4; i++) {
      dummy.position.set(17.8, rackGroundY + 0.84, -8.05 + i * 1.36);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hayInst.setMatrixAt(i, dummy.matrix);
    }
    hayInst.instanceMatrix.needsUpdate = true;
    this.root.add(hayInst);
    addCollider(17.8, rackGroundY + 1.25, -6.0, 1.9, 2.5, 6.7);

    // 3 Wooden-stave mineral lick tubs (tucked neatly by NW bale corner & East calf/apron edge)
    const matLickSalt = new THREE.MeshStandardMaterial({ color: 0xa8583c, roughness: 0.85 });
    const tubGeo = new THREE.CylinderGeometry(0.34, 0.3, 0.34, 12);
    const bandGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.05, 12);
    const saltGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.12, 10);
    for (const [lx, lz] of [
      [-15.4, -8.2],
      [4.8, 31.2],
      [4.8, 32.15]
    ]) {
      const ty = localGroundY(lx, lz);
      const tub = new THREE.Mesh(tubGeo, matTimberGable);
      tub.position.set(lx, ty + 0.17, lz);
      tub.castShadow = true;
      const band = new THREE.Mesh(bandGeo, matSteelDark);
      band.position.set(lx, ty + 0.27, lz);
      const salt = new THREE.Mesh(saltGeo, matLickSalt);
      salt.position.set(lx, ty + 0.31, lz);
      this.root.add(tub, band, salt);
    }

    // 16. WARM BARN ENTRANCE GOOSENECK LAMP SCONCES (NORTH & SOUTH ROLLER-DOOR LINTELS)
    const matShadeGreen = new THREE.MeshStandardMaterial({ color: 0x1e5c3a, roughness: 0.38, metalness: 0.25 });
    for (const dir of [-1, 1]) {
      const lzWall = dir * 29.95;
      const scGroup = new THREE.Group();
      scGroup.position.set(FEED_ALLEY_CX, 4.65, lzWall);

      const backplate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 10), matSteelDark);
      backplate.rotation.x = Math.PI / 2;
      const armHoriz = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.56, 8), matSteelDark);
      armHoriz.rotation.x = Math.PI / 2;
      armHoriz.position.set(0, 0.12, dir * 0.28);
      const armCurve = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.2, 8), matSteelDark);
      armCurve.position.set(0, 0.06, dir * 0.55);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.3, 0.22, 12), matShadeGreen);
      shade.position.set(0, -0.02, dir * 0.55);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), this.sconceBulbMat);
      bulb.position.set(0, -0.1, dir * 0.55);

      scGroup.add(backplate, armHoriz, armCurve, shade, bulb);
      this.root.add(scGroup);

      const entLight = new THREE.PointLight(0xffcf88, 0, 18, 1.6);
      entLight.position.set(FEED_ALLEY_CX, 4.42, lzWall + dir * 0.65);
      this.root.add(entLight);
      this.entranceLights.push(entLight);
    }

    // Perf: bake the barn's ~340 static meshes into a few dozen draw calls. Fan rotors and cow brushes spin,
    // so they are kept as their own groups; emissive window/LED materials keep their identity (night glow).
    mergeStaticMeshes(this.root, [...this.fanBlades, ...this.cowBrushes], { colourBake: true, flatten: true });
  }

  public update(dt: number, nightFactor: number): void {
    // Gently spin the 4 hanging barn ventilation fans & 2 automated cow brushes!
    const spin = dt * 5.2;
    for (const blade of this.fanBlades) {
      blade.rotation.z += spin;
    }
    const brushSpin = dt * 3.4;
    for (const brush of this.cowBrushes) {
      brush.rotation.y += brushSpin;
    }
    // Automatically switch on overhead barn LED high-bays, entrance sconces & warm milk-room windows at dusk/night!
    const lightPower = THREE.MathUtils.clamp(nightFactor * 1.4, 0.08, 1.0);
    this.ledMat.emissiveIntensity = 0.25 + lightPower * 2.2;
    this.sconceBulbMat.emissiveIntensity = 0.35 + lightPower * 2.8;
    this.windowMat.emissiveIntensity = 0.15 + lightPower * 1.8;
    this.curtainMat.emissiveIntensity = 0.1 + (1 - nightFactor * 0.4) * 0.25;
    this.skylightMat.emissiveIntensity = 0.2 + (1 - nightFactor * 0.4) * 0.35;
    const ptIntensity = lightPower > 0.25 ? lightPower * 52 : 0;
    for (const pl of this.interiorLights) {
      pl.intensity = ptIntensity;
    }
    const entIntensity = lightPower > 0.2 ? lightPower * 34 : 0;
    for (const pl of this.entranceLights) {
      pl.intensity = entIntensity;
    }
  }
}
