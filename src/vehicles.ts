import * as THREE from 'three';
import { buildElectricLaunch, createWakeFoamTexture, type LaunchModel } from './boatModel';
import { mergeStaticMeshes } from './meshMerge';
import { PersonalCar } from './personalCar';
import {
  DAIRY_BARN_CENTER,
  getDrivableGroundY,
  getShorelineX,
  getTerrainHeight,
  SEBALD_PIER,
  WATER_LEVEL,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z
} from './terrain';

export type VehicleMode = 'scorpion' | 'unimog' | 'bike' | 'foot' | 'boat' | 'car';

/** A parking spot: world x/z (metres) and heading (radians, 0 = facing north / -Z). */
export interface Spot {
  x: number;
  z: number;
  heading: number;
}

// --- Explore workstream: where things live in the open world -------------------------------------------
// "Home" is a generic spot in Wimpasing beside the home yard lane (not any particular real building).
export const HOME_CAR_SPOT: Spot = { x: -302.0, z: 915.0, heading: Math.PI };
export const HOME_FOOT_SPOT: Spot = { x: -309.0, z: 921.6, heading: -0.75 };
export const HOME_BIKE_SPOT: Spot = { x: -322.8, z: 916.4, heading: Math.PI };
// The Scorpion and the Unimog live in the Weipertshausen dairy farm yard (south-east courtyard of the barn).
export const DAIRY_SCORPION_SPOT: Spot = { x: 577.5, z: -704.5, heading: 0.28 };
export const DAIRY_UNIMOG_SPOT: Spot = { x: 566.0, z: -700.0, heading: 0.1 };
/** Where fast travel to the dairy farm puts you when you are not in the Scorpion (beside it, not on top of it). */
export const DAIRY_ARRIVAL_SPOT: Spot = { x: 589.0, z: -699.0, heading: 0.28 };

/** What you can walk up to and get into. */
export interface NearbyVehicle {
  mode: Exclude<VehicleMode, 'foot'>;
  dist: number;
  label: string;
}

const PARKED_CULL_DIST = 650;

export interface ExplorerInput {
  throttle: number; // -1..1
  steer: number;    // -1..1 (positive = left, negative = right, matching Scorpion!)
  boost: boolean;   // Shift
  jump: boolean;    // Space
}

export interface VehicleTelemetry {
  mode: VehicleMode;
  pos: THREE.Vector3;
  heading: number;
  speedMs: number;
  eyePos: THREE.Vector3;
  camDist: number;
  camHeight: number;
  camPitchDefault: number;
  label: string;
}

interface ObstacleObb {
  x: number;
  z: number;
  hw: number;
  hd: number;
  cos: number;
  sin: number;
  boundR: number;
}

/**
 * Multi-Vehicle & Exploration Suite for OpenWorld Scorpion Simulator:
 * - Unimog 406 (82 km/h fast Bavarian 4x4 farm truck for rapid valley exploration!)
 * - Touring Bicycle (32 km/h nimble leaning alpine bike with basket & animated rider!)
 * - On-Foot Explorer (walk/sprint/jump to stroll inside barns, piers & village gardens!)
 * - Starnberger See electric mahogany launch (see boatModel.ts) with animated foam wake
 */
export class ExplorerVehicleManager {
  public mode: VehicleMode = 'scorpion';

  // Active explorer state (for non-scorpion modes)
  public readonly unimogGroup = new THREE.Group();
  public readonly bikeGroup = new THREE.Group();
  public readonly footGroup = new THREE.Group();
  public readonly boatGroup = new THREE.Group();
  /** Your own estate car (see personalCar.ts). */
  public readonly car = new PersonalCar();
  /** Set when the car hits something hard (impact speed in m/s). */
  public onCarImpact: ((speedMs: number) => void) | null = null;

  // --- quill/interiors: walk-in interior override for the on-foot walker ---
  /** While set (inside a building), replaces outdoor ground height & obstacle collision on foot. */
  public footOverride: {
    groundY: (x: number, z: number) => number;
    resolve: (pos: THREE.Vector3, radius: number) => void;
    cancel: () => void;
  } | null = null;
  /** Place the walker exactly (no outdoor collision/ground snapping). */
  public placeFootExact(x: number, y: number, z: number, heading: number): void {
    this.footPos.set(x, y, z);
    this.footHeading = heading;
    this.footSpeed = 0;
    this.footVelY = 0;
    this.footGrounded = true;
    this.syncFootVisuals(0);
  }
  // --- end quill/interiors ---

  private unimogPos = new THREE.Vector3(DAIRY_UNIMOG_SPOT.x, 50, DAIRY_UNIMOG_SPOT.z);
  private unimogHeading = DAIRY_UNIMOG_SPOT.heading;
  private unimogSpeed = 0;
  private unimogSteer = 0;
  private unimogWheels: THREE.Object3D[] = [];
  private unimogHeadlights: THREE.SpotLight[] = [];
  private unimogHeadlightMat!: THREE.MeshStandardMaterial;

  private bikePos = new THREE.Vector3(HOME_BIKE_SPOT.x, 50, HOME_BIKE_SPOT.z);
  private bikeHeading = HOME_BIKE_SPOT.heading;
  private bikeSpeed = 0;
  private bikeSteer = 0;
  private bikeLean = 0;
  private bikeWheels: THREE.Object3D[] = [];
  private bikeLegs: [THREE.Object3D, THREE.Object3D] = [new THREE.Object3D(), new THREE.Object3D()];
  private bikeBodyTilt = new THREE.Group();
  private bikeRider = new THREE.Group();
  private bikePedalPhase = 0;

  private footPos = new THREE.Vector3(HOME_FOOT_SPOT.x, 50, HOME_FOOT_SPOT.z);
  private footHeading = HOME_FOOT_SPOT.heading;
  private footSpeed = 0;
  private footVelY = 0;
  private footGrounded = true;
  private footWalkPhase = 0;
  private footLimbs!: {
    leftLeg: THREE.Object3D;
    rightLeg: THREE.Object3D;
    leftArm: THREE.Object3D;
    rightArm: THREE.Object3D;
  };

  private boatPos = new THREE.Vector3(SEBALD_PIER.westX - 18, WATER_LEVEL, SEBALD_PIER.z + 14);
  private boatHeading = Math.PI * 0.5; // Facing West out into Starnberger See
  private boatSpeed = 0;
  private boatSteer = 0;
  private boatWakeGroup = new THREE.Group();
  private boatWakeMats: THREE.MeshBasicMaterial[] = [];
  private boatLampMat!: THREE.MeshStandardMaterial;
  private boatModel: LaunchModel | null = null;
  private readonly _eyePos = new THREE.Vector3();
  private readonly _telemetry: VehicleTelemetry = {
    mode: 'scorpion',
    pos: new THREE.Vector3(),
    heading: 0,
    speedMs: 0,
    eyePos: this._eyePos,
    camDist: 15.6,
    camHeight: 2.35,
    camPitchDefault: 0.31,
    label: 'Scorpion 741'
  };

  private obstacles: ObstacleObb[] = [];
  private nightAmount = 0;
  private carLightsOn = false;

