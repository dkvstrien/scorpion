import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DAIRY_BARN_CENTER, getDrivableGroundY, getTerrainHeight, REAL_SPOTS } from './terrain';
import type { ExplorerVehicleManager } from './vehicles';
import { canvasTex, glowSprite, InteriorRoom } from './interiors/kit';
import { buildGaststube } from './interiors/gasthaus';
import { buildChurchInterior } from './interiors/church';
import { buildEdekaInterior } from './interiors/edeka';
import { buildMilkRoom } from './interiors/milkroom';
import { DAIRY_BARN_HALF_W, DAIRY_BARN_LEN, DAIRY_BARN_ROT_Y } from './dairyBarn';

/**
 * Walk-in interiors (quill/interiors workstream).
 *
 * On foot, walk up to a marked door and press [E]: the screen fades, and you are inside a
 * hand-built room that lives in its own THREE.Scene (so none of the ~1,700 outdoor draw calls
 * are paid while inside). The room is placed at the real building's position and orientation,
 * so the minimap, location name and discoveries keep working. Press [E] at the door to leave.
 */

export type InteriorId = 'altwirt' | 'church' | 'edeka' | 'milkroom';

interface DoorDef {
  id: InteriorId;
  title: string;
  subtitle: string;
  /** Point on the outside face of the doorway (world). */
  x: number;
  z: number;
  /** Rotation of the room's local frame: local -Z (into the room) maps to world inward direction. */
  yaw: number;
  build: () => InteriorRoom;
  /** Whether to add a small door/shopfront model to the main scene (buildings without a modelled door). */
  facade?: 'shopfront' | 'steelDoor';
  signText: string;
  signSub: string;
}

export interface InteriorCameraState {
  yawOffset: number;
  pitch: number;
  dist: number;
  mode: 'chase' | 'cab' | 'boom';
}

const ALT_X = REAL_SPOTS.muensingAltwirt.x + 2;
const ALT_Z = REAL_SPOTS.muensingAltwirt.z + 4;
const CHURCH_X = REAL_SPOTS.muensingChurch.x;
const CHURCH_Z = REAL_SPOTS.muensingChurch.z;

// EDEKA: west face of the real LoD2 store hall (collider 1600.9, 932.5, 18.5 x 19.4, rot -1.463)
const EDEKA_ROT = -1.463;
const EDEKA_DOOR = (() => {
  const cx = 1600.9;
  const cz = 932.5;
  // local +Z face (half depth 9.7) + 3.0 m along local X
  const zx = Math.sin(EDEKA_ROT);
  const zz = Math.cos(EDEKA_ROT);
  const xx = Math.cos(EDEKA_ROT);
  const xz = -Math.sin(EDEKA_ROT);
  return { x: cx + zx * 9.72 + xx * 3.0, z: cz + zz * 9.72 + xz * 3.0 };
})();

// Weipertshausen dairy barn: the tall glazed double door on the east face of the white SE block
// (dairyBarn.ts: eastX = DAIRY_BARN_HALF_W + 0.29, zFromSouth(8.8)). Local -Z (into the room) points west.
const MILK_YAW = DAIRY_BARN_ROT_Y + Math.PI / 2;
const MILK_DOOR = (() => {
  const lx = DAIRY_BARN_HALF_W + 0.32;
  const lz = DAIRY_BARN_LEN * 0.5 - 8.8;
  const c = Math.cos(DAIRY_BARN_ROT_Y);
  const s = Math.sin(DAIRY_BARN_ROT_Y);
  return { x: DAIRY_BARN_CENTER.x + lx * c + lz * s, z: DAIRY_BARN_CENTER.z - lx * s + lz * c };
})();

