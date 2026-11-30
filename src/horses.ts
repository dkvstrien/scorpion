import * as THREE from 'three';
import { buildFences } from './fences';
import { mergeStaticMeshes, registerDistanceCull } from './meshMerge';

/**
 * Haflinger horse paddock: chestnut horses with flaxen manes (the classic Bavarian/Tyrolean breed) and a
 * foal, grazing, wandering and trotting away from loud machines. Each horse is a small rig: body, a neck
 * pivot that lowers to graze, four two-segment legs driven by a walk/trot cycle, and a swishing tail.
 * The paddock site is chosen at start-up from candidate spots so it always lands on open, level meadow.
 */

interface HorseRig {
  root: THREE.Group;
  neck: THREE.Group;
  tail: THREE.Group;
  legs: { hip: THREE.Group; knee: THREE.Group; phase: number }[];
  x: number;
  z: number;
  heading: number;
  tx: number;
  tz: number;
  speed: number;
  state: 'graze' | 'walk' | 'trot';
  timer: number;
  gait: number;
  scale: number;
  graze: number;
}

export interface PaddockSiteTest {
  (x: number, z: number): boolean;
}

function mats() {
  return {
    coat: new THREE.MeshStandardMaterial({ color: 0xb0612a, roughness: 0.62 }),
    coatDark: new THREE.MeshStandardMaterial({ color: 0x8f4a1f, roughness: 0.65 }),
    mane: new THREE.MeshStandardMaterial({ color: 0xefdcaa, roughness: 0.8 }),
    hoof: new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf6f1e6, roughness: 0.7 }),
    eye: new THREE.MeshStandardMaterial({ color: 0x121010, roughness: 0.2 }),
    muzzle: new THREE.MeshStandardMaterial({ color: 0x5a3a28, roughness: 0.7 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6e4e33, roughness: 0.92 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.85 }),
    hay: new THREE.MeshStandardMaterial({ color: 0xd9b75a, roughness: 0.95 }),
    trough: new THREE.MeshStandardMaterial({ color: 0x8a9096, roughness: 0.4, metalness: 0.6 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3d6f86, roughness: 0.1, metalness: 0.2 })
  };
}

type Mats = ReturnType<typeof mats>;

