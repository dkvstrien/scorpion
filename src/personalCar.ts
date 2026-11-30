import * as THREE from 'three';
import { buildCarModel, paintMat, type BuiltCar } from './carModels';
import { getDrivableGroundY, getSurfaceType, type SurfaceType } from './terrain';

/**
 * Your own car: an estate from the car kit with simple but believable road handling.
 *
 * - Power curve tuned for 0-100 km/h in about 10 s and a top speed of about 130 km/h on tarmac.
 * - Five simulated gears (short shift pause, rpm for the engine sound).
 * - Speed-dependent steering with a lateral-grip limit, so it turns tightly in villages and calmly at speed.
 * - Gravel, grass and mud cap the speed and add rolling resistance.
 * - Body pitches under braking/acceleration and rolls in corners; front wheels steer; brake and reverse lights.
 * - The driver figure only shows while you are in the car.
 *
 * Front is -Z (like every vehicle in the game); heading follows the same convention as the Unimog.
 */

export interface CarInput {
  throttle: number; // -1..1 (S brakes, then reverses)
  steer: number; // -1..1, positive = left
  handbrake: boolean;
}

export const CAR_WHEELBASE = 2.9;
const TOP_SPEED = 40; // m/s power-curve limit; with drag the car tops out near 36.7 m/s (~132 km/h)
const ACCEL0 = 3.9; // m/s² at standstill (0-100 km/h in ~10 s with the quadratic power fade and gear-shift pauses)
const BRAKE = 8.5; // m/s²
const REVERSE_MAX = 7.0;
const GEAR_TOPS = [11.5, 19.5, 27.0, 33.0, 40.0]; // m/s at red line per gear

const SURFACE_MAX: Record<SurfaceType, number> = {
  asphalt: TOP_SPEED,
  gravel: 22.5, // ~80 km/h
  grass: 13.5, // ~50 km/h
  mud: 8.5,
  water: 4
};
const SURFACE_ROLL: Record<SurfaceType, number> = {
  asphalt: 0.12,
  gravel: 0.45,
  grass: 0.9,
  mud: 1.6,
  water: 3
};

export class PersonalCar {
  public readonly group = new THREE.Group();
  public readonly pos = new THREE.Vector3();
  public heading = 0;
  public speed = 0; // m/s along heading (negative = reversing)
  public steer = 0; // smoothed -1..1
  public gear = 1;
  public rpm = 0.15; // 0..1 for audio
  public braking = false;
  /** Headlights switched on (set by the vehicle manager: night, or [L]). */
  public lightsOn = false;
  /** Mount point (front centre, local) for the shared headlight spot lights. */
  public readonly lightMount = new THREE.Group();

  private built: BuiltCar;
  private frontWheels: THREE.Object3D[] = [];
  private driverMeshes: THREE.Object3D[] = [];
  private headMat: THREE.MeshStandardMaterial;
  private tailMat: THREE.MeshStandardMaterial;
  private reverseMat: THREE.MeshStandardMaterial;
  private bodyPitch = 0;
  private bodyRoll = 0;
  private shiftTimer = 0;

