import * as THREE from 'three';

// Nature workstream: 'spring' added (blossom, fresh greens, dandelion meadows).
export type WeatherPreset = 'spring' | 'summer' | 'autumn' | 'rain' | 'winter';

export interface WeatherAtmosphereOverride {
  preset: WeatherPreset;
  label: string;
  skyMixHex: number;
  skyMixAmt: number;        // 0 = pure time-of-day sky, 0..1 blends toward skyMixHex
  fogMixHex: number;
  fogMixAmt: number;
  fogNearScale: number;     // e.g. 1.0 summer, 0.55 rain, 0.72 winter
  fogFarScale: number;      // e.g. 1.0 summer, 0.48 rain, 0.68 winter
  sunIntensityScale: number;// e.g. 1.0 summer, 0.92 autumn, 0.42 rain, 0.85 winter
  sunTintHex: number;       // multiplicative/blend tint for sunlight
  hemiIntensityScale: number;
  nightBoost: number;       // extra nightAmount (e.g. 0.35 in rain/winter so cozy village windows & streetlamps softly glow!)
  snowAmount: number;       // 0..1 for terrain/foliage shader snow cover
  autumnAmount: number;     // 0..1 for golden autumn foliage & grass shift
  wetness: number;          // 0..1 for rain road sheen
  springAmount?: number;    // Nature workstream: 0..1 blossom & fresh spring greens
}

const PRESET_ORDER: readonly WeatherPreset[] = ['spring', 'summer', 'autumn', 'rain', 'winter'];

const PRESETS: Record<WeatherPreset, WeatherAtmosphereOverride> = {
  // Nature workstream: crisp, clear spring light.
  spring: {
    preset: 'spring',
    label: '🌸 Spring',
    skyMixHex: 0xa8d4f2,
    skyMixAmt: 0.12,
    fogMixHex: 0xe4f0f4,
    fogMixAmt: 0.18,
    fogNearScale: 1.05,
    fogFarScale: 1.08,
    sunIntensityScale: 1.0,
    sunTintHex: 0xfffaf0,
    hemiIntensityScale: 1.04,
    nightBoost: 0,
    snowAmount: 0,
    autumnAmount: 0,
    wetness: 0,
    springAmount: 1.0,
  },
  summer: {
    preset: 'summer',
    label: '☀️ Summer',
    skyMixHex: 0xffffff,
    skyMixAmt: 0,
    fogMixHex: 0xffffff,
    fogMixAmt: 0,
    fogNearScale: 1.0,
    fogFarScale: 1.0,
    sunIntensityScale: 1.0,
    sunTintHex: 0xffffff,
    hemiIntensityScale: 1.0,
    nightBoost: 0,
    snowAmount: 0,
    autumnAmount: 0,
    wetness: 0,
  },
  autumn: {
    preset: 'autumn',
    label: '🍂 Golden Autumn',
    skyMixHex: 0xd9b88a,
    skyMixAmt: 0.24,
    fogMixHex: 0xe6c79c,
    fogMixAmt: 0.35,
    fogNearScale: 0.88,
    fogFarScale: 0.9,
    sunIntensityScale: 0.96,
    sunTintHex: 0xffd79a,
    hemiIntensityScale: 0.95,
    nightBoost: 0.1,
    snowAmount: 0,
    autumnAmount: 1.0,
    wetness: 0,
  },
  rain: {
    preset: 'rain',
    label: '🌧️ Alpine Rain',
    skyMixHex: 0x5c7185,
    skyMixAmt: 0.68,
    fogMixHex: 0x738799,
    fogMixAmt: 0.72,
    fogNearScale: 0.45,
    fogFarScale: 0.42,
    sunIntensityScale: 0.45,
    sunTintHex: 0xc2d4e8,
    hemiIntensityScale: 0.85,
    nightBoost: 0.38,
    snowAmount: 0,
    autumnAmount: 0,
    wetness: 1.0,
  },
  winter: {
    preset: 'winter',
    label: '❄️ Bavarian Winter',
    skyMixHex: 0xc8d9ea,
    skyMixAmt: 0.45,
    fogMixHex: 0xdce7f2,
    fogMixAmt: 0.55,
    fogNearScale: 0.68,
    fogFarScale: 0.65,
    sunIntensityScale: 0.88,
    sunTintHex: 0xe8f2ff,
    hemiIntensityScale: 1.05,
    nightBoost: 0.32,
    snowAmount: 1.0,
    autumnAmount: 0,
    wetness: 0,
  },
};