const DOORS: DoorDef[] = [
  {
    id: 'altwirt',
    title: 'Gasthaus Zum Altwirt',
    subtitle: 'Gaststube · Münsing',
    x: ALT_X,
    z: ALT_Z - 5.62,
    yaw: Math.PI,
    build: buildGaststube,
    signText: 'Gaststube',
    signSub: 'Herzlich willkommen'
  },
  {
    id: 'church',
    title: 'St. Mariä Himmelfahrt',
    subtitle: 'Pfarrkirche · Münsing',
    x: CHURCH_X - 10.55,
    z: CHURCH_Z,
    yaw: -Math.PI / 2,
    build: buildChurchInterior,
    signText: 'Pfarrkirche',
    signSub: 'St. Mariä Himmelfahrt'
  },
  {
    id: 'edeka',
    title: 'EDEKA',
    subtitle: 'Village shop · Münsing',
    x: EDEKA_DOOR.x,
    z: EDEKA_DOOR.z,
    yaw: EDEKA_ROT,
    build: buildEdekaInterior,
    facade: 'shopfront',
    signText: 'EDEKA',
    signSub: 'Markt · Münsing'
  },
  {
    id: 'milkroom',
    title: 'Milking Robot Room',
    subtitle: 'Dairy Farm · Weipertshausen',
    x: MILK_DOOR.x,
    z: MILK_DOOR.z,
    yaw: MILK_YAW,
    build: buildMilkRoom,
    signText: 'Melkroboter',
    signSub: 'Milking robot · please close the door'
  }
];

const ENTER_RADIUS = 3.0;
const EXIT_RADIUS = 1.7;
const FADE_MS = 380;

interface DoorRuntime {
  def: DoorDef;
  groundY: number;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  marker: THREE.Group;
}

interface ActiveState {
  door: DoorRuntime;
  room: InteriorRoom;
  scene: THREE.Scene;
  cos: number;
  sin: number;
}

export class InteriorManager {
  private doors: DoorRuntime[] = [];
  private rooms = new Map<InteriorId, { room: InteriorRoom; scene: THREE.Scene }>();
  private active: ActiveState | null = null;
  private busy = false;
  private night = 0;
  private envTex: THREE.Texture | null = null;

  private promptEl: HTMLDivElement;
  private fadeEl: HTMLDivElement;
  private titleEl: HTMLDivElement;
  private promptKey = '';

  private readonly _tmp = new THREE.Vector3();
  private readonly _camPos = new THREE.Vector3();
  private readonly _look = new THREE.Vector3();
  private smoothCam = new THREE.Vector3();
  private smoothLook = new THREE.Vector3();
  private camInit = false;

  constructor(
    private mainScene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    private camera: THREE.PerspectiveCamera,
    private vehicles: ExplorerVehicleManager,
    private hooks: { onExit: () => void; toast: (msg: string) => void }
  ) {
    injectStyles();
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'ix-prompt hidden';
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'ix-fade';
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'ix-title';
    document.body.append(this.fadeEl, this.titleEl, this.promptEl);
    for (const def of DOORS) this.doors.push(this.buildDoorMarker(def));
  }

  // ------------------------------------------------------------------ public API

  get isInside(): boolean {
    return this.active !== null;
  }

  get activeId(): InteriorId | null {
    return this.active ? this.active.door.def.id : null;
  }

  /** The scene to render this frame. */
  renderScene(main: THREE.Scene): THREE.Scene {
    return this.active ? this.active.scene : main;
  }

  setDaylight(night: number): void {
    this.night = night;
    for (const r of this.rooms.values()) r.room.setDaylight(night);
  }

  /** [E] pressed (or gamepad A on foot). Returns true when it did something. */
  tryInteract(): boolean {
    if (this.busy) return false;
    if (this.vehicles.mode !== 'foot') return false;
    const p = this.vehicles.getActivePosition(this._tmp);
    if (this.active) {
      const l = this.toLocal(p.x, p.z);
      const ex = this.active.room.exit;
      if (Math.hypot(l.x - ex.x, l.z - ex.z) < EXIT_RADIUS) {
        void this.exit();
        return true;
      }
      for (const h of this.active.room.hotspots) {
        if (Math.hypot(l.x - h.x, l.z - h.z) < h.radius) {
          const msg = h.action();
          if (msg) this.hooks.toast(msg);
          return true;
        }
      }
      return false;
    }
    const d = this.nearestDoor(p.x, p.z);
    if (d && d.dist < ENTER_RADIUS) {
      void this.enter(d.door.def.id);
      return true;
    }
    return false;
  }