  constructor(scene: THREE.Scene) {
    this.buildUnimogMesh();
    this.buildBikeMesh();
    this.buildFootMesh();
    this.buildBoatMesh();
    // Parked vehicles are now always in the world, so bake their static parts per material (wheels/limbs stay animated)
    mergeStaticMeshes(this.unimogGroup);
    mergeStaticMeshes(this.bikeGroup);
    mergeStaticMeshes(this.footGroup);

    // Place initial grounded positions
    this.unimogPos.y = getDrivableGroundY(this.unimogPos.x, this.unimogPos.z);
    this.bikePos.y = getDrivableGroundY(this.bikePos.x, this.bikePos.z);
    this.footPos.y = getDrivableGroundY(this.footPos.x, this.footPos.z);
    this.boatPos.y = WATER_LEVEL;

    this.car.place(HOME_CAR_SPOT.x, HOME_CAR_SPOT.z, HOME_CAR_SPOT.heading);
    this.syncUnimogVisuals(0);
    this.syncBikeVisuals(0);
    this.syncFootVisuals(0);
    // Parked vehicles stay where you left them (visible, culled by distance); only the walker hides while driving.
    this.unimogGroup.visible = true;
    this.bikeGroup.visible = true;
    this.bikeRider.visible = false;
    this.footGroup.visible = false;
    // Always keep the wooden motorboat visibly moored off Sebald Pier so you can spot it from shore!
    this.boatGroup.visible = true;
    this.boatGroup.position.copy(this.boatPos);
    this.boatGroup.rotation.y = this.boatHeading;

    scene.add(this.unimogGroup, this.bikeGroup, this.footGroup, this.boatGroup, this.boatWakeGroup, this.car.group);
  }

  public setBuildingObstacles(obbs: ObstacleObb[]): void {
    this.obstacles = obbs;
  }

  public setNightMode(nightAmount: number): void {
    this.nightAmount = nightAmount;
    if (this.boatLampMat) {
      this.boatLampMat.emissiveIntensity = 0.2 + nightAmount * 2.4;
    }
    this.refreshHeadlights();
  }

  /** [L] in the car: dipped headlights on/off (they come on by themselves at night). */
  public toggleCarLights(): boolean {
    this.carLightsOn = !this.carLightsOn;
    this.refreshHeadlights();
    return this.carLightsOn || this.nightAmount > 0.25;
  }

  private refreshHeadlights(): void {
    const night = this.nightAmount > 0.25;
    const unimogOn = this.mode === 'unimog' && night;
    const carOn = this.mode === 'car' && (night || this.carLightsOn);
    if (this.unimogHeadlightMat) this.unimogHeadlightMat.emissiveIntensity = unimogOn ? 2.6 : 0.2;
    this.car.lightsOn = carOn;
    this.car.refreshLamps(this.mode === 'car');
    // The car's dipped beams throw further than the Unimog's work lamps
    const intensity = unimogOn || carOn ? Math.max(0.45, this.nightAmount) * (carOn ? 95 : 55) : 0;
    for (const sl of this.unimogHeadlights) sl.intensity = intensity;
  }

  /**
   * One pair of headlight spot lights is shared by the Unimog and the car: whichever you drive carries them.
   * Moving lights between parents keeps the scene's light count fixed (no shader recompiles).
   */
  private mountHeadlights(): void {
    const onCar = this.mode === 'car';
    // Riders/drivers only show in the vehicle you are using (every mode change passes through here)
    this.bikeRider.visible = this.mode === 'bike';
    this.car.setDriverVisible(onCar);
    this.refreshHeadlights();
    this.unimogHeadlights.forEach((sl, i) => {
      const sx = i === 0 ? -0.72 : 0.72;
      if (onCar) {
        this.car.lightMount.add(sl, sl.target);
        sl.position.set(sx * 0.85, 0, -0.1);
        sl.target.position.set(sx * 1.4, -0.75, -20);
        sl.angle = Math.PI / 4.2;
        sl.distance = 70;
      } else {
        this.unimogGroup.add(sl, sl.target);
        sl.position.set(sx, 1.3, -2.1);
        sl.target.position.set(sx, 0.2, -16);
        sl.angle = Math.PI / 4;
        sl.distance = 38;
      }
    });
  }

  /** Get into a vehicle exactly where it is parked (walk-up interaction). */
  public enter(next: Exclude<VehicleMode, 'foot'>): void {
    this.mode = next;
    this.footGroup.visible = false;
    this.footSpeed = 0;
    this.car.setDriverVisible(next === 'car');
    this.car.refreshLamps(next === 'car');
    this.mountHeadlights();
    if (next === 'boat') this.boatSpeed = 0;
  }

  /**
   * Step out of the current vehicle onto the ground beside its door (driver side), leaving it parked.
   * Returns false if there is nowhere sensible to stand (e.g. the boat far out on the lake).
   */
  public exitToFoot(scorpionPos: THREE.Vector3, scorpionHeading: number): boolean {
    const m = this.mode;
    if (m === 'foot') return false;
    const pos = this.getActivePosition(scorpionPos).clone();
    const h = this.getActiveHeading(scorpionHeading);
    if (m === 'boat') {
      const shore = getShorelineX(pos.z);
      const pierDist = Math.hypot(pos.x - SEBALD_PIER.westX, pos.z - SEBALD_PIER.z);
      if (pierDist > 45 && shore - pos.x > 40) return false;
      this.mode = 'foot';
      this.boatSpeed = 0;
      if (pierDist <= 45) {
        this.placeFoot(SEBALD_PIER.westX + 4, SEBALD_PIER.z, -Math.PI / 2);
      } else {
        this.placeFoot(shore + 6, pos.z, -Math.PI / 2);
      }
      this.car.setDriverVisible(false);
      return true;
    }
    // Left-hand drive: the door is on the left (-right vector). Distances from the vehicle's centre line.
    const side = m === 'scorpion' ? 2.6 : m === 'unimog' ? 1.85 : m === 'car' ? 1.75 : 0.85;
    const rightX = Math.cos(h);
    const rightZ = -Math.sin(h);
    const fwdX = -Math.sin(h);
    const fwdZ = -Math.cos(h);
    const doorFwd = m === 'car' ? -0.2 : m === 'scorpion' ? -0.3 : 0;
    const candidates: [number, number, number][] = [
      [-side, doorFwd, h + Math.PI / 2],
      [side, doorFwd, h - Math.PI / 2],
      [0, m === 'scorpion' ? 5.2 : m === 'car' ? 3.3 : 2.8, h + Math.PI]
    ];
    let best: [number, number, number] | null = null;
    let bestMove = Infinity;
    const probe = new THREE.Vector3();
    for (const [s, f, fh] of candidates) {
      const x = pos.x + rightX * s + fwdX * f;
      const z = pos.z + rightZ * s + fwdZ * f;
      probe.set(x, 0, z);
      this.resolveHorizontalObstacles(probe, 0.42);
      const moved = Math.hypot(probe.x - x, probe.z - z);
      if (moved < 0.05) {
        best = [x, z, fh];
        break;
      }
      if (moved < bestMove) {
        bestMove = moved;
        best = [probe.x, probe.z, fh];
      }
    }
    if (m === 'car') {
      this.car.speed = 0;
      this.car.setDriverVisible(false);
      this.car.refreshLamps(false);
    }
    if (m === 'unimog') this.unimogSpeed = 0;
    if (m === 'bike') this.bikeSpeed = 0;
    this.mode = 'foot';
    // Face away from the door, then turn slightly back toward the vehicle so the camera frames both
    const [fx, fz, fh] = best!;
    this.placeFoot(fx, fz, fh);
    this.mountHeadlights();
    return true;
  }

  private placeFoot(x: number, z: number, heading: number): void {
    this.footPos.set(x, 0, z);
    this.resolveHorizontalObstacles(this.footPos, 0.42);
    this.footPos.y = getDrivableGroundY(this.footPos.x, this.footPos.z);
    this.footHeading = heading;
    this.footSpeed = 0;
    this.footVelY = 0;
    this.footGrounded = true;
    this.footGroup.visible = true;
    this.syncFootVisuals(0);
  }

