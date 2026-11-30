import './style.css';
import * as THREE from 'three';
import { updateFoliageWind } from './treeKit';
import { applyNatureSeason } from './natureFx'; // Nature workstream
import { setLakeSky, updateLake } from './water';
import * as CANNON from 'cannon-es';
import { FarmAudio } from './audio';
import { ParticleSystem } from './particles';
import { FarmEnvironment } from './farm';
import { FarmProp, PropManager, ZoneKey } from './props';
import {
  AttachmentType,
  buildAttachmentMesh,
  ClaasScorpion,
  TOOL_META,
  TractorInput,
  VARIPOWER_GEARS,
  VaripowerGear
} from './tractor';
import { RealMuensingWorld } from './realWorld';
import {
  DAIRY_ARRIVAL_SPOT,
  DAIRY_SCORPION_SPOT,
  DAIRY_UNIMOG_SPOT,
  ExplorerVehicleManager,
  HOME_BIKE_SPOT,
  HOME_CAR_SPOT,
  HOME_FOOT_SPOT,
  VehicleMode
} from './vehicles';
import { BavarianWeatherSystem, WeatherPreset } from './weather';
import { BavarianDiscoveryTracker } from './discoveries';
import { appendSecretsJournal, EasterEggs } from './easterEggs'; // [quill/eggs]
import { DEMO_SITE_CENTER, DestructionManager } from './destruction';
import { TireTrackSystem } from './tracks';
import { MiniMapMarker, MuensingMiniMap } from './minimap';
import { createSkyEnvTexture } from './textures';
import { updateStaticCulling } from './meshMerge'; // perf workstream
import { InteriorManager } from './interiors'; // quill/interiors
import {
  getTerrainHeight,
  DAIRY_BARN_CENTER,
  DAIRY_BARN_Y,
  FARM_CENTER,
  FARM_SPAWN,
  FARM_YARD_CENTER,
  getDrivableGroundY,
  getRealElevationMeters,
  getShorelineX,
  getSurfaceType,
  initDgm1Heightmap,
  REAL_SPOTS,
  SEBALD_PIER,
  WATER_LEVEL
} from './terrain';
import {
  BAVARIAN_CONTRACTS,
  CAREER_GOALS,
  CareerStats,
  ContractId,
  createGuideArrow,
  createWaypointBeacon,
  defaultCareerStats,
  EDEKA_DAILY_ORDERS,
  loadCareer,
  positionWaypointBeacon,
  RIED_DAILY_ORDERS,
  saveCareer,
  UnlockableTool,
  UpgradeId,
  WORKSHOP_TOOLS,
  WORKSHOP_UPGRADES
} from './contracts';

type CameraMode = 'chase' | 'cab' | 'boom';
type GameMode = 'farm' | 'freeplay';
type TimeOfDay = 'afternoon' | 'sunset' | 'dusk' | 'morning';
type GraphicsQuality = 'high' | 'medium' | 'low';

type BindAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'boomUp'
  | 'boomDown'
  | 'boomExtend'
  | 'boomRetract'
  | 'tiltUp'
  | 'tiltDown'
  | 'grab'
  | 'couple'
  | 'gear'
  | 'steerMode'
  | 'camera'
  | 'panel'
  | 'hideHud'
  | 'winch'
  | 'sky'
  | 'lights'
  | 'horn'
  | 'interact';

const BIND_LABELS: { action: BindAction; label: string }[] = [
  { action: 'forward', label: 'Drive Forward' },
  { action: 'backward', label: 'Reverse / Brake' },
  { action: 'left', label: 'Steer Left' },
  { action: 'right', label: 'Steer Right' },
  { action: 'boomUp', label: 'Raise Boom' },
  { action: 'boomDown', label: 'Lower Boom' },
  { action: 'boomExtend', label: 'Extend Boom' },
  { action: 'boomRetract', label: 'Retract Boom' },
  { action: 'tiltUp', label: 'Tilt Carriage Up' },
  { action: 'tiltDown', label: 'Tilt Carriage Down' },
  { action: 'grab', label: 'Grab / Release' },
  { action: 'couple', label: 'Couple / Drop Tool' },
  { action: 'gear', label: 'Cycle Gear (Snail 15 / Turtle 30 / Hare 40)' },
  { action: 'steerMode', label: '4WS / 2WS / Crab' },
  { action: 'camera', label: 'Switch Camera' },
  { action: 'panel', label: 'Jobs / Travel Panel' },
  { action: 'hideHud', label: 'Hide / Show HUD' },
  { action: 'winch', label: 'Recovery Winch' },
  { action: 'sky', label: 'Cycle Time of Day' },
  { action: 'lights', label: 'Toggle Worklights' },
  { action: 'horn', label: 'Horn' },
  { action: 'interact', label: 'Get In / Out of Vehicle' }
];

const DEFAULT_KEYBINDS: Record<BindAction, string> = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  boomUp: 'KeyQ',
  boomDown: 'KeyZ',
  boomExtend: 'KeyR',
  boomRetract: 'KeyF',
  tiltUp: 'KeyC',
  tiltDown: 'KeyX',
  grab: 'Space',
  couple: 'KeyT',
  gear: 'KeyG',
  steerMode: 'KeyK',
  camera: 'KeyV',
  panel: 'KeyJ',
  hideHud: 'KeyU',
  winch: 'Backspace',
  sky: 'KeyN',
  lights: 'KeyL',
  horn: 'KeyH',
  interact: 'KeyE'
};

/**
 * Explore workstream: E became the universal "get in / get out" key, so the Scorpion's old defaults moved
 * (boom down E -> Z, carriage tilt down Z -> X, steering mode X -> K). Saved bindings that still hold an old
 * default are moved along; anything the player rebound by hand is kept.
 */
function migrateKeybinds(kb: Record<BindAction, string>): Record<BindAction, string> {
  const out = { ...kb };
  if (out.boomDown === 'KeyE') out.boomDown = DEFAULT_KEYBINDS.boomDown;
  if (out.tiltDown === 'KeyZ' && out.boomDown === 'KeyZ') out.tiltDown = DEFAULT_KEYBINDS.tiltDown;
  if (out.steerMode === 'KeyX' && out.tiltDown === 'KeyX') out.steerMode = DEFAULT_KEYBINDS.steerMode;
  return out;
}

function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'Space';
  if (code === 'Backspace') return 'Backspace';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  return code;
}

interface GameSettings {
  quality: GraphicsQuality;
  volume: number; // 0..100
  mouseSens: number; // 30..200 (%)
  ambience: boolean;
  hints: boolean;
  keybinds: Record<BindAction, string>;
}

const SETTINGS_KEY = 'openworld_scorpion_settings_v2';

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<GameSettings>;
      return {
        quality: p.quality === 'low' || p.quality === 'medium' || p.quality === 'high' ? p.quality : 'high',
        volume: typeof p.volume === 'number' ? Math.max(0, Math.min(100, p.volume)) : 85,
        mouseSens: typeof p.mouseSens === 'number' ? Math.max(30, Math.min(200, p.mouseSens)) : 100,
        ambience: typeof p.ambience === 'boolean' ? p.ambience : true,
        hints: typeof p.hints === 'boolean' ? p.hints : true,
        keybinds: migrateKeybinds({ ...DEFAULT_KEYBINDS, ...(p.keybinds ?? {}) })
      };
    }
  } catch {
    // ignore storage errors
  }
  return { quality: 'high', volume: 85, mouseSens: 100, ambience: true, hints: true, keybinds: { ...DEFAULT_KEYBINDS } };
}

function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
}

class ScorpionGame {
  private renderer: THREE.WebGLRenderer;
  private pmrem: THREE.PMREMGenerator;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private skyDomeMat!: THREE.ShaderMaterial;
  private cloudMat!: THREE.MeshStandardMaterial;
  private currentEnvRT: THREE.WebGLRenderTarget | null = null;

  private world: CANNON.World;
  private audio = new FarmAudio();
  private particles: ParticleSystem;
  private tracks: TireTrackSystem;
  private farm: FarmEnvironment;
  private debugCam: number[] | null = null;
  private realWorld: RealMuensingWorld;
  private vehicles: ExplorerVehicleManager;
  private interiors!: InteriorManager; // quill/interiors: walk-in buildings
  private destruction: DestructionManager;
  private propMgr: PropManager;
  private tractor: ClaasScorpion;
  private minimap: MuensingMiniMap;
  private camRaycaster = new THREE.Raycaster();
  private camRayOrigin = new THREE.Vector3();
  private camRayDir = new THREE.Vector3();
  private camPullFrac = 1;
  private waypointBeacon: THREE.Group;
  private guideArrow: THREE.Group;
  private grabHighlightRing: THREE.Mesh;
  private listeningBindAction: BindAction | null = null;
  private currentGuideTarget: { x: number; z: number; isPickup: boolean } | null = null;

  private rackPreviews = new Map<Exclude<AttachmentType, 'none'>, THREE.Group>();
  private clouds: THREE.Group[] = [];

  private keys = new Set<string>();
  private prevGamepadButtons: boolean[] = [];
  private started = false;
  private paused = false;
  private hudHidden = false;
  private settings: GameSettings = loadSettings();
  // 'freeplay' is shown to players as "Explore" (the default); 'farm' is "Farm work" (Scorpion career).
  private mode: GameMode = 'freeplay';
  private lastCamDragAt = -10;
  private interactPromptMsg = '';
  private timeOfDay: TimeOfDay = 'afternoon';
  private weather!: BavarianWeatherSystem;
  private discoveries = new BavarianDiscoveryTracker();
  private easterEggs!: EasterEggs; // [quill/eggs]
  private activeContractId: ContractId = 'yard_shift';
  private career: CareerStats = loadCareer();
  private damagedCount = 0;
  private jobElapsedSec = 0;
  private jobDamagedCount = 0;
  private jobRollovers = 0;
  private hintsOn = true;
  private contractCompletedThisRun = new Set<string>();
  private churchBellTimer = 16;
  private footstepTimer = 0;
  private saveTimer = 0;

  // Camera state
  private cameraMode: CameraMode = 'chase';
  private camYawOffset = 0.22;
  private camPitch = 0.31;
  private camDist = 15.6;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private smoothCamPos = new THREE.Vector3(FARM_SPAWN.x - 16, 60, FARM_SPAWN.z + 4);
  private smoothLookAt = new THREE.Vector3(FARM_SPAWN.x + 6, 52, FARM_SPAWN.z);
  private camShake = 0;

  // DOM Elements
  private startOverlay = document.getElementById('start-overlay')!;
  private pauseOverlay = document.getElementById('pause-overlay')!;
  private hud = document.getElementById('hud')!;
  private farmPanel = document.getElementById('farm-panel')!;
  private freeplayPanel = document.getElementById('freeplay-panel')!;
  private locationReadout = document.getElementById('location-readout')!;
  private btnMode = document.getElementById('btn-mode')!;
  private btnWeather = document.getElementById('btn-weather')!;
  private btnPauseWeather = document.getElementById('btn-pause-weather')!;
  private discoveryBadgeEl = document.getElementById('discovery-count-badge')!;
  private btnTime = document.getElementById('btn-time')!;
  private btnLights = document.getElementById('btn-lights')!;
  private btnToggleHud = document.getElementById('btn-toggle-hud')!;
  private farmSummaryTitle = document.getElementById('farm-summary-title')!;

  private contractSelect = document.getElementById('contract-select') as HTMLSelectElement;
  private contractDesc = document.getElementById('contract-desc')!;
  private contractToolHint = document.getElementById('contract-tool-hint')!;
  private contractTimerEl = document.getElementById('contract-timer')!;
  private yardProgressBlock = document.getElementById('yard-progress-block')!;
  private deliveryStatusBlock = document.getElementById('delivery-status-block')!;
  private deliveryProgressEl = document.getElementById('delivery-progress')!;
  private deliveryDistEl = document.getElementById('delivery-dist')!;

  private careerBankEl = document.getElementById('career-bank')!;
  private starsEl = document.getElementById('stars-val')!;
  private damagedEl = document.getElementById('damaged-val')!;
  private rolloverEl = document.getElementById('rollover-val')!;
  private odoEl = document.getElementById('odo-val')!;
  private freeplayOdoEl = document.getElementById('freeplay-odo')!;
  private tidyPctEl = document.getElementById('tidy-pct')!;
  private tidyBarEl = document.getElementById('tidy-bar-fill')!;

  private tippedBanner = document.getElementById('tipped-banner')!;
  private tippedReasonEl = document.getElementById('tipped-reason')!;
  private toastContainer = document.getElementById('toast-container')!;
  private interactPrompt = document.getElementById('interact-prompt')!;
  private squeezeMeter = document.getElementById('squeeze-meter')!;
  private squeezeFill = document.getElementById('squeeze-fill')!;
  private squeezeWarn = document.getElementById('squeeze-warn')!;

  private speedEl = document.getElementById('speed-val')!;
  private elevEl = document.getElementById('elev-val')!;
  private tipHorizonEl = document.getElementById('tip-horizon')!;
  private tipDotEl = document.getElementById('tip-dot')!;
  private tiltReadoutEl = document.getElementById('tilt-readout')!;
  private gearBadge = document.getElementById('gear-badge')!;
  private wheelsBadge = document.getElementById('wheels-badge')!;

  private gaugeLift = document.getElementById('gauge-lift')!;
  private gaugeExt = document.getElementById('gauge-ext')!;
  private gaugeTilt = document.getElementById('gauge-tilt')!;
  private gaugeStab = document.getElementById('gauge-stab')!;
  private steerBadge = document.getElementById('steer-badge')!;
  private creepBadge = document.getElementById('creep-badge')!;
  private holdBadge = document.getElementById('hold-badge')!;
  private activeToolName = document.getElementById('active-tool-name')!;
  private activeToolTip = document.getElementById('active-tool-tip')!;
  private victoryBanner = document.getElementById('victory-banner')!;
  private victoryTitle = document.getElementById('victory-title')!;
  private victorySub = document.getElementById('victory-sub')!;
  private btnCamera = document.getElementById('btn-camera')!;
  private btnHints = document.getElementById('btn-hints')!;
  private btnSound = document.getElementById('btn-sound')!;

