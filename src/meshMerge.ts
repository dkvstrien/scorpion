import * as THREE from 'three';

/**
 * Draw-call reducers for hand-built models and static scenery.
 *
 * - mergeStaticMeshes(root): inside every group of a model, bakes the direct child meshes that can share
 *   one draw call into one mesh. Groups are untouched, so anything that animates a group (wheels, boom,
 *   steering wheel, a horse's neck) keeps working.
 * - bakeStaticChunks(objects): flattens whole static object trees (hay huts, shrines, parked tractors...)
 *   into merged meshes per ~200 m map cell, and hides far cells with a cheap throttled distance check
 *   (call updateStaticCulling(camera.position) once per frame).
 *
 * "Colour baking": plain opaque materials that differ only in `color` are drawn with one shared
 * vertex-colour material (the colour goes into the geometry), which looks identical but lets e.g. a red,
 * a green and a grey part of a tractor share one draw call. Materials that are changed at runtime
 * (emissive glows, snow tints, fades) are never colour-baked: anything emissive, transparent or with a
 * custom shader is skipped automatically, and code can call markDynamicMaterial() for the rest.
 *
 * Meshes referenced by code must be passed in `keep`; meshes with a `name` (looked up with
 * getObjectByName), hidden meshes, meshes with children or `userData.noMerge` are always left alone.
 */

const TEX_SLOTS = [
  'map',
  'normalMap',
  'bumpMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'alphaMap',
  'emissiveMap',
  'lightMap',
  'displacementMap',
  'specularMap'
] as const;

/** `?nobake` in the URL turns every merge off, for A/B comparisons of draw calls and looks. */
const MERGE_DISABLED = typeof location !== 'undefined' && /[?&]nobake\b/.test(location.search);

const dynamicMats = new WeakSet<THREE.Material>();
/** Materials whose colour/opacity/etc. code changes at runtime: never colour-baked into a shared material. */
export function markDynamicMaterial(...mats: (THREE.Material | null | undefined)[]): void {
  for (const m of mats) if (m) dynamicMats.add(m);
}

function materialNeedsUv(mat: THREE.Material): boolean {
  const r = mat as unknown as Record<string, unknown>;
  return TEX_SLOTS.some((k) => !!r[k]);
}

const BAKE_TYPES = new Set(['MeshStandardMaterial', 'MeshLambertMaterial', 'MeshPhongMaterial', 'MeshBasicMaterial']);
const bakeKeyCache = new WeakMap<THREE.Material, string | null>();
const bakedMats = new Map<string, THREE.Material>();
const defaultOnBeforeCompile = THREE.Material.prototype.onBeforeCompile;

/** Signature of everything except `color`, or null when the material must keep its own identity. */
function colourBakeKey(mat: THREE.Material): string | null {
  if (bakeKeyCache.has(mat)) return bakeKeyCache.get(mat)!;
  let key: string | null = null;
  const r = mat as unknown as Record<string, any>;
  const ok =
    BAKE_TYPES.has(mat.type) &&
    !dynamicMats.has(mat) &&
    !mat.userData.noBake &&
    !mat.transparent &&
    mat.opacity === 1 &&
    mat.onBeforeCompile === defaultOnBeforeCompile &&
    !!(r.color && (r.color as THREE.Color).isColor) &&
    // any non-black emissive (even at intensity 0) is a glow that code may turn up at night
    !(r.emissive && (r.emissive as THREE.Color).getHex() !== 0) &&
    !mat.clippingPlanes;
  if (ok) {
    const parts: unknown[] = [
      mat.type,
      mat.side,
      mat.alphaTest,
      mat.depthTest,
      mat.depthWrite,
      mat.colorWrite,
      mat.polygonOffset,
      mat.polygonOffsetFactor,
      mat.polygonOffsetUnits,
      mat.blending,
      mat.toneMapped,
      mat.dithering,
      r.fog,
      r.wireframe,
      r.flatShading,
      qRough(r.roughness),
      qMetal(r.metalness),
      r.envMapIntensity,
      r.envMap?.uuid,
      r.shininess,
      r.specular?.getHex?.(),
      r.normalScale ? `${r.normalScale.x},${r.normalScale.y}` : '',
      r.bumpScale,
      r.aoMapIntensity,
      r.lightMapIntensity,
      r.emissiveIntensity,
      r.displacementScale
    ];
    for (const k of TEX_SLOTS) parts.push(r[k]?.uuid ?? '');
    key = parts.join('|');
  }
  bakeKeyCache.set(mat, key);
  return key;
}