  /** Nearest vehicle you could get into from where you stand (on foot), or null. */
  public findNearbyVehicle(scorpionPos: THREE.Vector3, scorpionHeading: number): NearbyVehicle | null {
    if (this.mode !== 'foot') return null;
    const p = this.footPos;
    const opts: NearbyVehicle[] = [];
    // Distance from where you stand to the vehicle's footprint (a rectangle), so long machines can be
    // boarded from anywhere along their side, not only from their centre.
    const push = (
      mode: NearbyVehicle['mode'],
      x: number,
      z: number,
      heading: number,
      halfL: number,
      halfW: number,
      reach: number,
      label: string
    ): void => {
      const dx = p.x - x;
      const dz = p.z - z;
      const along = dx * -Math.sin(heading) + dz * -Math.cos(heading);
      const across = dx * Math.cos(heading) - dz * Math.sin(heading);
      const d = Math.hypot(Math.max(0, Math.abs(along) - halfL), Math.max(0, Math.abs(across) - halfW));
      if (d < reach) opts.push({ mode, dist: d / reach, label });
    };
    push('car', this.car.pos.x, this.car.pos.z, this.car.heading, 2.35, 0.95, 1.8, 'your car');
    push('bike', this.bikePos.x, this.bikePos.z, this.bikeHeading, 0.9, 0.3, 1.4, 'the bike');
    push('unimog', this.unimogPos.x, this.unimogPos.z, this.unimogHeading, 2.6, 1.15, 1.8, 'the Unimog');
    push('scorpion', scorpionPos.x, scorpionPos.z, scorpionHeading, 2.7, 1.3, 2.0, 'the Scorpion');
    // Boat: reachable from the pier end (or the shore) when moored close by
    const dBoat = Math.hypot(p.x - this.boatPos.x, p.z - this.boatPos.z);
    const dPierEnd = Math.hypot(p.x - SEBALD_PIER.westX, p.z - SEBALD_PIER.z);
    if (dBoat < 12) opts.push({ mode: 'boat', dist: dBoat / 12, label: 'the boat' });
    else if (dPierEnd < 10) opts.push({ mode: 'boat', dist: 0.99, label: 'the boat' });
    if (opts.length === 0) return null;
    opts.sort((a, b) => a.dist - b.dist);
    return opts[0];
  }

  /** Called when boarding from the pier while the boat is out on the lake: bring it back to its mooring. */
  public recallBoatToPier(): void {
    const d = Math.hypot(this.footPos.x - this.boatPos.x, this.footPos.z - this.boatPos.z);
    if (d < 12) return;
    this.boatPos.set(SEBALD_PIER.westX - 18, WATER_LEVEL, SEBALD_PIER.z + 14);
    this.boatHeading = Math.PI * 0.5;
    this.boatSpeed = 0;
    this.boatGroup.position.copy(this.boatPos);
    this.boatGroup.rotation.y = this.boatHeading;
  }

  /** Put the parked car / Unimog / bike / walker at a spot without driving them (start of a session). */
  public park(which: 'car' | 'unimog' | 'bike' | 'foot', spot: Spot): void {
    if (which === 'car') {
      this.car.place(spot.x, spot.z, spot.heading);
    } else if (which === 'unimog') {
      this.unimogPos.set(spot.x, getDrivableGroundY(spot.x, spot.z), spot.z);
      this.unimogHeading = spot.heading;
      this.unimogSpeed = 0;
      this.syncUnimogVisuals(0);
    } else if (which === 'bike') {
      this.bikePos.set(spot.x, getDrivableGroundY(spot.x, spot.z), spot.z);
      this.bikeHeading = spot.heading;
      this.bikeSpeed = 0;
      this.bikeLean = 0;
      this.syncBikeVisuals(0);
    } else {
      // Parking the walker means you are the walker: leave whatever you were driving where it is.
      if (this.mode === 'car') this.car.speed = 0;
      this.mode = 'foot';
      this.car.setDriverVisible(false);
      this.car.refreshLamps(false);
      this.placeFoot(spot.x, spot.z, spot.heading);
      this.mountHeadlights();
    }
  }

  /** Where the parked vehicles are (for the minimap). */
  public getParkedPositions(): { car: THREE.Vector3; unimog: THREE.Vector3; bike: THREE.Vector3; boat: THREE.Vector3 } {
    return { car: this.car.pos, unimog: this.unimogPos, bike: this.bikePos, boat: this.boatPos };
  }

  public switchMode(
    next: VehicleMode,
    scorpionPos: THREE.Vector3,
    scorpionHeading: number
  ): { toast: string; spawnPos: THREE.Vector3; spawnHeading: number; moveScorpion?: boolean } {
    this.footOverride?.cancel(); // quill/interiors: leave any interior first
    const prevPos = this.getActivePosition(scorpionPos).clone();
    const prevHeading = this.getActiveHeading(scorpionHeading);
    const wasBoat = this.mode === 'boat';
    const prevMode = this.mode;

    this.mode = next;
    this.footGroup.visible = next === 'foot';
    this.boatGroup.visible = true; // Boat always stays visible on Starnberger See!
    this.car.setDriverVisible(next === 'car');
    this.car.refreshLamps(next === 'car');
    this.mountHeadlights();

    if (next === 'scorpion' && prevMode === 'scorpion') {
      return { toast: 'CLAAS Scorpion 741', spawnPos: scorpionPos.clone(), spawnHeading: scorpionHeading, moveScorpion: false };
    }

    if (next === 'boat') {
      // If boat was parked far away or first time, ensure it's on open water cleanly west of Sebald Pier
      const shore = getShorelineX(this.boatPos.z);
      if (this.boatPos.x > shore - 10) {
        this.boatPos.set(SEBALD_PIER.westX - 18, WATER_LEVEL, SEBALD_PIER.z + 14);
        this.boatHeading = Math.PI * 0.5;
      }
      this.boatSpeed = 0;
      this.boatGroup.position.copy(this.boatPos);
      this.boatGroup.rotation.y = this.boatHeading;
      return {
        toast: 'Electric mahogany launch — cruise Starnberger See!',
        spawnPos: this.boatPos.clone(),
        spawnHeading: this.boatHeading
      };
    }

    // Switching to a land mode (Unimog, Bike, or On-Foot)
    let landX = prevPos.x;
    let landZ = prevPos.z;
    let landH = prevHeading;

    if (wasBoat) {
      // Disembark neatly onto Sebald Pier or nearest dry shore!
      const pierDist = Math.hypot(prevPos.x - SEBALD_PIER.westX, prevPos.z - SEBALD_PIER.z);
      if (pierDist < 280) {
        landX = SEBALD_PIER.eastX + 12;
        landZ = SEBALD_PIER.z;
        landH = -Math.PI / 2;
      } else {
        landX = getShorelineX(prevPos.z) + 12;
        landZ = prevPos.z;
        landH = -Math.PI / 2;
      }
    } else if (next === 'foot') {
      // Step slightly beside the parked vehicle so you never stand inside the cab!
      landX = prevPos.x + Math.cos(prevHeading) * 2.4;
      landZ = prevPos.z - Math.sin(prevHeading) * 2.4;
    }

    if (next === 'scorpion') {
      // Called from another vehicle: bring the Scorpion alongside (main.ts teleports the tractor there)
      const probe = new THREE.Vector3(prevPos.x + Math.cos(landH) * 4.5, 0, prevPos.z - Math.sin(landH) * 4.5);
      if (wasBoat) probe.set(landX, 0, landZ);
      this.resolveHorizontalObstacles(probe, 2.6);
      return { toast: 'CLAAS Scorpion 741', spawnPos: probe, spawnHeading: landH, moveScorpion: true };
    }
    if (next === 'car') {
      const probe = new THREE.Vector3(landX, 0, landZ);
      this.resolveHorizontalObstacles(probe, 1.3);
      this.car.place(probe.x, probe.z, landH);
      return {
        toast: 'Your car',
        spawnPos: this.car.pos.clone(),
        spawnHeading: landH
      };
    }
    if (next === 'unimog') {
      this.unimogPos.set(landX, 0, landZ);
      this.resolveHorizontalObstacles(this.unimogPos, 1.35);
      this.unimogPos.y = getDrivableGroundY(this.unimogPos.x, this.unimogPos.z);
      this.unimogHeading = landH;
      this.unimogSpeed = 0;
      this.syncUnimogVisuals(0);
      return {
        toast: 'Unimog 406 4×4 — Fast 82 km/h Valley Cruiser!',
        spawnPos: this.unimogPos.clone(),
        spawnHeading: landH
      };
    }
    if (next === 'bike') {
      this.bikePos.set(landX, 0, landZ);
      this.resolveHorizontalObstacles(this.bikePos, 0.55);
      this.bikePos.y = getDrivableGroundY(this.bikePos.x, this.bikePos.z);
      this.bikeHeading = landH;
      this.bikeSpeed = 0;
      this.bikeLean = 0;
      this.syncBikeVisuals(0);
      return {
        toast: 'Bavarian Touring Bike — Press [H] to ring the bell!',
        spawnPos: this.bikePos.clone(),
        spawnHeading: landH
      };
    }
    // On-Foot Explorer
    this.footPos.set(landX, 0, landZ);
    this.resolveHorizontalObstacles(this.footPos, 0.42);
    this.footPos.y = getDrivableGroundY(this.footPos.x, this.footPos.z);
    this.footHeading = landH;
    this.footSpeed = 0;
    this.footVelY = 0;
    this.footGrounded = true;
    this.syncFootVisuals(0);
    return {
      toast: 'On-Foot Mode — [WASD] Walk · [Shift] Sprint · [Space] Jump',
      spawnPos: this.footPos.clone(),
      spawnHeading: landH
    };
  }