  /** Per-frame update (prompts, markers, room animation). */
  update(dt: number, elapsed: number): void {
    const p = this.vehicles.getActivePosition(this._tmp);
    if (this.active) {
      const l = this.toLocal(p.x, p.z);
      this.active.room.update(dt, elapsed, new THREE.Vector3(l.x, p.y - this.active.door.groundY, l.z));
      let msg = '';
      const ex = this.active.room.exit;
      if (Math.hypot(l.x - ex.x, l.z - ex.z) < EXIT_RADIUS) {
        msg = `<kbd>E</kbd> Go outside`;
      } else {
        for (const h of this.active.room.hotspots) {
          if (Math.hypot(l.x - h.x, l.z - h.z) < h.radius) {
            msg = `<kbd>E</kbd> ${h.label}`;
            break;
          }
        }
      }
      this.setPrompt(this.busy ? '' : msg);
      return;
    }

    // Outside: door markers glow when you are near on foot; prompt to enter.
    const onFoot = this.vehicles.mode === 'foot';
    let msg = '';
    for (const d of this.doors) {
      const dist = Math.hypot(p.x - d.def.x, p.z - d.def.z);
      const near = dist < 40;
      d.marker.visible = dist < 600;
      d.ring.visible = near;
      if (near) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2);
        const closeness = THREE.MathUtils.clamp(1 - dist / 40, 0, 1);
        d.ringMat.opacity = (onFoot ? 0.35 + pulse * 0.35 : 0.2) * (0.35 + closeness * 0.65);
        const s = 1 + pulse * 0.08;
        d.ring.scale.set(s, s, s);
      }
    }
    const nd = this.nearestDoor(p.x, p.z);
    if (nd) {
      if (onFoot && nd.dist < ENTER_RADIUS) {
        msg = `<kbd>E</kbd> Enter ${nd.door.def.title}`;
      } else if (!onFoot && nd.dist < 14 && this.vehicles.mode !== 'boat') {
        msg = `<kbd>4</kbd> Get out and walk to go inside ${nd.door.def.title}`;
      }
    }
    this.setPrompt(this.busy ? '' : msg);
  }

  /** Inside: drive the camera. Returns true when it handled the camera this frame. */
  updateCamera(dt: number, cam: InteriorCameraState): boolean {
    if (!this.active) {
      this.camInit = false;
      return false;
    }
    const a = this.active;
    const p = this.vehicles.getActivePosition(this._tmp);
    const heading = this.vehicles.getActiveHeading(0);
    const l = this.toLocal(p.x, p.z);
    const localHeading = heading - a.door.def.yaw;
    const floorY = a.door.groundY;
    const py = p.y - floorY;
    const b = a.room.bounds;
    const ceil = a.room.ceiling;

    let cx: number;
    let cy: number;
    let cz: number;
    let lx: number;
    let ly: number;
    let lz: number;
    if (cam.mode === 'cab') {
      this.vehicles.footGroup.visible = false;
      cx = l.x;
      cy = py + 1.62;
      cz = l.z;
      lx = l.x - Math.sin(localHeading) * 4;
      ly = cy - 0.15;
      lz = l.z - Math.cos(localHeading) * 4;
    } else {
      const dist = THREE.MathUtils.clamp(cam.dist * 0.5, 2.6, 4.4);
      const pitch = THREE.MathUtils.clamp(cam.pitch, 0.12, 0.6);
      const ang = localHeading + cam.yawOffset;
      const horiz = Math.cos(pitch) * dist;
      cx = l.x + Math.sin(ang) * horiz;
      cz = l.z + Math.cos(ang) * horiz;
      cy = py + 1.45 + Math.sin(pitch) * dist;
      // Keep inside the room, pulling in along the view ray if needed
      const m = 0.25;
      const pivotY = py + 1.5;
      let t = 1;
      const dx = cx - l.x;
      const dz = cz - l.z;
      if (cx < b.minX + m) t = Math.min(t, (b.minX + m - l.x) / dx);
      if (cx > b.maxX - m) t = Math.min(t, (b.maxX - m - l.x) / dx);
      if (cz < b.minZ + m) t = Math.min(t, (b.minZ + m - l.z) / dz);
      if (cz > -m) t = Math.min(t, (-m - l.z) / dz);
      t = THREE.MathUtils.clamp(t, 0.12, 1);
      cx = l.x + dx * t;
      cz = l.z + dz * t;
      cy = pivotY + (cy - pivotY) * t;
      // Backed against a wall: rise and look down over the shoulder instead of staring at the back of the head
      const squeeze = THREE.MathUtils.clamp((0.75 - t) / 0.55, 0, 1);
      cy += squeeze * 0.9;
      cy = Math.min(cy, (a.room.cameraCeiling ? a.room.cameraCeiling(cx, cz) : ceil) - 0.25);
      lx = l.x - Math.sin(localHeading) * (1.2 + squeeze * 1.6);
      lz = l.z - Math.cos(localHeading) * (1.2 + squeeze * 1.6);
      ly = py + 1.35 - squeeze * 0.5;
      this.vehicles.footGroup.visible = t * horiz > 0.75;
    }
    const w = this.toWorld(cx, cz);
    this._camPos.set(w.x, cy + floorY, w.z);
    const lw = this.toWorld(lx, lz);
    this._look.set(lw.x, ly + floorY, lw.z);
    if (!this.camInit || cam.mode === 'cab') {
      this.smoothCam.copy(this._camPos);
      this.smoothLook.copy(this._look);
      this.camInit = true;
    } else {
      this.smoothCam.lerp(this._camPos, Math.min(1, dt * 9));
      this.smoothLook.lerp(this._look, Math.min(1, dt * 10));
    }
    this.camera.position.copy(this.smoothCam);
    this.camera.lookAt(this.smoothLook);
    return true;
  }

  async enter(id: InteriorId): Promise<void> {
    if (this.busy || this.active) return;
    const door = this.doors.find((d) => d.def.id === id);
    if (!door) return;
    this.busy = true;
    await this.fade(true);
    if (this.vehicles.mode !== 'foot') {
      // Harness or menu entered from a vehicle: nothing to do; switching is main.ts's job.
    }
    const entry = this.getRoom(door);
    const c = Math.cos(door.def.yaw);
    const s = Math.sin(door.def.yaw);
    this.active = { door, room: entry.room, scene: entry.scene, cos: c, sin: s };
    entry.scene.add(this.vehicles.footGroup);
    this.vehicles.footOverride = {
      groundY: (x, z) => this.groundYAt(x, z),
      resolve: (pos, r) => this.resolveLocal(pos, r),
      cancel: () => this.cancel()
    };
    const sp = entry.room.spawn;
    const w = this.toWorld(sp.x, sp.z);
    this.vehicles.placeFootExact(w.x, door.groundY + this.platformY(sp.x, sp.z), w.z, sp.heading + door.def.yaw);
    this.camInit = false;
    try {
      this.renderer.compile(entry.scene, this.camera);
    } catch {
      // compile is an optimisation only
    }
    this.showTitle(door.def.title, door.def.subtitle);
    await wait(120);
    await this.fade(false);
    this.busy = false;
  }

  async exit(): Promise<void> {
    if (this.busy || !this.active) return;
    this.busy = true;
    await this.fade(true);
    this.restoreOutside();
    await wait(80);
    await this.fade(false);
    this.busy = false;
  }

  /** Immediate exit (vehicle switch, fast travel, teleport). */
  cancel(): void {
    if (!this.active) return;
    this.restoreOutside();
    this.fadeEl.classList.remove('on');
    this.busy = false;
  }

  /** Harness helpers for screenshots & automated checks. */
  harness(): Record<string, unknown> {
    return {
      list: () => DOORS.map((d) => ({ id: d.id, title: d.title, x: +d.x.toFixed(2), z: +d.z.toFixed(2) })),
      enter: (id: InteriorId) => this.enter(id),
      exit: () => this.exit(),
      interact: () => this.tryInteract(),
      state: () => {
        const p = this.vehicles.getActivePosition(this._tmp);
        const local = this.active ? this.toLocal(p.x, p.z) : null;
        return {
          inside: this.activeId,
          busy: this.busy,
          mode: this.vehicles.mode,
          world: { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) },
          local: local ? { x: +local.x.toFixed(2), z: +local.z.toFixed(2) } : null,
          heading: +this.vehicles.getActiveHeading(0).toFixed(3)
        };
      },
      /** Walk to a local point inside the current room (for screenshots). */
      placeLocal: (x: number, z: number, headingLocal: number) => {
        if (!this.active) return false;
        const w = this.toWorld(x, z);
        this.vehicles.placeFootExact(w.x, this.active.door.groundY + this.platformY(x, z), w.z, headingLocal + this.active.door.def.yaw);
        this.camInit = false;
        return true;
      },
      /** Stand outside a door, facing it. */
      goToDoor: (id: InteriorId) => {
        const d = this.doors.find((dd) => dd.def.id === id);
        if (!d) return false;
        this.cancel();
        const nx = Math.sin(d.def.yaw);
        const nz = Math.cos(d.def.yaw);
        const x = d.def.x + nx * 3.2;
        const z = d.def.z + nz * 3.2;
        this.vehicles.placeFootExact(x, getDrivableGroundY(x, z), z, d.def.yaw);
        return true;
      },
      renderInfo: () => ({ calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles })
    };
  }

  // ------------------------------------------------------------------ internals

  private getRoom(door: DoorRuntime): { room: InteriorRoom; scene: THREE.Scene } {
    const cached = this.rooms.get(door.def.id);
    if (cached) return cached;
    const room = door.def.build();
    // Wrap the room's content in a frame placed at the real building's door.
    const scene = room.scene;
    const frame = new THREE.Group();
    for (const child of [...scene.children]) frame.add(child);
    frame.position.set(door.def.x, door.groundY, door.def.z);
    frame.rotation.y = door.def.yaw;
    scene.add(frame);
    if (!this.envTex) {
      const pm = new THREE.PMREMGenerator(this.renderer);
      this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      pm.dispose();
    }
    scene.environment = this.envTex;
    room.setDaylight(this.night);
    const entry = { room, scene };
    this.rooms.set(door.def.id, entry);
    return entry;
  }

  private restoreOutside(): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    this.vehicles.footOverride = null;
    this.mainScene.add(this.vehicles.footGroup);
    this.vehicles.footGroup.visible = this.vehicles.mode === 'foot';
    const d = a.door.def;
    const nx = Math.sin(d.yaw);
    const nz = Math.cos(d.yaw);
    // Step out onto the street, turned back towards the door, so the chase camera sits in the open
    // (not inside the facade). 3.3 m keeps us just outside the enter radius.
    const x = d.x + nx * 3.3;
    const z = d.z + nz * 3.3;
    this.vehicles.placeFootExact(x, getDrivableGroundY(x, z), z, d.yaw);
    this.camInit = false;
    this.hooks.onExit();
  }

  private nearestDoor(x: number, z: number): { door: DoorRuntime; dist: number } | null {
    let best: { door: DoorRuntime; dist: number } | null = null;
    for (const d of this.doors) {
      // Trigger point sits 0.7 m in front of the doorway
      const tx = d.def.x + Math.sin(d.def.yaw) * 0.7;
      const tz = d.def.z + Math.cos(d.def.yaw) * 0.7;
      const dist = Math.hypot(x - tx, z - tz);
      if (!best || dist < best.dist) best = { door: d, dist };
    }
    return best;
  }

  private toLocal(x: number, z: number): { x: number; z: number } {
    const a = this.active!;
    const dx = x - a.door.def.x;
    const dz = z - a.door.def.z;
    return { x: dx * a.cos - dz * a.sin, z: dx * a.sin + dz * a.cos };
  }

  private toWorld(x: number, z: number): { x: number; z: number } {
    const a = this.active!;
    return { x: a.door.def.x + x * a.cos + z * a.sin, z: a.door.def.z - x * a.sin + z * a.cos };
  }

  private platformY(lx: number, lz: number): number {
    if (!this.active) return 0;
    let y = 0;
    for (const p of this.active.room.platforms) {
      if (lx >= p.minX && lx <= p.maxX && lz >= p.minZ && lz <= p.maxZ) y = Math.max(y, p.y);
    }
    return y;
  }

  private groundYAt(x: number, z: number): number {
    if (!this.active) return getDrivableGroundY(x, z);
    const l = this.toLocal(x, z);
    return this.active.door.groundY + this.platformY(l.x, l.z);
  }

  private resolveLocal(pos: THREE.Vector3, r: number): void {
    if (!this.active) return;
    const room = this.active.room;
    const l = this.toLocal(pos.x, pos.z);
    let x = l.x;
    let z = l.z;
    const b = room.bounds;
    x = THREE.MathUtils.clamp(x, b.minX + r, b.maxX - r);
    z = THREE.MathUtils.clamp(z, b.minZ + r, b.maxZ - r);
    for (let iter = 0; iter < 2; iter++) {
      for (const k of room.blockers) {
        const nx = THREE.MathUtils.clamp(x, k.minX, k.maxX);
        const nz = THREE.MathUtils.clamp(z, k.minZ, k.maxZ);
        const dx = x - nx;
        const dz = z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          x = nx + (dx / d) * r;
          z = nz + (dz / d) * r;
        } else {
          // centre inside the box: push out along the shallowest axis
          const pl = x - k.minX;
          const pr = k.maxX - x;
          const pb = z - k.minZ;
          const pf = k.maxZ - z;
          const m = Math.min(pl, pr, pb, pf);
          if (m === pl) x = k.minX - r;
          else if (m === pr) x = k.maxX + r;
          else if (m === pb) z = k.minZ - r;
          else z = k.maxZ + r;
        }
      }
    }
    const w = this.toWorld(x, z);
    pos.x = w.x;
    pos.z = w.z;
  }

  private setPrompt(html: string): void {
    if (html === this.promptKey) return;
    this.promptKey = html;
    if (!html) {
      this.promptEl.classList.add('hidden');
      return;
    }
    this.promptEl.innerHTML = html;
    this.promptEl.classList.remove('hidden');
  }

  private fade(toBlack: boolean): Promise<void> {
    this.fadeEl.classList.toggle('on', toBlack);
    return wait(FADE_MS);
  }

  private titleTimer = 0;
  private showTitle(title: string, sub: string): void {
    this.titleEl.innerHTML = `<div class="ix-title-main">${title}</div><div class="ix-title-sub">${sub}</div>`;
    this.titleEl.classList.add('on');
    window.clearTimeout(this.titleTimer);
    this.titleTimer = window.setTimeout(() => this.titleEl.classList.remove('on'), 3200);
  }

  // ------------------------------------------------------------------ door markers (main scene)

  private buildDoorMarker(def: DoorDef): DoorRuntime {
    const tx = def.x + Math.sin(def.yaw) * 0.7;
    const tz = def.z + Math.cos(def.yaw) * 0.7;
    const groundY = Math.max(getTerrainHeight(def.x, def.z), getDrivableGroundY(tx, tz));
    const marker = new THREE.Group();
    marker.position.set(def.x, groundY, def.z);
    marker.rotation.y = def.yaw;
    this.mainScene.add(marker);

    // Facade pieces for buildings that have no modelled door
    if (def.facade === 'shopfront') buildShopfront(marker);
    else if (def.facade === 'steelDoor') buildSteelDoor(marker);

    // Small enamel sign beside the door (+X side), facing out (+Z local)
    const signTex = canvasTex(256, 96, (ctx, w, h) => {
      ctx.fillStyle = def.id === 'edeka' ? '#ffd500' : def.id === 'milkroom' ? '#f4f4ef' : '#1f3d2a';
      roundRect(ctx, 2, 2, w - 4, h - 4, 14);
      ctx.fill();
      ctx.strokeStyle = def.id === 'edeka' ? '#1b4a9c' : def.id === 'milkroom' ? '#2f7d4a' : '#e3bf55';
      ctx.lineWidth = 5;
      roundRect(ctx, 7, 7, w - 14, h - 14, 10);
      ctx.stroke();
      ctx.fillStyle = def.id === 'edeka' ? '#1b4a9c' : def.id === 'milkroom' ? '#20442c' : '#f3e6b8';
      ctx.textAlign = 'center';
      ctx.font = 'bold 38px Georgia, serif';
      ctx.fillText(def.signText, w / 2, 50);
      ctx.font = 'italic 19px Georgia, serif';
      ctx.fillText(def.signSub, w / 2, 76);
    });
    signTex.wrapS = signTex.wrapT = THREE.ClampToEdgeWrapping;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.34),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.12 })
    );
    const signX = def.id === 'church' ? 2.25 : def.id === 'edeka' ? 2.9 : 1.55;
    sign.position.set(signX, def.id === 'church' ? 1.55 : 1.7, 0.08);
    marker.add(sign);

    // Warm lantern (emissive only: no extra lights in the main scene)
    const lantern = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x1d1f20, roughness: 0.5, metalness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffb54a, emissiveIntensity: 1.8, roughness: 0.3 });
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.4), iron);
    arm.position.set(0, 0, 0.2);
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.26, 6), glass);
    cage.position.set(0, -0.18, 0.38);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.12, 6), iron);
    cap.position.set(0, -0.0, 0.38);
    const halo = glowSprite(0xffc070, 0.9, 0.55);
    halo.position.set(0, -0.18, 0.4);
    lantern.add(arm, cage, cap, halo);
    lantern.position.set(def.id === 'church' ? -1.85 : -1.35, def.id === 'church' ? 3.2 : 2.45, 0);
    marker.add(lantern);

    // Pulsing welcome ring on the ground in front of the door
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, groundY - marker.position.y + 0.06, 0.95);
    // Follow terrain at the ring spot
    ring.position.y = getDrivableGroundY(tx, tz) - groundY + 0.07;
    ring.renderOrder = 3;
    ring.visible = false;
    marker.add(ring);
    return { def, groundY, ring, ringMat, marker };
  }
}