// Roughness/metalness are snapped to small steps when colour-baking (0.88 vs 0.92 roughness is invisible), so
// far more parts can share one draw call.
const qRough = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 10) / 10 : v);
const qMetal = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 4) / 4 : v);

function bakedMaterialFor(mat: THREE.Material, key: string): THREE.Material {
  let out = bakedMats.get(key);
  if (!out) {
    out = mat.clone();
    (out as THREE.MeshStandardMaterial).color.setRGB(1, 1, 1);
    const o = out as unknown as Record<string, unknown>;
    if (typeof o.roughness === 'number') o.roughness = qRough(o.roughness);
    if (typeof o.metalness === 'number') o.metalness = qMetal(o.metalness);
    out.vertexColors = true;
    out.name = 'baked:' + (mat.name || mat.type);
    bakedMats.set(key, out);
  }
  return out;
}

interface Part {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  /** index range (indexed geo) or vertex range (non-indexed) */
  start: number;
  count: number;
  tint: THREE.Color | null;
  srcVertexColors: boolean;
}

interface Bucket {
  material: THREE.Material;
  needsUv: boolean;
  needsColor: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  parts: Part[];
  sources: THREE.Mesh[];
}

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

function buildMergedGeometry(b: Bucket): THREE.BufferGeometry {
  // Count vertices/indices (remapping used vertices of indexed sub-ranges)
  const remaps: (Int32Array | null)[] = [];
  const used: number[][] = [];
  let vTotal = 0;
  let iTotal = 0;
  for (const p of b.parts) {
    const pos = p.geo.attributes.position;
    if (p.geo.index) {
      const idx = p.geo.index;
      const map = new Int32Array(pos.count).fill(-1);
      const list: number[] = [];
      for (let i = p.start; i < p.start + p.count; i++) {
        const vi = idx.getX(i);
        if (map[vi] < 0) {
          map[vi] = list.length;
          list.push(vi);
        }
      }
      remaps.push(map);
      used.push(list);
      vTotal += list.length;
    } else {
      remaps.push(null);
      const list: number[] = [];
      for (let i = p.start; i < p.start + p.count; i++) list.push(i);
      used.push(list);
      vTotal += list.length;
    }
    iTotal += p.count;
  }

  const posOut = new Float32Array(vTotal * 3);
  const norOut = new Float32Array(vTotal * 3);
  const uvOut = b.needsUv ? new Float32Array(vTotal * 2) : null;
  const colOut = b.needsColor ? new Float32Array(vTotal * 3) : null;
  const idxOut = vTotal > 65535 ? new Uint32Array(iTotal) : new Uint16Array(iTotal);

  let vBase = 0;
  let iOff = 0;
  b.parts.forEach((p, pi) => {
    const g = p.geo;
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = p.srcVertexColors ? g.attributes.color : undefined;
    _nm.getNormalMatrix(p.matrix);
    const flip = p.matrix.determinant() < 0;
    const list = used[pi];
    for (let k = 0; k < list.length; k++) {
      const vi = list[k];
      const o = vBase + k;
      _v.fromBufferAttribute(pos, vi).applyMatrix4(p.matrix);
      posOut[o * 3] = _v.x;
      posOut[o * 3 + 1] = _v.y;
      posOut[o * 3 + 2] = _v.z;
      _n.fromBufferAttribute(nor, vi).applyMatrix3(_nm).normalize();
      norOut[o * 3] = _n.x;
      norOut[o * 3 + 1] = _n.y;
      norOut[o * 3 + 2] = _n.z;
      if (uvOut) {
        uvOut[o * 2] = uv.getX(vi);
        uvOut[o * 2 + 1] = uv.getY(vi);
      }
      if (colOut) {
        if (p.tint) _c.copy(p.tint);
        else _c.setRGB(1, 1, 1);
        if (col) _c.multiply(_c2.setRGB(col.getX(vi), col.getY(vi), col.getZ(vi)));
        colOut[o * 3] = _c.r;
        colOut[o * 3 + 1] = _c.g;
        colOut[o * 3 + 2] = _c.b;
      }
    }
    // Triangles
    const map = remaps[pi];
    for (let t = 0; t < p.count; t += 3) {
      let a: number, bb: number, c: number;
      if (g.index && map) {
        a = map[g.index.getX(p.start + t)];
        bb = map[g.index.getX(p.start + t + 1)];
        c = map[g.index.getX(p.start + t + 2)];
      } else {
        a = t;
        bb = t + 1;
        c = t + 2;
      }
      idxOut[iOff++] = vBase + a;
      if (flip) {
        idxOut[iOff++] = vBase + c;
        idxOut[iOff++] = vBase + bb;
      } else {
        idxOut[iOff++] = vBase + bb;
        idxOut[iOff++] = vBase + c;
      }
    }
    vBase += list.length;
  });

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norOut, 3));
  if (uvOut) out.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  if (colOut) out.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  out.setIndex(new THREE.BufferAttribute(idxOut, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

const defaultOnBeforeRender = THREE.Object3D.prototype.onBeforeRender;

function isMergeableMesh(m: THREE.Mesh, keepSet: Set<THREE.Object3D>): boolean {
  if (!m.isMesh) return false;
  const any = m as unknown as Record<string, unknown>;
  if (any.isInstancedMesh || any.isSkinnedMesh || any.isBatchedMesh) return false;
  if (keepSet.has(m) || m.name || !m.visible || m.children.length > 0 || m.userData.noMerge) return false;
  if (m.onBeforeRender !== defaultOnBeforeRender) return false;
  const g = m.geometry;
  if (!g || !g.attributes.position || !g.attributes.normal) return false;
  if (Object.keys(g.morphAttributes).length > 0) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (Array.isArray(m.material) && g.groups.length === 0) return false;
  return true;
}

/** Splits a mesh into (material, range) parts; returns null when one part cannot be merged. */
function partsOf(
  m: THREE.Mesh,
  matrix: THREE.Matrix4,
  colourBake: boolean
): { key: string; material: THREE.Material; needsUv: boolean; needsColor: boolean; part: Part }[] | null {
  const g = m.geometry;
  const total = g.index ? g.index.count : g.attributes.position.count;
  const ranges: { mat: THREE.Material; start: number; count: number }[] = [];
  if (Array.isArray(m.material)) {
    for (const gr of g.groups) {
      const mat = m.material[gr.materialIndex ?? 0];
      if (!mat) continue;
      const count = Math.min(gr.count, total - gr.start);
      if (count > 0) ranges.push({ mat, start: gr.start, count });
    }
  } else {
    ranges.push({ mat: m.material, start: 0, count: total });
  }
  const out: { key: string; material: THREE.Material; needsUv: boolean; needsColor: boolean; part: Part }[] = [];
  for (const r of ranges) {
    if (r.mat.visible === false) continue;
    // custom shaders may rely on the mesh's local space (e.g. courtyard pad fades), which merging bakes away
    if (r.mat.onBeforeCompile !== defaultOnBeforeCompile) return null;
    const needsUv = materialNeedsUv(r.mat);
    if (needsUv && !g.attributes.uv) return null;
    const bakeKey = colourBake ? colourBakeKey(r.mat) : null;
    const srcVertexColors = r.mat.vertexColors === true;
    if (srcVertexColors && !g.attributes.color) return null;
    if (bakeKey !== null) {
      out.push({
        key: 'B' + bakeKey,
        material: bakedMaterialFor(r.mat, bakeKey),
        needsUv,
        needsColor: true,
        part: {
          geo: g,
          matrix,
          start: r.start,
          count: r.count,
          tint: (r.mat as THREE.MeshStandardMaterial).color.clone(),
          srcVertexColors
        }
      });
    } else {
      out.push({
        key: 'M' + r.mat.uuid,
        material: r.mat,
        needsUv,
        needsColor: srcVertexColors,
        part: { geo: g, matrix, start: r.start, count: r.count, tint: null, srcVertexColors }
      });
    }
  }
  return out;
}

export interface MergeOptions {
  /** share one vertex-coloured material between plain materials that only differ in colour (default false) */
  colourBake?: boolean;
  /**
   * Also bake meshes of unnamed sub-groups into their ancestor (default false). Only for models whose groups
   * never move after building: animated groups must then be passed in `keep` (they are merged on their own).
   */
  flatten?: boolean;
}

/**
 * Within every group of `root`, bake direct child meshes that can share a material into one mesh.
 * Returns how many meshes were removed.
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  keep: Iterable<THREE.Object3D> = [],
  opts: MergeOptions = {}
): number {
  if (MERGE_DISABLED) return 0;
  const keepSet = new Set(keep);
  const parents: THREE.Object3D[] = [];
  root.traverse((o) => parents.push(o));
  let removed = 0;

  const absorbed = new Set<THREE.Object3D>();
  const isFlattenable = (o: THREE.Object3D): boolean =>
    !!opts.flatten &&
    !(o as THREE.Mesh).isMesh &&
    (o.type === 'Group' || o.type === 'Object3D') &&
    !keepSet.has(o) &&
    !o.name &&
    o.visible &&
    o.onBeforeRender === defaultOnBeforeRender;

  for (const parent of parents) {
    if (absorbed.has(parent)) continue;
    const buckets = new Map<string, Bucket>();
    const merged: THREE.Mesh[] = [];
    let drawsBefore = 0;
    // direct children, plus (flatten) the meshes of static unnamed sub-groups with their relative matrix
    const cands: { m: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
    const gather = (node: THREE.Object3D, acc: THREE.Matrix4 | null): void => {
      for (const c of node.children) {
        c.updateMatrix();
        const rel = acc ? acc.clone().multiply(c.matrix) : c.matrix.clone();
        if ((c as THREE.Mesh).isMesh) cands.push({ m: c as THREE.Mesh, matrix: rel });
        else if (isFlattenable(c)) {
          absorbed.add(c);
          gather(c, rel);
        }
      }
    };
    gather(parent, null);
    for (const { m, matrix } of cands) {
      if (!isMergeableMesh(m, keepSet)) continue;
      const parts = partsOf(m, matrix, !!opts.colourBake);
      if (!parts) continue;
      merged.push(m);
      drawsBefore += parts.length;
      for (const p of parts) {
        const key = `${p.key}|${m.castShadow ? 1 : 0}|${m.renderOrder}|${m.frustumCulled ? 1 : 0}`;
        let b = buckets.get(key);
        if (!b) {
          b = {
            material: p.material,
            needsUv: p.needsUv,
            needsColor: p.needsColor,
            castShadow: m.castShadow,
            receiveShadow: false,
            renderOrder: m.renderOrder,
            parts: [],
            sources: []
          };
          buckets.set(key, b);
        }
        b.parts.push(p.part);
        if (!b.sources.includes(m)) b.sources.push(m);
        b.receiveShadow = b.receiveShadow || m.receiveShadow;
      }
    }
    // Only rebuild this group when it actually saves draw calls
    if (buckets.size >= drawsBefore) continue;

    for (const b of buckets.values()) {
      const out = new THREE.Mesh(buildMergedGeometry(b), b.material);
      out.castShadow = b.castShadow;
      out.receiveShadow = b.receiveShadow;
      out.renderOrder = b.renderOrder;
      out.frustumCulled = b.sources[0].frustumCulled;
      parent.add(out);
    }
    for (const m of merged) m.parent?.remove(m);
    removed += merged.length - buckets.size;
  }
  return removed;
}

// ---------------------------------------------------------------------------------------------
// Static world chunk baking + distance culling
// ---------------------------------------------------------------------------------------------

interface CullChunk {
  obj: THREE.Object3D;
  x: number;
  z: number;
  r: number;
  maxDist: number;
}
const cullChunks: CullChunk[] = [];
let lastCullX = Infinity;
let lastCullZ = Infinity;
let cullFrame = 0;

/** Show/hide distance-culled chunks. Cheap: only re-evaluates every 8 frames or after the camera moved 8 m. */
export function updateStaticCulling(camPos: THREE.Vector3): void {
  cullFrame++;
  const moved = Math.hypot(camPos.x - lastCullX, camPos.z - lastCullZ);
  if (moved < 8 && cullFrame % 8 !== 0) return;
  lastCullX = camPos.x;
  lastCullZ = camPos.z;
  for (const c of cullChunks) {
    const d = Math.hypot(c.x - camPos.x, c.z - camPos.z) - c.r;
    // 6 % hysteresis so chunks don't flicker on the boundary
    const limit = c.obj.visible ? c.maxDist * 1.06 : c.maxDist;
    c.obj.visible = d < limit;
  }
  for (const c of movingCull) {
    const d = Math.hypot(c.obj.position.x - camPos.x, c.obj.position.z - camPos.z);
    const limit = c.obj.visible ? c.maxDist * 1.06 : c.maxDist;
    c.obj.visible = d < limit;
  }
}

const movingCull: { obj: THREE.Object3D; maxDist: number }[] = [];
/**
 * Distance-cull objects that move (cars, walkers). Each must be a direct child of the scene (its `position` is
 * its world position) whose `visible` flag no other code drives.
 */
export function registerMovingCull(objs: Iterable<THREE.Object3D>, maxDist: number): void {
  for (const obj of objs) movingCull.push({ obj, maxDist });
}

/** Register any object (e.g. a group of small props) for throttled distance culling. */
export function registerDistanceCull(obj: THREE.Object3D, maxDist: number, at?: { x: number; z: number; r: number }): void {
  if (at) {
    cullChunks.push({ obj, x: at.x, z: at.z, r: at.r, maxDist });
    return;
  }
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  cullChunks.push({ obj, x: c.x, z: c.z, r: Math.hypot(s.x, s.z) * 0.5, maxDist });
}

export interface ChunkBakeOptions {
  /** map cell size in metres (default 200) */
  cellSize?: number;
  /** objects with a bounding radius below this are "small" (default 2.5 m; 0 = nothing is small) */
  smallRadius?: number;
  /** cull distance for small objects (default 520 m) */
  smallDist?: number;
  /** cull distance for everything else (default 1500 m); 0 = never cull */
  farDist?: number;
  colourBake?: boolean;
  keep?: Iterable<THREE.Object3D>;
  name?: string;
}

export interface ChunkBakeStats {
  meshesIn: number;
  meshesOut: number;
  chunks: number;
}

/**
 * Bake the static meshes of `objects` (all children of `parent`, which must have an identity world
 * transform, e.g. the scene) into merged meshes per map cell. Non-mesh content (instanced meshes,
 * lines, sprites, lights, named or kept meshes) is left exactly where it was.
 */
export function bakeStaticChunks(
  parent: THREE.Object3D,
  objects: THREE.Object3D[],
  opts: ChunkBakeOptions = {}
): ChunkBakeStats {
  if (MERGE_DISABLED) return { meshesIn: 0, meshesOut: 0, chunks: 0 };
  const cell = opts.cellSize ?? 200;
  const smallR = opts.smallRadius ?? 2.5;
  const smallDist = opts.smallDist ?? 520;
  const farDist = opts.farDist ?? 1500;
  const colourBake = opts.colourBake ?? true;
  const keepSet = new Set(opts.keep ?? []);
  const box = new THREE.Box3();
  const ctr = new THREE.Vector3();
  const size = new THREE.Vector3();

  const buckets = new Map<string, Bucket & { chunkKey: string }>();
  const chunkInfo = new Map<string, { maxDist: number }>();
  const mergedMeshes: THREE.Mesh[] = [];
  let meshesIn = 0;

  for (const o of objects) {
    const anyO = o as unknown as Record<string, unknown>;
    if (anyO.isInstancedMesh || anyO.isPoints || anyO.isLine || anyO.isSprite || anyO.isLight) continue;
    if (!o.visible || keepSet.has(o)) continue; // kept objects stay whole (e.g. animated groups)
    o.updateMatrixWorld(true);
    box.setFromObject(o);
    if (box.isEmpty()) continue;
    box.getCenter(ctr);
    box.getSize(size);
    const radius = Math.hypot(size.x, size.z) * 0.5;
    const small = radius < smallR;
    const cx = Math.floor(ctr.x / cell);
    const cz = Math.floor(ctr.z / cell);
    const chunkKey = `${cx},${cz},${small ? 's' : 'l'}`;
    if (!chunkInfo.has(chunkKey)) chunkInfo.set(chunkKey, { maxDist: small ? smallDist : farDist });

    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!isMergeableMesh(m, keepSet)) return;
      // the whole ancestor chain must be visible
      for (let p: THREE.Object3D | null = m.parent; p && p !== parent; p = p.parent) if (!p.visible) return;
      const parts = partsOf(m, m.matrixWorld.clone(), colourBake);
      if (!parts) return;
      meshesIn++;
      mergedMeshes.push(m);
      for (const p of parts) {
        const key = `${chunkKey}|${p.key}|${m.castShadow ? 1 : 0}|${m.renderOrder}`;
        let b = buckets.get(key);
        if (!b) {
          b = {
            chunkKey,
            material: p.material,
            needsUv: p.needsUv,
            needsColor: p.needsColor,
            castShadow: m.castShadow,
            receiveShadow: false,
            renderOrder: m.renderOrder,
            parts: [],
            sources: []
          };
          buckets.set(key, b);
        }
        b.parts.push(p.part);
        b.receiveShadow = b.receiveShadow || m.receiveShadow;
      }
    });
  }

  // Build chunk groups
  const root = new THREE.Group();
  root.name = opts.name ?? 'bakedStatic';
  const chunks = new Map<string, THREE.Group>();
  let meshesOut = 0;
  for (const b of buckets.values()) {
    let g = chunks.get(b.chunkKey);
    if (!g) {
      g = new THREE.Group();
      chunks.set(b.chunkKey, g);
      root.add(g);
    }
    const mesh = new THREE.Mesh(buildMergedGeometry(b), b.material);
    mesh.castShadow = b.castShadow;
    mesh.receiveShadow = b.receiveShadow;
    mesh.renderOrder = b.renderOrder;
    mesh.matrixAutoUpdate = false;
    g.add(mesh);
    meshesOut++;
  }
  for (const m of mergedMeshes) m.parent?.remove(m);

  // Drop object trees that are now empty
  const hasContent = (o: THREE.Object3D): boolean => {
    let found = false;
    o.traverse((c) => {
      if (c.type !== 'Group' && c.type !== 'Object3D') found = true;
    });
    return found;
  };
  for (const o of objects) if (o.parent === parent && !hasContent(o)) parent.remove(o);

  root.matrixAutoUpdate = false;
  parent.add(root);
  const stats = { meshesIn, meshesOut, chunks: chunks.size };
  ((globalThis as Record<string, unknown>).__bakeStats ??= {} as Record<string, unknown>) as Record<string, unknown>;
  ((globalThis as Record<string, unknown>).__bakeStats as Record<string, unknown>)[root.name] = stats;
  for (const [key, g] of chunks) {
    g.matrixAutoUpdate = false;
    g.updateMatrixWorld(true);
    const maxDist = chunkInfo.get(key)!.maxDist;
    if (maxDist > 0) registerDistanceCull(g, maxDist);
  }
  return stats;
}