  public teleportActive(x: number, z: number, heading: number): void {
    this.footOverride?.cancel(); // quill/interiors
    const y = getDrivableGroundY(x, z);
    if (this.mode === 'car') {
      this.car.place(x, z, heading);
    } else if (this.mode === 'unimog') {
      this.unimogPos.set(x, y, z);
      this.unimogHeading = heading;
      this.unimogSpeed = 0;
      this.syncUnimogVisuals(0);
    } else if (this.mode === 'bike') {
      this.bikePos.set(x, y, z);
      this.bikeHeading = heading;
      this.bikeSpeed = 0;
      this.bikeLean = 0;
      this.syncBikeVisuals(0);
    } else if (this.mode === 'foot') {
      this.footPos.set(x, y, z);
      this.footHeading = heading;
      this.footSpeed = 0;
      this.footVelY = 0;
      this.footGrounded = true;
      this.syncFootVisuals(0);
    } else if (this.mode === 'boat') {
      const bx = Math.min(x, getShorelineX(z) - 18);
      this.boatPos.set(bx, WATER_LEVEL, z);
      this.boatHeading = heading;
      this.boatSpeed = 0;
      this.boatGroup.position.copy(this.boatPos);
      this.boatGroup.rotation.y = this.boatHeading;
    }
  }

  public getActivePosition(scorpionPos: THREE.Vector3): THREE.Vector3 {
    if (this.mode === 'car') return this.car.pos;
    if (this.mode === 'unimog') return this.unimogPos;
    if (this.mode === 'bike') return this.bikePos;
    if (this.mode === 'foot') return this.footPos;
    if (this.mode === 'boat') return this.boatPos;
    return scorpionPos;
  }

  public getActiveHeading(scorpionHeading: number): number {
    if (this.mode === 'car') return this.car.heading;
    if (this.mode === 'unimog') return this.unimogHeading;
    if (this.mode === 'bike') return this.bikeHeading;
    if (this.mode === 'foot') return this.footHeading;
    if (this.mode === 'boat') return this.boatHeading;
    return scorpionHeading;
  }

  public getActiveSpeedMs(scorpionSpeedMs: number): number {
    if (this.mode === 'car') return this.car.speed;
    if (this.mode === 'unimog') return this.unimogSpeed;
    if (this.mode === 'bike') return this.bikeSpeed;
    if (this.mode === 'foot') return this.footSpeed;
    if (this.mode === 'boat') return this.boatSpeed;
    return scorpionSpeedMs;
  }

  public getTelemetry(scorpionPos: THREE.Vector3, scorpionHeading: number, scorpionSpeedMs: number): VehicleTelemetry {
    const t = this._telemetry;
    if (this.mode === 'car') {
      t.mode = 'car';
      t.pos = this.car.pos;
      t.heading = this.car.heading;
      t.speedMs = this.car.speed;
      this._eyePos.set(this.car.pos.x, this.car.pos.y + 1.25, this.car.pos.z);
      t.camDist = 7.6;
      t.camHeight = 1.55;
      t.camPitchDefault = 0.2;
      t.label = 'Estate car';
      return t;
    }
    if (this.mode === 'unimog') {
      t.mode = 'unimog';
      t.pos = this.unimogPos;
      t.heading = this.unimogHeading;
      t.speedMs = this.unimogSpeed;
      this._eyePos.set(this.unimogPos.x, this.unimogPos.y + 2.05, this.unimogPos.z);
      t.camDist = 11.5;
      t.camHeight = 2.1;
      t.camPitchDefault = 0.26;
      t.label = 'Unimog 406';
      return t;
    }
    if (this.mode === 'bike') {
      t.mode = 'bike';
      t.pos = this.bikePos;
      t.heading = this.bikeHeading;
      t.speedMs = this.bikeSpeed;
      this._eyePos.set(this.bikePos.x, this.bikePos.y + 1.62, this.bikePos.z);
      t.camDist = 5.8;
      t.camHeight = 1.55;
      t.camPitchDefault = 0.22;
      t.label = 'Touring Bike';
      return t;
    }
    if (this.mode === 'foot') {
      t.mode = 'foot';
      t.pos = this.footPos;
      t.heading = this.footHeading;
      t.speedMs = this.footSpeed;
      this._eyePos.set(this.footPos.x, this.footPos.y + 1.65, this.footPos.z);
      t.camDist = 5.0;
      t.camHeight = 1.55;
      t.camPitchDefault = 0.2;
      t.label = 'On Foot';
      return t;
    }
    if (this.mode === 'boat') {
      t.mode = 'boat';
      t.pos = this.boatPos;
      t.heading = this.boatHeading;
      t.speedMs = this.boatSpeed;
      this._eyePos.set(this.boatPos.x, this.boatPos.y + 1.55, this.boatPos.z);
      t.camDist = 14.0;
      t.camHeight = 2.2;
      t.camPitchDefault = 0.25;
      t.label = 'Electric Launch';
      return t;
    }
    t.mode = 'scorpion';
    t.pos = scorpionPos;
    t.heading = scorpionHeading;
    t.speedMs = scorpionSpeedMs;
    this._eyePos.set(scorpionPos.x, scorpionPos.y + 2.4, scorpionPos.z);
    t.camDist = 15.6;
    t.camHeight = 2.35;
    t.camPitchDefault = 0.31;
    t.label = 'Scorpion 741';
    return t;
  }