  private lastTime = performance.now();
  private elapsed = 0;
  private syntheticInput: Partial<TractorInput> | null = null;
  private latestInput: TractorInput = {
    throttle: 0,
    steer: 0,
    boost: false,
    creep: false,
    boomLift: 0,
    boomExtend: 0,
    headTilt: 0,
    actionHeld: false
  };

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // perf workstream
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.15, 4800);
    this.camera.position.set(FARM_SPAWN.x - 14, 58, FARM_SPAWN.z + 8);

    this.setupLightingAndSky();

    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -16.5, 0)
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    (this.world.solver as CANNON.GSSolver).iterations = 20;

    const groundMat = new CANNON.Material('ground');
    const propMat = new CANNON.Material('prop');
    const tractorMat = new CANNON.Material('tractor');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(groundMat, propMat, {
        friction: 0.84,
        restitution: 0.015,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 4
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(propMat, propMat, {
        friction: 0.88,
        restitution: 0.015,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 4
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(groundMat, tractorMat, {
        friction: 0.22,
        restitution: 0.0
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(tractorMat, propMat, {
        friction: 0.65,
        restitution: 0.04
      })
    );

    this.particles = new ParticleSystem(this.scene);
    this.tracks = new TireTrackSystem(this.scene);
    this.farm = new FarmEnvironment(this.scene, this.world, groundMat);
    this.realWorld = new RealMuensingWorld(this.scene, this.world, groundMat, propMat, {
      onTreeOrLampToppled: (label, kind, pos) => {
        this.audio.playCrush(kind === 'lamp');
        this.particles.spawnCrush(
          pos,
          kind === 'lamp' ? [0x3b4045, 0xffe288] : [0x4b7e39, 0x624228, 0x35622e]
        );
        this.showToast(kind === 'maibaum' ? 'TIMBER! You toppled the Münsing Maibaum!' : `Toppled ${label}!`, 'trick');
      },
      onCarHonk: (alarm) => this.audio.playCarHorn(alarm),
      onLakeSplash: (label, pos) => {
        this.audio.playImpact(8, 'water');
        this.particles.spawnSplash(pos);
        this.showToast(`SPLASH! ${label} fell into Starnberger See!`);
      }
    });
    this.realWorld.addHomeDriveway(HOME_CAR_SPOT.x, HOME_CAR_SPOT.z + 0.4, 4.6, 8.4); // explore workstream
    this.vehicles = new ExplorerVehicleManager(this.scene);
    this.vehicles.setBuildingObstacles(this.realWorld.buildingObbs);
    // quill/interiors: walk-in buildings (Altwirt, church, EDEKA, milking-robot room)
    this.interiors = new InteriorManager(this.scene, this.renderer, this.camera, this.vehicles, {
      onExit: () => this.snapCameraToTractor(),
      toast: (msg) => this.showToast(msg)
    });
    this.weather = new BavarianWeatherSystem(this.scene);
    // [quill/eggs] Hidden secrets around the valley
    this.easterEggs = new EasterEggs(this.scene, this.realWorld, this.discoveries, {
      onFound: (msg) => {
        this.refreshDiscoveryUI();
        this.audio.playDiscoveryChime();
        this.showToast(msg, 'trick');
      },
      getAudio: () => this.audio.getSynthOutput()
    });
    this.refreshDiscoveryUI();

    let lastBreakToastAt = 0;
    this.destruction = new DestructionManager(this.scene, this.world, propMat, {
      onBreak: (label, pos, soundMat, colors, shake, impact) => {
        this.audio.playImpact(9.5, soundMat);
        if (soundMat === 'metal') this.audio.playCrush(true);
        this.particles.spawnCrush(pos, colors);
        this.particles.spawnDust(pos);
        this.camShake = Math.min(0.75, this.camShake + shake);
        if (impact) {
          this.tractor.applyStructureImpact(impact.speedKeepFrac, impact.pitchKick);
        }
        const now = performance.now();
        if (this.mode === 'freeplay' && now - lastBreakToastAt > 1200) {
          lastBreakToastAt = now;
          this.showToast(`SMASHED: ${label}!`);
        }
      },
      onStructureBlock: (pushOutDir, pitchKick) => {
        this.tractor.applyStructureImpact(0.25, pitchKick, pushOutDir);
        this.audio.playImpact(5.0, 'metal');
        this.camShake = Math.min(0.35, this.camShake + 0.14);
      }
    });

    for (const spot of this.farm.rackSpots) {
      const preview = buildAttachmentMesh(spot.tool);
      preview.position.set(0, 0.56, 0);
      preview.rotation.y = -Math.PI / 2;
      spot.standMesh.add(preview);
      this.rackPreviews.set(spot.tool, preview);
    }

    this.propMgr = new PropManager(this.scene, this.world, propMat);
    this.propMgr.onImpact = (prop, speed) => {
      if (!this.started || this.elapsed < 3.5) return;
      this.audio.playImpact(speed, prop.materialType);
      const nearPlayer =
        Math.hypot(
          prop.body.position.x - this.tractor.position.x,
          prop.body.position.z - this.tractor.position.z
        ) < 60;
      if (!nearPlayer) return;
      if (prop.isWrappedSilage && !prop.isPopped && speed > 12.5) {
        this.handleSilagePop(prop, 'POP! Hard impact tore the silage plastic!');
      } else if (prop.kind === 'pumpkin' && !prop.isDamaged && speed > 13.5) {
        this.handlePropDamage(prop, 'SPLAT! Dropped the pumpkin too hard!');
      }
    };
    this.propMgr.spawnInitialMess();

    this.tractor = new ClaasScorpion(this.scene, this.world, tractorMat, {
      onSilagePopped: (prop, reason) => this.handleSilagePop(prop, reason),
      onPropDamaged: (prop, reason) => this.handlePropDamage(prop, reason),
      onPropFling: (label, speed) => {
        this.audio.playFling();
        this.showToast(`LAUNCHED ${label}! (${Math.round(speed * 2.2)} mph)`, 'trick');
      },
      onPropGrabbed: (label, _tool, isSilageIntact) => {
        this.audio.playGrab(true);
        if (isSilageIntact) {
          this.showToast('Gentle Silage Grip — Plastic Sealed!');
        } else {
          this.showToast(`Loaded: ${label} — Watch Tip-O-Meter!`);
        }
      },
      onPropReleased: () => {
        this.audio.playGrab(false);
      },
      onWrongTool: (message) => {
        this.audio.playImpact(4, 'metal');
        this.showToast(message, 'danger');
      },
      onToolChanged: (tool, attached) => {
        this.audio.playHitch(attached);
        this.updateToolReadout();
        this.showToast(attached ? `Coupled: ${TOOL_META[tool].name}` : 'Attachment Uncoupled');
      },
      onDust: (pos) => this.particles.spawnDust(pos),
      onExhaust: (pos) =>
        this.particles.burst(pos, 1, {
          colors: [0x505559, 0x6c7276],
          speed: 0.75,
          upBias: 1.9,
          size: 0.16,
          life: 0.65,
          gravity: -1.1,
          shape: 'puff',
          grow: true
        }),
      onWheelTrack: (x, z, heading) => this.tracks.stampWheel(x, z, heading),
      onOverloadAlarm: () => this.audio.playOverloadBeep(),
      onStabilityWarning: (msg) => this.showToast(msg, 'danger'),
      onTippedOver: (pos) => {
        this.audio.playCrush(true);
        this.particles.spawnCrush(pos, [0x9fd32e, 0xd6c7a8, 0x525a60]);
        this.career.rollovers++;
        this.jobRollovers++;
        saveCareer(this.career);
        this.refreshCareerUI();
        this.showToast('ROLLOVER! The Scorpion tipped over!', 'danger');
      }
    });

    this.waypointBeacon = createWaypointBeacon(this.scene);
    this.guideArrow = createGuideArrow(this.scene);
    // Crisp 3D glowing ground highlight ring around whichever prop/log/bale is currently within grab reach!
    this.grabHighlightRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.18, 28),
      new THREE.MeshBasicMaterial({ color: 0x9fd32e, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false })
    );
    this.grabHighlightRing.rotation.x = -Math.PI / 2;
    this.grabHighlightRing.visible = false;
    this.scene.add(this.grabHighlightRing);
    this.minimap = new MuensingMiniMap(document.getElementById('minimap-canvas') as HTMLCanvasElement);

    // Apply 4-wheel suspension, traction & dynamic boom tipping forces on EVERY fixed Cannon substep!
    const parkedInput: TractorInput = { throttle: 0, steer: 0, boomLift: 0, boomExtend: 0, headTilt: 0, boost: false, creep: false, actionHeld: false };
    this.world.addEventListener('preStep', () => {
      const tInput = this.vehicles.mode === 'scorpion' ? this.latestInput : parkedInput;
      this.tractor.applyVehiclePhysicsForces(1 / 60, tInput);
    });

    this.hintsOn = this.settings.hints;
    this.farm.setHintsVisible(this.hintsOn);
    this.btnHints.textContent = this.hintsOn ? 'Hints: On' : 'Hints: Off';
    this.btnHints.classList.toggle('active-toggle', this.hintsOn);

    this.populateContractsUI();
    this.renderKeybindGrid();
    this.applyCareerUpgrades();
    this.renderWorkshopUI();
    this.refreshCareerUI();
    this.applySettings();
    this.applyTimeOfDay('afternoon');
    this.updateToolReadout();
    this.bindEvents();
    this.animate();
  }

  private setupLightingAndSky(): void {
    this.hemiLight = new THREE.HemisphereLight(0xd4e8f5, 0x5c7044, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0cf, 1.85);
    this.sunLight.position.set(FARM_CENTER.x + 65, 95, FARM_CENTER.z + 45);
    this.sunLight.target.position.set(FARM_CENTER.x, 0, FARM_CENTER.z);
    this.scene.add(this.sunLight.target);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xaacbe6, 0.35);
    this.rimLight.position.set(-140, 48, -120);
    this.scene.add(this.rimLight);

    // Atmospheric 3-stop horizon -> mid-sky -> zenith gradient sky dome with Golden Hour glow!
    this.skyDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x4c89c8) },
        uMidColor: { value: new THREE.Color(0x8bbde6) },
        uHorizonColor: { value: new THREE.Color(0xc8dff0) },
        uSunColor: { value: new THREE.Color(0xfff4d6) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.65, 0.35).normalize() }
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          float lowMix = smoothstep(0.0, 0.14, h);
          float highMix = smoothstep(0.11, 0.44, h);
          vec3 col = mix(uHorizonColor, uMidColor, lowMix);
          col = mix(col, uTopColor, highMix);
          vec3 sunD = normalize(uSunDir);
          float sunAmt = max(dot(dir, sunD), 0.0);
          // Warm golden-hour atmospheric scatter belt along the sunlit horizon
          float horizBand = exp(-h * 7.5) * (0.35 + 0.65 * pow(sunAmt, 2.0));
          col += uSunColor * horizBand * 0.24;
          col += uSunColor * pow(sunAmt, 12.0) * 0.32;
          col += uSunColor * smoothstep(0.9965, 0.9994, sunAmt) * 0.9;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2900, 24, 16), this.skyDomeMat);
    this.scene.add(skyDome);

    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.96 });
    for (let i = 0; i < 28; i++) {
      const cloud = new THREE.Group();
      for (let p = 0; p < 4; p++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(9 + (p % 2) * 4, 10, 8), this.cloudMat);
        puff.position.set((p - 1.5) * 7.5, (p % 2) * 1.8, ((p % 3) - 1) * 2.8);
        puff.scale.y = 0.48;
        cloud.add(puff);
      }
      cloud.position.set(-1650 + i * 124, 185 + (i % 3) * 26, -1250 + (i % 5) * 580);
      this.scene.add(cloud);
      this.clouds.push(cloud);
    }
  }

  private populateContractsUI(): void {
    this.contractSelect.innerHTML = '';
    for (const c of BAVARIAN_CONTRACTS) {
      const opt = document.createElement('option');
      opt.value = c.id;
      const best = this.career.bestStars[c.id] ?? 0;
      const starBadge = best > 0 ? ` ${'★'.repeat(best)}` : '';
      opt.textContent = `${c.shortTitle} (€${c.payoutEUR})${starBadge}`;
      this.contractSelect.appendChild(opt);
    }
    this.selectContract(this.activeContractId, false);
  }

  private ensureContractPickupCargo(id: ContractId, forceRespawn = false): void {
    const c = BAVARIAN_CONTRACTS.find((x) => x.id === id);
    if (!c?.pickupSpawn) return;
    const { x, z, kind, count } = c.pickupSpawn;
    const nearby = this.propMgr.props.filter(
      (p) =>
        p.kind === kind &&
        !p.isDamaged &&
        !p.isPopped &&
        Math.hypot(p.body.position.x - x, p.body.position.z - z) < 28
    ).length;
    const needed = forceRespawn ? count : Math.max(0, count - nearby);
    for (let i = 0; i < needed; i++) {
      const ox = x + (i - (needed - 1) * 0.5) * 2.5;
      const oz = z + (i % 2) * 1.4;
      const oy = getDrivableGroundY(ox, oz) + 1.05;
      this.propMgr.spawnProp(kind, new THREE.Vector3(ox, oy, oz), i * 0.4, id !== 'yard_shift');
    }
  }

  private selectContract(id: ContractId, resetTimer = true): void {
    this.activeContractId = id;
    this.contractSelect.value = id;
    const c = BAVARIAN_CONTRACTS.find((x) => x.id === id)!;
    this.contractDesc.textContent = c.subtitle;
    this.contractToolHint.textContent = `Tool: ${TOOL_META[c.recommendedTool].name}`;
    if (resetTimer) {
      this.jobElapsedSec = 0;
      this.jobDamagedCount = 0;
      this.jobRollovers = 0;
      this.damagedEl.textContent = '0';
      this.damagedEl.className = 'ok';
      this.rolloverEl.textContent = '0';
      this.contractCompletedThisRun.delete(id);
      this.victoryBanner.classList.add('hidden');
      this.ensureContractPickupCargo(id, false);
    }

    const isYard = id === 'yard_shift';
    this.yardProgressBlock.classList.toggle('hidden', !isYard);
    this.deliveryStatusBlock.classList.toggle('hidden', isYard);
    positionWaypointBeacon(this.waypointBeacon, c.targetX, c.targetZ, this.mode === 'farm');
  }

  private renderKeybindGrid(): void {
    const grid = document.getElementById('keybind-grid');
    if (!grid) return;
    grid.innerHTML = '';
    for (const item of BIND_LABELS) {
      const row = document.createElement('div');
      row.className = 'keybind-row';
      const lbl = document.createElement('span');
      lbl.textContent = item.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'keybind-btn';
      btn.dataset.action = item.action;
      if (this.listeningBindAction === item.action) {
        btn.classList.add('listening');
        btn.textContent = 'Press key...';
      } else {
        btn.textContent = formatKeyCode(this.settings.keybinds[item.action]);
      }
      btn.addEventListener('click', () => {
        this.listeningBindAction = this.listeningBindAction === item.action ? null : item.action;
        this.renderKeybindGrid();
      });
      row.appendChild(lbl);
      row.appendChild(btn);
      grid.appendChild(row);
    }
  }

  private applySettings(): void {
    const q = this.settings.quality;
    // perf workstream: the game is fill-rate bound on Retina screens (DPR 2: ~29 fps, 1.5: ~40 fps on a MacBook Air)
    const maxDpr = q === 'high' ? 1.5 : q === 'medium' ? 1.25 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    const shadowSize = q === 'high' ? 2048 : q === 'medium' ? 1024 : 512;
    if (this.sunLight.shadow.mapSize.width !== shadowSize) {
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    for (const c of this.clouds) c.visible = q !== 'low';

    this.audio.setMasterVolume(this.settings.volume / 100);
    this.audio.setAmbienceEnabled(this.settings.ambience);

    const qSel = document.getElementById('set-quality') as HTMLSelectElement | null;
    const vRange = document.getElementById('set-volume') as HTMLInputElement | null;
    const vVal = document.getElementById('set-volume-val');
    const mRange = document.getElementById('set-mouse-sens') as HTMLInputElement | null;
    const mVal = document.getElementById('set-mouse-sens-val');
    const ambChk = document.getElementById('set-ambience') as HTMLInputElement | null;
    if (qSel) qSel.value = q;
    if (vRange) vRange.value = String(this.settings.volume);
    if (vVal) vVal.textContent = `${this.settings.volume}%`;
    if (mRange) mRange.value = String(this.settings.mouseSens);
    if (mVal) mVal.textContent = `${this.settings.mouseSens}%`;
    if (ambChk) ambChk.checked = this.settings.ambience;
  }

  private isToolUnlocked(tool: UnlockableTool): boolean {
    if (this.mode === 'freeplay') return true;
    return this.career.unlockedTools.includes(tool);
  }

  private applyCareerUpgrades(): void {
    const ups = this.career.unlockedUpgrades;
    this.tractor.applyMachineUpgrades({
      hydroBoost: ups.includes('hydro_boost'),
      counterweight: ups.includes('counterweight'),
      allTerrain: ups.includes('all_terrain')
    });
    const depotBar = document.getElementById('workshop-depot-bar');
    if (depotBar) {
      depotBar.classList.toggle('hidden', !ups.includes('regional_depots'));
    }
  }

  private isAtServiceBay(): boolean {
    const dFarm = Math.hypot(
      this.tractor.position.x - FARM_YARD_CENTER.x,
      this.tractor.position.z - FARM_YARD_CENTER.z
    );
    const dRied = Math.hypot(
      this.tractor.position.x - this.realWorld.riedDepotPos.x,
      this.tractor.position.z - this.realWorld.riedDepotPos.z
    );
    return dFarm < 34 || dRied < 18 || this.mode === 'freeplay';
  }

  private buyWorkshopTool(tool: UnlockableTool): boolean {
    const item = WORKSHOP_TOOLS.find((t) => t.tool === tool);
    if (!item) return false;
    if (this.career.unlockedTools.includes(tool)) return true;
    if (this.career.bankEUR < item.priceEUR) {
      this.showToast(`Need €${item.priceEUR} for ${item.name} (you have €${this.career.bankEUR}).`, 'danger');
      return false;
    }
    this.career.bankEUR -= item.priceEUR;
    this.career.unlockedTools.push(tool);
    saveCareer(this.career);
    this.audio.playScoreChime(false);
    if (this.isAtServiceBay()) {
      this.tractor.equipTool(tool, true);
    } else {
      this.showToast(`Unlocked ${item.name} — fit it at Home Farm Shed or Ried Co-op.`);
    }
    this.refreshCareerUI();
    this.renderWorkshopUI();
    return true;
  }

  private buyWorkshopUpgrade(id: UpgradeId): boolean {
    const item = WORKSHOP_UPGRADES.find((u) => u.id === id);
    if (!item) return false;
    if (this.career.unlockedUpgrades.includes(id)) return true;
    if (this.career.bankEUR < item.priceEUR) {
      this.showToast(`Need €${item.priceEUR} for ${item.name} (you have €${this.career.bankEUR}).`, 'danger');
      return false;
    }
    this.career.bankEUR -= item.priceEUR;
    this.career.unlockedUpgrades.push(id);
    saveCareer(this.career);
    this.applyCareerUpgrades();
    this.audio.playScoreChime(true);
    this.refreshCareerUI();
    this.renderWorkshopUI();
    this.showToast(`Installed: ${item.name}`, 'trick');
    return true;
  }

  private renderWorkshopUI(): void {
    const balEl = document.getElementById('workshop-balance');
    if (balEl) balEl.textContent = `€${this.career.bankEUR.toLocaleString()}`;

    const toolsGrid = document.getElementById('workshop-tools-grid');
    if (toolsGrid) {
      toolsGrid.innerHTML = '';
      for (const item of WORKSHOP_TOOLS) {
        const owned = this.career.unlockedTools.includes(item.tool);
        const equipped = this.tractor.activeTool === item.tool;
        const canAfford = this.career.bankEUR >= item.priceEUR;
        const card = document.createElement('div');
        card.className = `workshop-item${owned ? ' owned' : ''}`;
        const info = document.createElement('div');
        info.className = 'workshop-info';
        info.innerHTML = `<strong>${item.name}</strong><span>${item.desc}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hud-btn workshop-btn${owned ? ' active-toggle' : canAfford ? '' : ' locked'}`;
        if (equipped) {
          btn.textContent = 'Fitted';
          btn.disabled = true;
        } else if (owned) {
          btn.textContent = 'Fit Tool';
          btn.addEventListener('click', () => {
            if (this.isAtServiceBay()) {
              this.tractor.equipTool(item.tool, true);
              this.renderWorkshopUI();
            } else {
              this.showToast('Drive to Home Farm Tool Shed or Lagerhaus Ried Service Bay to fit tools.');
            }
          });
        } else {
          btn.textContent = `€${item.priceEUR}`;
          btn.addEventListener('click', () => this.buyWorkshopTool(item.tool));
        }
        card.appendChild(info);
        card.appendChild(btn);
        toolsGrid.appendChild(card);
      }
    }

    const upGrid = document.getElementById('workshop-upgrades-grid');
    if (upGrid) {
      upGrid.innerHTML = '';
      for (const item of WORKSHOP_UPGRADES) {
        const owned = this.career.unlockedUpgrades.includes(item.id);
        const canAfford = this.career.bankEUR >= item.priceEUR;
        const card = document.createElement('div');
        card.className = `workshop-item${owned ? ' owned' : ''}`;
        const info = document.createElement('div');
        info.className = 'workshop-info';
        info.innerHTML = `<strong>${item.name}</strong><span>${item.desc}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hud-btn workshop-btn${owned ? ' active-toggle' : canAfford ? '' : ' locked'}`;
        if (owned) {
          btn.textContent = 'Installed';
          btn.disabled = true;
        } else {
          btn.textContent = `€${item.priceEUR}`;
          btn.addEventListener('click', () => this.buyWorkshopUpgrade(item.id));
        }
        card.appendChild(info);
        card.appendChild(btn);
        upGrid.appendChild(card);
      }
    }

    // Populate Career Goals & Earnings History Ledger inside Workshop!
    const goalsDone = CAREER_GOALS.filter((g) => g.done(this.career)).length;
    const goalsSumEl = document.getElementById('career-goals-summary');
    if (goalsSumEl) goalsSumEl.textContent = `${goalsDone}/${CAREER_GOALS.length}`;
    const goalsList = document.getElementById('career-goals-list');
    if (goalsList) {
      goalsList.innerHTML = '';
      for (const g of CAREER_GOALS) {
        const done = g.done(this.career);
        const row = document.createElement('div');
        row.className = `ledger-row${done ? ' done' : ''}`;
        row.innerHTML = `<span>${done ? '✓' : '○'} ${g.title}</span><strong>${g.progressText(this.career)}</strong>`;
        goalsList.appendChild(row);
      }
    }
    const earnedEl = document.getElementById('career-total-earned');
    if (earnedEl) earnedEl.textContent = `Total: €${this.career.totalEarnedEUR.toLocaleString()}`;
    const earnList = document.getElementById('career-earnings-list');
    if (earnList) {
      earnList.innerHTML = '';
      if (this.career.earningsLog.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ledger-row';
        empty.innerHTML = '<span>Complete jobs or village orders to log payouts</span><strong>€0</strong>';
        earnList.appendChild(empty);
      } else {
        for (const e of this.career.earningsLog) {
          const row = document.createElement('div');
          row.className = 'ledger-row';
          row.innerHTML = `<span>${e.label}</span><strong>+€${e.amountEUR.toLocaleString()}</strong>`;
          earnList.appendChild(row);
        }
      }
    }
  }

  private recordEarning(label: string, amountEUR: number): void {
    this.career.bankEUR += amountEUR;
    this.career.totalEarnedEUR += amountEUR;
    this.career.earningsLog.unshift({ label, amountEUR });
    if (this.career.earningsLog.length > 10) {
      this.career.earningsLog.length = 10;
    }
    saveCareer(this.career);
    this.refreshCareerUI();
  }

  private setPaused(next: boolean, tab?: 'settings' | 'landmarks' | 'workshop' | 'controls' | 'credits'): void {
    if (!this.started) return;
    this.paused = next;
    if (!next) this.listeningBindAction = null;
    this.pauseOverlay.classList.toggle('hidden', !next);
    if (next) {
      this.renderWorkshopUI();
      this.renderLandmarksUI();
      if (tab) this.showPauseTab(tab);
    }
  }

  private showPauseTab(tab: 'settings' | 'landmarks' | 'workshop' | 'controls' | 'credits'): void {
    const tabs = document.querySelectorAll<HTMLButtonElement>('.pause-tab');
    tabs.forEach((b) => b.classList.toggle('active-toggle', b.dataset.tab === tab));
    document.getElementById('pause-pane-settings')!.classList.toggle('hidden', tab !== 'settings');
    document.getElementById('pause-pane-landmarks')!.classList.toggle('hidden', tab !== 'landmarks');
    document.getElementById('pause-pane-workshop')!.classList.toggle('hidden', tab !== 'workshop');
    document.getElementById('pause-pane-controls')!.classList.toggle('hidden', tab !== 'controls');
    document.getElementById('pause-pane-credits')!.classList.toggle('hidden', tab !== 'credits');
    if (tab === 'workshop') this.renderWorkshopUI();
    if (tab === 'landmarks') this.renderLandmarksUI();
  }

  private renderLandmarksUI(): void {
    const grid = document.getElementById('landmarks-journal-grid');
    const countEl = document.getElementById('landmarks-modal-count');
    const { found, total } = this.discoveries.getCount();
    if (countEl) countEl.textContent = `${found}/${total}`;
    if (!grid) return;
    grid.innerHTML = '';

    const catClue: Record<string, string> = {
      village: 'Explore the historic village streets of Münsing & Weipertshausen...',
      farm: 'Check working Bavarian farmyards, silos & rural country lanes...',
      lake: 'Head west down to Ammerland & Starnberger See shoreline...',
      nature: 'Wander off the main roads into alpine pastures & forest glades...'
    };

    for (const spot of this.discoveries.spots) {
      const isFound = this.discoveries.isDiscovered(spot.id);
      const card = document.createElement('div');
      card.className = `landmark-card${isFound ? ' found' : ''}`;
      const info = document.createElement('div');
      info.className = 'landmark-info';
      const cat = document.createElement('span');
      cat.className = 'landmark-cat';
      cat.textContent = isFound ? `★ ${spot.category}` : `○ ${spot.category}`;
      const title = document.createElement('div');
      title.className = 'landmark-title';
      title.textContent = isFound ? spot.title : 'Undiscovered Landmark';
      const sub = document.createElement('div');
      sub.className = 'landmark-sub';
      sub.textContent = isFound ? spot.subtitle : catClue[spot.category] ?? 'Explore the Bavarian valley...';
      info.append(cat, title, sub);
      card.appendChild(info);

      if (isFound) {
        const visitBtn = document.createElement('button');
        visitBtn.className = 'hud-btn small-btn';
        visitBtn.textContent = 'Visit';
        visitBtn.addEventListener('click', () => {
          this.setPaused(false);
          if (spot.id === 'starnberger_see_open') {
            this.switchVehicleMode('boat', false);
            this.vehicles.teleportActive(spot.x, spot.z, Math.PI * 0.5);
          } else {
            if (this.vehicles.mode === 'boat') this.switchVehicleMode('unimog', false);
            if (this.vehicles.mode === 'scorpion') {
              this.tractor.teleportTo(spot.x, spot.z + 10, 0);
            } else {
              this.vehicles.teleportActive(spot.x, spot.z + 10, 0);
            }
          }
          this.snapCameraToTractor();
          this.showToast(`Traveling to ${spot.title}`);
        });
        card.appendChild(visitBtn);
      }
      grid.appendChild(card);
    }
    appendSecretsJournal(grid, this.discoveries); // [quill/eggs]
  }

  private capturePostcard(): void {
    this.audio.playCameraShutter();
    const flash = document.getElementById('photo-flash');
    if (flash) {
      flash.classList.remove('hidden');
      flash.style.animation = 'none';
      void flash.offsetWidth;
      flash.style.animation = '';
      setTimeout(() => flash.classList.add('hidden'), 380);
    }
    // Render a crisp WebGL frame and download clean HUD-free PNG postcard!
    this.renderer.render(this.interiors.renderScene(this.scene), this.camera);
    try {
      const dataUrl = this.renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      const locSlug = this.getCurrentLocationName().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `bavaria-${locSlug}-${this.weather.preset}.png`;
      a.href = dataUrl;
      a.click();
      this.showToast(`📷 Postcard saved (${this.getCurrentLocationName()})!`);
    } catch {
      this.showToast('📷 Snapshot captured!');
    }
  }

  private refreshCareerUI(): void {
    this.careerBankEl.textContent = `€${this.career.bankEUR.toLocaleString()}`;
    this.rolloverEl.textContent = String(this.jobRollovers);
    const kmStr = `${this.career.totalKm.toFixed(1)} km`;
    this.odoEl.textContent = kmStr;
    this.freeplayOdoEl.textContent = kmStr;

    const depotBonus = this.career.unlockedUpgrades.includes('regional_depots') ? 1.25 : 1.0;
    const riedOrd = RIED_DAILY_ORDERS[this.career.riedOrderIdx % RIED_DAILY_ORDERS.length];
    const edekaOrd = EDEKA_DAILY_ORDERS[this.career.edekaOrderIdx % EDEKA_DAILY_ORDERS.length];
    const cntEl = document.getElementById('daily-orders-count');
    if (cntEl) cntEl.textContent = `${this.career.dailyOrdersCompleted} filled`;
    const rText = document.getElementById('ried-order-text');
    if (rText) rText.textContent = `Ried Co-op: ${riedOrd.needed} ${riedOrd.itemLabel} (${this.career.riedOrderProgress}/${riedOrd.needed})`;
    const rPay = document.getElementById('ried-order-pay');
    if (rPay) rPay.textContent = `+€${Math.round(riedOrd.bonusEUR * depotBonus)}`;
    const eText = document.getElementById('edeka-order-text');
    if (eText) eText.textContent = `EDEKA Market: ${edekaOrd.needed} ${edekaOrd.itemLabel} (${this.career.edekaOrderProgress}/${edekaOrd.needed})`;
    const ePay = document.getElementById('edeka-order-pay');
    if (ePay) ePay.textContent = `+€${Math.round(edekaOrd.bonusEUR * depotBonus)}`;
  }

  private applyTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    const envTex = createSkyEnvTexture(tod);
    if (this.currentEnvRT) this.currentEnvRT.dispose();
    this.currentEnvRT = this.pmrem.fromEquirectangular(envTex);
    this.scene.environment = this.currentEnvRT.texture;
    envTex.dispose();

    const configs: Record<
      TimeOfDay,
      {
        label: string;
        sky: number;
        fog: number;
        fogNear: number;
        fogFar: number;
        sunCol: number;
        sunInt: number;
        sunOff: [number, number, number];
        hemiSky: number;
        hemiInt: number;
        nightAmt: number;
        autoLights: boolean;
      }
    > = {
      afternoon: {
        label: 'Afternoon',
        sky: 0x8ebde0,
        fog: 0xb6d3e8,
        fogNear: 420,
        fogFar: 2150,
        sunCol: 0xfff3d4,
        sunInt: 1.85,
        sunOff: [65, 95, 45],
        hemiSky: 0xd6ecff,
        hemiInt: 0.85,
        nightAmt: 0.0,
        autoLights: false
      },
      sunset: {
        label: 'Golden Sunset',
        sky: 0xe69f66,
        fog: 0xebb07a,
        fogNear: 360,
        fogFar: 2050,
        sunCol: 0xffb866,
        sunInt: 1.72,
        sunOff: [-115, 28, -22],
        hemiSky: 0xffd09c,
        hemiInt: 0.72,
        nightAmt: 0.58,
        autoLights: true
      },
      dusk: {
        label: 'Blue Hour',
        sky: 0x22395c,
        fog: 0x2d466d,
        fogNear: 260,
        fogFar: 1550,
        sunCol: 0x99c4f2,
        sunInt: 0.56,
        sunOff: [-65, 45, -45],
        hemiSky: 0x5c82b8,
        hemiInt: 0.58,
        nightAmt: 1.0,
        autoLights: true
      },
      morning: {
        label: 'Morning Mist',
        sky: 0xb8d4e3,
        fog: 0xd6e3e8,
        fogNear: 220,
        fogFar: 1350,
        sunCol: 0xfff4e0,
        sunInt: 1.45,
        sunOff: [95, 45, 25],
        hemiSky: 0xe6f2fa,
        hemiInt: 0.92,
        nightAmt: 0.12,
        autoLights: false
      }
    };

    const cfg = configs[tod];
    const wx = this.weather ? this.weather.getAtmosphere() : null;
    const skyCol = new THREE.Color(cfg.sky);
    const fogCol = new THREE.Color(cfg.fog);
    const sunCol = new THREE.Color(cfg.sunCol);
    let fogNear = cfg.fogNear;
    let fogFar = cfg.fogFar;
    let sunInt = cfg.sunInt;
    let hemiInt = cfg.hemiInt;
    let nightAmt = cfg.nightAmt;

    if (wx) {
      if (wx.skyMixAmt > 0) skyCol.lerp(new THREE.Color(wx.skyMixHex), wx.skyMixAmt);
      if (wx.fogMixAmt > 0) fogCol.lerp(new THREE.Color(wx.fogMixHex), wx.fogMixAmt);
      fogNear *= wx.fogNearScale;
      fogFar *= wx.fogFarScale;
      sunInt *= wx.sunIntensityScale;
      sunCol.multiply(new THREE.Color(wx.sunTintHex));
      hemiInt *= wx.hemiIntensityScale;
      nightAmt = Math.min(1.0, nightAmt + wx.nightBoost);
    }

    this.scene.background = skyCol;
    this.scene.fog = new THREE.Fog(fogCol.getHex(), fogNear, fogFar);
    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = sunInt;
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.intensity = hemiInt;
    if (this.skyDomeMat) {
      const topC = new THREE.Color(
        tod === 'afternoon' ? 0x3f7ec2 : tod === 'sunset' ? 0x2c4476 : tod === 'dusk' ? 0x15284a : 0x7da8c7
      );
      const midC = new THREE.Color(
        tod === 'afternoon' ? 0x86bce6 : tod === 'sunset' ? 0xd97d6c : tod === 'dusk' ? 0x29436e : 0xb9d4e4
      );
      const horC = new THREE.Color(tod === 'sunset' ? 0xf6b36b : cfg.fog);
      if (wx && wx.skyMixAmt > 0) {
        const mixC = new THREE.Color(wx.skyMixHex);
        topC.lerp(mixC, wx.skyMixAmt);
        midC.lerp(mixC, wx.skyMixAmt);
        horC.lerp(new THREE.Color(wx.fogMixHex), wx.fogMixAmt);
      }
      this.skyDomeMat.uniforms.uTopColor.value.copy(topC);
      this.skyDomeMat.uniforms.uMidColor.value.copy(midC);
      this.skyDomeMat.uniforms.uHorizonColor.value.copy(horC);
      this.skyDomeMat.uniforms.uSunColor.value.copy(sunCol);
      this.skyDomeMat.uniforms.uSunDir.value.set(cfg.sunOff[0], cfg.sunOff[1], cfg.sunOff[2]).normalize();
      setLakeSky(midC.clone().lerp(topC, 0.5), horC, this.skyDomeMat.uniforms.uSunDir.value, sunCol, Math.min(1, sunInt / 1.85));
    }
    if (this.cloudMat) {
      const cCol = new THREE.Color(
        tod === 'sunset' ? 0xffd2b0 : tod === 'dusk' ? 0x3b4d6b : tod === 'morning' ? 0xf5f8fa : 0xf7f9fb
      );
      if (wx && wx.preset === 'rain') cCol.lerp(new THREE.Color(0x52606e), 0.72);
      else if (wx && wx.preset === 'winter') cCol.lerp(new THREE.Color(0xe6eef6), 0.55);
      this.cloudMat.color.copy(cCol);
    }
    if (wx) {
      this.farm.setTerrainSeason(wx.snowAmount, wx.autumnAmount, wx.wetness);
      this.realWorld.setSeason(wx.snowAmount, wx.autumnAmount);
      applyNatureSeason(wx.preset, wx.snowAmount, wx.autumnAmount, wx.springAmount ?? 0, tod); // Nature workstream
      this.audio.setWeatherRain(wx.wetness);
      this.btnWeather.textContent = wx.label;
      this.btnPauseWeather.textContent = wx.label;
    }
    this.realWorld.setNightMode(nightAmt);
    this.vehicles.setNightMode(nightAmt);
    this.interiors?.setDaylight(nightAmt); // quill/interiors
    this.setWorkLights(cfg.autoLights || (wx !== null && wx.preset === 'rain'));
    this.btnTime.textContent = cfg.label;
  }

  private applyWeatherPreset(preset: WeatherPreset, showFeedback = true): void {
    const wx = this.weather.setPreset(preset);
    this.applyTimeOfDay(this.timeOfDay);
    if (showFeedback) {
      this.showToast(`Season & Weather: ${wx.label}`);
    }
  }

  private cycleWeatherPreset(): void {
    const wx = this.weather.cyclePreset();
    this.applyTimeOfDay(this.timeOfDay);
    this.showToast(`Season & Weather: ${wx.label}`);
  }

  private refreshDiscoveryUI(): void {
    const { found, total } = this.discoveries.getCount();
    // [quill/eggs] secrets count alongside landmarks
    const sec = this.discoveries.getSecretCount();
    this.discoveryBadgeEl.textContent = `★ ${found}/${total} · ✦ ${sec.found}/${sec.total}`;
  }

  private cycleTimeOfDay(): void {
    const order: TimeOfDay[] = ['afternoon', 'sunset', 'dusk', 'morning'];
    const next = order[(order.indexOf(this.timeOfDay) + 1) % order.length];
    this.applyTimeOfDay(next);
    this.showToast(`Sky: ${this.btnTime.textContent}`);
  }

  private setWorkLights(on: boolean): void {
    this.tractor.setWorkLights(on);
    this.btnLights.textContent = on ? 'Lights: On' : 'Lights: Off';
    this.btnLights.classList.toggle('active-toggle', on);
  }

  private setMode(next: GameMode): void {
    this.mode = next;
    this.tractor.freePlayMode = next === 'freeplay';
    this.farmPanel.classList.toggle('hidden', next !== 'farm');
    this.freeplayPanel.classList.toggle('hidden', next !== 'freeplay');
    this.btnMode.textContent = next === 'freeplay' ? 'Explore' : 'Farm work';
    this.btnMode.classList.toggle('free-active', next === 'freeplay');

    const c = BAVARIAN_CONTRACTS.find((x) => x.id === this.activeContractId)!;
    positionWaypointBeacon(this.waypointBeacon, c.targetX, c.targetZ, next === 'farm');
    this.guideArrow.visible = next === 'farm' && this.started;

    if (this.started) {
      this.showToast(next === 'freeplay' ? 'Explore: free roam, no jobs' : 'Farm work: jobs for the Scorpion');
    }
  }

  private recordDamage(): void {
    if (!this.started) return;
    this.damagedCount++;
    this.jobDamagedCount++;
    this.damagedEl.textContent = String(this.jobDamagedCount);
    this.damagedEl.className = this.jobDamagedCount > 0 ? 'warn' : 'ok';
    this.starsEl.textContent =
      this.jobDamagedCount === 0 ? '★★★' : this.jobDamagedCount <= 2 ? '★★☆' : '★☆☆';
  }

  private handleSilagePop(prop: FarmProp, reason: string): void {
    if (!this.propMgr.popSilage(prop)) return;
    this.audio.playPlasticPop();
    const pos = new THREE.Vector3(prop.body.position.x, prop.body.position.y + 0.4, prop.body.position.z);
    this.particles.spawnPlasticPop(pos);
    this.recordDamage();
    this.showToast(`${reason} 💨`, 'danger');
  }

  private handlePropDamage(prop: FarmProp, reason: string): void {
    if (!this.propMgr.damageOrCrushProp(prop)) return;
    const isMetal = prop.kind === 'barrel';
    this.audio.playCrush(isMetal);
    const pos = new THREE.Vector3(prop.body.position.x, prop.body.position.y + 0.35, prop.body.position.z);
    const colors =
      prop.kind === 'pumpkin'
        ? [0xd96518, 0xf2932c, 0x4b7328]
        : prop.kind === 'barrel'
          ? [0xb34329, 0x747c82, 0xe3d6b8]
          : [0xbc864c, 0x8f5d2b, 0xd43828];
    this.particles.spawnCrush(pos, colors);

    if (prop.kind !== 'barrel') {
      this.recordDamage();
      this.showToast(
        this.mode === 'freeplay' ? reason : `${reason} (Toss wreckage in Skip!)`,
        'danger'
      );
    } else {
      this.showToast(reason, 'trick');
    }
  }

  private completeContract(contractId: ContractId): void {
    if (this.contractCompletedThisRun.has(contractId)) return;
    this.contractCompletedThisRun.add(contractId);
    const c = BAVARIAN_CONTRACTS.find((x) => x.id === contractId)!;
    const stars =
      this.jobDamagedCount === 0 && this.jobRollovers === 0 && this.jobElapsedSec <= c.parSeconds
        ? 3
        : this.jobDamagedCount <= 1 && this.jobRollovers <= 1
          ? 2
          : 1;
    const bonus = stars === 3 ? 300 : stars === 2 ? 100 : 0;
    const totalPay = c.payoutEUR + bonus;
    if (!this.career.completedIds.includes(contractId)) {
      this.career.completedIds.push(contractId);
    }
    this.career.bestStars[contractId] = Math.max(this.career.bestStars[contractId] ?? 0, stars);
    this.recordEarning(c.shortTitle, totalPay);
    this.populateContractsUI();

    const mins = Math.floor(this.jobElapsedSec / 60);
    const secs = String(Math.floor(this.jobElapsedSec % 60)).padStart(2, '0');
    this.audio.playScoreChime(true);
    this.particles.spawnConfetti(this.tractor.position.clone().add(new THREE.Vector3(0, 3.5, 0)));
    this.victoryTitle.textContent = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ${c.title} Complete!`;
    this.victorySub.textContent = `Time ${mins}:${secs} · Earned +€${(c.payoutEUR + bonus).toLocaleString()} · Completed ${this.career.completedIds.length}/${BAVARIAN_CONTRACTS.length} Jobs`;
    this.victoryBanner.classList.remove('hidden');
  }

  private showToast(msg: string, style: 'normal' | 'trick' | 'danger' = 'normal'): void {
    const el = document.createElement('div');
    el.className = style === 'normal' ? 'toast' : `toast ${style}`;
    el.textContent = msg;
    this.toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }

  private updateToolReadout(): void {
    const info = TOOL_META[this.tractor.activeTool];
    this.activeToolName.textContent = info.name;
    this.activeToolTip.textContent = info.tip;
  }

  private toggleHudVisibility(): void {
    this.hudHidden = !this.hudHidden;
    this.hud.classList.toggle('hud-hidden', this.hudHidden);
    this.btnToggleHud.textContent = this.hudHidden ? 'HUD: Hidden [U]' : 'HUD: Shown [U]';
    this.btnToggleHud.classList.toggle('active-toggle', this.hudHidden);
    this.showToast(this.hudHidden ? 'HUD Hidden — press [U] to restore' : 'HUD Restored');
  }

  private toggleActiveSidePanel(): void {
    const panel = this.mode === 'farm' ? this.farmPanel : this.freeplayPanel;
    panel.classList.toggle('collapsed');
  }

  private toggleHints(): void {
    this.hintsOn = !this.hintsOn;
    this.settings.hints = this.hintsOn;
    saveSettings(this.settings);
    this.farm.setHintsVisible(this.hintsOn);
    this.btnHints.textContent = this.hintsOn ? 'Hints: On' : 'Hints: Off';
    this.btnHints.classList.toggle('active-toggle', this.hintsOn);
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.btnMode.addEventListener('click', () => {
      this.setMode(this.mode === 'farm' ? 'freeplay' : 'farm');
      // Explore workstream: farm work is done in the Scorpion, so call it over if you are on foot or in another vehicle
      if (this.mode === 'farm' && this.vehicles.mode !== 'scorpion') this.switchVehicleMode('scorpion', false);
    });
    this.btnWeather.addEventListener('click', () => this.cycleWeatherPreset());
    this.btnPauseWeather.addEventListener('click', () => this.cycleWeatherPreset());
    this.btnTime.addEventListener('click', () => this.cycleTimeOfDay());
    this.btnLights.addEventListener('click', () => this.setWorkLights(!this.tractor.workLightsOn));
    this.contractSelect.addEventListener('change', () => {
      this.selectContract(this.contractSelect.value as ContractId, true);
      const c = BAVARIAN_CONTRACTS.find((x) => x.id === this.activeContractId)!;
      this.showToast(`Contract: ${c.title} (${c.village})`);
    });
    document.getElementById('btn-goto-job')!.addEventListener('click', () => {
      const c = BAVARIAN_CONTRACTS.find((x) => x.id === this.activeContractId)!;
      this.ensureContractPickupCargo(c.id, false);
      this.tractor.teleportTo(c.startSpot.x, c.startSpot.z, c.startSpot.heading);
      this.camYawOffset = 0.2;
      this.snapCameraToTractor();
      if (!this.isToolUnlocked(c.recommendedTool)) {
        const tItem = WORKSHOP_TOOLS.find((t) => t.tool === c.recommendedTool);
        this.showToast(`Moved to ${c.shortTitle} — buy ${TOOL_META[c.recommendedTool].name} (€${tItem?.priceEUR ?? 0}) in Workshop [B]`);
      } else if (c.id === 'yard_shift') {
        this.showToast('Home Farm Yard: sort pallets, bales, logs, pumpkins, and scrap into their zones.');
      } else {
        const cargoLabel =
          c.requiredKind === 'crate' || c.requiredKind === 'yard_crates'
            ? 'a Produce Pallet'
            : c.requiredKind === 'log'
              ? 'Pine Logs'
              : c.requiredKind === 'hay'
                ? 'Dry Hay Bales'
                : c.requiredKind === 'pumpkin'
                  ? 'Harvest Pumpkins'
                  : 'Wrapped Silage Bales';
        this.showToast(`Pick up ${cargoLabel} here, then follow the green arrow to ${c.village}.`);
      }
    });
    document.getElementById('btn-open-workshop')!.addEventListener('click', () => {
      this.setPaused(true, 'workshop');
    });
    document.getElementById('btn-replay-job')!.addEventListener('click', () => {
      this.contractCompletedThisRun.delete(this.activeContractId);
      this.jobElapsedSec = 0;
      this.jobDamagedCount = 0;
      this.jobRollovers = 0;
      this.damagedEl.textContent = '0';
      this.damagedEl.className = 'ok';
      this.rolloverEl.textContent = '0';
      this.victoryBanner.classList.add('hidden');
      this.ensureContractPickupCargo(this.activeContractId, true);
      this.showToast('Job reset and cargo ready.');
    });

    const doWinch = () => {
      this.tractor.rightTractorInPlace();
      this.audio.playHitch(true);
      this.showToast('Recovery Winch — Back on all 4 tires!');
    };
    document.getElementById('btn-winch')!.addEventListener('click', () => {
      this.setPaused(false);
      doWinch();
    });
    document.getElementById('btn-banner-winch')!.addEventListener('click', doWinch);
    this.btnToggleHud.addEventListener('click', () => this.toggleHudVisibility());
    document.getElementById('btn-toggle-farm-panel')!.addEventListener('click', () => {
      this.farmPanel.classList.toggle('collapsed');
    });
    document.getElementById('btn-toggle-freeplay-panel')!.addEventListener('click', () => {
      this.freeplayPanel.classList.toggle('collapsed');
    });
    document.getElementById('btn-toggle-minimap')!.addEventListener('click', () => {
      const wrap = document.getElementById('minimap-panel')!;
      const collapsed = wrap.classList.toggle('minimap-collapsed');
      document.getElementById('btn-toggle-minimap')!.textContent = collapsed ? '+' : '−';
    });
    this.gearBadge.addEventListener('click', () => {
      const g = this.tractor.cycleGear();
      this.showToast(`Varipower Gear: ${VARIPOWER_GEARS[g].label} km/h`);
    });

    // Real-World OSM GPS Fast Travel buttons (moves whichever vehicle/mode you're currently using!)
    const fastTravel = (x: number, z: number, heading: number, toast: string, camYaw = 0.18) => {
      this.interiors.cancel(); // quill/interiors
      if (this.vehicles.mode === 'boat') {
        this.switchVehicleMode('unimog', false);
      }
      if (this.vehicles.mode === 'scorpion') {
        this.tractor.teleportTo(x, z, heading);
      } else {
        this.vehicles.teleportActive(x, z, heading);
      }
      this.camYawOffset = camYaw;
      this.snapCameraToTractor();
      const locName = this.getCurrentLocationName();
      this.locationReadout.textContent = locName;
      this.showToast(toast);
    };

    // Instant Vehicle / Exploration Mode Switcher buttons [1-5]
    const vehBtnMap: Record<VehicleMode, string> = {
      scorpion: 'btn-veh-scorpion',
      unimog: 'btn-veh-unimog',
      bike: 'btn-veh-bike',
      foot: 'btn-veh-foot',
      boat: 'btn-veh-boat',
      car: 'btn-veh-car'
    };
    (Object.keys(vehBtnMap) as VehicleMode[]).forEach((m) => {
      document.getElementById(vehBtnMap[m])?.addEventListener('click', () => {
        this.switchVehicleMode(m, true);
      });
    });
    document.getElementById('btn-tp-farm')!.addEventListener('click', () => {
      // Explore workstream: on foot or in your car you arrive at Home; the work vehicles arrive in the home yard
      const m = this.vehicles.mode;
      const spot = m === 'foot' ? HOME_FOOT_SPOT : m === 'car' ? HOME_CAR_SPOT : FARM_SPAWN;
      fastTravel(spot.x, spot.z, spot.heading, 'Home (Wimpasing)', m === 'foot' ? 0.35 : 0.18);
    });
    document.getElementById('btn-tp-lake')!.addEventListener('click', () => {
      // Dead-center on flat paved Nördliche Seestraße (0–1° slope, 4/4 tires) with camera framing Schloss Ammerland & Starnberger See!
      fastTravel(-998.0, 825.0, 2.94, 'Sebald & Schloss', -1.22);
    });
    document.getElementById('btn-tp-ried')!.addEventListener('click', () => {
      // Flat paved Graf-Pocci-Weg looking straight across Lagerhaus Ried Co-op & Service Bay!
      fastTravel(-245.5, 380.0, 2.55, 'Ried Co-op', 0.22);
    });
    document.getElementById('btn-tp-village')!.addEventListener('click', () => {
      // Dead-center on main paved Münsing village road facing east past St. Mariä Himmelfahrt, Maibaum & Zum Altwirt!
      fastTravel(1370.0, 1004.5, -1.79, 'Münsing Church');
    });
    document.getElementById('btn-tp-edeka')!.addEventListener('click', () => {
      // Flat paved Höhenrainer Straße facing northeast into the sunlit EDEKA Graf Bauernmarkt forecourt!
      fastTravel(1574.0, 919.5, -0.78, 'EDEKA Market', 0.14);
    });
    document.getElementById('btn-tp-dairy')!.addEventListener('click', () => {
      // Flat open gravel courtyard looking north-west straight at the open 60m drive-through Dairy Barn, calf hutches & East hall!
      // Explore workstream: the Scorpion is parked on DAIRY_SCORPION_SPOT, so other vehicles arrive beside it
      if (this.vehicles.mode === 'scorpion') fastTravel(577.5, -704.5, 0.28, 'Dairy Farm (Weipertshausen)', 0.06);
      else fastTravel(DAIRY_ARRIVAL_SPOT.x, DAIRY_ARRIVAL_SPOT.z, DAIRY_ARRIVAL_SPOT.heading, 'Dairy Farm (Weipertshausen)', 0.3);
    });
    document.getElementById('btn-tp-weipert')!.addEventListener('click', () => {
      // Right on Weipertshausen main street heading north into the hamlet!
      fastTravel(496.0, -1189.0, 0.12, 'Weipertshausen');
    });
    document.getElementById('btn-career-tp-ried')!.addEventListener('click', () => {
      this.setPaused(false);
      fastTravel(-245.5, 380.0, 2.55, 'Ried Co-op', 0.22);
    });
    document.getElementById('btn-career-tp-edeka')!.addEventListener('click', () => {
      this.setPaused(false);
      fastTravel(1574.0, 919.5, -0.78, 'EDEKA Market', 0.14);
    });
    document.getElementById('btn-tp-demo')!.addEventListener('click', () => {
      fastTravel(DEMO_SITE_CENTER.x, DEMO_SITE_CENTER.z + 25, 0, 'Old Farmstead');
    });
    document.getElementById('btn-reset-demo')!.addEventListener('click', () => {
      this.destruction.resetDemolitionSite();
      this.showToast('Demolition site reset.');
    });

    window.addEventListener('keydown', (e) => {
      if (this.listeningBindAction) {
        e.preventDefault();
        if (e.code !== 'Escape') {
          this.settings.keybinds[this.listeningBindAction] = e.code;
          saveSettings(this.settings);
        }
        this.listeningBindAction = null;
        this.renderKeybindGrid();
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);

      if (!this.started) return;

      if (e.code === 'Escape') {
        e.preventDefault();
        this.setPaused(!this.paused);
        return;
      }
      if (this.paused) return;

      const kb = this.settings.keybinds;
      if (e.code === kb.winch) {
        e.preventDefault();
        doWinch();
      } else if (e.code === kb.couple) {
        this.handleHitchAction();
      } else if (e.code === 'KeyB') {
        this.setPaused(true, 'workshop');
      } else if (e.code === 'KeyM') {
        this.toggleHints();
      } else if (e.code === kb.sky) {
        this.cycleTimeOfDay();
      } else if (e.code === kb.lights) {
        if (this.vehicles.mode === 'car') {
          this.showToast(this.vehicles.toggleCarLights() ? 'Headlights on' : 'Headlights off');
        } else {
          this.setWorkLights(!this.tractor.workLightsOn);
        }
      } else if (e.code === 'Digit1') {
        this.switchVehicleMode('scorpion', true);
      } else if (e.code === 'Digit2') {
        this.switchVehicleMode('unimog', true);
      } else if (e.code === 'Digit3') {
        this.switchVehicleMode('bike', true);
      } else if (e.code === 'Digit4') {
        this.switchVehicleMode('foot', true);
      } else if (e.code === 'Digit5') {
        this.switchVehicleMode('boat', true);
      } else if (e.code === 'Digit6') {
        this.switchVehicleMode('car', true);
      } else if (e.code === kb.interact) {
        if (!e.repeat) this.handleInteract(); // holding E must not hop in and out repeatedly
      } else if (e.code === kb.horn) {
        const activePos = this.vehicles.getActivePosition(this.tractor.position);
        if (this.vehicles.mode === 'bike') {
          this.audio.playBikeBell();
          const scared = this.realWorld.scarePedestriansNear(activePos, 16);
          const moos = this.easterEggs.onHorn(activePos); // [quill/eggs]
          this.showToast(moos > 0 ? 'Ring-ring! Muuuh! The cows answer.' : scared > 0 ? `Ring-ring! ${scared} villager(s) waved.` : 'Ring-ring!');
        } else {
          this.audio.playHorn();
          const scared = this.realWorld.scarePedestriansNear(activePos, 24);
          const moos = this.easterEggs.onHorn(activePos); // [quill/eggs]
          this.showToast(moos > 0 ? 'Honk! Muuuh! The cows answer back.' : scared > 0 ? `Horn startled ${scared} villager(s).` : 'Horn');
        }
      } else if (e.code === kb.gear) {
        const g = this.tractor.cycleGear();
        this.showToast(`Gear: ${VARIPOWER_GEARS[g].label} km/h`);
      } else if (e.code === kb.steerMode) {
        this.cycleSteerUI();
      } else if (e.code === kb.camera) {
        this.cycleCamera();
      } else if (e.code === 'KeyY') {
        this.cycleWeatherPreset();
      } else if (e.code === 'F2') {
        e.preventDefault();
        this.capturePostcard();
      } else if (e.code === kb.hideHud || e.code === 'F1') {
        e.preventDefault();
        this.toggleHudVisibility();
      } else if (e.code === kb.panel) {
        this.toggleActiveSidePanel();
      }
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });
    window.addEventListener('mouseup', () => {
      this.isDragging = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      const sens = this.settings.mouseSens / 100;
      this.camYawOffset -= dx * 0.0065 * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.005 * sens, 0.14, 1.18);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.01, 6.0, 38);
      },
      { passive: false }
    );

    // Title screen: "Explore" (#start-btn, primary) and "Farm work" (#start-farm-btn). ?mode=farm picks farm work.
    document.getElementById('start-btn')!.addEventListener('click', () => {
      const urlMode = new URLSearchParams(window.location.search).get('mode');
      this.startGame(urlMode === 'farm' ? 'farm' : 'freeplay');
    });
    document.getElementById('start-farm-btn')?.addEventListener('click', () => this.startGame('farm'));

    document.getElementById('btn-help')!.addEventListener('click', () => {
      this.setPaused(!this.paused, 'settings');
    });
    this.discoveryBadgeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setPaused(true, 'landmarks');
    });
    document.getElementById('btn-photo-snap')?.addEventListener('click', () => {
      this.setPaused(false);
      setTimeout(() => this.capturePostcard(), 60);
    });
    document.getElementById('btn-pause-resume')!.addEventListener('click', () => this.setPaused(false));
    document.querySelectorAll<HTMLButtonElement>('.pause-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.showPauseTab((btn.dataset.tab as 'settings' | 'landmarks' | 'workshop' | 'controls' | 'credits') ?? 'settings');
      });
    });
    (document.getElementById('set-quality') as HTMLSelectElement).addEventListener('change', (e) => {
      this.settings.quality = (e.target as HTMLSelectElement).value as GraphicsQuality;
      saveSettings(this.settings);
      this.applySettings();
    });
    (document.getElementById('set-volume') as HTMLInputElement).addEventListener('input', (e) => {
      this.settings.volume = Number((e.target as HTMLInputElement).value);
      saveSettings(this.settings);
      this.applySettings();
    });
    (document.getElementById('set-mouse-sens') as HTMLInputElement).addEventListener('input', (e) => {
      this.settings.mouseSens = Number((e.target as HTMLInputElement).value);
      saveSettings(this.settings);
      this.applySettings();
    });
    document.getElementById('btn-reset-binds')!.addEventListener('click', () => {
      this.settings.keybinds = { ...DEFAULT_KEYBINDS };
      this.listeningBindAction = null;
      saveSettings(this.settings);
      this.renderKeybindGrid();
      this.showToast('Key bindings reset to defaults.');
    });
    (document.getElementById('set-ambience') as HTMLInputElement).addEventListener('change', (e) => {
      this.settings.ambience = (e.target as HTMLInputElement).checked;
      saveSettings(this.settings);
      this.applySettings();
    });
    document.getElementById('btn-pause-replay')!.addEventListener('click', () => {
      this.setPaused(false);
      document.getElementById('btn-replay-job')!.click();
    });
    document.getElementById('btn-pause-reset-save')!.addEventListener('click', () => {
      this.career = defaultCareerStats();
      saveCareer(this.career);
      this.contractCompletedThisRun.clear();
      this.applyCareerUpgrades();
      this.populateContractsUI();
      this.renderWorkshopUI();
      this.refreshCareerUI();
      this.showToast('Career save reset to €500');
    });

    this.btnCamera.addEventListener('click', () => this.cycleCamera());
    this.btnHints.addEventListener('click', () => this.toggleHints());

    this.btnSound.addEventListener('click', () => {
      this.audio.setEnabled(!this.audio.enabled);
      this.btnSound.textContent = this.audio.enabled ? 'SFX: On' : 'SFX: Off';
    });

    document.getElementById('btn-hitch-action')!.addEventListener('click', () => {
      this.handleHitchAction();
    });

    document.getElementById('btn-mess')!.addEventListener('click', () => {
      this.propMgr.spawnExtraChaosWave(this.tractor.position.x, this.tractor.position.z);
      this.audio.playScoreChime(false);
      this.showToast('Dropped Fresh Props Nearby!', 'trick');
    });

    document.getElementById('btn-victory-freeplay')!.addEventListener('click', () => {
      this.victoryBanner.classList.add('hidden');
      this.setMode('freeplay');
    });

    document.getElementById('btn-victory-close')!.addEventListener('click', () => {
      this.victoryBanner.classList.add('hidden');
      const idx = BAVARIAN_CONTRACTS.findIndex((c) => c.id === this.activeContractId);
      const next = BAVARIAN_CONTRACTS[(idx + 1) % BAVARIAN_CONTRACTS.length];
      this.selectContract(next.id, true);
      this.showToast(`Next Job: ${next.title}`);
    });
  }

  /**
   * Explore: on foot outside Home in Wimpasing, your car parked beside you, the Scorpion and Unimog at the
   * Weipertshausen dairy farm. Farm work: in the Scorpion in the home yard, as before.
   */
  private startGame(mode: GameMode): void {
    if (this.started) return;
    this.started = true;
    if (!new URLSearchParams(window.location.search).has('mute')) {
      this.audio.init();
      if (mode === 'farm') this.audio.playHorn();
    }
    this.startOverlay.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.setMode(mode);
    if (mode === 'freeplay') {
      this.tractor.equipTool('grapple', false);
      this.updateToolReadout();
      this.tractor.teleportTo(DAIRY_SCORPION_SPOT.x, DAIRY_SCORPION_SPOT.z, DAIRY_SCORPION_SPOT.heading);
      this.vehicles.park('unimog', DAIRY_UNIMOG_SPOT);
      this.vehicles.park('car', HOME_CAR_SPOT);
      this.vehicles.park('bike', HOME_BIKE_SPOT);
      this.vehicles.park('foot', HOME_FOOT_SPOT); // you are the walker now
      this.switchVehicleMode('foot', false, 'stay');
      this.camYawOffset = 0.35;
      this.camPitch = 0.24;
      this.snapCameraToTractor();
      this.showToast('Home in Wimpasing. Walk to your car and press [E] to get in.');
    } else {
      this.snapCameraToTractor();
    }
  }

  /** E / gamepad Y: get into the vehicle you are standing next to, or get out of the one you are in. */
  private handleInteract(): void {
    if (this.vehicles.mode === 'foot') {
      // quill/interiors: doors, exits and in-room hotspots take priority over vehicles; inside a building
      // there are no vehicles to get into.
      if (this.interiors.tryInteract()) return;
      if (this.interiors.isInside) return;
      const near = this.vehicles.findNearbyVehicle(this.tractor.position, this.tractor.heading);
      if (!near) {
        this.showToast('Nothing to get into here. Walk up to a vehicle, or press [1]-[6] to call one.');
        return;
      }
      if (near.mode === 'boat') this.vehicles.recallBoatToPier();
      this.switchVehicleMode(near.mode, false, 'enter');
      this.audio.playHitch(true);
      return;
    }
    const speed = Math.abs(this.vehicles.getActiveSpeedMs(this.tractor.speed));
    if (speed > 2.2 && this.vehicles.mode !== 'boat') {
      this.showToast('Slow down to get out.');
      return;
    }
    if (this.vehicles.mode === 'scorpion' && this.tractor.isTipped) {
      this.tractor.rightTractorInPlace();
    }
    if (!this.vehicles.exitToFoot(this.tractor.position, this.tractor.heading)) {
      this.showToast('Steer to the pier or the shore to get out.');
      return;
    }
    this.audio.playHitch(false);
    this.switchVehicleMode('foot', false, 'stay');
  }

  private handleHitchAction(): void {
    // At Lagerhaus Ried Service Pad, allow cycling any owned attachment on the spot!
    const distRied = Math.hypot(
      this.tractor.position.x - this.realWorld.riedDepotPos.x,
      this.tractor.position.z - this.realWorld.riedDepotPos.z
    );
    if (distRied < 14) {
      const avail: UnlockableTool[] =
        this.mode === 'freeplay'
          ? ['forks', 'spike', 'grabber', 'grapple', 'bucket']
          : this.career.unlockedTools;
      if (avail.length > 0) {
        const curIdx = avail.indexOf(this.tractor.activeTool as UnlockableTool);
        const nextTool = avail[(curIdx + 1) % avail.length];
        this.tractor.equipTool(nextTool, true);
        this.showToast(`Ried Service Bay: fitted ${TOOL_META[nextTool].name}`);
        return;
      }
    }

    const acted = this.tractor.tryHitchNearby(
      this.farm.rackSpots,
      (t) => this.isToolUnlocked(t),
      (locked) => {
        const item = WORKSHOP_TOOLS.find((w) => w.tool === locked);
        this.showToast(`${TOOL_META[locked].name} locked — buy in Workshop [B] (€${item?.priceEUR ?? 0})`, 'danger');
      }
    );
    if (!acted) {
      this.showToast('Drive to the Home Farm Tool Shed or Lagerhaus Ried Service Bay to swap tools.');
    }
  }

  private cycleSteerUI(): void {
    const mode = this.tractor.cycleSteeringMode();
    const label = mode === '4WS' ? '4WS' : mode === '2WS' ? '2WS' : 'Crab';
    this.steerBadge.textContent = label;
    this.showToast(`Steering: ${mode}`);
  }

  private cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'cab', 'boom'];
    this.cameraMode = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    const labels: Record<CameraMode, string> = {
      chase: 'Cam: Chase',
      cab: 'Cam: In-Cab',
      boom: 'Cam: Boom Tip'
    };
    this.btnCamera.textContent = labels[this.cameraMode];
  }

  private readInput(): TractorInput {
    if (!this.started) {
      return {
        throttle: 0,
        steer: 0,
        boost: false,
        creep: false,
        boomLift: 0,
        boomExtend: 0,
        headTilt: 0,
        actionHeld: false
      };
    }

    const kb = this.settings.keybinds;
    let throttle = (this.keys.has(kb.forward) ? 1 : 0) - (this.keys.has(kb.backward) ? 1 : 0);
    let steer = (this.keys.has(kb.left) ? 1 : 0) - (this.keys.has(kb.right) ? 1 : 0);
    let boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    let creep = this.keys.has('AltLeft') || this.keys.has('AltRight');
    let boomLift =
      (this.keys.has(kb.boomUp) || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has(kb.boomDown) || this.keys.has('ArrowDown') ? 1 : 0);
    let boomExtend =
      (this.keys.has(kb.boomExtend) || this.keys.has('PageUp') ? 1 : 0) -
      (this.keys.has(kb.boomRetract) || this.keys.has('PageDown') ? 1 : 0);
    let headTilt =
      (this.keys.has(kb.tiltUp) || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has(kb.tiltDown) || this.keys.has('ArrowLeft') ? 1 : 0);
    let actionHeld = this.keys.has(kb.grab);

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (gp) {
      const dead = (v: number) => (Math.abs(v) < 0.14 ? 0 : v);
      const rt = gp.buttons[7]?.value ?? 0;
      const lt = gp.buttons[6]?.value ?? 0;
      if (rt > 0.08 || lt > 0.08) throttle = rt - lt;
      const lx = dead(gp.axes[0] ?? 0);
      if (lx !== 0) steer = -lx;
      const rx = dead(gp.axes[2] ?? 0);
      const ry = dead(gp.axes[3] ?? 0);
      if (ry !== 0) boomLift = -ry;
      if (rx !== 0) headTilt = rx;
      if (gp.buttons[5]?.pressed) boomExtend = 1;
      if (gp.buttons[4]?.pressed) boomExtend = -1;
      if (gp.buttons[0]?.pressed) actionHeld = true;
      if (gp.buttons[10]?.pressed) boost = true;
      if (gp.buttons[11]?.pressed) creep = true;

      // On foot and in the other vehicles the left stick also walks/drives, and the right stick orbits the camera
      if (this.vehicles.mode !== 'scorpion') {
        const ly = dead(gp.axes[1] ?? 0);
        if (rt <= 0.08 && lt <= 0.08 && ly !== 0) throttle = -ly;
        if (rx !== 0 || ry !== 0) {
          this.camYawOffset -= rx * 0.045;
          this.camPitch = THREE.MathUtils.clamp(this.camPitch + ry * 0.025, 0.08, 1.18);
          this.lastCamDragAt = this.elapsed;
        }
        boomLift = 0;
        headTilt = 0;
      }

      const pressedEdge = (idx: number) => Boolean(gp.buttons[idx]?.pressed) && !this.prevGamepadButtons[idx];
      if (pressedEdge(3)) this.handleInteract(); // Y: doors, get in / get out
      if (pressedEdge(12) && this.vehicles.mode === 'scorpion') this.handleHitchAction(); // D-pad up: couple tool
      if (pressedEdge(2) && this.vehicles.mode === 'scorpion') this.cycleSteerUI();
      if (pressedEdge(8)) this.tractor.rightTractorInPlace();
      if (pressedEdge(9)) this.setPaused(!this.paused);
      if (pressedEdge(1)) {
        const hornPos = this.vehicles.getActivePosition(this.tractor.position);
        if (this.vehicles.mode === 'bike') this.audio.playBikeBell();
        else if (this.vehicles.mode !== 'foot') this.audio.playHorn();
        this.realWorld.scarePedestriansNear(hornPos, 24);
        this.easterEggs.onHorn(hornPos); // [quill/eggs]
      }
      this.prevGamepadButtons = gp.buttons.map((b) => b.pressed);
    }

    const showCreepOrLimit = creep || this.tractor.boomSpeedLimited;
    this.creepBadge.classList.toggle('hidden', !showCreepOrLimit);
    if (this.tractor.boomSpeedLimited && !creep) {
      this.creepBadge.textContent = 'Boom Limit';
      this.creepBadge.classList.add('pill-hot');
    } else {
      this.creepBadge.textContent = 'Creep';
      this.creepBadge.classList.remove('pill-hot');
    }

    if (this.syntheticInput) {
      return {
        throttle: this.syntheticInput.throttle ?? 0,
        steer: this.syntheticInput.steer ?? 0,
        boost: this.syntheticInput.boost ?? false,
        creep: this.syntheticInput.creep ?? false,
        boomLift: this.syntheticInput.boomLift ?? 0,
        boomExtend: this.syntheticInput.boomExtend ?? 0,
        headTilt: this.syntheticInput.headTilt ?? 0,
        actionHeld: this.syntheticInput.actionHeld ?? false
      };
    }

    return {
      throttle: THREE.MathUtils.clamp(throttle, -1, 1),
      steer: THREE.MathUtils.clamp(steer, -1, 1),
      boost,
      creep,
      boomLift: THREE.MathUtils.clamp(boomLift, -1, 1),
      boomExtend: THREE.MathUtils.clamp(boomExtend, -1, 1),
      headTilt: THREE.MathUtils.clamp(headTilt, -1, 1),
      actionHeld
    };
  }

  private getCurrentLocationName(): string {
    const pos = this.vehicles.getActivePosition(this.tractor.position);
    const { x, z } = pos;
    if (this.vehicles.mode === 'boat' || x < getShorelineX(z) - 4) return 'Starnberger See';
    if (Math.hypot(x - DAIRY_BARN_CENTER.x, z - DAIRY_BARN_CENTER.z) < 75) return 'Dairy Farm (Weipertshausen)';
    if (Math.hypot(x - DEMO_SITE_CENTER.x, z - DEMO_SITE_CENTER.z) < 95) return 'Old Farmstead';
    if (
      Math.hypot(x - REAL_SPOTS.sebaldPier.x, z - REAL_SPOTS.sebaldPier.z) < 100 ||
      Math.hypot(x - REAL_SPOTS.schlossAmmerland.x, z - REAL_SPOTS.schlossAmmerland.z) < 120
    ) {
      return 'Sebald & Schloss';
    }
    if (Math.hypot(x - REAL_SPOTS.muensingChurch.x, z - REAL_SPOTS.muensingChurch.z) < 88) return 'Münsing Church';
    if (Math.hypot(x - REAL_SPOTS.muensingAltwirt.x, z - REAL_SPOTS.muensingAltwirt.z) < 105) return 'Münsing Altwirt';
    if (
      Math.hypot(x - this.realWorld.edekaMarketPos.x, z - this.realWorld.edekaMarketPos.z) < 55 ||
      Math.hypot(x - REAL_SPOTS.edeka.x, z - REAL_SPOTS.edeka.z) < 85
    ) {
      return 'EDEKA Market';
    }
    if (Math.hypot(x - REAL_SPOTS.weipertshausen.x, z - REAL_SPOTS.weipertshausen.z) < 220) return 'Weipertshausen';
    if (
      Math.hypot(x - this.realWorld.riedDepotPos.x, z - this.realWorld.riedDepotPos.z) < 70 ||
      Math.hypot(x - REAL_SPOTS.ried.x, z - REAL_SPOTS.ried.z) < 130
    ) {
      return 'Ried Co-op';
    }
    if (Math.hypot(x - FARM_YARD_CENTER.x, z - FARM_YARD_CENTER.z) < 55 || Math.hypot(x - FARM_CENTER.x, z - FARM_CENTER.z) < 42)
      return 'Home (Wimpasing)';
    if (Math.hypot(x - REAL_SPOTS.wimpasing.x, z - REAL_SPOTS.wimpasing.z) < 165) return 'Wimpasing';
    if (x > 160 && x < 1200) return 'Münsinger Straße';
    return 'Starnberger See Valley';
  }

  private evaluateZonesAndContracts(): void {
    const totals: Record<ZoneKey, number> = { logs: 0, crates: 0, hay: 0, silage: 0, harvest: 0, scrap: 0 };
    const counts: Record<ZoneKey, number> = { logs: 0, crates: 0, hay: 0, silage: 0, harvest: 0, scrap: 0 };

    const activeContract = BAVARIAN_CONTRACTS.find((c) => c.id === this.activeContractId)!;
    let contractDelivered = 0;

    const soldThisFrame: FarmProp[] = [];
    const depotBonus = this.career.unlockedUpgrades.includes('regional_depots') ? 1.25 : 1.0;

    for (const p of this.propMgr.props) {
      if (!p.isRegional) totals[p.targetZone]++;

      const dPond = Math.hypot(
        p.body.position.x - this.farm.pondCenter.x,
        p.body.position.z - this.farm.pondCenter.z
      );
      const inDuckPond = dPond < this.farm.pondRadius - 0.3 && p.body.position.y < this.farm.pondCenter.y + 1.1;
      const inLake = p.body.position.x < -215 && p.body.position.y < WATER_LEVEL + 0.35;
      const isNowInWater = inDuckPond || inLake;

      if (isNowInWater && !p.inWater) {
        p.inWater = true;
        this.audio.playImpact(7, 'water');
        this.particles.spawnSplash(
          new THREE.Vector3(p.body.position.x, inLake ? WATER_LEVEL + 0.2 : this.farm.pondCenter.y + 0.2, p.body.position.z)
        );
        this.showToast(`SPLASH! ${p.label} fell into the water!`);
      } else if (!isNowInWater) {
        p.inWater = false;
      }

      // Check all 12 Bavarian delivery & yard-precision contracts!
      if (
        this.mode === 'farm' &&
        activeContract.requiredKind !== 'any_yard' &&
        activeContract.requiredKind !== 'yard_silage' &&
        activeContract.requiredKind !== 'yard_crates'
      ) {
        const distTarget = Math.hypot(
          p.body.position.x - activeContract.targetX,
          p.body.position.z - activeContract.targetZ
        );
        const matchesKind =
          activeContract.requiredKind === 'hay'
            ? p.kind === 'hay_round' || p.kind === 'hay_square'
            : p.kind === activeContract.requiredKind;
        const intactOk = !activeContract.requireIntact || (!p.isDamaged && !p.isPopped);
        if (!p.heldByTractor && intactOk && matchesKind && distTarget <= activeContract.targetRadius) {
          contractDelivered++;
        }
      }

      // Live Regional Direct Buy-In Sales at Lagerhaus Ried Co-op & EDEKA Bauernmarkt (only when player is at that depot!)
      if (!p.heldByTractor && !p.depotSold && !p.isDamaged && !p.isPopped && p.body.velocity.length() < 1.6) {
        const playerAtRied =
          Math.hypot(
            this.tractor.position.x - this.realWorld.riedDepotPos.x,
            this.tractor.position.z - this.realWorld.riedDepotPos.z
          ) < 36;
        const isRiedContract =
          this.mode === 'farm' &&
          (this.activeContractId === 'ried_bale_harvest' || this.activeContractId === 'ried_timber_depot') &&
          !this.contractCompletedThisRun.has(this.activeContractId);
        const dRiedPad = Math.hypot(
          p.body.position.x - this.realWorld.riedDepotPos.x,
          p.body.position.z - this.realWorld.riedDepotPos.z
        );
        if (
          playerAtRied &&
          !isRiedContract &&
          dRiedPad < 7.5 &&
          (p.kind === 'hay_round' || p.kind === 'hay_square' || p.kind === 'silage_wrapped' || p.kind === 'log')
        ) {
          p.depotSold = true;
          const payout = Math.round(240 * depotBonus);
          this.career.directSalesCount++;
          this.recordEarning(`Ried: ${p.label}`, payout);
          const riedOrder = RIED_DAILY_ORDERS[this.career.riedOrderIdx % RIED_DAILY_ORDERS.length];
          let orderToast = `Ried Co-op bought ${p.label}: +€${payout}`;
          if (riedOrder.kinds.includes(p.kind)) {
            this.career.riedOrderProgress++;
            if (this.career.riedOrderProgress >= riedOrder.needed) {
              const ordBonus = Math.round(riedOrder.bonusEUR * depotBonus);
              this.career.dailyOrdersCompleted++;
              this.career.riedOrderProgress = 0;
              this.career.riedOrderIdx = (this.career.riedOrderIdx + 1) % RIED_DAILY_ORDERS.length;
              this.recordEarning(`Ried Daily Order`, ordBonus);
              const nextOrder = RIED_DAILY_ORDERS[this.career.riedOrderIdx];
              orderToast = `Ried Daily Order Complete! +€${payout + ordBonus} · Next: ${nextOrder.needed} ${nextOrder.itemLabel}`;
            } else {
              saveCareer(this.career);
              this.refreshCareerUI();
              orderToast = `Ried Co-op +€${payout} · Daily Order (${this.career.riedOrderProgress}/${riedOrder.needed})`;
            }
          }
          this.audio.playScoreChime(true);
          this.particles.spawnConfetti(new THREE.Vector3(p.body.position.x, p.body.position.y + 0.8, p.body.position.z));
          this.showToast(orderToast, 'trick');
          if (p.isRegional) soldThisFrame.push(p);
        }

        const playerAtEdeka =
          Math.hypot(
            this.tractor.position.x - this.realWorld.edekaMarketPos.x,
            this.tractor.position.z - this.realWorld.edekaMarketPos.z
          ) < 36;
        const isEdekaContract =
          this.mode === 'farm' &&
          (this.activeContractId === 'edeka_dock' || this.activeContractId === 'edeka_autumn_market') &&
          !this.contractCompletedThisRun.has(this.activeContractId);
        const dEdekaPad = Math.hypot(
          p.body.position.x - this.realWorld.edekaMarketPos.x,
          p.body.position.z - this.realWorld.edekaMarketPos.z
        );
        if (playerAtEdeka && !isEdekaContract && dEdekaPad < 7.2 && (p.kind === 'crate' || p.kind === 'pumpkin')) {
          p.depotSold = true;
          const base = p.kind === 'crate' ? 260 : 140;
          const payout = Math.round(base * depotBonus);
          this.career.directSalesCount++;
          this.recordEarning(`EDEKA: ${p.label}`, payout);
          const edekaOrder = EDEKA_DAILY_ORDERS[this.career.edekaOrderIdx % EDEKA_DAILY_ORDERS.length];
          let orderToast = `EDEKA Market bought ${p.label}: +€${payout}`;
          if (edekaOrder.kinds.includes(p.kind)) {
            this.career.edekaOrderProgress++;
            if (this.career.edekaOrderProgress >= edekaOrder.needed) {
              const ordBonus = Math.round(edekaOrder.bonusEUR * depotBonus);
              this.career.dailyOrdersCompleted++;
              this.career.edekaOrderProgress = 0;
              this.career.edekaOrderIdx = (this.career.edekaOrderIdx + 1) % EDEKA_DAILY_ORDERS.length;
              this.recordEarning(`EDEKA Daily Order`, ordBonus);
              const nextOrder = EDEKA_DAILY_ORDERS[this.career.edekaOrderIdx];
              orderToast = `EDEKA Daily Order Complete! +€${payout + ordBonus} · Next: ${nextOrder.needed} ${nextOrder.itemLabel}`;
            } else {
              saveCareer(this.career);
              this.refreshCareerUI();
              orderToast = `EDEKA Market +€${payout} · Daily Order (${this.career.edekaOrderProgress}/${edekaOrder.needed})`;
            }
          }
          this.audio.playScoreChime(true);
          this.particles.spawnConfetti(new THREE.Vector3(p.body.position.x, p.body.position.y + 0.8, p.body.position.z));
          this.showToast(orderToast, 'trick');
          if (p.isRegional) soldThisFrame.push(p);
        }
      }

      const zone = this.farm.zones.find((z) => z.key === p.targetZone);
      if (!zone) continue;

      const inBounds =
        !p.heldByTractor &&
        Math.abs(p.body.position.x - zone.center.x) <= zone.halfSize.x &&
        Math.abs(p.body.position.z - zone.center.z) <= zone.halfSize.y &&
        p.body.position.y >= zone.minY - 0.15 &&
        p.body.position.y < zone.minY + 6.5;

      if (inBounds) {
        if (!p.isRegional) counts[p.targetZone]++;
        const settled = p.body.velocity.length() < 1.2;

        // Only award yard tidy payouts for props the player actually grabbed and placed (never ambient spawn/bumps!)
        if (p.playerMoved && !p.scored && settled) {
          p.scored = true;
          const pos = new THREE.Vector3(p.body.position.x, p.body.position.y + 0.7, p.body.position.z);
          this.particles.spawnConfetti(pos);
          this.audio.playScoreChime(p.isWrappedSilage && !p.isPopped);
          const tidyPay = p.isWrappedSilage && !p.isPopped ? 120 : 60;
          this.recordEarning(`Yard: ${p.label}`, tidyPay);
          this.showToast(
            p.isWrappedSilage && !p.isPopped
              ? `SEALED SILAGE STORED! +€120`
              : `TIDY! ${p.label} +€60`
          );
        }

        // Only award stack bonus when genuinely stacked on top of another settled prop (never wedged against a wall!)
        if (p.playerMoved && !p.stackAwarded && settled && p.targetZone !== 'scrap') {
          const stackThreshold = p.targetZone === 'crates' ? this.farm.trailerDeckY + 1.25 : zone.minY + 1.35;
          if (p.body.position.y > stackThreshold) {
            const restingOnProp = this.propMgr.props.some(
              (other) =>
                other !== p &&
                !other.heldByTractor &&
                other.body.velocity.length() < 1.2 &&
                Math.hypot(other.body.position.x - p.body.position.x, other.body.position.z - p.body.position.z) <
                  p.radius + other.radius + 0.25 &&
                other.body.position.y < p.body.position.y - 0.45 &&
                other.body.position.y > p.body.position.y - (p.halfHeight + other.halfHeight + 0.55)
            );
            if (restingOnProp) {
              p.stackAwarded = true;
              this.recordEarning('Clean Stack Bonus', 150);
              this.audio.playScoreChime(true);
              this.particles.spawnConfetti(new THREE.Vector3(p.body.position.x, p.body.position.y + 0.6, p.body.position.z));
              this.showToast(`CLEAN STACK BONUS! +€150`, 'trick');
            }
          }
        }
      }
      p.inZone = inBounds;
    }

    for (const sp of soldThisFrame) {
      this.propMgr.removeProp(sp);
    }

    let totalItems = 0;
    let totalTidy = 0;
    (Object.keys(totals) as ZoneKey[]).forEach((k) => {
      totalItems += totals[k];
      totalTidy += counts[k];
      const countEl = document.getElementById(`count-${k}`);
      if (countEl) countEl.textContent = `${counts[k]}/${totals[k]}`;
      const row = document.querySelector(`.chore-item[data-zone="${k}"]`);
      if (row) {
        const done = totals[k] > 0 && counts[k] >= totals[k];
        row.classList.toggle('complete', done);
        const check = row.querySelector('.chore-check');
        if (check) check.textContent = done ? '✓' : '○';
      }
    });

    const pct = totalItems > 0 ? Math.round((totalTidy / totalItems) * 100) : 0;
    this.tidyPctEl.textContent = `${pct}%`;
    this.tidyBarEl.style.width = `${pct}%`;
    const nextSummary =
      activeContract.id === 'yard_shift'
        ? `${activeContract.shortTitle} (${pct}%)`
        : `${activeContract.shortTitle} (${
            activeContract.requiredKind === 'yard_silage'
              ? this.propMgr.props.filter((p) => p.kind === 'silage_wrapped' && p.inZone && !p.isPopped && !p.isDamaged)
                  .length
              : activeContract.requiredKind === 'yard_crates'
                ? this.propMgr.props.filter((p) => p.kind === 'crate' && p.inZone && !p.isDamaged).length
                : contractDelivered
          }/${activeContract.requiredCount})`;
    if (this.farmSummaryTitle.textContent !== nextSummary) {
      this.farmSummaryTitle.textContent = nextSummary;
    }

    // Determine live 3D guidance target (beacon + overhead arrow) for BOTH yard shift and cross-map delivery jobs!
    if (this.mode === 'farm') {
      if (activeContract.id === 'yard_shift') {
        const held = this.tractor.heldProps[0];
        let zTarget = held ? this.farm.zones.find((z) => z.key === held.targetZone) : undefined;
        if (!zTarget) {
          const nextZoneKey = (['crates', 'hay', 'silage', 'logs', 'harvest', 'scrap'] as ZoneKey[]).find(
            (k) => totals[k] > 0 && counts[k] < totals[k]
          );
          zTarget = this.farm.zones.find((z) => z.key === nextZoneKey);
        }
        if (zTarget) {
          positionWaypointBeacon(this.waypointBeacon, zTarget.center.x, zTarget.center.z, true);
          this.currentGuideTarget = { x: zTarget.center.x, z: zTarget.center.z, isPickup: false };
        } else {
          positionWaypointBeacon(this.waypointBeacon, activeContract.targetX, activeContract.targetZ, false);
          this.currentGuideTarget = null;
        }
      } else {
        positionWaypointBeacon(this.waypointBeacon, activeContract.targetX, activeContract.targetZ, true);
        const carryingRequired = this.tractor.heldProps.some((p) =>
          activeContract.requiredKind === 'hay'
            ? p.kind === 'hay_round' || p.kind === 'hay_square'
            : activeContract.requiredKind === 'yard_silage'
              ? p.kind === 'silage_wrapped'
              : activeContract.requiredKind === 'yard_crates'
                ? p.kind === 'crate'
                : p.kind === activeContract.requiredKind
        );
        if (!carryingRequired && activeContract.pickupSpawn) {
          this.currentGuideTarget = {
            x: activeContract.pickupSpawn.x,
            z: activeContract.pickupSpawn.z,
            isPickup: true
          };
        } else {
          this.currentGuideTarget = { x: activeContract.targetX, z: activeContract.targetZ, isPickup: false };
        }
      }
    } else {
      this.currentGuideTarget = null;
    }

    const deliveredSilageIntact = this.propMgr.props.filter(
      (p) => p.kind === 'silage_wrapped' && p.inZone && !p.isPopped && !p.isDamaged
    ).length;
    const deliveredCratesIntact = this.propMgr.props.filter(
      (p) => p.kind === 'crate' && p.inZone && !p.isDamaged
    ).length;

    if (this.mode === 'farm') {
      if (activeContract.id === 'yard_shift' && pct === 100 && totalItems > 0) {
        this.completeContract('yard_shift');
      } else if (activeContract.requiredKind !== 'any_yard') {
        const deliveredNow =
          activeContract.requiredKind === 'yard_silage'
            ? deliveredSilageIntact
            : activeContract.requiredKind === 'yard_crates'
              ? deliveredCratesIntact
              : contractDelivered;
        const distNow = Math.round(
          Math.hypot(this.tractor.position.x - activeContract.targetX, this.tractor.position.z - activeContract.targetZ)
        );
        this.deliveryProgressEl.textContent = `Delivered (${activeContract.village}): ${deliveredNow} / ${activeContract.requiredCount}`;
        this.deliveryDistEl.textContent = `GPS Distance to Drop Zone: ${distNow} m`;
        if (deliveredNow >= activeContract.requiredCount) {
          this.completeContract(activeContract.id);
        }
      }
    }
  }

  private updateRackAndPrompts(): void {
    const droppedSet = new Set(this.tractor.droppedAttachments.map((d) => d.type));
    for (const [tool, preview] of this.rackPreviews.entries()) {
      preview.visible = this.tractor.activeTool !== tool && !droppedSet.has(tool);
    }

    const tipPos = this.tractor.getHoldWorldPos();
    let promptMsg = '';
    if (this.vehicles.mode !== 'scorpion') {
      this.grabHighlightRing.visible = false;
      const interactKey = formatKeyCode(this.settings.keybinds.interact);
      if (this.vehicles.mode === 'foot') {
        const near = this.vehicles.findNearbyVehicle(this.tractor.position, this.tractor.heading);
        if (near) promptMsg = `[${interactKey}] Get into ${near.label}`;
      } else if (Math.abs(this.vehicles.getActiveSpeedMs(this.tractor.speed)) < 0.3) {
        promptMsg = this.vehicles.mode === 'boat' ? `[${interactKey}] Get out (at the pier or shore)` : `[${interactKey}] Get out`;
      }
      if (promptMsg) {
        this.interactPrompt.textContent = promptMsg;
        this.interactPrompt.classList.remove('hidden');
      } else {
        this.interactPrompt.classList.add('hidden');
      }
      return;
    }
    for (const d of this.tractor.droppedAttachments) {
      if (d.pos.distanceTo(tipPos) < 3.4 || d.pos.distanceTo(this.tractor.position) < 4.4) {
        promptMsg = `Press [T] to re-couple ${TOOL_META[d.type].name}`;
        break;
      }
    }
    if (!promptMsg) {
      for (const spot of this.farm.rackSpots) {
        const near =
          spot.pos.distanceTo(tipPos) < 3.6 || spot.pos.distanceTo(this.tractor.position) < 4.8;
        (spot.ringMesh.material as THREE.MeshBasicMaterial).opacity = near ? 0.9 : 0.32;
        if (spot.tool !== this.tractor.activeTool && near) {
          if (!this.isToolUnlocked(spot.tool)) {
            const w = WORKSHOP_TOOLS.find((item) => item.tool === spot.tool);
            promptMsg = `${spot.label} locked — buy in Workshop [B] (€${w?.priceEUR ?? 0})`;
          } else {
            promptMsg = `Press [T] to swap to ${spot.label}`;
          }
          break;
        }
      }
    }
    if (!promptMsg) {
      const dRied = Math.hypot(
        this.tractor.position.x - this.realWorld.riedDepotPos.x,
        this.tractor.position.z - this.realWorld.riedDepotPos.z
      );
      const dEdeka = Math.hypot(
        this.tractor.position.x - this.realWorld.edekaMarketPos.x,
        this.tractor.position.z - this.realWorld.edekaMarketPos.z
      );
      const bonusPct = this.career.unlockedUpgrades.includes('regional_depots') ? 1.25 : 1.0;
      if (dRied < 13) {
        promptMsg = `Lagerhaus Ried: [T] Cycle Owned Tool · [B] Workshop · Drop hay/logs for €${Math.round(240 * bonusPct)}`;
      } else if (dEdeka < 12) {
        promptMsg = `EDEKA Bauernmarkt: Drop pallets (€${Math.round(260 * bonusPct)}) or pumpkins (€${Math.round(140 * bonusPct)})`;
      }
    }
    // Highlight nearest grabbable prop with a glowing 3D ring & accurate [Space] Grab / height prompt!
    const grabbable = this.tractor.findNearestGrabbable(this.propMgr.props, this.realWorld.objects);
    if (grabbable && !this.tractor.isTipped) {
      const gy = getDrivableGroundY(grabbable.pos.x, grabbable.pos.z);
      const pulse = 1.0 + Math.sin(this.elapsed * 6.5) * 0.08;
      const rad = Math.max(0.95, grabbable.radius * 1.25) * pulse;
      const readyToGrab = grabbable.compatible && !grabbable.heightIssue;
      this.grabHighlightRing.position.set(grabbable.pos.x, gy + 0.16, grabbable.pos.z);
      this.grabHighlightRing.scale.set(rad, rad, 1);
      (this.grabHighlightRing.material as THREE.MeshBasicMaterial).color.setHex(
        readyToGrab ? 0x9fd32e : 0xf5a623
      );
      this.grabHighlightRing.visible = true;
      if (!promptMsg) {
        const kb = this.settings.keybinds;
        if (!grabbable.compatible) {
          promptMsg = `${grabbable.label} — swap to matching tool at Shed [${formatKeyCode(kb.couple)}]`;
        } else if (grabbable.heightIssue === 'too_high') {
          promptMsg = `Lower forks [${formatKeyCode(kb.boomDown)}] to grab ${grabbable.label}`;
        } else if (grabbable.heightIssue === 'too_low') {
          promptMsg = `Raise forks [${formatKeyCode(kb.boomUp)}] to grab ${grabbable.label}`;
        } else if (grabbable.heightIssue === 'tilt') {
          promptMsg = `Level forks [${formatKeyCode(kb.tiltDown)}/${formatKeyCode(kb.tiltUp)}] to grab ${grabbable.label}`;
        } else {
          promptMsg = `[${formatKeyCode(kb.grab)}] Grab: ${grabbable.label} (${grabbable.massKg} kg)`;
        }
      }
    } else {
      this.grabHighlightRing.visible = false;
    }
    if (!promptMsg && this.mode === 'freeplay' && Math.abs(this.tractor.speed) < 0.3 && this.tractor.heldProps.length === 0) {
      promptMsg = `[${formatKeyCode(this.settings.keybinds.interact)}] Get out`;
    }

    if (promptMsg) {
      this.interactPrompt.textContent = promptMsg;
      this.interactPrompt.classList.remove('hidden');
    } else {
      this.interactPrompt.classList.add('hidden');
    }
  }

  /**
   * how: 'summon' (number keys/buttons: bring that vehicle to you), 'enter' (walk-up: get in where it is parked),
   * 'stay' (the manager already changed mode; only refresh camera and HUD).
   */
  private switchVehicleMode(next: VehicleMode, showFeedback = true, how: 'summon' | 'enter' | 'stay' = 'summon'): void {
    let toast = '';
    if (how === 'summon') {
      const res = this.vehicles.switchMode(next, this.tractor.position, this.tractor.heading);
      toast = res.toast;
      if (res.moveScorpion) this.tractor.teleportTo(res.spawnPos.x, res.spawnPos.z, res.spawnHeading);
    } else if (how === 'enter' && next !== 'foot') {
      this.vehicles.enter(next);
    }
    const tel = this.vehicles.getTelemetry(this.tractor.position, this.tractor.heading, this.tractor.speed);
    this.camDist = tel.camDist;
    this.camPitch = tel.camPitchDefault;
    this.camYawOffset = 0.14;
    if (this.cameraMode === 'boom' && next !== 'scorpion') {
      this.cameraMode = 'chase';
      this.btnCamera.textContent = 'Cam: Chase';
    }
    const vehBtnMap: Record<VehicleMode, string> = {
      scorpion: 'btn-veh-scorpion',
      unimog: 'btn-veh-unimog',
      bike: 'btn-veh-bike',
      foot: 'btn-veh-foot',
      boat: 'btn-veh-boat',
      car: 'btn-veh-car'
    };
    (Object.keys(vehBtnMap) as VehicleMode[]).forEach((m) => {
      document.getElementById(vehBtnMap[m])?.classList.toggle('active', m === next);
    });
    const isScorpion = next === 'scorpion';
    document.querySelector('.tele-grid')?.classList.toggle('hidden', !isScorpion);
    this.steerBadge.classList.toggle('hidden', !isScorpion);
    this.wheelsBadge.classList.toggle('hidden', !isScorpion);
    this.tipHorizonEl.classList.toggle('hidden', !isScorpion);
    document.getElementById('btn-hitch-action')?.classList.toggle('hidden', !isScorpion);
    if (isScorpion) {
      this.updateToolReadout();
    } else if (next === 'unimog') {
      this.activeToolName.textContent = 'Unimog 406 · [Shift] 82 km/h · [H] Horn';
    } else if (next === 'bike') {
      this.activeToolName.textContent = 'Touring Bike · [Shift] Sprint · [H] Bell';
    } else if (next === 'foot') {
      this.activeToolName.textContent = 'On foot · [Shift] Jog · [Space] Jump · [E] Doors & vehicles';
    } else if (next === 'boat') {
      this.activeToolName.textContent = 'Electric Launch · [Shift] Full Throttle · [E] Get out at the pier';
    } else if (next === 'car') {
      this.activeToolName.textContent = 'Your car · [Space] Handbrake · [L] Lights · [E] Get out';
    }
    this.snapCameraToTractor();
    if (showFeedback && toast) this.showToast(toast);
  }

  private updateHUD(dt: number): void {
    const tel = this.vehicles.getTelemetry(this.tractor.position, this.tractor.heading, this.tractor.speed);
    const kmh = Math.round(Math.abs(tel.speedMs) * 3.6);
    const elevM = Math.round(getRealElevationMeters(tel.pos.x, tel.pos.z));
    this.speedEl.textContent = String(kmh);
    this.elevEl.textContent = String(elevM);

    if (this.vehicles.mode === 'scorpion') {
      const activeGear = this.tractor.getActiveGear(this.latestInput);
      this.gearBadge.textContent = VARIPOWER_GEARS[activeGear].label;
      this.gearBadge.classList.toggle('pill-hot', activeGear === 'hare');
      this.gearBadge.classList.toggle('pill-green', activeGear !== 'hare');
    } else {
      this.gearBadge.textContent = tel.label;
      this.gearBadge.classList.remove('pill-hot');
      this.gearBadge.classList.add('pill-green');
    }

    const dotX = THREE.MathUtils.clamp((this.tractor.rollDeg / 38) * 12, -12, 12);
    const dotY = THREE.MathUtils.clamp((-this.tractor.pitchDeg / 38) * 12, -12, 12);
    this.tipDotEl.style.transform = `translate(${dotX.toFixed(1)}px, ${dotY.toFixed(1)}px)`;
    const maxTilt = Math.max(Math.abs(this.tractor.rollDeg), Math.abs(this.tractor.pitchDeg));
    this.tiltReadoutEl.textContent = `${maxTilt}°`;

    // Tip-O-Meter traffic light: Green = safe (<0.50), Yellow = limit (0.50-0.80), Red = over (>0.80)
    const lm = this.tractor.loadMoment;
    this.tipHorizonEl.classList.toggle('tip-safe', lm < 0.5);
    this.tipHorizonEl.classList.toggle('tip-warn', lm >= 0.5 && lm <= 0.8);
    this.tipHorizonEl.classList.toggle('tip-danger', lm > 0.8);

    this.wheelsBadge.textContent = `${this.tractor.wheelsOnGround}/4`;
    this.wheelsBadge.classList.toggle('pill-hot', this.tractor.wheelsOnGround <= 2);
    this.tippedBanner.classList.toggle('hidden', !this.tractor.isTipped);
    if (this.tractor.isTipped) {
      const carriedKg = this.tractor.getCarriedMassKg();
      const reason =
        carriedKg > 0
          ? 'Carried load shifted past the tipping limit. Push with the boom or use the recovery winch.'
          : this.tractor.boomPitch > 0.32 || this.tractor.boomExt > 0.75
            ? 'Turned or crossed a slope with the boom raised. Lower the boom or use the recovery winch.'
            : 'Corner or hillside roll exceeded stability limits. Push with the boom or use the recovery winch.';
      if (this.tippedReasonEl.textContent !== reason) this.tippedReasonEl.textContent = reason;
    }

    // Update overhead 3D directional navigation arrow in Career mode
    if (this.mode === 'farm' && this.started && this.currentGuideTarget) {
      const dx = this.currentGuideTarget.x - this.tractor.position.x;
      const dz = this.currentGuideTarget.z - this.tractor.position.z;
      const dist = Math.hypot(dx, dz);
      this.guideArrow.visible = dist > 7;
      if (this.guideArrow.visible) {
        this.guideArrow.position.set(
          this.tractor.position.x,
          this.tractor.position.y + 4.35 + Math.sin(this.elapsed * 3.4) * 0.18,
          this.tractor.position.z
        );
        // Arrow mesh points along -Z, so rotate around Y to point straight at (dx, dz)
        this.guideArrow.rotation.y = Math.atan2(-dx, -dz);
        const arrowMat = this.guideArrow.userData.arrowMat as THREE.MeshStandardMaterial | undefined;
        if (arrowMat) {
          const hex = this.currentGuideTarget.isPickup ? 0xffc83b : 0x9fd32e;
          arrowMat.color.setHex(hex);
          arrowMat.emissive.setHex(this.currentGuideTarget.isPickup ? 0xaa7408 : 0x6ba612);
        }
      }
    } else {
      this.guideArrow.visible = false;
    }

    const liftPct = ((this.tractor.boomPitch + 0.2) / (1.1 + 0.2)) * 100;
    const extPct = (this.tractor.boomExt / 3.6) * 100;
    const tiltPct = ((this.tractor.headTilt + 0.78) / (1.15 + 0.78)) * 100;
    const stabPct = Math.min(100, Math.round(this.tractor.loadMoment * 100));

    this.gaugeLift.style.width = `${Math.round(liftPct)}%`;
    this.gaugeExt.style.width = `${Math.round(extPct)}%`;
    this.gaugeTilt.style.width = `${Math.round(tiltPct)}%`;
    this.gaugeStab.style.width = `${stabPct}%`;

    // Job Timer Display
    if (this.mode === 'farm' && !this.contractCompletedThisRun.has(this.activeContractId)) {
      this.jobElapsedSec += dt;
    }
    const curC = BAVARIAN_CONTRACTS.find((x) => x.id === this.activeContractId)!;
    const jMin = Math.floor(this.jobElapsedSec / 60);
    const jSec = String(Math.floor(this.jobElapsedSec % 60)).padStart(2, '0');
    const pMin = Math.floor(curC.parSeconds / 60);
    const pSec = String(curC.parSeconds % 60).padStart(2, '0');
    this.contractTimerEl.textContent = `${jMin}:${jSec} / ${pMin}:${pSec}`;

    // Persistent Odometer
    this.saveTimer += dt;
    if (this.saveTimer > 2.0) {
      this.saveTimer = 0;
      this.career.totalKm += this.tractor.distanceMeters / 1000;
      this.tractor.distanceMeters = 0;
      saveCareer(this.career);
      this.refreshCareerUI();
    }

    const locName = this.getCurrentLocationName();
    if (this.locationReadout.textContent !== locName) {
      this.locationReadout.textContent = locName;
      document.querySelectorAll<HTMLButtonElement>('.freeplay-quick-grid .hud-btn[data-loc]').forEach((b) => {
        b.classList.toggle('active-toggle', b.dataset.loc === locName);
      });
    }

    if (this.tractor.heldVillageObj) {
      this.holdBadge.textContent = this.tractor.heldVillageObj.label;
      this.holdBadge.classList.add('pill-hot');
      this.holdBadge.classList.remove('hidden');
    } else if (this.tractor.heldProps.length > 0) {
      const names = this.tractor.heldProps.map((p) => p.label).join(', ');
      this.holdBadge.textContent = names;
      this.holdBadge.classList.add('pill-hot');
      this.holdBadge.classList.remove('hidden');
    } else {
      this.holdBadge.textContent = 'No Load';
      this.holdBadge.classList.remove('pill-hot');
      this.holdBadge.classList.add('hidden');
    }

    const showSqueeze =
      this.tractor.activeTool === 'grabber' && this.tractor.heldProps.length > 0;
    if (showSqueeze) {
      this.squeezeMeter.classList.remove('hidden');
      const pct = Math.round(this.tractor.squeezePressure * 100);
      this.squeezeFill.style.width = `${pct}%`;
      const held = this.tractor.heldProps[0];
      if (pct > 62) {
        this.squeezeWarn.textContent = held?.isWrappedSilage ? 'WATCH PLASTIC!' : 'CRUSHING!';
        this.squeezeWarn.classList.add('danger');
      } else if (pct > 10) {
        this.squeezeWarn.textContent = 'Squeezing...';
        this.squeezeWarn.classList.remove('danger');
      } else {
        this.squeezeWarn.textContent = 'Gentle Grip (Hold Space = Squeeze)';
        this.squeezeWarn.classList.remove('danger');
      }
    } else {
      this.squeezeMeter.classList.add('hidden');
    }

    // Update Real OpenStreetMap GPS Mini-Map!
    const carDots = this.realWorld.objects
      .filter((o) => o.kind === 'car')
      .map((o) => ({ x: o.body.position.x, z: o.body.position.z }));
    const activeC = BAVARIAN_CONTRACTS.find((c) => c.id === this.activeContractId)!;
    const markers: MiniMapMarker[] =
      this.mode === 'farm'
        ? [{ x: activeC.targetX, z: activeC.targetZ, color: '#9fd32e', pulse: true }]
        : [
            { x: REAL_SPOTS.sebaldPier.x, z: REAL_SPOTS.sebaldPier.z, color: '#5bc4f5', pulse: true },
            { x: REAL_SPOTS.muensingChurch.x, z: REAL_SPOTS.muensingChurch.z, color: '#ffe370', pulse: false }
          ];
    // Explore workstream: show where your car and the Scorpion are parked when you are not in them
    if (this.vehicles.mode !== 'car') {
      markers.push({ x: this.vehicles.car.pos.x, z: this.vehicles.car.pos.z, color: '#7cc4f2', shape: 'square' });
    }
    if (this.vehicles.mode !== 'scorpion') {
      markers.push({ x: this.tractor.position.x, z: this.tractor.position.z, color: '#a2d730', shape: 'square' });
    }
    const activePos = this.vehicles.getActivePosition(this.tractor.position);
    const activeHeading = this.vehicles.getActiveHeading(this.tractor.heading);
    const discoveryPips = this.discoveries.spots.map((s) => ({
      x: s.x,
      z: s.z,
      found: this.discoveries.isDiscovered(s.id)
    }));
    this.minimap.render(activePos, activeHeading, carDots, markers, this.elapsed, discoveryPips);
  }

  private updateCamera(dt: number): void {
    // quill/interiors: indoor camera (stays inside the room walls)
    if (
      this.started &&
      this.interiors.updateCamera(dt, { yawOffset: this.camYawOffset, pitch: this.camPitch, dist: this.camDist, mode: this.cameraMode })
    ) {
      return;
    }
    const tel = this.vehicles.getTelemetry(this.tractor.position, this.tractor.heading, this.tractor.speed);
    const isScorpion = this.vehicles.mode === 'scorpion';

    if (!this.started) {
      const a = this.elapsed * 0.25 + 0.7;
      this.camera.position.set(
        this.tractor.position.x + Math.sin(a) * 11.5,
        this.tractor.position.y + 4.6,
        this.tractor.position.z + Math.cos(a) * 11.5
      );
      this.camera.lookAt(this.tractor.position.x, this.tractor.position.y + 1.8, this.tractor.position.z - 1.2);
      return;
    }

    // Keep shadow frustum smoothly centered on whichever vehicle/explorer is active!
    this.sunLight.target.position.copy(tel.pos);
    const sunOff =
      this.timeOfDay === 'sunset'
        ? [-110, 32, -25]
        : this.timeOfDay === 'dusk'
          ? [-65, 45, -45]
          : this.timeOfDay === 'morning'
            ? [95, 45, 25]
            : [65, 95, 45];
    this.sunLight.position.set(
      tel.pos.x + sunOff[0],
      tel.pos.y + sunOff[1],
      tel.pos.z + sunOff[2]
    );

    if (this.cameraMode === 'cab') {
      if (isScorpion) {
        const eye = this.tractor.getCabEyeWorldPos();
        const forward = new THREE.Vector3(0, 0.04 + this.tractor.boomPitch * 0.22, -1).applyQuaternion(
          this.tractor.root.quaternion
        );
        this.camera.position.copy(eye);
        this.camera.lookAt(eye.clone().addScaledVector(forward, 12));
      } else {
        const eye = tel.eyePos.clone();
        const fwd = new THREE.Vector3(-Math.sin(tel.heading), -0.05, -Math.cos(tel.heading));
        this.camera.position.copy(eye);
        this.camera.lookAt(eye.clone().addScaledVector(fwd, 14));
      }
      return;
    }

    if (this.cameraMode === 'boom' && isScorpion) {
      const tip = this.tractor.getBoomTipWorldPos();
      const back = new THREE.Vector3(Math.sin(this.tractor.heading), 0.72, Math.cos(this.tractor.heading));
      const targetPos = tip.clone().addScaledVector(back, 5.2);
      targetPos.y = Math.max(getDrivableGroundY(targetPos.x, targetPos.z) + 1.6, targetPos.y);
      this.smoothCamPos.lerp(targetPos, Math.min(1, dt * 8));
      this.smoothLookAt.lerp(
        tip.clone().add(new THREE.Vector3(-Math.sin(this.tractor.heading) * 3, -0.45, -Math.cos(this.tractor.heading) * 3)),
        Math.min(1, dt * 9)
      );
      this.camera.position.copy(this.smoothCamPos);
      this.camera.lookAt(this.smoothLookAt);
      return;
    }

    const insideDairyBarn =
      Math.abs(tel.pos.x - DAIRY_BARN_CENTER.x) < 14.0 &&
      Math.abs(tel.pos.z - DAIRY_BARN_CENTER.z) < 31.5;
    const effDist = insideDairyBarn ? Math.min(this.camDist, 6.8) : this.camDist;
    const effPitch = insideDairyBarn ? Math.min(this.camPitch, 0.22) : this.camPitch;
    const angle = tel.heading + this.camYawOffset;
    const horiz = Math.cos(effPitch) * effDist;
    const desiredX = tel.pos.x + Math.sin(angle) * horiz;
    const desiredZ = tel.pos.z + Math.cos(angle) * horiz;
    const groundAtCam = this.vehicles.mode === 'boat' ? WATER_LEVEL : getDrivableGroundY(desiredX, desiredZ);
    const desiredPos = new THREE.Vector3(
      desiredX,
      Math.max(groundAtCam + 1.4, tel.pos.y + tel.camHeight * 0.75 + Math.sin(effPitch) * effDist),
      desiredZ
    );
    if (insideDairyBarn) {
      desiredPos.y = Math.min(desiredPos.y, DAIRY_BARN_Y + 3.85);
    }

    // Prevent chase camera from clipping inside shed roofs, barns, or village walls!
    const pivot = this.camRayOrigin.set(
      tel.pos.x,
      tel.pos.y + tel.camHeight,
      tel.pos.z
    );
    const rayVec = this.camRayDir.subVectors(desiredPos, pivot);
    const maxDist = rayVec.length();
    let bestDist = maxDist;

    if (maxDist > 0.5) {
      rayVec.multiplyScalar(1 / maxDist);

      // 1. Fast slab ray-AABB test against all 1,690+ village & landmark buildings
      const ox = pivot.x;
      const oy = pivot.y;
      const oz = pivot.z;
      const dx = rayVec.x;
      const dy = rayVec.y;
      const dz = rayVec.z;
      const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
      const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
      const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;
      const minXRay = Math.min(ox, desiredPos.x) - 1;
      const maxXRay = Math.max(ox, desiredPos.x) + 1;
      const minZRay = Math.min(oz, desiredPos.z) - 1;
      const maxZRay = Math.max(oz, desiredPos.z) + 1;

      for (const b of this.realWorld.camBoxes) {
        if (b.maxX < minXRay || b.minX > maxXRay || b.maxZ < minZRay || b.minZ > maxZRay) continue;
        const tx1 = (b.minX - ox) * invX;
        const tx2 = (b.maxX - ox) * invX;
        let tmin = Math.min(tx1, tx2);
        let tmax = Math.max(tx1, tx2);
        const ty1 = (b.minY - oy) * invY;
        const ty2 = (b.maxY - oy) * invY;
        tmin = Math.max(tmin, Math.min(ty1, ty2));
        tmax = Math.min(tmax, Math.max(ty1, ty2));
        const tz1 = (b.minZ - oz) * invZ;
        const tz2 = (b.maxZ - oz) * invZ;
        tmin = Math.max(tmin, Math.min(tz1, tz2));
        tmax = Math.min(tmax, Math.max(tz1, tz2));
        if (tmax >= Math.max(0.05, tmin) && tmin < bestDist) {
          const hitD = Math.max(2.3, tmin - 0.65);
          if (hitD < bestDist) bestDist = hitD;
        }
      }

      // 2. Exact Three.js raycast against Home Farm sheds, tool-shed canopy roof, hay barn & silos
      if (this.farm.camOccluders.length > 0) {
        this.camRaycaster.set(pivot, rayVec);
        this.camRaycaster.near = 0.25;
        this.camRaycaster.far = maxDist + 0.6;
        const hits = this.camRaycaster.intersectObjects(this.farm.camOccluders, false);
        if (hits.length > 0) {
          const hitD = Math.max(2.3, hits[0].distance - 0.85);
          if (hitD < bestDist) bestDist = hitD;
        }
        // Also cast slightly higher (+0.65 m) from cab roof so low overhanging shed roofs never sit right in the camera near-plane!
        const hiOrigin = pivot.clone();
        hiOrigin.y += 0.65;
        this.camRaycaster.set(hiOrigin, rayVec);
        this.camRaycaster.far = maxDist + 0.5;
        const hiHits = this.camRaycaster.intersectObjects(this.farm.camOccluders, false);
        if (hiHits.length > 0) {
          const hitD = Math.max(2.3, hiHits[0].distance - 0.95);
          if (hitD < bestDist) bestDist = hitD;
        }
      }

      const targetFrac = Math.max(0.24, Math.min(1, bestDist / maxDist));
      // Pull inward fast to guarantee zero roof-clipping frames; ease back out smoothly
      this.camPullFrac =
        targetFrac < this.camPullFrac
          ? THREE.MathUtils.lerp(this.camPullFrac, targetFrac, Math.min(1, dt * 18))
          : THREE.MathUtils.lerp(this.camPullFrac, targetFrac, Math.min(1, dt * 4.5));
      desiredPos.copy(pivot).addScaledVector(rayVec, maxDist * this.camPullFrac);
      desiredPos.y = Math.max(getDrivableGroundY(desiredPos.x, desiredPos.z) + 1.5, desiredPos.y);
    }

    const desiredLook = new THREE.Vector3(
      tel.pos.x - Math.sin(tel.heading) * 2.2,
      tel.pos.y + tel.camHeight + (isScorpion ? this.tractor.boomPitch * 1.1 : 0.15),
      tel.pos.z - Math.cos(tel.heading) * 2.2
    );

    const lerpRate = this.camPullFrac < 0.92 ? 15 : 6.5;
    this.smoothCamPos.lerp(desiredPos, Math.min(1, dt * lerpRate));
    this.smoothLookAt.lerp(desiredLook, Math.min(1, dt * 8));
    this.camera.position.copy(this.smoothCamPos);
    if (this.camShake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.camShake;
      this.camera.position.y += (Math.random() - 0.5) * this.camShake * 0.7;
      this.camera.position.z += (Math.random() - 0.5) * this.camShake;
      this.camShake = Math.max(0, this.camShake - dt * 1.85);
    }
    this.camera.lookAt(this.smoothLookAt);
  }

  private snapCameraToTractor(): void {
    const tel = this.vehicles.getTelemetry(this.tractor.position, this.tractor.heading, this.tractor.speed);
    const angle = tel.heading + this.camYawOffset;
    const horiz = Math.cos(this.camPitch) * this.camDist;
    const tx = tel.pos.x;
    const tz = tel.pos.z;
    const ty = this.vehicles.mode === 'boat' ? WATER_LEVEL : getDrivableGroundY(tx, tz);
    const desiredX = tx + Math.sin(angle) * horiz;
    const desiredZ = tz + Math.cos(angle) * horiz;
    const groundAtCam = this.vehicles.mode === 'boat' ? WATER_LEVEL : getDrivableGroundY(desiredX, desiredZ);
    this.smoothCamPos.set(
      desiredX,
      Math.max(groundAtCam + 1.8, ty + tel.camHeight * 0.8 + Math.sin(this.camPitch) * this.camDist),
      desiredZ
    );
    this.smoothLookAt.set(
      tx - Math.sin(tel.heading) * 2.2,
      ty + tel.camHeight + (this.vehicles.mode === 'scorpion' ? this.tractor.boomPitch * 1.1 : 0.15),
      tz - Math.cos(tel.heading) * 2.2
    );
    this.camera.position.copy(this.smoothCamPos);
    this.camera.lookAt(this.smoothLookAt);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min(0.04, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (this.paused) {
      this.renderer.render(this.interiors.renderScene(this.scene), this.camera);
      return;
    }
    this.elapsed += dt;
    {
      const wxPreset = this.weather ? this.weather.getAtmosphere().preset : 'summer';
      updateLake(this.elapsed);
      updateFoliageWind(this.elapsed, wxPreset === 'rain' ? 2.2 : wxPreset === 'winter' ? 1.3 : wxPreset === 'autumn' ? 1.5 : 1.0);
    }

    const input = this.readInput();
    this.latestInput = input;

    // Fixed 60Hz Cannon-es physics steps (with preStep applying suspension, tire grip & load-moment forces every substep!)
    this.world.step(1 / 60, dt, 3);

    const parkedTractorInput: TractorInput = {
      throttle: 0,
      steer: 0,
      boomLift: 0,
      boomExtend: 0,
      headTilt: 0,
      boost: false,
      creep: false,
      actionHeld: false
    };
    this.tractor.update(
      dt,
      this.elapsed,
      this.vehicles.mode === 'scorpion' ? input : parkedTractorInput,
      this.propMgr.props,
      this.realWorld.objects
    );
    this.vehicles.update(dt, this.elapsed, {
      throttle: input.throttle,
      steer: input.steer,
      boost: input.boost,
      jump: input.actionHeld // Space / gamepad A: jump on foot, handbrake in the car
    });
    this.vehicles.cullParked(this.camera.position);
    this.propMgr.syncMeshes(dt, this.farm.trailerDeckY);

    const activePos = this.vehicles.getActivePosition(this.tractor.position);
    const activeSpeed = this.vehicles.getActiveSpeedMs(this.tractor.speed);

    this.farm.update(dt, this.elapsed);
    this.realWorld.update(
      dt,
      this.elapsed,
      activePos,
      activeSpeed,
      this.tractor.getHoldWorldPos(),
      this.tractor.getTipSpeed()
    );
    this.destruction.update(
      dt,
      activePos,
      activeSpeed,
      this.tractor.getHoldWorldPos(),
      this.tractor.getTipSpeed()
    );
    this.particles.update(dt);
    this.weather.update(dt, this.elapsed, activePos);
    if (this.started) this.interiors.update(dt, this.elapsed); // quill/interiors

    if (this.started) {
      // [quill/eggs]
      this.easterEggs.update(dt, {
        camera: this.camera,
        player: activePos,
        mode: this.vehicles.mode,
        timeOfDay: this.timeOfDay,
        weather: this.weather.preset,
        elapsed: this.elapsed
      });
      const foundSpot = this.discoveries.checkPosition(activePos.x, activePos.z);
      if (foundSpot) {
        const { found, total } = this.discoveries.getCount();
        this.refreshDiscoveryUI();
        this.audio.playDiscoveryChime();
        this.showToast(`★ Discovered (${found}/${total}): ${foundSpot.title} — ${foundSpot.subtitle}`, 'trick');
      }
      if (this.vehicles.mode === 'foot' && Math.abs(activeSpeed) > 0.65) {
        this.footstepTimer -= dt * Math.min(2.2, Math.abs(activeSpeed) / 2.2);
        if (this.footstepTimer <= 0) {
          this.footstepTimer = 0.42;
          this.audio.playFootstep(this.interiors.isInside ? 'asphalt' : getSurfaceType(activePos.x, activePos.z)); // quill/interiors
        }
      } else {
        this.footstepTimer = 0.12;
      }
    }

    if (this.farm.lakeWaterMesh) {
      this.farm.lakeWaterMesh.position.y = WATER_LEVEL + Math.sin(this.elapsed * 1.2) * 0.05;
    }

    if (this.started) {
      this.churchBellTimer -= dt;
      if (this.churchBellTimer <= 0) {
        this.churchBellTimer = 40 + Math.random() * 18;
        const dChurch = activePos.distanceTo(this.realWorld.churchPos);
        const atten = THREE.MathUtils.clamp(1 - dChurch / 360, 0.14, 1.0);
        this.audio.playChurchBell(atten);
      }
    }

    for (const c of this.clouds) {
      c.position.x += dt * 0.65;
      if (c.position.x > 1850) c.position.x = -1850;
    }

    if (this.started) {
      this.evaluateZonesAndContracts();
      this.updateRackAndPrompts();
      this.updateHUD(dt);
      const isSilentMode = this.vehicles.mode === 'bike' || this.vehicles.mode === 'foot';
      const isCar = this.vehicles.mode === 'car';
      const surface = this.vehicles.mode === 'boat' ? 'water' : getSurfaceType(activePos.x, activePos.z);
      const carriedLoadNorm = this.vehicles.mode === 'scorpion' ? Math.min(1, this.tractor.getCarriedMassKg() / 1600) : 0;
      this.audio.updateContinuous(
        isSilentMode ? 0 : isCar ? this.vehicles.car.rpm * 1.15 : activeSpeed / (this.vehicles.mode === 'unimog' ? 18 : 12),
        isSilentMode ? 0 : input.throttle,
        this.vehicles.mode === 'scorpion' ? this.tractor.hydroLoad : 0,
        this.vehicles.mode === 'scorpion' ? this.tractor.squeezePressure : 0,
        surface,
        carriedLoadNorm,
        this.vehicles.mode === 'scorpion' ? this.tractor.wheelsOnGround : isSilentMode ? 0 : 4
      );
      // Determine current Bavarian area for ambient audio (lake waves, woodland birds, farm cowbells, village)
      const px = activePos.x;
      const pz = activePos.z;
      const shoreDist = px - getShorelineX(pz);
      const dFarm = Math.hypot(px - FARM_CENTER.x, pz - FARM_CENTER.z);
      const dDairy = Math.hypot(px - DAIRY_BARN_CENTER.x, pz - DAIRY_BARN_CENTER.z);
      const dVillage = Math.hypot(px - REAL_SPOTS.muensingChurch.x, pz - REAL_SPOTS.muensingChurch.z);
      const area: 'forest' | 'farm' | 'lake' | 'village' =
        this.vehicles.mode === 'boat' || shoreDist < 170
          ? 'lake'
          : dFarm < 220 || dDairy < 160 || Math.hypot(px - 496, pz + 1189) < 160
            ? 'farm'
            : dVillage < 240
              ? 'village'
              : 'forest';
      this.audio.updateAmbience(dt, area);
    }

    this.updateCamera(dt);
    if (this.debugCam) {
      // Harness-only fixed camera for screenshots of scenery (set via __scorpionHarness.freeCam)
      this.camera.position.set(this.debugCam[0], this.debugCam[1], this.debugCam[2]);
      this.camera.lookAt(this.debugCam[3], this.debugCam[4], this.debugCam[5]);
    }
    updateStaticCulling(this.camera.position); // perf workstream: throttled distance culling of baked scenery
    this.renderer.render(this.interiors.renderScene(this.scene), this.camera); // quill/interiors
  };

  /**
   * Invisible test harness for fixed-viewpoint screenshots & repeatable physics telemetry checks.
   */
  public installTestHarness(): void {
    const viewpoints: Record<string, { x: number; z: number; heading: number; yawOff?: number }> = {
      '01_muensing_church': { x: 1336.0, z: 993.5, heading: -Math.PI / 2 + 0.14, yawOff: 0.12 },
      '02_zum_altwirt': { x: 1435.8, z: 1055.9, heading: -0.45, yawOff: 0.15 },
      '03_wimpasing_farm': { x: FARM_SPAWN.x, z: FARM_SPAWN.z, heading: FARM_SPAWN.heading, yawOff: 0.16 },
      '04_ammerland_schloss': { x: -999.3, z: 832.1, heading: Math.PI / 2 + 0.18, yawOff: 0.16 },
      '05_open_country': { x: 462.9, z: 965.0, heading: -1.12, yawOff: 0.14 },
      '06_weipertshausen': { x: 496.0, z: -1189.0, heading: 0.14, yawOff: 0.16 }
    };
    // Explore workstream: Explore starts on foot, so the Scorpion-based harness helpers first put you in the Scorpion
    const harnessIntoScorpion = () => {
      if (this.vehicles.mode !== 'scorpion') this.switchVehicleMode('scorpion', false, 'enter');
    };
    (window as unknown as Record<string, unknown>).__scorpionHarness = {
      interact: () => this.handleInteract(),
      nearbyVehicle: () => this.vehicles.findNearbyVehicle(this.tractor.position, this.tractor.heading)?.mode ?? null,
      vehicleMode: () => this.vehicles.mode,
      gameMode: () => this.mode,
      carState: () => {
        const c = this.vehicles.car;
        return { x: c.pos.x, z: c.pos.z, heading: c.heading, kmh: c.speed * 3.6, gear: c.gear, rpm: c.rpm };
      },
      goToViewpoint: (id: string) => {
        const vp = viewpoints[id];
        if (!vp) return false;
        this.interiors.cancel(); // quill/interiors
        harnessIntoScorpion();
        this.tractor.teleportTo(vp.x, vp.z, vp.heading);
        this.camYawOffset = vp.yawOff ?? 0.18;
        this.snapCameraToTractor();
        return true;
      },
      setTime: (tod: TimeOfDay) => this.applyTimeOfDay(tod),
      setWeather: (preset: WeatherPreset) => this.applyWeatherPreset(preset, false),
      setVehicle: (m: VehicleMode) => this.switchVehicleMode(m, false),
      selectContract: (id: ContractId) => this.selectContract(id, true),
      listContracts: () => BAVARIAN_CONTRACTS.map((c) => ({ id: c.id, title: c.title, village: c.village, payout: c.payoutEUR })),
      goToDemoSite: () => {
        this.setMode('freeplay');
        harnessIntoScorpion();
        this.tractor.teleportTo(DEMO_SITE_CENTER.x, DEMO_SITE_CENTER.z + 25, 0);
        this.camYawOffset = 0.14;
        this.snapCameraToTractor();
      },
      resetDemoSite: () => this.destruction.resetDemolitionSite(),
      getDestructionStats: () => this.destruction.getBrokenCount(),
      openPause: (tab?: 'settings' | 'workshop' | 'controls' | 'credits') => this.setPaused(true, tab),
      openWorkshop: () => this.setPaused(true, 'workshop'),
      buyTool: (tool: UnlockableTool) => this.buyWorkshopTool(tool),
      buyUpgrade: (id: UpgradeId) => this.buyWorkshopUpgrade(id),
      getCareerState: () => ({
        bankEUR: this.career.bankEUR,
        unlockedTools: [...this.career.unlockedTools],
        unlockedUpgrades: [...this.career.unlockedUpgrades],
        directSalesCount: this.career.directSalesCount,
        contractsCount: BAVARIAN_CONTRACTS.length,
        tractorMassKg: this.tractor.chassisBody.mass,
        hydroScale: this.tractor.upgradeHydroScale,
        tractionScale: this.tractor.upgradeTractionScale
      }),
      fastTravelRied: () => {
        harnessIntoScorpion();
        this.tractor.teleportTo(-245.5, 380.0, 2.55);
        this.camYawOffset = 0.22;
        this.snapCameraToTractor();
      },
      fastTravelEdeka: () => {
        harnessIntoScorpion();
        this.tractor.teleportTo(1574.0, 919.5, -0.78);
        this.camYawOffset = 0.14;
        this.snapCameraToTractor();
      },
      closePause: () => this.setPaused(false),
      setGear: (g: VaripowerGear) => {
        this.tractor.gear = g;
      },
      setBoom: (pitch: number, ext: number) => {
        this.tractor.boomPitch = pitch;
        this.tractor.boomExt = ext;
      },
      setInput: (inp: Partial<TractorInput> | null) => {
        this.syntheticInput = inp;
      },
      teleport: (x: number, z: number, heading: number) => {
        this.interiors.cancel(); // quill/interiors
        if (this.vehicles.mode === 'scorpion') {
          this.tractor.teleportTo(x, z, heading);
        } else {
          this.vehicles.teleportActive(x, z, heading);
        }
        this.snapCameraToTractor();
      },
      // quill/interiors: walk-in building helpers (list / goToDoor / enter / exit / state / placeLocal)
      interiors: {
        ...this.interiors.harness(),
        enter: async (id: Parameters<InteriorManager['enter']>[0]) => {
          if (this.vehicles.mode !== 'foot') this.switchVehicleMode('foot', false);
          await this.interiors.enter(id);
        },
        goToDoor: (id: Parameters<InteriorManager['enter']>[0]) => {
          if (this.vehicles.mode !== 'foot') this.switchVehicleMode('foot', false);
          const ok = (this.interiors.harness().goToDoor as (i: string) => boolean)(id);
          this.snapCameraToTractor();
          return ok;
        }
      },
      freeCam: (pos: [number, number, number] | null, target?: [number, number, number]) => {
        this.debugCam = pos && target ? [pos[0], pos[1], pos[2], target[0], target[1], target[2]] : null;
      },
      groundY: (x: number, z: number) => getTerrainHeight(x, z),
      debugScene: () => this.scene,
      debugWorld: () => this.realWorld,
      renderInfo: () => ({ ...this.renderer.info.render, geometries: this.renderer.info.memory.geometries }),
      // [quill/eggs] secrets debug
      eggs: () => this.easterEggs.debugList(),
      triggerLakeMonster: () =>
        this.easterEggs.debugTriggerMonster({ player: this.vehicles.getActivePosition(this.tractor.position), camera: this.camera }),
      resetSecrets: () => {
        this.discoveries.resetSecrets();
        this.refreshDiscoveryUI();
      },
      debugRenderer: () => this.renderer, // perf workstream
      activePos: () => {
        const p = this.vehicles.getActivePosition(this.tractor.chassisBody.position as unknown as THREE.Vector3);
        return [p.x, p.y, p.z];
      },
      setCameraOrbit: (yawOff: number, pitch: number, dist: number) => {
        this.camYawOffset = yawOff;
        this.camPitch = pitch;
        this.camDist = dist;
        this.snapCameraToTractor();
      },
      loadHeavySilage: () => {
        // Pick up a wrapped silage bale + a second heavy bale/crate onto the forks/grabber for real load-moment testing
        this.tractor.freePlayMode = true;
        this.tractor.equipTool('grabber', false);
        const heavy = this.propMgr.props.filter((p) => p.kind === 'silage_wrapped' || p.kind === 'crate').slice(0, 2);
        this.tractor.heldProps = [];
        for (const p of heavy) {
          p.heldByTractor = true;
          this.tractor.heldProps.push(p);
        }
        return this.tractor.getCarriedMassKg();
      },
      releaseLoad: () => this.tractor.releaseAll(false),
      runEnduranceMinute: (waypoints: [number, number][], seedOffset = 0) => {
        const dt = 1 / 60;
        const ticks = 3600;
        let wpIdx = seedOffset % Math.max(1, waypoints.length);
        let distM = 0;
        let speedSumKmh = 0;
        let nanCount = 0;
        let fallThroughCount = 0;
        let rolloversRecovered = 0;
        let stuckTicks = 0;
        let reverseTicks = 0;
        let minElevM = Infinity;
        let maxElevM = -Infinity;
        let prevX = this.tractor.chassisBody.position.x;
        let prevZ = this.tractor.chassisBody.position.z;

        for (let i = 0; i < ticks; i++) {
          const px = this.tractor.chassisBody.position.x;
          const py = this.tractor.chassisBody.position.y;
          const pz = this.tractor.chassisBody.position.z;

          if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
            nanCount++;
            break;
          }
          const gy = getDrivableGroundY(px, pz);
          if (py < gy - 1.5) fallThroughCount++;

          const elev = Math.round(getRealElevationMeters(px, pz));
          if (elev < minElevM) minElevM = elev;
          if (elev > maxElevM) maxElevM = elev;

          const [wx, wz] = waypoints[wpIdx];
          const dx = wx - px;
          const dz = wz - pz;
          if (Math.hypot(dx, dz) < 14) {
            wpIdx = (wpIdx + 1) % waypoints.length;
          }
          const desiredHeading = Math.atan2(-dx, -dz);
          let err = desiredHeading - this.tractor.heading;
          while (err > Math.PI) err -= Math.PI * 2;
          while (err < -Math.PI) err += Math.PI * 2;

          let throttle = 0.92;
          let steer = THREE.MathUtils.clamp(err * 1.45, -1, 1);
          if (reverseTicks > 0) {
            throttle = -0.85;
            steer = -Math.sign(steer || 1) * 0.85;
            reverseTicks--;
          } else if (Math.abs(this.tractor.speed) < 0.35) {
            stuckTicks++;
            if (stuckTicks > 150) {
              stuckTicks = 0;
              reverseTicks = 95;
            }
          } else {
            stuckTicks = 0;
          }

          if (this.tractor.isTipped) {
            this.tractor.rightTractorInPlace();
            rolloversRecovered++;
          }

          const stepInp: TractorInput = {
            throttle,
            steer,
            boost: false,
            creep: false,
            boomLift: 0,
            boomExtend: 0,
            headTilt: 0,
            actionHeld: false
          };
          this.latestInput = stepInp;
          this.elapsed += dt;
          this.world.step(dt);
          this.tractor.update(dt, this.elapsed, stepInp, this.propMgr.props, this.realWorld.objects);
          this.propMgr.syncMeshes(dt);
          this.realWorld.update(
            dt,
            this.elapsed,
            this.tractor.position,
            this.tractor.speed,
            this.tractor.getHoldWorldPos(),
            this.tractor.getTipSpeed()
          );
          this.destruction.update(
            dt,
            this.tractor.position,
            this.tractor.speed,
            this.tractor.getHoldWorldPos(),
            this.tractor.getTipSpeed()
          );
          this.particles.update(dt);
          if (i % 6 === 0) this.evaluateZonesAndContracts();

          const nx = this.tractor.chassisBody.position.x;
          const nz = this.tractor.chassisBody.position.z;
          const stepDist = Math.hypot(nx - prevX, nz - prevZ);
          if (stepDist < 5) distM += stepDist;
          prevX = nx;
          prevZ = nz;
          speedSumKmh += Math.abs(this.tractor.speed) * 3.6;
        }

        this.latestInput = {
          throttle: 0,
          steer: 0,
          boost: false,
          creep: false,
          boomLift: 0,
          boomExtend: 0,
          headTilt: 0,
          actionHeld: false
        };
        this.snapCameraToTractor();
        const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        return {
          simSec: 60,
          distKm: +(distM / 1000).toFixed(3),
          avgKmh: +(speedSumKmh / ticks).toFixed(1),
          minElevM,
          maxElevM,
          nanCount,
          fallThroughCount,
          rolloversRecovered,
          wheels: this.tractor.wheelsOnGround,
          x: Math.round(this.tractor.position.x),
          z: Math.round(this.tractor.position.z),
          heapMB: perfMem ? +(perfMem.usedJSHeapSize / 1048576).toFixed(1) : 0
        };
      },
      getAudioState: () => this.audio.getAudioState(),
      getSurfaceAt: (x: number, z: number) => getSurfaceType(x, z),
      getTelemetry: () => ({
        speedKmh: +(Math.abs(this.tractor.speed) * 3.6).toFixed(1),
        speedMs: +this.tractor.speed.toFixed(2),
        gear: this.tractor.gear,
        massKg: this.tractor.chassisBody.mass,
        carriedKg: this.tractor.getCarriedMassKg(),
        loadMoment: +this.tractor.loadMoment.toFixed(2),
        wheels: this.tractor.wheelsOnGround,
        rollDeg: this.tractor.rollDeg,
        pitchDeg: this.tractor.pitchDeg,
        isTipped: this.tractor.isTipped,
        elevM: Math.round(getRealElevationMeters(this.tractor.position.x, this.tractor.position.z)),
        x: Math.round(this.tractor.position.x),
        z: Math.round(this.tractor.position.z),
        heading: +this.tractor.heading.toFixed(3)
      })
    };
  }
}

initDgm1Heightmap().then(() => {
  const game = new ScorpionGame();
  game.installTestHarness();
});