function buildHorse(m: Mats, blaze: boolean): Omit<HorseRig, 'x' | 'z' | 'heading' | 'tx' | 'tz' | 'speed' | 'state' | 'timer' | 'gait' | 'scale' | 'graze'> {
  const root = new THREE.Group();
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  // barrel, chest and hindquarters
  add(root, new THREE.CapsuleGeometry(0.4, 1.05, 6, 12), m.coat, 0, 1.2, 0, Math.PI / 2).scale.set(0.8, 1, 1.12);
  add(root, new THREE.SphereGeometry(0.44, 12, 10), m.coat, 0, 1.25, -0.62).scale.set(0.8, 1.08, 0.9);
  add(root, new THREE.SphereGeometry(0.46, 12, 10), m.coat, 0, 1.27, 0.62).scale.set(0.86, 1.0, 0.95);

  // neck pivot at the withers; lowers for grazing
  const neck = new THREE.Group();
  neck.position.set(0, 1.42, -0.78);
  root.add(neck);
  const neckMesh = add(neck, new THREE.CylinderGeometry(0.2, 0.32, 0.95, 10), m.coat, 0, 0.32, -0.2, -0.75);
  neckMesh.scale.set(0.8, 1, 1.15);
  add(neck, new THREE.BoxGeometry(0.08, 0.98, 0.16), m.mane, 0, 0.47, -0.06, -0.75);
  // head
  const head = new THREE.Group();
  head.position.set(0, 0.72, -0.55);
  head.rotation.x = -0.95;
  neck.add(head);
  add(head, new THREE.CapsuleGeometry(0.15, 0.42, 4, 10), m.coat, 0, 0, -0.18, Math.PI / 2).scale.set(0.85, 1, 1);
  add(head, new THREE.SphereGeometry(0.13, 10, 8), m.muzzle, 0, -0.02, -0.5).scale.set(0.9, 0.85, 0.8);
  if (blaze) add(head, new THREE.BoxGeometry(0.06, 0.02, 0.42), m.white, 0, 0.14, -0.22, -0.05);
  for (const sx of [-1, 1]) {
    add(head, new THREE.ConeGeometry(0.05, 0.16, 6), m.coatDark, sx * 0.08, 0.2, 0.08, -0.3, 0, sx * -0.2);
    add(head, new THREE.SphereGeometry(0.025, 6, 6), m.eye, sx * 0.12, 0.08, -0.05);
  }
  add(head, new THREE.BoxGeometry(0.08, 0.06, 0.2), m.mane, 0, 0.16, 0.05);

  // tail
  const tail = new THREE.Group();
  tail.position.set(0, 1.42, 1.02);
  root.add(tail);
  add(tail, new THREE.CylinderGeometry(0.06, 0.12, 0.55, 8), m.mane, 0, -0.27, 0);
  const tailLow = new THREE.Group();
  tailLow.position.set(0, -0.52, 0);
  tail.add(tailLow);
  add(tailLow, new THREE.CylinderGeometry(0.12, 0.05, 0.5, 8), m.mane, 0, -0.24, 0);

  // legs: hip/shoulder pivot -> upper leg -> knee pivot -> cannon + hoof
  const legs: HorseRig['legs'] = [];
  const legDefs: [number, number, number][] = [
    [-0.2, -0.62, 0],
    [0.2, -0.62, Math.PI],
    [-0.2, 0.6, Math.PI],
    [0.2, 0.6, 0]
  ];
  for (const [lx, lz, phase] of legDefs) {
    const hip = new THREE.Group();
    hip.position.set(lx, 1.05, lz);
    root.add(hip);
    add(hip, new THREE.CylinderGeometry(0.085, 0.13, 0.5, 8), m.coat, 0, -0.25, 0);
    const knee = new THREE.Group();
    knee.position.set(0, -0.5, 0);
    hip.add(knee);
    add(knee, new THREE.CylinderGeometry(0.055, 0.065, 0.46, 8), m.coatDark, 0, -0.23, 0);
    add(knee, new THREE.CylinderGeometry(0.075, 0.065, 0.09, 8), m.hoof, 0, -0.5, 0);
    legs.push({ hip, knee, phase });
  }
  // Perf: ~27 meshes per horse -> ~15 draw calls. Every animated pivot is kept; the head and lower tail
  // never move relative to their parent pivot, so they are baked into it.
  mergeStaticMeshes(root, [neck, tail, ...legs.flatMap((l) => [l.hip, l.knee])], { colourBake: true, flatten: true });
  return { root, neck, tail, legs };
}

export class HaflingerPaddock {
  private horses: HorseRig[] = [];
  private cx = 0;
  private cz = 0;
  private hw = 22;
  private hd = 16;
  private rot = 0;
  public readonly group = new THREE.Group();

  constructor(
    scene: THREE.Scene,
    private heightAt: (x: number, z: number) => number,
    candidates: [number, number, number][],
    siteOk: PaddockSiteTest
  ) {
    // pick the first candidate whose whole rectangle is open, level meadow
    let found = false;
    for (const [x, z, rot] of candidates) {
      if (this.fits(x, z, rot, siteOk)) {
        this.cx = x;
        this.cz = z;
        this.rot = rot;
        found = true;
        break;
      }
    }
    if (!found) return;
    const m = mats();
    this.buildPaddock(scene, m);
    const count = 5;
    for (let i = 0; i < count; i++) {
      const foal = i === count - 1;
      const rig = buildHorse(m, i % 2 === 0);
      const [lx, lz] = [(i / count - 0.4) * this.hw * 1.2, ((i * 7) % 5) / 5 * this.hd - this.hd * 0.4];
      const [x, z] = this.toWorld(lx, lz);
      const h: HorseRig = {
        ...rig,
        x,
        z,
        heading: i * 1.3,
        tx: x,
        tz: z,
        speed: 0,
        state: 'graze',
        timer: 2 + i * 1.7,
        gait: i,
        scale: foal ? 0.62 : 0.95 + (i % 3) * 0.05,
        graze: 1
      };
      h.root.scale.setScalar(h.scale);
      this.group.add(h.root);
      this.horses.push(h);
    }
    scene.add(this.group);
    registerDistanceCull(this.group, 380, { x: this.cx, z: this.cz, r: 40 }); // perf: the herd is hidden when the camera is far away
  }