  constructor(paintHex = 0x2e5a78) {
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xfdf6e3, emissive: 0xfff1c4, emissiveIntensity: 0.15, roughness: 0.2 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0xa81d16, emissive: 0xc0180e, emissiveIntensity: 0.25, roughness: 0.3 });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 });
    const tire = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.92 });
    const rim = new THREE.MeshStandardMaterial({ color: 0xb9c0c7, roughness: 0.3, metalness: 0.85 });
    // seed 0 -> 'TÖL MS 74' plates and the blue-shirted driver
    this.built = buildCarModel('estate', paintHex, { headlight: this.headMat, taillight: this.tailMat, tire, rim }, 0);
    this.group.add(this.built.root);

    // Front wheels are the ones at the most negative z; steer them around Y after the spin around X.
    const minZ = Math.min(...this.built.wheels.map((w) => w.position.z));
    for (const w of this.built.wheels) {
      w.rotation.order = 'YXZ';
      if (Math.abs(w.position.z - minZ) < 0.01) this.frontWheels.push(w);
    }

    // The kit seats a driver (skin + shirt materials only used by him); show him only while driving.
    const shirt = paintMat(0x3a5a8c);
    this.built.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat === shirt || (mat.color && mat.color.getHex() === 0xe8b996)) this.driverMeshes.push(m);
    });
    this.setDriverVisible(false);

    // Reversing lamps beside the tail lights, roof rails and a bike rack-free tailgate badge
    const half = this.built.length / 2;
    for (const sx of [-1, 1]) {
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.04), this.reverseMat);
      rev.position.set(sx * 0.42, 0.68, half + 0.04);
      this.built.root.add(rev);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.5), new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.5 }));
      rail.position.set(sx * 0.72, 1.53, 0.55);
      this.built.root.add(rail);
    }

    this.lightMount.position.set(0, 0.75, -half + 0.1);
    this.built.root.add(this.lightMount);
  }

  public setDriverVisible(v: boolean): void {
    for (const m of this.driverMeshes) m.visible = v;
  }

  public place(x: number, z: number, heading: number): void {
    this.pos.set(x, getDrivableGroundY(x, z), z);
    this.heading = heading;
    this.speed = 0;
    this.steer = 0;
    this.gear = 1;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.braking = false;
    this.sync(0);
  }

  /** Lamp glow: headlights at night, tail lights at night and brighter while braking. */
  public refreshLamps(active: boolean): void {
    const lit = active && this.lightsOn;
    this.headMat.emissiveIntensity = lit ? 2.8 : active ? 0.45 : 0.12;
    const tailBase = lit ? 1.1 : 0.2;
    this.tailMat.emissiveIntensity = active && this.braking ? 2.6 : tailBase;
    this.reverseMat.emissiveIntensity = active && this.speed < -0.3 ? 1.6 : 0;
  }

  /**
   * Advance the car. `resolve` pushes a point out of buildings/water and returns true on contact
   * (the manager's collision routine). Returns the impact speed (m/s) if the car hit something hard.
   */
  public update(dt: number, input: CarInput, resolve: (p: THREE.Vector3, r: number) => boolean): number {
    const surface = getSurfaceType(this.pos.x, this.pos.z);
    const vAbs = Math.abs(this.speed);
    const fwdSign = this.speed >= 0 ? 1 : -1;

    // ---- Longitudinal ----
    let accel = 0;
    this.braking = false;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (input.throttle > 0.05) {
      if (this.speed < -0.4) {
        accel = BRAKE * input.throttle;
        this.braking = true;
      } else if (this.shiftTimer <= 0) {
        const r = Math.min(1, this.speed / TOP_SPEED);
        accel = ACCEL0 * input.throttle * Math.max(0, 1 - r * r);
      }
    } else if (input.throttle < -0.05) {
      if (this.speed > 0.4) {
        accel = -BRAKE * -input.throttle;
        this.braking = true;
      } else {
        accel = this.speed > -REVERSE_MAX ? -2.6 * -input.throttle : 0;
      }
    }
    if (input.handbrake) {
      this.braking = true;
      const hb = 7.0 * dt;
      this.speed = Math.abs(this.speed) <= hb ? 0 : this.speed - fwdSign * hb;
    }
    // Rolling resistance + aero drag + surface speed cap
    const drag = SURFACE_ROLL[surface] * 0.35 + 0.00042 * vAbs * vAbs;
    const capMax = SURFACE_MAX[surface];
    let resist = drag;
    if (vAbs > capMax) resist += Math.min(6, (vAbs - capMax) * 1.5);
    // Gravity along the slope (look ahead/behind 1.5 m)
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const yF = getDrivableGroundY(this.pos.x + fx * 1.5, this.pos.z + fz * 1.5);
    const yB = getDrivableGroundY(this.pos.x - fx * 1.5, this.pos.z - fz * 1.5);
    const slope = (yF - yB) / 3.0;
    accel -= 9.81 * THREE.MathUtils.clamp(slope, -0.35, 0.35) * 0.85;

    const prevSpeed = this.speed;
    this.speed += accel * dt;
    // Braking never flips the direction of travel by itself
    if (this.braking && prevSpeed * this.speed < 0) this.speed = 0;
    const r = resist * dt;
    if (Math.abs(this.speed) <= r) {
      if (Math.abs(input.throttle) < 0.05 && Math.abs(slope) < 0.05) this.speed = 0;
    } else {
      this.speed -= Math.sign(this.speed) * r;
    }
    this.speed = THREE.MathUtils.clamp(this.speed, -REVERSE_MAX, TOP_SPEED + 2);

    // ---- Gears & rpm (for the engine note) ----
    const v = Math.max(0, this.speed);
    const top = GEAR_TOPS[this.gear - 1];
    let ratio = v / top;
    if (ratio > 0.94 && this.gear < GEAR_TOPS.length && input.throttle > 0.05) {
      this.gear++;
      this.shiftTimer = 0.22;
    } else if (this.gear > 1 && v < GEAR_TOPS[this.gear - 2] * 0.55) {
      this.gear--;
    }
    ratio = v / GEAR_TOPS[this.gear - 1];
    if (this.speed < -0.2) ratio = Math.abs(this.speed) / 9;
    const targetRpm = THREE.MathUtils.clamp(0.16 + ratio * 0.8 + (input.throttle > 0.05 ? 0.06 : 0), 0.14, 1);
    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * (this.shiftTimer > 0 ? 14 : 7));

    // ---- Steering ----
    const steerTarget = THREE.MathUtils.clamp(input.steer, -1, 1);
    const rate = Math.abs(steerTarget) < Math.abs(this.steer) || steerTarget * this.steer < 0 ? 5.5 : 3.2;
    this.steer += THREE.MathUtils.clamp(steerTarget - this.steer, -rate * dt, rate * dt);
    const maxAngle = 0.58;
    let angle = this.steer * maxAngle;
    const grip = surface === 'asphalt' ? 9.0 : surface === 'gravel' ? 7.0 : 5.5;
    if (vAbs > 1) {
      const limit = Math.atan((grip * CAR_WHEELBASE) / (vAbs * vAbs));
      angle = THREE.MathUtils.clamp(angle, -limit, limit);
    }
    let yawRate = (this.speed * Math.tan(angle)) / CAR_WHEELBASE;
    if (input.handbrake && vAbs > 6) yawRate *= 1.7; // rear lets go a little
    this.heading += yawRate * dt;

    // ---- Move & collide (two circles: front and rear axle) ----
    this.pos.x += fx * this.speed * dt;
    this.pos.z += fz * this.speed * dt;
    let impact = 0;
    const probe = new THREE.Vector3();
    let hit = false;
    for (const off of [1.45, -1.45]) {
      const nfx = -Math.sin(this.heading);
      const nfz = -Math.cos(this.heading);
      probe.set(this.pos.x + nfx * off, 0, this.pos.z + nfz * off);
      const bx = probe.x;
      const bz = probe.z;
      if (resolve(probe, 0.98)) {
        this.pos.x += probe.x - bx;
        this.pos.z += probe.z - bz;
        hit = true;
      }
    }
    if (hit) {
      if (Math.abs(this.speed) > 4) impact = Math.abs(this.speed);
      this.speed *= Math.abs(this.speed) > 4 ? 0.25 : 0.6;
    }
    this.pos.y = getDrivableGroundY(this.pos.x, this.pos.z);

    // Body motion: pitch from longitudinal accel, roll from lateral accel
    const latAcc = this.speed * yawRate;
    const targetPitch = THREE.MathUtils.clamp(-accel * 0.0065, -0.05, 0.05);
    const targetRoll = THREE.MathUtils.clamp(-latAcc * 0.0055, -0.055, 0.055);
    this.bodyPitch += (targetPitch - this.bodyPitch) * Math.min(1, dt * 6);
    this.bodyRoll += (targetRoll - this.bodyRoll) * Math.min(1, dt * 5);

    this.sync(dt, angle);
    this.refreshLamps(true);
    return impact;
  }

  private sync(dt: number, wheelAngle = 0): void {
    this.group.position.copy(this.pos);
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    const yF = getDrivableGroundY(this.pos.x + fx * 1.45, this.pos.z + fz * 1.45);
    const yB = getDrivableGroundY(this.pos.x - fx * 1.45, this.pos.z - fz * 1.45);
    const yR = getDrivableGroundY(this.pos.x + rx * 0.8, this.pos.z + rz * 0.8);
    const yL = getDrivableGroundY(this.pos.x - rx * 0.8, this.pos.z - rz * 0.8);
    // Sit on the mean of the axle heights so the car never hovers over a crest or sinks into a dip
    this.group.position.y = Math.max(this.pos.y, (yF + yB) / 2) - 0.02;
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(Math.atan2(yF - yB, 2.9) + this.bodyPitch, this.heading, Math.atan2(yL - yR, 1.6) + this.bodyRoll);
    const spin = (this.speed * dt) / this.built.wheelRadius;
    for (const w of this.built.wheels) w.rotation.x -= spin;
    for (const w of this.frontWheels) w.rotation.y = wheelAngle * 1.4;
  }
}