  private resolveHorizontalObstacles(pos: THREE.Vector3, radius: number): boolean {
    let hit = false;
    // Keep inside outer terrain bounds softly
    pos.x = THREE.MathUtils.clamp(pos.x, WORLD_MIN_X + 6, WORLD_MAX_X - 6);
    pos.z = THREE.MathUtils.clamp(pos.z, WORLD_MIN_Z + 6, WORLD_MAX_Z - 6);

    // Keep land vehicles out of deep Starnberger See, while clamping smoothly along Sebald Pier rails (no shore snap!)
    const minX = getShorelineX(pos.z) - 2.0;
    const inPierCorridor =
      pos.x <= SEBALD_PIER.eastX + 4 &&
      pos.x >= SEBALD_PIER.westX - 1.5 &&
      Math.abs(pos.z - SEBALD_PIER.z) <= SEBALD_PIER.halfWidth + 3.8;
    if (pos.x < minX) {
      if (inPierCorridor) {
        const zLimit = Math.max(0.5, SEBALD_PIER.halfWidth - radius * 0.7);
        if (pos.z < SEBALD_PIER.z - zLimit) {
          pos.z = SEBALD_PIER.z - zLimit;
          hit = true;
        } else if (pos.z > SEBALD_PIER.z + zLimit) {
          pos.z = SEBALD_PIER.z + zLimit;
          hit = true;
        }
        if (pos.x < SEBALD_PIER.westX + 1.5 + radius) {
          pos.x = SEBALD_PIER.westX + 1.5 + radius;
          hit = true;
        }
      } else {
        pos.x = minX;
        hit = true;
      }
    }

    // Exact rotated local-frame Dairy Barn, SW milk-room wing, NE silos, East equipment & NW slurry tanks collision
    // leaving the 4.5 m North-to-South concrete feed alley (lx ∈ [-8.1, -3.6]) 100% clear!
    const ddx = pos.x - DAIRY_BARN_CENTER.x;
    const ddz = pos.z - DAIRY_BARN_CENTER.z;
    if (Math.abs(ddx) < 55 && Math.abs(ddz) < 44) {
      const dairyRot = -0.01885;
      const cosD = Math.cos(dairyRot);
      const sinD = Math.sin(dairyRot);
      let lx = ddx * cosD - ddz * sinD;
      let lz = ddx * sinD + ddz * cosD;
      let movedLocal = false;

      const pushOutLocalBox = (minXBox: number, maxXBox: number, minZBox: number, maxZBox: number): void => {
        const x0 = minXBox - radius;
        const x1 = maxXBox + radius;
        const z0 = minZBox - radius;
        const z1 = maxZBox + radius;
        if (lx > x0 && lx < x1 && lz > z0 && lz < z1) {
          const pL = lx - x0;
          const pR = x1 - lx;
          const pN = lz - z0;
          const pS = z1 - lz;
          const m = Math.min(pL, pR, pN, pS);
          if (m === pL) lx = x0;
          else if (m === pR) lx = x1;
          else if (m === pN) lz = z0;
          else lz = z1;
          movedLocal = true;
        }
      };

      // Main barn west section (west of feed alley), east section (east of feed alley), SW milk-room wing,
      // NE grain silos, East hay shelter & parked tractor+TMR, NW silage stack & slurry tanks:
      pushOutLocalBox(-13.8, -8.1, -29.8, 29.8); // West cubicle bay
      pushOutLocalBox(-3.6, 13.8, -29.8, 29.8);  // East cubicle bay
      pushOutLocalBox(-13.8, -8.1, 22.0, 36.0);  // SW milk-room wing
      pushOutLocalBox(14.1, 17.8, -29.6, -21.4); // NE grain silos
      pushOutLocalBox(16.1, 19.6, -10.5, -1.5);  // East hay rack
      pushOutLocalBox(15.6, 19.4, 8.2, 18.8);    // Parked green tractor + red TMR mixer
      pushOutLocalBox(-19.5, -15.5, -16.0, -8.0);// NW silage stack
      pushOutLocalBox(-51.5, -24.5, -32.2, -19.0);// NW slurry tanks

      if (movedLocal) {
        pos.x = DAIRY_BARN_CENTER.x + lx * cosD + lz * sinD;
        pos.z = DAIRY_BARN_CENTER.z - lx * sinD + lz * cosD;
        hit = true;
      }
    }

    // Exact rotated OBB collision against all 626 LoD2 buildings & hero landmarks (zero invisible road walls!)
    for (let i = 0; i < this.obstacles.length; i++) {
      const b = this.obstacles[i];
      const dx = pos.x - b.x;
      const dz = pos.z - b.z;
      const maxD = b.boundR + radius;
      if (dx * dx + dz * dz > maxD * maxD) continue;
      // Rotate into OBB local frame (inverse of rotY)
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      const ex = b.hw + radius;
      const ez = b.hd + radius;
      if (Math.abs(lx) >= ex || Math.abs(lz) >= ez) continue;
      const penX = ex - Math.abs(lx);
      const penZ = ez - Math.abs(lz);
      let nlx = lx;
      let nlz = lz;
      if (penX < penZ) {
        nlx = lx >= 0 ? ex : -ex;
      } else {
        nlz = lz >= 0 ? ez : -ez;
      }
      // Rotate back to world space
      pos.x = b.x + nlx * b.cos + nlz * b.sin;
      pos.z = b.z - nlx * b.sin + nlz * b.cos;
      hit = true;
    }
    return hit;
  }

  /** Hide parked vehicles that are far from the camera (cheap distance culling). */
  public cullParked(viewPos: THREE.Vector3): void {
    const far = (p: THREE.Vector3) => Math.hypot(p.x - viewPos.x, p.z - viewPos.z) > PARKED_CULL_DIST;
    this.unimogGroup.visible = this.mode === 'unimog' || !far(this.unimogPos);
    this.bikeGroup.visible = this.mode === 'bike' || !far(this.bikePos);
    this.car.group.visible = this.mode === 'car' || !far(this.car.pos);
  }

  public update(dt: number, elapsed: number, input: ExplorerInput): void {
    const stepDt = Math.min(Math.max(dt, 0), 0.1);
    // Always gently bob the moored wooden boat even when driving on land!
    if (this.mode !== 'boat') {
      this.boatGroup.position.y = WATER_LEVEL + Math.sin(elapsed * 1.6) * 0.06;
      this.boatGroup.rotation.z = Math.sin(elapsed * 1.1) * 0.035;
      this.boatModel?.animate(elapsed, 0, 0);
      this.boatWakeGroup.visible = false;
    }

    if (this.mode === 'car') {
      const impact = this.car.update(stepDt, { throttle: input.throttle, steer: input.steer, handbrake: input.jump }, (p, r) =>
        this.resolveHorizontalObstacles(p, r)
      );
      if (impact > 0) this.onCarImpact?.(impact);
    } else if (this.mode === 'unimog') {
      this.updateUnimog(stepDt, input);
    } else if (this.mode === 'bike') {
      this.updateBike(stepDt, input);
    } else if (this.mode === 'foot') {
      this.updateFoot(stepDt, input);
    } else if (this.mode === 'boat') {
      this.updateBoat(stepDt, elapsed, input);
    }
  }

  private updateUnimog(dt: number, input: ExplorerInput): void {
    const maxFwd = input.boost ? 22.8 : 16.5; // 82 km/h boost / 60 km/h cruise!
    const maxRev = -7.5;
    const accel = input.boost ? 11.5 : 8.2;
    const brakeDecel = 18.0;
    const coastDrag = 3.2;

    if (Math.abs(input.throttle) > 0.05) {
      const braking = input.throttle * this.unimogSpeed < -0.3;
      if (braking) {
        this.unimogSpeed += Math.sign(input.throttle) * brakeDecel * dt;
      } else {
        this.unimogSpeed += input.throttle * accel * dt;
      }
    } else {
      const drop = coastDrag * dt;
      if (Math.abs(this.unimogSpeed) <= drop) this.unimogSpeed = 0;
      else this.unimogSpeed -= Math.sign(this.unimogSpeed) * drop;
    }
    this.unimogSpeed = THREE.MathUtils.clamp(this.unimogSpeed, maxRev, maxFwd);

    const steerRate = THREE.MathUtils.lerp(2.2, 0.92, THREE.MathUtils.clamp(Math.abs(this.unimogSpeed) / 22, 0, 1));
    this.unimogSteer += (input.steer - this.unimogSteer) * Math.min(1, dt * 8);
    if (Math.abs(this.unimogSpeed) > 0.15) {
      const dirSign = this.unimogSpeed >= 0 ? 1 : -1;
      const speedFactor = Math.min(1, Math.abs(this.unimogSpeed) / 3.5);
      this.unimogHeading += this.unimogSteer * steerRate * speedFactor * dirSign * dt;
    }

    const fwdX = -Math.sin(this.unimogHeading);
    const fwdZ = -Math.cos(this.unimogHeading);
    this.unimogPos.x += fwdX * this.unimogSpeed * dt;
    this.unimogPos.z += fwdZ * this.unimogSpeed * dt;
    if (this.resolveHorizontalObstacles(this.unimogPos, 1.35)) {
      this.unimogSpeed *= 0.35;
    }
    this.unimogPos.y = getDrivableGroundY(this.unimogPos.x, this.unimogPos.z);
    this.syncUnimogVisuals(dt);
  }

