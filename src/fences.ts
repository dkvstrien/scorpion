import * as THREE from 'three';

/**
 * Terrain-following fences in four Bavarian styles. Every run is walked along its polyline: posts are
 * planted every few metres at the real ground height, and rails / tapes / poles span between neighbouring
 * posts with the correct slope, so nothing floats or sinks on hillsides. All pieces are instanced.
 *
 * - rail2:    weathered two-rail post-and-rail pasture fence
 * - electric: thin posts with two white polytapes and yellow insulators (cattle pastures)
 * - diagonal: the alpine Schrägzaun, slanted poles between paired posts
 * - picket:   garden Staketenzaun with vertical pickets and two rails
 */

export type FenceStyle = 'rail2' | 'electric' | 'diagonal' | 'picket';

export interface FenceRun {
  pts: [number, number][];
  style: FenceStyle;
}

type HeightFn = (x: number, z: number) => number;

interface Piece {
  m: THREE.Matrix4;
  c: number;
}

const tmpObj = new THREE.Object3D();
const up = new THREE.Vector3();

function hash(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Matrix for a unit (1 m along +Z) box spanning from a to b. */
function spanMatrix(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sx = 1, sy = 1): THREE.Matrix4 {
  tmpObj.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  tmpObj.scale.set(1, 1, 1);
  tmpObj.rotation.set(0, 0, 0);
  up.set(bx, by, bz);
  tmpObj.lookAt(up);
  tmpObj.scale.set(sx, sy, Math.hypot(bx - ax, by - ay, bz - az));
  tmpObj.updateMatrix();
  return tmpObj.matrix.clone();
}

function postMatrix(x: number, y: number, z: number, h: number, yaw: number, tilt = 0): THREE.Matrix4 {
  tmpObj.position.set(x, y + h * 0.5, z);
  tmpObj.rotation.set(tilt, yaw, tilt * 0.6);
  tmpObj.scale.set(1, h, 1);
  tmpObj.updateMatrix();
  return tmpObj.matrix.clone();
}

/** Resample a polyline into stations spaced ~`step` apart (always keeps both ends). */
function stations(pts: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const WOOD_SHADES = [0x7d5e40, 0x6f5640, 0x857158, 0x6a4c33, 0x8a7a66];

export function buildFences(scene: THREE.Scene, runs: FenceRun[], heightAt: HeightFn): THREE.Group {
  const group = new THREE.Group();
  const posts: Piece[] = [];
  const rails: Piece[] = [];
  const thinPosts: Piece[] = [];
  const tapes: Piece[] = [];
  const insulators: Piece[] = [];
  const poles: Piece[] = [];
  const pickets: Piece[] = [];

  runs.forEach((run, ri) => {
    if (run.pts.length < 2) return;
    const shadeBase = WOOD_SHADES[Math.floor(hash(ri, 3) * WOOD_SHADES.length)];
    const step = run.style === 'electric' ? 4.2 : run.style === 'diagonal' ? 2.3 : run.style === 'picket' ? 1.9 : 2.7;
    const st = stations(run.pts, step);
    const ys = st.map(([x, z]) => heightAt(x, z));
    for (let i = 0; i < st.length; i++) {
      const [x, z] = st[i];
      const y = ys[i];
      const j = Math.min(st.length - 1, i + 1);
      const k = Math.max(0, i - 1);
      const yaw = Math.atan2(st[j][0] - st[k][0], st[j][1] - st[k][1]);
      const lean = (hash(ri * 31 + i, 7) - 0.5) * 0.06;
      const shade = hash(ri, i) > 0.85 ? 0x5d4a38 : shadeBase;
      if (run.style === 'rail2') {
        posts.push({ m: postMatrix(x, y - 0.25, z, 1.45 + hash(i, ri) * 0.1, yaw + hash(i, 2), lean), c: shade });
      } else if (run.style === 'electric') {
        thinPosts.push({ m: postMatrix(x, y - 0.15, z, 1.2, yaw, lean), c: i % 7 === 0 ? 0x6f5640 : 0xd8dccf });
        for (const h of [0.5, 0.95]) {
          insulators.push({ m: postMatrix(x, y + h - 0.03, z, 0.06, yaw), c: 0xf2c40f });
        }
      } else if (run.style === 'diagonal') {
        const nx = Math.cos(yaw) * 0.07;
        const nz = -Math.sin(yaw) * 0.07;
        posts.push({ m: postMatrix(x + nx, y - 0.2, z + nz, 1.35, yaw, lean), c: shade });
        posts.push({ m: postMatrix(x - nx, y - 0.2, z - nz, 1.35, yaw, -lean), c: shade });
      } else {
        posts.push({ m: postMatrix(x, y - 0.2, z, 1.15, yaw), c: 0xe9e4d6 });
      }

      if (i === st.length - 1) continue;
      const [x2, z2] = st[i + 1];
      const y2 = ys[i + 1];
      if (run.style === 'rail2') {
        for (const h of [0.5, 1.0]) {
          const sag = (hash(i, h * 10 + ri) - 0.5) * 0.05;
          rails.push({ m: spanMatrix(x, y + h + sag, z, x2, y2 + h - sag, z2, 0.09, 0.13), c: shade });
        }
      } else if (run.style === 'electric') {
        for (const h of [0.5, 0.95]) {
          tapes.push({ m: spanMatrix(x, y + h, z, x2, y2 + h, z2, 0.012, 0.035), c: 0xf4f4f0 });
        }
      } else if (run.style === 'diagonal') {
        // slanted poles: each runs from near the ground forward-up to the top, overlapping like shingles
        const n = 4;
        for (let p = 0; p < n; p++) {
          const t0 = p / n;
          const t1 = Math.min(1.35, t0 + 0.8);
          const ax = x + (x2 - x) * t0;
          const az = z + (z2 - z) * t0;
          const ay = y + (y2 - y) * t0 + 0.12;
          const bx = x + (x2 - x) * t1;
          const bz = z + (z2 - z) * t1;
          const by = y + (y2 - y) * t1 + 1.12;
          poles.push({ m: spanMatrix(ax, ay, az, bx, by, bz, 0.07, 0.07), c: shade });
        }
        rails.push({ m: spanMatrix(x, y + 1.18, z, x2, y2 + 1.18, z2, 0.06, 0.06), c: shade });
      } else {
        for (const h of [0.3, 0.75]) {
          rails.push({ m: spanMatrix(x, y + h, z, x2, y2 + h, z2, 0.05, 0.08), c: 0xe2ddcf });
        }
        const len = Math.hypot(x2 - x, z2 - z);
        const n = Math.max(1, Math.floor(len / 0.14));
        for (let p = 1; p < n; p++) {
          const t = p / n;
          const px = x + (x2 - x) * t;
          const pz = z + (z2 - z) * t;
          const py = y + (y2 - y) * t;
          pickets.push({ m: postMatrix(px, py - 0.05, pz, 0.98 + (p % 2) * 0.04, yaw), c: 0xf1ede2 });
        }
      }
    }
  });

  const wood = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const c = new THREE.Color();
  const make = (list: Piece[], geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean): void => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, i) => {
      inst.setMatrixAt(i, p.m);
      inst.setColorAt(i, c.setHex(p.c));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = shadow;
    inst.receiveShadow = true;
    group.add(inst);
  };
  const postGeo = new THREE.CylinderGeometry(0.075, 0.085, 1, 6);
  const thinGeo = new THREE.CylinderGeometry(0.022, 0.026, 1, 5);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const pickGeo = new THREE.BoxGeometry(0.025, 1, 0.07);
  const capGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 6);
  make(posts, postGeo, wood, true);
  make(rails, boxGeo, wood, true);
  make(poles, new THREE.CylinderGeometry(0.5, 0.5, 1, 5).rotateX(Math.PI / 2), wood, true);
  make(thinPosts, thinGeo, plastic, false);
  make(tapes, boxGeo, plastic, false);
  make(insulators, capGeo, plastic, false);
  make(pickets, pickGeo, paint, true);
  scene.add(group);
  return group;
}