const RAIN_COUNT = 900;
const RAIN_BOX_X = 70;
const RAIN_BOX_Y = 35;
const RAIN_BOX_Z = 70;
const RAIN_Y_OFFSET = 8;
const RAIN_VX = 3.2;
const RAIN_VY = -26.0;
const RAIN_VZ = 0.8;
const RAIN_STREAK_LEN = 1.1;

const SNOW_COUNT = 1400;
const SNOW_BOX_X = 80;
const SNOW_BOX_Y = 36;
const SNOW_BOX_Z = 80;
const SNOW_Y_OFFSET = 8;

const LEAF_COUNT = 420;
const LEAF_BOX_X = 70;
const LEAF_BOX_Y = 28;
const LEAF_BOX_Z = 70;
const LEAF_Y_OFFSET = 6;

const LEAF_PALETTE_HEX = [0xe6a828, 0xd96420, 0xb83424] as const;

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAroundCenter(val: number, center: number, size: number): number {
  const half = size * 0.5;
  let d = (val - center + half) % size;
  if (d < 0) d += size;
  return center - half + d;
}

function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.45, 'rgba(245, 250, 255, 0.85)');
    grad.addColorStop(0.8, 'rgba(235, 245, 255, 0.25)');
    grad.addColorStop(1.0, 'rgba(235, 245, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLeafTexture(): THREE.CanvasTexture {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size * 0.5, size * 0.5);
    ctx.rotate(-0.35);

    // Stylized plump Bavarian maple/birch leaf silhouette tinted cleanly by vertex colors
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.bezierCurveTo(6, -10, 11, -4, 10, 2);
    ctx.bezierCurveTo(9, 7, 4, 10, 0, 11);
    ctx.bezierCurveTo(-4, 10, -9, 7, -10, 2);
    ctx.bezierCurveTo(-11, -4, -6, -10, 0, -12);
    ctx.closePath();
    ctx.fill();

    // Subtle stem
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.lineTo(0, 14);
    ctx.stroke();

    // Soft central vein highlight
    ctx.strokeStyle = 'rgba(255, 248, 230, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(0, -8);
    ctx.stroke();

    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dynamic 4-mode Bavarian Weather & Season system with camera-centered
 * wrapping particle volumes (rain streaks, snowflakes, autumn leaves).
 */
export class BavarianWeatherSystem {
  public preset: WeatherPreset = 'summer';

  private readonly rainLines: THREE.LineSegments;
  private readonly rainBasePos: Float32Array;
  private readonly rainLinePos: Float32Array;
  private readonly rainAttr: THREE.BufferAttribute;
  private readonly rainStreakDx: number;
  private readonly rainStreakDy: number;
  private readonly rainStreakDz: number;

  private readonly snowPoints: THREE.Points;
  private readonly snowPos: Float32Array;
  private readonly snowVy: Float32Array;
  private readonly snowPhase: Float32Array;
  private readonly snowAttr: THREE.BufferAttribute;
  private readonly snowTex: THREE.CanvasTexture;

  private readonly leafPoints: THREE.Points;
  private readonly leafPos: Float32Array;
  private readonly leafVy: Float32Array;
  private readonly leafPhase: Float32Array;
  private readonly leafAttr: THREE.BufferAttribute;
  private readonly leafTex: THREE.CanvasTexture;

  constructor(scene: THREE.Scene) {
    const rand = createSeededRandom(481516);

    // 1. Rain Streaks (LineSegments)
    const rainSpeed = Math.hypot(RAIN_VX, RAIN_VY, RAIN_VZ);
    this.rainStreakDx = (RAIN_VX / rainSpeed) * RAIN_STREAK_LEN;
    this.rainStreakDy = (RAIN_VY / rainSpeed) * RAIN_STREAK_LEN;
    this.rainStreakDz = (RAIN_VZ / rainSpeed) * RAIN_STREAK_LEN;

    this.rainBasePos = new Float32Array(RAIN_COUNT * 3);
    this.rainLinePos = new Float32Array(RAIN_COUNT * 6);

    for (let i = 0; i < RAIN_COUNT; i++) {
      const x = (rand() - 0.5) * RAIN_BOX_X;
      const y = (rand() - 0.5) * RAIN_BOX_Y;
      const z = (rand() - 0.5) * RAIN_BOX_Z;
      const i3 = i * 3;
      this.rainBasePos[i3] = x;
      this.rainBasePos[i3 + 1] = y;
      this.rainBasePos[i3 + 2] = z;

      const i6 = i * 6;
      this.rainLinePos[i6] = x;
      this.rainLinePos[i6 + 1] = y;
      this.rainLinePos[i6 + 2] = z;
      this.rainLinePos[i6 + 3] = x - this.rainStreakDx;
      this.rainLinePos[i6 + 4] = y - this.rainStreakDy;
      this.rainLinePos[i6 + 5] = z - this.rainStreakDz;
    }

    const rainGeo = new THREE.BufferGeometry();
    this.rainAttr = new THREE.BufferAttribute(this.rainLinePos, 3);
    this.rainAttr.setUsage(THREE.DynamicDrawUsage);
    rainGeo.setAttribute('position', this.rainAttr);

    const rainMat = new THREE.LineBasicMaterial({
      color: 0xd8ecff,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.rainLines.name = 'WeatherRainStreaks';
    scene.add(this.rainLines);

    // 2. Bavarian Snowflakes (Points)
    this.snowPos = new Float32Array(SNOW_COUNT * 3);
    this.snowVy = new Float32Array(SNOW_COUNT);
    this.snowPhase = new Float32Array(SNOW_COUNT);

    for (let i = 0; i < SNOW_COUNT; i++) {
      const i3 = i * 3;
      this.snowPos[i3] = (rand() - 0.5) * SNOW_BOX_X;
      this.snowPos[i3 + 1] = (rand() - 0.5) * SNOW_BOX_Y;
      this.snowPos[i3 + 2] = (rand() - 0.5) * SNOW_BOX_Z;
      this.snowVy[i] = -(2.2 + rand() * 1.4);
      this.snowPhase[i] = rand() * Math.PI * 2;
    }

    const snowGeo = new THREE.BufferGeometry();
    this.snowAttr = new THREE.BufferAttribute(this.snowPos, 3);
    this.snowAttr.setUsage(THREE.DynamicDrawUsage);
    snowGeo.setAttribute('position', this.snowAttr);

    this.snowTex = createSnowflakeTexture();
    const snowMat = new THREE.PointsMaterial({
      map: this.snowTex,
      size: 0.42,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    });

    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.snowPoints.name = 'WeatherSnowflakes';
    scene.add(this.snowPoints);

    // 3. Golden Autumn Leaves (Points with sRGB-converted vertex colors)
    this.leafPos = new Float32Array(LEAF_COUNT * 3);
    this.leafVy = new Float32Array(LEAF_COUNT);
    this.leafPhase = new Float32Array(LEAF_COUNT);
    const leafColors = new Float32Array(LEAF_COUNT * 3);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < LEAF_COUNT; i++) {
      const i3 = i * 3;
      this.leafPos[i3] = (rand() - 0.5) * LEAF_BOX_X;
      this.leafPos[i3 + 1] = (rand() - 0.5) * LEAF_BOX_Y;
      this.leafPos[i3 + 2] = (rand() - 0.5) * LEAF_BOX_Z;
      this.leafVy[i] = -(1.4 + rand() * 1.0);
      this.leafPhase[i] = rand() * Math.PI * 2;

      const hex = LEAF_PALETTE_HEX[Math.floor(rand() * LEAF_PALETTE_HEX.length)];
      tmpColor.setHex(hex, THREE.SRGBColorSpace);
      leafColors[i3] = tmpColor.r;
      leafColors[i3 + 1] = tmpColor.g;
      leafColors[i3 + 2] = tmpColor.b;
    }

    const leafGeo = new THREE.BufferGeometry();
    this.leafAttr = new THREE.BufferAttribute(this.leafPos, 3);
    this.leafAttr.setUsage(THREE.DynamicDrawUsage);
    leafGeo.setAttribute('position', this.leafAttr);
    leafGeo.setAttribute('color', new THREE.BufferAttribute(leafColors, 3));

    this.leafTex = createLeafTexture();
    const leafMat = new THREE.PointsMaterial({
      map: this.leafTex,
      size: 0.56,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });

    this.leafPoints = new THREE.Points(leafGeo, leafMat);
    this.leafPoints.frustumCulled = false;
    this.leafPoints.visible = false;
    this.leafPoints.name = 'WeatherAutumnLeaves';
    scene.add(this.leafPoints);

    this.syncVisibility();
  }

  public setPreset(preset: WeatherPreset): WeatherAtmosphereOverride {
    this.preset = preset;
    this.syncVisibility();
    return PRESETS[this.preset];
  }

  public cyclePreset(): WeatherAtmosphereOverride {
    const idx = PRESET_ORDER.indexOf(this.preset);
    const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
    return this.setPreset(next);
  }

  public getAtmosphere(): WeatherAtmosphereOverride {
    return PRESETS[this.preset];
  }

  public update(dt: number, elapsed: number, focusPos: THREE.Vector3): void {
    const step = Math.min(Math.max(dt, 0), 0.1);
    const fx = focusPos.x;
    const fy = focusPos.y;
    const fz = focusPos.z;

    if (this.preset === 'rain') {
      this.updateRain(step, fx, fy + RAIN_Y_OFFSET, fz);
    } else if (this.preset === 'winter') {
      this.updateSnow(step, elapsed, fx, fy + SNOW_Y_OFFSET, fz);
    } else if (this.preset === 'autumn') {
      this.updateLeaves(step, elapsed, fx, fy + LEAF_Y_OFFSET, fz);
    }
  }

  public dispose(): void {
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.snowPoints.geometry.dispose();
    (this.snowPoints.material as THREE.Material).dispose();
    this.snowTex.dispose();
    this.leafPoints.geometry.dispose();
    (this.leafPoints.material as THREE.Material).dispose();
    this.leafTex.dispose();
  }

  private syncVisibility(): void {
    this.rainLines.visible = this.preset === 'rain';
    this.snowPoints.visible = this.preset === 'winter';
    this.leafPoints.visible = this.preset === 'autumn';
  }

  private updateRain(dt: number, cx: number, cy: number, cz: number): void {
    const base = this.rainBasePos;
    const lines = this.rainLinePos;
    const dx = RAIN_VX * dt;
    const dy = RAIN_VY * dt;
    const dz = RAIN_VZ * dt;
    const sx = this.rainStreakDx;
    const sy = this.rainStreakDy;
    const sz = this.rainStreakDz;

    for (let i = 0; i < RAIN_COUNT; i++) {
      const i3 = i * 3;
      const x = wrapAroundCenter(base[i3] + dx, cx, RAIN_BOX_X);
      const y = wrapAroundCenter(base[i3 + 1] + dy, cy, RAIN_BOX_Y);
      const z = wrapAroundCenter(base[i3 + 2] + dz, cz, RAIN_BOX_Z);

      base[i3] = x;
      base[i3 + 1] = y;
      base[i3 + 2] = z;

      const i6 = i * 6;
      lines[i6] = x;
      lines[i6 + 1] = y;
      lines[i6 + 2] = z;
      lines[i6 + 3] = x - sx;
      lines[i6 + 4] = y - sy;
      lines[i6 + 5] = z - sz;
    }

    this.rainAttr.needsUpdate = true;
  }

  private updateSnow(dt: number, elapsed: number, cx: number, cy: number, cz: number): void {
    const pos = this.snowPos;
    const vy = this.snowVy;
    const phase = this.snowPhase;
    const t = elapsed * 1.1;

    for (let i = 0; i < SNOW_COUNT; i++) {
      const i3 = i * 3;
      const p = phase[i];
      const swirlX = (0.45 + Math.sin(t + p) * 1.35) * dt;
      const swirlZ = (0.25 + Math.cos(t * 0.85 + p * 1.37) * 1.1) * dt;

      pos[i3] = wrapAroundCenter(pos[i3] + swirlX, cx, SNOW_BOX_X);
      pos[i3 + 1] = wrapAroundCenter(pos[i3 + 1] + vy[i] * dt, cy, SNOW_BOX_Y);
      pos[i3 + 2] = wrapAroundCenter(pos[i3 + 2] + swirlZ, cz, SNOW_BOX_Z);
    }

    this.snowAttr.needsUpdate = true;
  }

  private updateLeaves(dt: number, elapsed: number, cx: number, cy: number, cz: number): void {
    const pos = this.leafPos;
    const vy = this.leafVy;
    const phase = this.leafPhase;
    const t = elapsed * 1.55;

    for (let i = 0; i < LEAF_COUNT; i++) {
      const i3 = i * 3;
      const p = phase[i];
      const breezeX = (1.1 + Math.sin(t + p) * 2.1 + Math.sin(t * 2.3 + p) * 0.65) * dt;
      const breezeZ = (0.55 + Math.cos(t * 0.9 + p * 1.41) * 1.65) * dt;
      const flutterY = (vy[i] + Math.sin(t * 2.1 + p) * 0.38) * dt;

      pos[i3] = wrapAroundCenter(pos[i3] + breezeX, cx, LEAF_BOX_X);
      pos[i3 + 1] = wrapAroundCenter(pos[i3 + 1] + flutterY, cy, LEAF_BOX_Y);
      pos[i3 + 2] = wrapAroundCenter(pos[i3 + 2] + breezeZ, cz, LEAF_BOX_Z);
    }

    this.leafAttr.needsUpdate = true;
  }
}