  private syncUnimogVisuals(dt: number): void {
    this.unimogGroup.position.copy(this.unimogPos);
    // Align cleanly to local terrain slope (pitch & roll) + slight suspension body roll on fast corners!
    const fwdX = -Math.sin(this.unimogHeading);
    const fwdZ = -Math.cos(this.unimogHeading);
    const rightX = Math.cos(this.unimogHeading);
    const rightZ = -Math.sin(this.unimogHeading);
    const yF = getDrivableGroundY(this.unimogPos.x + fwdX * 1.5, this.unimogPos.z + fwdZ * 1.5);
    const yB = getDrivableGroundY(this.unimogPos.x - fwdX * 1.5, this.unimogPos.z - fwdZ * 1.5);
    const yR = getDrivableGroundY(this.unimogPos.x + rightX * 1.0, this.unimogPos.z + rightZ * 1.0);
    const yL = getDrivableGroundY(this.unimogPos.x - rightX * 1.0, this.unimogPos.z - rightZ * 1.0);
    const slopePitch = Math.atan2(yF - yB, 3.0);
    const slopeRoll = Math.atan2(yL - yR, 2.0);
    const turnRoll = -this.unimogSteer * THREE.MathUtils.clamp(this.unimogSpeed / 20, -1, 1) * 0.085;
    this.unimogGroup.rotation.order = 'YXZ';
    this.unimogGroup.rotation.set(slopePitch, this.unimogHeading, slopeRoll + turnRoll);

    const wheelSpin = (this.unimogSpeed * dt) / 0.54;
    for (const w of this.unimogWheels) {
      w.rotation.x -= wheelSpin;
    }
  }

  private updateBike(dt: number, input: ExplorerInput): void {
    const maxFwd = input.boost ? 9.4 : 6.8; // ~34 km/h sprint / ~24 km/h cruise
    const accel = input.boost ? 7.5 : 5.2;
    if (input.throttle > 0.05) {
      this.bikeSpeed += input.throttle * accel * dt;
    } else if (input.throttle < -0.05) {
      if (this.bikeSpeed > 0.2) this.bikeSpeed = Math.max(0, this.bikeSpeed - 12.0 * dt);
      else this.bikeSpeed = Math.max(-2.2, this.bikeSpeed + input.throttle * 3.0 * dt);
    } else {
      const drag = 2.0 * dt;
      if (Math.abs(this.bikeSpeed) <= drag) this.bikeSpeed = 0;
      else this.bikeSpeed -= Math.sign(this.bikeSpeed) * drag;
    }
    this.bikeSpeed = THREE.MathUtils.clamp(this.bikeSpeed, -2.2, maxFwd);

    this.bikeSteer += (input.steer - this.bikeSteer) * Math.min(1, dt * 10);
    const speedNorm = Math.min(1, Math.abs(this.bikeSpeed) / 2.2);
    const turnRate = THREE.MathUtils.lerp(2.7, 1.55, THREE.MathUtils.clamp(Math.abs(this.bikeSpeed) / 9, 0, 1));
    if (Math.abs(this.bikeSpeed) > 0.1) {
      this.bikeHeading += this.bikeSteer * turnRate * speedNorm * (this.bikeSpeed >= 0 ? 1 : -1) * dt;
    } else if (Math.abs(input.steer) > 0.1) {
      // Allow pivoting handlebars while standing
      this.bikeHeading += input.steer * 1.4 * dt;
    }

    const targetLean = this.bikeSteer * THREE.MathUtils.clamp(this.bikeSpeed / 8.5, -0.5, 1) * 0.34;
    this.bikeLean += (targetLean - this.bikeLean) * Math.min(1, dt * 8);

    const fwdX = -Math.sin(this.bikeHeading);
    const fwdZ = -Math.cos(this.bikeHeading);
    this.bikePos.x += fwdX * this.bikeSpeed * dt;
    this.bikePos.z += fwdZ * this.bikeSpeed * dt;
    if (this.resolveHorizontalObstacles(this.bikePos, 0.55)) {
      this.bikeSpeed *= 0.25;
    }
    this.bikePos.y = getDrivableGroundY(this.bikePos.x, this.bikePos.z);
    this.syncBikeVisuals(dt);
  }

  private syncBikeVisuals(dt: number): void {
    this.bikeGroup.position.copy(this.bikePos);
    const fwdX = -Math.sin(this.bikeHeading);
    const fwdZ = -Math.cos(this.bikeHeading);
    const yF = getDrivableGroundY(this.bikePos.x + fwdX * 0.8, this.bikePos.z + fwdZ * 0.8);
    const yB = getDrivableGroundY(this.bikePos.x - fwdX * 0.8, this.bikePos.z - fwdZ * 0.8);
    const slopePitch = Math.atan2(yF - yB, 1.6);
    this.bikeGroup.rotation.order = 'YXZ';
    this.bikeGroup.rotation.set(slopePitch, this.bikeHeading, 0);
    this.bikeBodyTilt.rotation.z = this.bikeLean;

    const wheelSpin = (this.bikeSpeed * dt) / 0.36;
    for (const w of this.bikeWheels) w.rotation.x -= wheelSpin;
    if (Math.abs(this.bikeSpeed) > 0.15) {
      this.bikePedalPhase += this.bikeSpeed * dt * 2.4;
      this.bikeLegs[0].rotation.x = Math.sin(this.bikePedalPhase) * 0.52;
      this.bikeLegs[1].rotation.x = -Math.sin(this.bikePedalPhase) * 0.52;
    } else {
      this.bikeLegs[0].rotation.x *= 0.85;
      this.bikeLegs[1].rotation.x *= 0.85;
    }
  }

  private updateFoot(dt: number, input: ExplorerInput): void {
    // Turn smoothly with A/D, walk/sprint forward/back with W/S, jump with Space!
    this.footHeading += input.steer * 2.6 * dt;
    const maxSpd = input.boost ? 5.2 : 2.3; // ~18.7 km/h brisk jog / ~8.3 km/h walk
    const targetSpd = input.throttle * maxSpd;
    this.footSpeed += (targetSpd - this.footSpeed) * Math.min(1, dt * 12);

    const fwdX = -Math.sin(this.footHeading);
    const fwdZ = -Math.cos(this.footHeading);
    this.footPos.x += fwdX * this.footSpeed * dt;
    this.footPos.z += fwdZ * this.footSpeed * dt;
    const ov = this.footOverride; // quill/interiors: indoor floor & walls replace the outdoor world
    if (ov) ov.resolve(this.footPos, 0.32);
    else this.resolveHorizontalObstacles(this.footPos, 0.42);

    const groundY = ov ? ov.groundY(this.footPos.x, this.footPos.z) : getDrivableGroundY(this.footPos.x, this.footPos.z);
    if (input.jump && this.footGrounded) {
      this.footVelY = 6.2;
      this.footGrounded = false;
    }
    if (!this.footGrounded) {
      this.footVelY -= 16.5 * dt;
      this.footPos.y += this.footVelY * dt;
      if (this.footPos.y <= groundY) {
        this.footPos.y = groundY;
        this.footVelY = 0;
        this.footGrounded = true;
      }
    } else {
      this.footPos.y = groundY;
    }
    this.syncFootVisuals(dt);
  }