  get center(): { x: number; z: number } {
    return { x: this.cx, z: this.cz };
  }

  private toWorld(lx: number, lz: number): [number, number] {
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    return [this.cx + lx * c + lz * s, this.cz - lx * s + lz * c];
  }

  private fits(x: number, z: number, rot: number, ok: PaddockSiteTest): boolean {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const lx = (i / 3) * (this.hw + 3);
        const lz = (j / 3) * (this.hd + 3);
        const wx = x + lx * c + lz * s;
        const wz = z - lx * s + lz * c;
        if (!ok(wx, wz)) return false;
        const y = this.heightAt(wx, wz);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    return maxY - minY < 4.5;
  }

  private buildPaddock(scene: THREE.Scene, m: Mats): void {
    const corners: [number, number][] = [
      this.toWorld(-this.hw, -this.hd),
      this.toWorld(this.hw, -this.hd),
      this.toWorld(this.hw, this.hd),
      this.toWorld(-this.hw, this.hd)
    ];
    // leave a gate gap on one side
    const gateA = this.toWorld(-3, this.hd);
    const gateB = this.toWorld(3, this.hd);
    buildFences(
      scene,
      [
        { pts: [gateB, corners[2], corners[1], corners[0], corners[3], gateA], style: 'rail2' }
      ],
      this.heightAt
    );
    // gate leaning open
    const [gx, gz] = gateA;
    const gate = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.1, 0.06), m.wood);
      rail.position.set(1.5, 0.45 + k * 0.38, 0);
      gate.add(rail);
    }
    const brace = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.08, 0.05), m.wood);
    brace.position.set(1.5, 0.85, 0);
    brace.rotation.z = 0.28;
    gate.add(brace);
    gate.position.set(gx, this.heightAt(gx, gz), gz);
    gate.rotation.y = this.rot + 2.1;
    scene.add(gate);

    // open-fronted field shelter in the back corner
    const [sx, sz] = this.toWorld(this.hw - 6, -this.hd + 4.5);
    const sy = this.heightAt(sx, sz);
    const shelter = new THREE.Group();
    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(8, 2.6, 0.16), m.wood);
    wallBack.position.set(0, 1.3, -1.9);
    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 3.8), m.wood);
    wallL.position.set(-3.95, 1.3, 0);
    const wallR = wallL.clone();
    wallR.position.x = 3.95;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 4.8), m.roof);
    roof.position.set(0, 2.85, 0.1);
    roof.rotation.x = -0.12;
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 0.6), m.hay);
    rack.position.set(-1.8, 1.1, -1.5);
    for (const part of [wallBack, wallL, wallR, roof, rack]) {
      part.castShadow = true;
      part.receiveShadow = true;
      shelter.add(part);
    }
    shelter.position.set(sx, sy, sz);
    shelter.rotation.y = this.rot;
    scene.add(shelter);

    // water trough and a round bale feeder
    const [tx, tz] = this.toWorld(-this.hw + 5, -this.hd + 3);
    const trough = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.7), m.trough);
    trough.position.set(tx, this.heightAt(tx, tz) + 0.3, tz);
    trough.rotation.y = this.rot;
    const water = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.02, 0.55), m.water);
    water.position.set(tx, this.heightAt(tx, tz) + 0.52, tz);
    water.rotation.y = this.rot;
    const [bx, bz] = this.toWorld(2, -2);
    const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 16), m.hay);
    bale.position.set(bx, this.heightAt(bx, bz) + 0.75, bz);
    bale.rotation.z = Math.PI / 2;
    for (const part of [trough, water, bale]) {
      part.castShadow = true;
      scene.add(part);
    }
  }

  private inside(x: number, z: number, margin: number): boolean {
    const dx = x - this.cx;
    const dz = z - this.cz;
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    return Math.abs(lx) < this.hw - margin && Math.abs(lz) < this.hd - margin;
  }

  public update(dt: number, elapsed: number, playerX: number, playerZ: number, playerSpeed: number): void {
    if (this.horses.length === 0) return;
    const pd = Math.hypot(playerX - this.cx, playerZ - this.cz);
    if (pd > 260) return; // too far to see the legs move
    for (const h of this.horses) {
      h.timer -= dt;
      const dPlayer = Math.hypot(playerX - h.x, playerZ - h.z);
      const spooked = dPlayer < 14 && Math.abs(playerSpeed) > 1.5;
      if (spooked && h.state !== 'trot') {
        // trot away from the machine, staying inside the paddock
        let ax = h.x + ((h.x - playerX) / Math.max(1, dPlayer)) * 14;
        let az = h.z + ((h.z - playerZ) / Math.max(1, dPlayer)) * 14;
        if (!this.inside(ax, az, 3)) {
          const [wx, wz] = this.toWorld((Math.random() - 0.5) * this.hw * 1.4, (Math.random() - 0.5) * this.hd * 1.4);
          ax = wx;
          az = wz;
        }
        h.tx = ax;
        h.tz = az;
        h.state = 'trot';
        h.timer = 6;
      } else if (h.timer <= 0) {
        if (h.state === 'graze') {
          const [wx, wz] = this.toWorld((Math.random() - 0.5) * this.hw * 1.5, (Math.random() - 0.5) * this.hd * 1.5);
          h.tx = wx;
          h.tz = wz;
          h.state = 'walk';
          h.timer = 14;
        } else {
          h.state = 'graze';
          h.timer = 6 + Math.random() * 10;
        }
      }
      const targetSpeed = h.state === 'trot' ? 3.6 : h.state === 'walk' ? 1.2 : 0;
      const dx = h.tx - h.x;
      const dz = h.tz - h.z;
      const dist = Math.hypot(dx, dz);
      if (h.state !== 'graze' && dist < 0.8) {
        h.state = 'graze';
        h.timer = 5 + Math.random() * 9;
      }
      h.speed += (targetSpeed - h.speed) * Math.min(1, dt * 2.2);
      if (h.speed > 0.05 && dist > 0.01) {
        const want = Math.atan2(-dx, -dz);
        let dh = want - h.heading;
        while (dh > Math.PI) dh -= Math.PI * 2;
        while (dh < -Math.PI) dh += Math.PI * 2;
        h.heading += dh * Math.min(1, dt * 2.5);
        h.x += -Math.sin(h.heading) * h.speed * dt;
        h.z += -Math.cos(h.heading) * h.speed * dt;
        if (!this.inside(h.x, h.z, 1.5)) {
          h.x -= -Math.sin(h.heading) * h.speed * dt;
          h.z -= -Math.cos(h.heading) * h.speed * dt;
          h.state = 'graze';
          h.timer = 2;
        }
      }
      // keep apart from each other
      for (const o of this.horses) {
        if (o === h) continue;
        const ox = h.x - o.x;
        const oz = h.z - o.z;
        const d = Math.hypot(ox, oz);
        if (d > 0.01 && d < 2.4) {
          h.x += (ox / d) * (2.4 - d) * 0.5 * Math.min(1, dt * 4);
          h.z += (oz / d) * (2.4 - d) * 0.5 * Math.min(1, dt * 4);
        }
      }

      // pose
      h.root.position.set(h.x, this.heightAt(h.x, h.z), h.z);
      h.root.rotation.y = h.heading;
      const stride = h.speed / (h.state === 'trot' ? 1.15 : 0.75);
      h.gait += dt * (2.2 + stride * 2.6);
      const amp = Math.min(0.55, h.speed * 0.28);
      for (const leg of h.legs) {
        const s = Math.sin(h.gait + leg.phase);
        leg.hip.rotation.x = s * amp;
        leg.knee.rotation.x = Math.max(0, -Math.cos(h.gait + leg.phase)) * amp * 1.3;
      }
      // bob when trotting
      h.root.position.y += Math.abs(Math.sin(h.gait)) * (h.state === 'trot' ? 0.06 : 0.015) * h.scale;
      const grazeTarget = h.state === 'graze' ? 1 : 0;
      h.graze += (grazeTarget - h.graze) * Math.min(1, dt * 1.5);
      h.neck.rotation.x = -h.graze * 1.05 + Math.sin(elapsed * 0.7 + h.gait) * 0.05 * h.graze;
      h.tail.rotation.z = Math.sin(elapsed * 2.3 + h.x) * 0.35;
      h.tail.rotation.x = 0.32 + Math.sin(elapsed * 1.7 + h.z) * 0.08 + Math.min(0.5, h.speed * 0.12);
    }
  }
}