// ---------------------------------------------------------------------------
// Facade models for doors that the outdoor world does not already show
// ---------------------------------------------------------------------------

function buildShopfront(g: THREE.Group): void {
  const frame = new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.4, metalness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xbfd8e4,
    roughness: 0.08,
    metalness: 0.2,
    emissive: 0xfff1d2,
    emissiveIntensity: 0.25,
    transparent: true,
    opacity: 0.75
  });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffd200, roughness: 0.5 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x1b4a9c, roughness: 0.5 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // Glass portal 4.4 m wide with sliding doors
  add(new THREE.BoxGeometry(4.6, 2.75, 0.12), glass, 0, 1.38, 0.05);
  for (const x of [-2.3, -1.05, 0, 1.05, 2.3]) add(new THREE.BoxGeometry(0.08, 2.75, 0.16), frame, x, 1.38, 0.08);
  add(new THREE.BoxGeometry(4.7, 0.1, 0.18), frame, 0, 2.78, 0.08);
  add(new THREE.BoxGeometry(4.7, 0.06, 0.18), frame, 0, 0.03, 0.08);
  // Canopy and fascia with lettering
  add(new THREE.BoxGeometry(6.4, 0.16, 1.9), frame, 0, 3.05, 0.95);
  add(new THREE.BoxGeometry(6.4, 0.62, 0.12), blue, 0, 3.42, 1.86);
  const tex = canvasTex(512, 64, (ctx, w, h) => {
    ctx.fillStyle = '#1b4a9c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffd200';
    ctx.font = 'bold 46px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EDEKA', w / 2, 48);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const fascia = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 0.6),
    new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.5 })
  );
  fascia.position.set(0, 3.42, 1.925);
  g.add(fascia);
  for (const x of [-3.0, 3.0]) add(new THREE.CylinderGeometry(0.06, 0.06, 3.0, 8), frame, x, 1.5, 1.75);
  // Yellow kick strip & doormat
  add(new THREE.BoxGeometry(4.6, 0.32, 0.06), yellow, 0, 0.16, 0.14);
  add(new THREE.BoxGeometry(2.4, 0.02, 1.2), new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.95 }), 0, 0.02, 0.75);
  // A row of shopping trolleys beside the door
  const cart = new THREE.MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.35, metalness: 0.8, wireframe: false });
  for (let i = 0; i < 4; i++) {
    const c = add(new THREE.BoxGeometry(0.55, 0.45, 0.85), cart, -3.6, 0.62, 0.9 + i * 0.22);
    c.scale.set(1, 1, 1);
    (c.material as THREE.MeshStandardMaterial).transparent = false;
  }
  add(new THREE.BoxGeometry(0.62, 0.9, 0.04), new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.6 }), -3.6, 0.95, 0.75);
}