  private syncFootVisuals(dt: number): void {
    this.footGroup.position.copy(this.footPos);
    this.footGroup.rotation.set(0, this.footHeading, 0);
    if (Math.abs(this.footSpeed) > 0.15 && this.footGrounded) {
      this.footWalkPhase += Math.abs(this.footSpeed) * dt * 3.2;
      const sw = Math.sin(this.footWalkPhase) * 0.65;
      this.footLimbs.leftLeg.rotation.x = sw;
      this.footLimbs.rightLeg.rotation.x = -sw;
      this.footLimbs.leftArm.rotation.x = -sw * 0.75;
      this.footLimbs.rightArm.rotation.x = sw * 0.75;
    } else {
      this.footLimbs.leftLeg.rotation.x *= 0.82;
      this.footLimbs.rightLeg.rotation.x *= 0.82;
      this.footLimbs.leftArm.rotation.x *= 0.82;
      this.footLimbs.rightArm.rotation.x *= 0.82;
    }
  }

  private updateBoat(dt: number, elapsed: number, input: ExplorerInput): void {
    const maxFwd = input.boost ? 13.5 : 9.2; // ~48 km/h full throttle / ~33 km/h cruise
    const maxRev = -3.8;
    if (Math.abs(input.throttle) > 0.05) {
      this.boatSpeed += input.throttle * (input.boost ? 6.8 : 4.6) * dt;
    } else {
      const drag = 1.9 * dt;
      if (Math.abs(this.boatSpeed) <= drag) this.boatSpeed = 0;
      else this.boatSpeed -= Math.sign(this.boatSpeed) * drag;
    }
    this.boatSpeed = THREE.MathUtils.clamp(this.boatSpeed, maxRev, maxFwd);

    this.boatSteer += (input.steer - this.boatSteer) * Math.min(1, dt * 4.5);
    const turnAbility = 0.45 + Math.min(1, Math.abs(this.boatSpeed) / 4.0) * 0.85;
    this.boatHeading += this.boatSteer * turnAbility * (this.boatSpeed >= -0.1 ? 1 : -1) * dt;

    const fwdX = -Math.sin(this.boatHeading);
    const fwdZ = -Math.cos(this.boatHeading);
    this.boatPos.x += fwdX * this.boatSpeed * dt;
    this.boatPos.z += fwdZ * this.boatSpeed * dt;

    // Keep smoothly on Starnberger See water (west of shoreline & inside lake bounds)
    const maxWaterX = getShorelineX(this.boatPos.z) - 8.5;
    if (this.boatPos.x > maxWaterX) {
      this.boatPos.x = maxWaterX;
      this.boatSpeed *= 0.45;
    }
    this.boatPos.x = THREE.MathUtils.clamp(this.boatPos.x, WORLD_MIN_X + 20, maxWaterX);
    this.boatPos.z = THREE.MathUtils.clamp(this.boatPos.z, WORLD_MIN_Z + 20, WORLD_MAX_Z - 20);
    this.boatPos.y = WATER_LEVEL + Math.sin(elapsed * 2.2) * 0.07;

    // Realistic boat bow rise on plane + gentle banking roll into turns!
    const bowRise = THREE.MathUtils.clamp(this.boatSpeed / 14, -0.04, 0.14);
    const bankRoll = this.boatSteer * THREE.MathUtils.clamp(this.boatSpeed / 12, -0.5, 1) * 0.22;
    this.boatGroup.position.copy(this.boatPos);
    this.boatGroup.rotation.order = 'YXZ';
    this.boatGroup.rotation.set(bowRise + Math.sin(elapsed * 1.9) * 0.02, this.boatHeading, bankRoll);
    this.boatModel?.animate(elapsed, this.boatSpeed, this.boatSteer);

    const spdAbs = Math.abs(this.boatSpeed);
    this.boatWakeGroup.visible = spdAbs > 0.8;
    if (this.boatWakeGroup.visible) {
      // Keep wake riding flat ON TOP of Starnberger See water plane right behind stern (unaffected by bowRise!)
      const sternX = this.boatPos.x + Math.sin(this.boatHeading) * 2.7;
      const sternZ = this.boatPos.z + Math.cos(this.boatHeading) * 2.7;
      this.boatWakeGroup.position.set(sternX, WATER_LEVEL + 0.14, sternZ);
      this.boatWakeGroup.rotation.set(0, this.boatHeading, 0);
      const lenScale = 0.5 + spdAbs * 0.14;
      const widScale = 0.78 + spdAbs * 0.055;
      this.boatWakeGroup.scale.set(widScale, 1, lenScale);
      const op = THREE.MathUtils.clamp(spdAbs / 11, 0.22, 0.65);
      for (const wm of this.boatWakeMats) {
        wm.opacity = op;
      }
    }
  }

  // =========================================================================
  // STYLIZED BAVARIAN VEHICLE MESH BUILDERS
  // =========================================================================
  private buildUnimogMesh(): void {
    const greenCab = new THREE.MeshStandardMaterial({ color: 0x3b6334, roughness: 0.48, metalness: 0.2 });
    const darkChassis = new THREE.MeshStandardMaterial({ color: 0x26292d, roughness: 0.75, metalness: 0.4 });
    const bedWood = new THREE.MeshStandardMaterial({ color: 0x875e38, roughness: 0.88 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x8eb8d6, roughness: 0.15, metalness: 0.25, transparent: true, opacity: 0.72 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.9 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xd9481e, roughness: 0.45, metalness: 0.25 });
    const tailRed = new THREE.MeshStandardMaterial({ color: 0xcc2218, emissive: 0x991108, emissiveIntensity: 0.45 });
    this.unimogHeadlightMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffe4a0, emissiveIntensity: 0.2 });

    // Heavy ladder chassis & bumpers
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.42, 4.35), darkChassis);
    frame.position.set(0, 0.72, 0);
    frame.castShadow = true;
    this.unimogGroup.add(frame);

    // Classic snub-nose Unimog 406 green cab (forward = -Z)
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.82, 1.05), greenCab);
    nose.position.set(0, 1.32, -1.62);
    nose.castShadow = true;
    this.unimogGroup.add(nose);

    const cabLower = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.86, 1.45), greenCab);
    cabLower.position.set(0, 1.35, -0.45);
    cabLower.castShadow = true;
    this.unimogGroup.add(cabLower);

    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.74, 1.36), glass);
    cabGlass.position.set(0, 2.1, -0.45);
    this.unimogGroup.add(cabGlass);

    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.14, 1.52), greenCab);
    cabRoof.position.set(0, 2.52, -0.45);
    cabRoof.castShadow = true;
    this.unimogGroup.add(cabRoof);

    // Tall vertical exhaust stack behind cab
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.75, 8), darkChassis);
    exhaust.position.set(-1.02, 1.9, 0.22);
    this.unimogGroup.add(exhaust);

    // Wooden drop-side farm flatbed + slatted rails, rear bumper, roof beacon & spare hay bale!
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.56, 1.98), bedWood);
    bed.position.set(0, 1.22, 1.22);
    bed.castShadow = true;
    this.unimogGroup.add(bed);
    // Steel corner stakes & horizontal side rail accents
    const railMat = new THREE.MeshStandardMaterial({ color: 0x6b4726, roughness: 0.85 });
    for (const sx of [-1.03, 1.03]) {
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 1.96), railMat);
      sideRail.position.set(sx, 1.62, 1.22);
      this.unimogGroup.add(sideRail);
    }
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.16, 0.14), darkChassis);
    rearBumper.position.set(0, 0.72, 2.22);
    this.unimogGroup.add(rearBumper);
    // Amber rotating work beacon on cab roof + twin side mirrors + front grille bar
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.11, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: 0xffa010, emissive: 0xff8000, emissiveIntensity: 0.65 })
    );
    beacon.position.set(0.55, 2.68, -0.45);
    this.unimogGroup.add(beacon);
    for (const sx of [-1.12, 1.12]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.14), darkChassis);
      mirror.position.set(sx, 2.02, -0.92);
      this.unimogGroup.add(mirror);
    }
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.06), darkChassis);
    grille.position.set(0, 1.32, -2.16);
    this.unimogGroup.add(grille);

    const hayLoad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.54, 0.54, 1.24, 12),
      new THREE.MeshStandardMaterial({ color: 0xcba64c, roughness: 0.94 })
    );
    hayLoad.rotation.z = Math.PI / 2;
    hayLoad.position.set(0, 1.7, 1.24);
    this.unimogGroup.add(hayLoad);

    // Round headlights & working spotlights
    for (const sx of [-0.72, 0.72]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 10), this.unimogHeadlightMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(sx, 1.25, -2.16);
      this.unimogGroup.add(lamp);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.06), tailRed);
      tail.position.set(sx, 0.85, 2.2);
      this.unimogGroup.add(tail);

      const sl = new THREE.SpotLight(0xfff0c8, 0, 38, Math.PI / 4, 0.45, 1.4);
      sl.position.set(sx, 1.3, -2.1);
      const tgt = new THREE.Object3D();
      tgt.position.set(sx, 0.2, -16);
      this.unimogGroup.add(sl, tgt);
      sl.target = tgt;
      this.unimogHeadlights.push(sl);
    }

    // 4 rugged 4x4 portal-axle wheels
    const wheelGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.36, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.39, 10);
    rimGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [-1.02, -1.35],
      [1.02, -1.35],
      [-1.02, 1.32],
      [1.02, 1.32]
    ]) {
      const wg = new THREE.Group();
      wg.position.set(wx, 0.54, wz);
      const tire = new THREE.Mesh(wheelGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      wg.add(tire, rim);
      this.unimogGroup.add(wg);
      this.unimogWheels.push(wg);
    }
  }

  private buildBikeMesh(): void {
    this.bikeGroup.add(this.bikeBodyTilt);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1d7a8a, roughness: 0.35, metalness: 0.45 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.3, metalness: 0.8 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.88 });
    const wicker = new THREE.MeshStandardMaterial({ color: 0xb58648, roughness: 0.9 });
    const jacket = new THREE.MeshStandardMaterial({ color: 0x2d6b3c, roughness: 0.8 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2c59d, roughness: 0.75 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0xe8d028, roughness: 0.4 });

    // Wheels (torus tire + center hub)
    const wheelGeo = new THREE.TorusGeometry(0.34, 0.045, 7, 16);
    wheelGeo.rotateY(Math.PI / 2);
    for (const wz of [-0.62, 0.58]) {
      const wg = new THREE.Group();
      wg.position.set(0, 0.36, wz);
      const tire = new THREE.Mesh(wheelGeo, tireMat);
      tire.castShadow = true;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8), chrome);
      hub.rotation.z = Math.PI / 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.64, 0.02), chrome);
      wg.add(tire, hub, spoke);
      this.bikeBodyTilt.add(wg);
      this.bikeWheels.push(wg);
    }

    // Steel bicycle frame, handlebars & front wicker basket!
    const topTube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.88, 6), frameMat);
    topTube.rotation.x = Math.PI / 2;
    topTube.position.set(0, 0.78, -0.06);
    const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.72, 6), frameMat);
    seatPost.position.set(0, 0.65, 0.28);
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.78, 6), frameMat);
    fork.rotation.x = 0.22;
    fork.position.set(0, 0.68, -0.54);
    const bars = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 6), chrome);
    bars.rotation.z = Math.PI / 2;
    bars.position.set(0, 1.04, -0.46);
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.24), wicker);
    basket.position.set(0, 0.94, -0.66);
    this.bikeBodyTilt.add(topTube, seatPost, fork, bars, basket);

    // Charming cyclist sitting on saddle with animated pedaling legs!
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), jacket);
    torso.position.set(0, 1.24, 0.14);
    torso.rotation.x = -0.32;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), skin);
    head.position.set(0, 1.64, 0.02);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), helmetMat);
    helmet.position.set(0, 1.67, 0.02);
    // Explore workstream: the rider is its own group so a parked bike stands empty; dressed like the walker
    this.bikeRider.add(torso, head, helmet);
    this.bikeBodyTilt.add(this.bikeRider);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.48, 0.11), jacket);
      arm.position.set(side * 0.26, 1.22, -0.2);
      arm.rotation.x = -1.05;
      this.bikeRider.add(arm);

      const legPivot = new THREE.Group();
      legPivot.position.set(side * 0.14, 0.95, 0.22);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.58, 0.14), pants);
      leg.position.set(0, -0.26, -0.08);
      legPivot.add(leg);
      this.bikeRider.add(legPivot);
      this.bikeLegs[side < 0 ? 0 : 1] = legPivot;
    }
  }

  private buildFootMesh(): void {
    const jacket = new THREE.MeshStandardMaterial({ color: 0x2d6b3c, roughness: 0.82 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2c59d, roughness: 0.75 });
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x523b26, roughness: 0.88 });
    const packMat = new THREE.MeshStandardMaterial({ color: 0xc95e28, roughness: 0.85 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.28), jacket);
    torso.position.y = 1.06;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), skin);
    head.position.y = 1.56;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.04, 10), hatMat);
    brim.position.y = 1.68;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.14, 10), hatMat);
    crown.position.y = 1.76;
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.18), packMat);
    pack.position.set(0, 1.1, 0.22); // Back is +Z because forward is -Z!
    this.footGroup.add(torso, head, brim, crown, pack);

    const makeLimb = (w: number, h: number, mat: THREE.Material, x: number, y: number): THREE.Group => {
      const p = new THREE.Group();
      p.position.set(x, y, 0);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mat);
      m.position.y = -h * 0.45;
      m.castShadow = true;
      p.add(m);
      this.footGroup.add(p);
      return p;
    };

    this.footLimbs = {
      leftLeg: makeLimb(0.16, 0.68, pants, -0.13, 0.74),
      rightLeg: makeLimb(0.16, 0.68, pants, 0.13, 0.74),
      leftArm: makeLimb(0.14, 0.56, jacket, -0.32, 1.32),
      rightArm: makeLimb(0.14, 0.56, jacket, 0.32, 1.32)
    };
  }

  private buildBoatMesh(): void {
    // Classic varnished-mahogany electric launch (private motorboats on Starnberger See must be electric)
    this.boatModel = buildElectricLaunch();
    this.boatLampMat = this.boatModel.lampMat;
    const wakeTex = createWakeFoamTexture();

    // Clean flat foamy V-wake trailing strictly BEHIND the stern (+Z), lifted just above water bob!
    this.boatWakeGroup.position.set(0, 0.22, 2.75);
    this.boatWakeGroup.visible = false;
    this.boatWakeMats = [];
    const wakeLeftMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff, map: wakeTex, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide });
    const wakeRightMat = wakeLeftMat.clone();
    const wakeCenterMat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: wakeTex, transparent: true, opacity: 0.48, depthWrite: false, side: THREE.DoubleSide });
    this.boatWakeMats.push(wakeLeftMat, wakeRightMat, wakeCenterMat);

    // Left & right angled V-wake arms extending backward (+Z)
    for (const side of [-1, 1]) {
      const armGeo = new THREE.PlaneGeometry(0.65, 8.2);
      armGeo.rotateX(-Math.PI / 2);
      const arm = new THREE.Mesh(armGeo, side < 0 ? wakeLeftMat : wakeRightMat);
      arm.position.set(side * 1.55, 0, 3.8);
      arm.rotation.y = side * 0.28;
      arm.renderOrder = 2;
      this.boatWakeGroup.add(arm);
    }
    const propWashGeo = new THREE.PlaneGeometry(0.88, 6.2);
    propWashGeo.rotateX(-Math.PI / 2);
    const propWash = new THREE.Mesh(propWashGeo, wakeCenterMat);
    propWash.position.set(0, 0.02, 3.1);
    propWash.renderOrder = 2;
    this.boatWakeGroup.add(propWash);

    this.boatGroup.add(this.boatModel.group);
  }
}