function buildSteelDoor(g: THREE.Group): void {
  const steel = new THREE.MeshStandardMaterial({ color: 0xd9dcd6, roughness: 0.45, metalness: 0.55 });
  const green = new THREE.MeshStandardMaterial({ color: 0x2f6b45, roughness: 0.6 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x6d7378, roughness: 0.5, metalness: 0.6 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(1.35, 2.25, 0.08), green, 0, 1.13, 0.06);
  add(new THREE.BoxGeometry(1.5, 0.08, 0.14), frame, 0, 2.29, 0.07);
  for (const x of [-0.71, 0.71]) add(new THREE.BoxGeometry(0.08, 2.3, 0.14), frame, x, 1.15, 0.07);
  add(new THREE.BoxGeometry(0.7, 0.45, 0.04), new THREE.MeshStandardMaterial({ color: 0xcfe3ea, roughness: 0.1, emissive: 0xfff6dc, emissiveIntensity: 0.5 }), 0, 1.65, 0.11);
  add(new THREE.BoxGeometry(0.16, 0.04, 0.06), steel, 0.48, 1.05, 0.14);
  // Little sheet-metal canopy
  const roof = add(new THREE.BoxGeometry(1.9, 0.06, 1.0), steel, 0, 2.62, 0.5);
  roof.rotation.x = 0.12;
  // Concrete step + boot brush + hose tap
  add(new THREE.BoxGeometry(1.7, 0.16, 0.9), new THREE.MeshStandardMaterial({ color: 0xa7a59d, roughness: 0.95 }), 0, 0.08, 0.45);
  add(new THREE.BoxGeometry(0.4, 0.2, 0.25), new THREE.MeshStandardMaterial({ color: 0x2a6fc0, roughness: 0.7 }), -1.05, 0.1, 0.4);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wait(ms: number): Promise<void> {
  return new Promise((res) => window.setTimeout(res, ms));
}

let stylesInjected = false;
function injectStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  const s = document.createElement('style');
  s.textContent = `
  .ix-fade { position: fixed; inset: 0; background: #0b0806; opacity: 0; pointer-events: none;
    transition: opacity ${FADE_MS}ms ease; z-index: 60; }
  .ix-fade.on { opacity: 1; }
  .ix-prompt { position: fixed; left: 50%; bottom: 128px; transform: translateX(-50%);
    background: rgba(24, 18, 12, 0.82); color: #fff4dc; border: 1px solid rgba(255, 214, 140, 0.45);
    border-radius: 999px; padding: 9px 20px 9px 12px; font-family: 'Fredoka', 'Nunito', sans-serif;
    font-size: 17px; letter-spacing: 0.2px; z-index: 55; pointer-events: none; white-space: nowrap;
    box-shadow: 0 6px 24px rgba(0,0,0,0.35); backdrop-filter: blur(4px); transition: opacity 0.2s ease; }
  .ix-prompt.hidden { opacity: 0; }
  .ix-prompt kbd { display: inline-block; min-width: 26px; padding: 2px 8px; margin-right: 10px;
    border-radius: 7px; background: #ffd27a; color: #2a1a08; font: 700 15px 'Fredoka', sans-serif;
    text-align: center; box-shadow: 0 2px 0 #b88a3a; }
  .ix-title { position: fixed; left: 50%; top: 13%; transform: translate(-50%, 8px); text-align: center;
    color: #fff6e0; opacity: 0; pointer-events: none; z-index: 61; transition: opacity 0.9s ease, transform 0.9s ease;
    text-shadow: 0 2px 18px rgba(0,0,0,0.65); }
  .ix-title.on { opacity: 1; transform: translate(-50%, 0); }
  .ix-title-main { font: 600 40px Georgia, 'Times New Roman', serif; letter-spacing: 0.5px; }
  .ix-title-sub { font: italic 18px Georgia, serif; opacity: 0.85; margin-top: 4px; letter-spacing: 1.5px; }
  @media (max-width: 640px) { .ix-prompt { font-size: 14px; bottom: 150px; } .ix-title-main { font-size: 28px; } }
  `;
  document.head.appendChild(s);
}
