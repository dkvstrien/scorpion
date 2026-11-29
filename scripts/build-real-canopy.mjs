/**
 * Extracts 1:1 Real Upper Bavarian Tree Canopy, Forests & Roadside Bushes
 * from BOTH official OSM forest/wood/orchard/scrub polygons (data-cache/osm_1to1.json)
 * AND official Bavaria 20cm aerial orthophotos (data-cache/dop_raw/dop_*.jpg),
 * strictly clearing every OSM road, every LoD2 building, hero landmarks & Starnberger See.
 *
 * Output: public/map/canopy_flora.zbin (compact gzipped Float32/Uint8 binary)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { ORIGIN_E, ORIGIN_N, wgs84ToUtm32 } from './build-bavaria-terrain.mjs';

const muensingData = JSON.parse(fs.readFileSync(path.resolve('src/data/muensingData.json'), 'utf8'));
const { minX: WORLD_MIN_X, maxX: WORLD_MAX_X, minZ: WORLD_MIN_Z, maxZ: WORLD_MAX_Z } = muensingData.meta;
const lod2Colliders = JSON.parse(fs.readFileSync(path.resolve('public/map/lod2_colliders.json'), 'utf8'));

function projectLatLon(lat, lon) {
  const [E, N] = wgs84ToUtm32(lat, lon);
  return [E - ORIGIN_E, -(N - ORIGIN_N)];
}

function getShorelineX(z) {
  const pts = [
    [-1480, -1285],
    [-970, -1325],
    [-490, -1320],
    [-100, -1255],
    [415, -1065],
    [702, -1032],
    [849, -1062],
    [1080, -1085],
    [1460, -1125]
  ];
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    if (z <= pts[i + 1][0]) {
      const t = (z - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
      return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
    }
  }
  return pts[pts.length - 1][1];
}

// Fast spatial hash for all 2,022 OSM road segments
const ROAD_CELL = 60;
const roadGrid = new Map();
for (const r of muensingData.roads) {
  const pts = r.pts || [];
  const halfW = r.hw === 'secondary' || r.hw === 'tertiary' ? 6.8 : r.hw === 'residential' || r.hw === 'unclassified' ? 5.6 : 4.2;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const seg = { ax, az, bx, bz, halfW };
    const x0 = Math.floor((Math.min(ax, bx) - halfW - 6) / ROAD_CELL);
    const x1 = Math.floor((Math.max(ax, bx) + halfW + 6) / ROAD_CELL);
    const z0 = Math.floor((Math.min(az, bz) - halfW - 6) / ROAD_CELL);
    const z1 = Math.floor((Math.max(az, bz) + halfW + 6) / ROAD_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = `${cx}_${cz}`;
        let arr = roadGrid.get(k);
        if (!arr) {
          arr = [];
          roadGrid.set(k, arr);
        }
        arr.push(seg);
      }
    }
  }
}

function distToNearestRoad(x, z) {
  const k = `${Math.floor(x / ROAD_CELL)}_${Math.floor(z / ROAD_CELL)}`;
  const segs = roadGrid.get(k);
  if (!segs) return 999;
  let best = 999;
  for (const s of segs) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-4 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
    const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.halfW;
    if (d < best) best = d;
  }
  return best;
}

// Fast spatial hash for ALL 1,690+ LoD2 buildings (using actual GML footprints so zero trees spawn inside ANY house!)
const BLDG_CELL = 80;
const bldgGrid = new Map();
function addBldgExcl(cx, cz, rad) {
  const item = { cx, cz, rad };
  const x0 = Math.floor((cx - rad) / BLDG_CELL);
  const x1 = Math.floor((cx + rad) / BLDG_CELL);
  const z0 = Math.floor((cz - rad) / BLDG_CELL);
  const z1 = Math.floor((cz + rad) / BLDG_CELL);
  for (let gx = x0; gx <= x1; gx++) {
    for (let gz = z0; gz <= z1; gz++) {
      const k = `${gx}_${gz}`;
      let arr = bldgGrid.get(k);
      if (!arr) {
        arr = [];
        bldgGrid.set(k, arr);
      }
      arr.push(item);
    }
  }
}

// Load ALL LoD2 footprints from data-cache/lod2/*.gml for 100% accurate building clearance across the full 11 km²!
function loadAllLod2Footprints() {
  const gmlDir = path.resolve('data-cache/lod2');
  const files = fs.readdirSync(gmlDir).filter((f) => f.endsWith('.gml'));
  const bldgRegex = /<bldg:Building\b[^>]*>([\s\S]*?)<\/bldg:Building>/g;
  const posListRegex = /<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/g;
  let count = 0;
  for (const f of files) {
    const xml = fs.readFileSync(path.join(gmlDir, f), 'utf8');
    let m;
    while ((m = bldgRegex.exec(xml)) !== null) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      posListRegex.lastIndex = 0;
      let pm;
      while ((pm = posListRegex.exec(m[1])) !== null) {
        const nums = pm[1].trim().split(/\s+/);
        for (let i = 0; i + 2 < nums.length; i += 3) {
          const x = Number(nums[i]) - ORIGIN_E;
          const z = -(Number(nums[i + 1]) - ORIGIN_N);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
      if (!Number.isFinite(minX)) continue;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      if (cx < WORLD_MIN_X || cx > WORLD_MAX_X || cz < WORLD_MIN_Z || cz > WORLD_MAX_Z) continue;
      const rad = Math.hypot((maxX - minX) * 0.5, (maxZ - minZ) * 0.5) + 4.5;
      addBldgExcl(cx, cz, rad);
      count++;
    }
  }
  // Also add collider boxes + hero yards (Home Farm, Dairy Barn, Old Farmstead, Ried Co-op, EDEKA, Church, Altwirt, Schloss, Sebald)
  for (const c of lod2Colliders) {
    addBldgExcl(c[0], c[2], Math.hypot(c[3] * 0.5, c[5] * 0.5) + 4.0);
  }
  addBldgExcl(-312.5, 909.6, 42); // Home Farm yard
  addBldgExcl(592, -744, 52);     // Weipertshausen Dairy Barn + yard
  addBldgExcl(165, 622, 42);      // Old Farmstead demo site
  addBldgExcl(-262, 399, 32);     // Ried Co-op yard
  addBldgExcl(1582, 908, 30);     // EDEKA market forecourt
  addBldgExcl(1384.8, 985.7, 32); // Münsing Church
  addBldgExcl(1450.2, 1044.9, 28);// Zum Altwirt
  addBldgExcl(-1050.3, 848.6, 52);// Schloss Ammerland
  addBldgExcl(-994.9, 702.3, 28); // Fischerei Sebald
  return count;
}

function isNearBuilding(x, z, extraMargin = 0) {
  const k = `${Math.floor(x / BLDG_CELL)}_${Math.floor(z / BLDG_CELL)}`;
  const arr = bldgGrid.get(k);
  if (!arr) return false;
  for (const b of arr) {
    if (Math.hypot(x - b.cx, z - b.cz) < b.rad + extraMargin) return true;
  }
  return false;
}

function pointInPoly(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function loadOsmWoodPolygons() {
  const osm = JSON.parse(fs.readFileSync(path.resolve('data-cache/osm_1to1.json'), 'utf8'));
  const nodes = new Map();
  for (const el of osm.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
  }
  const woods = [];
  const scrubs = [];
  const hedges = [];
  for (const el of osm.elements) {
    if (el.type !== 'way' || !el.tags || !el.nodes || el.nodes.length < 3) continue;
    const t = el.tags;
    const isWood = t.landuse === 'forest' || t.natural === 'wood' || t.landuse === 'orchard';
    const isScrub = t.natural === 'scrub' || t.natural === 'heath';
    const isHedge = t.barrier === 'hedge' || t.natural === 'tree_row';
    if (!isWood && !isScrub && !isHedge) continue;

    const pts = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const nid of el.nodes) {
      const n = nodes.get(nid);
      if (!n) continue;
      const [x, z] = projectLatLon(n.lat, n.lon);
      pts.push([x, z]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (pts.length < 2) continue;
    const feat = { pts, minX, maxX, minZ, maxZ, orchard: t.landuse === 'orchard' };
    if (isHedge) hedges.push(feat);
    else if (isScrub) scrubs.push(feat);
    else woods.push(feat);
  }
  return { woods, scrubs, hedges };
}

async function loadDopSamplers() {
  const names = ['dop_nw.jpg', 'dop_ne.jpg', 'dop_sw.jpg', 'dop_se.jpg'];
  const quads = {};
  for (const name of names) {
    const p = path.resolve('data-cache/dop_raw', name);
    const { data, info } = await sharp(p).raw().toBuffer({ resolveWithObject: true });
    quads[name] = { data, w: info.width, h: info.height, ch: info.channels };
  }
  return (wx, wz) => {
    const isEast = wx >= 0;
    const isSouth = wz >= 0;
    const q = quads[`dop_${isSouth ? 's' : 'n'}${isEast ? 'e' : 'w'}.jpg`];
    const u = isEast ? wx / WORLD_MAX_X : (wx - WORLD_MIN_X) / -WORLD_MIN_X;
    const v = isSouth ? wz / WORLD_MAX_Z : (wz - WORLD_MIN_Z) / -WORLD_MIN_Z;
    const px = Math.max(1, Math.min(q.w - 2, Math.floor(u * (q.w - 1))));
    const py = Math.max(1, Math.min(q.h - 2, Math.floor(v * (q.h - 1))));
    // Sample 3x3 average + local contrast (real trees have deep green color + shadow texture vs smooth fields!)
    let r = 0, g = 0, b = 0, minLum = 255, maxLum = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const off = ((py + dy) * q.w + (px + dx)) * q.ch;
        const rr = q.data[off], gg = q.data[off + 1], bb = q.data[off + 2];
        r += rr; g += gg; b += bb;
        const lum = 0.299 * rr + 0.587 * gg + 0.114 * bb;
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
      }
    }
    r /= 9; g /= 9; b /= 9;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const greenDom = g - Math.max(r, b);
    const contrast = maxLum - minLum;
    return { r, g, b, lum, greenDom, contrast };
  };
}

// Deterministic fast PRNG
let seed = 48271;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}

async function main() {
  const bldgCount = loadAllLod2Footprints();
  const { woods, scrubs, hedges } = loadOsmWoodPolygons();
  const sampleDop = await loadDopSamplers();

  console.log(`Loaded ${bldgCount} LoD2 footprints, ${woods.length} OSM woods, ${scrubs.length} scrubs, ${hedges.length} tree rows/hedges.`);

  // Quick point-in-OSM-wood check via bounding-box filter
  function inOsmWood(x, z) {
    for (const w of woods) {
      if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
      if (pointInPoly(x, z, w.pts)) return w.orchard ? 2 : 1;
    }
    return 0;
  }
  function inOsmScrub(x, z) {
    for (const s of scrubs) {
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      if (pointInPoly(x, z, s.pts)) return true;
    }
    return false;
  }

  // Output arrays:
  // trees: [x, z, scale, type] where type: 0 = Alpine Spruce, 1 = Tall Pine, 2 = Broadleaf Oak/Beech
  // bushes: [x, z, scale, type] where type: 0 = Deep Forest Shrub, 1 = Bright Hedgerow Bush, 2 = Flowering Wild Bush
  const trees = [];
  const bushes = [];

  // 1. Scan full 3.8km x 2.9km Bavaria valley on a jittered 13.5m canopy grid!
  // Uses BOTH real OSM forests AND real 20cm DOP20 aerial canopy detection (dark green textured crowns!)
  const STEP = 13.5;
  for (let gx = WORLD_MIN_X + 25; gx <= WORLD_MAX_X - 25; gx += STEP) {
    for (let gz = WORLD_MIN_Z + 25; gz <= WORLD_MAX_Z - 25; gz += STEP) {
      const x = gx + (rand() - 0.5) * (STEP * 0.78);
      const z = gz + (rand() - 0.5) * (STEP * 0.78);

      // Keep dry land east of Starnberger See shoreline
      if (x < getShorelineX(z) + 12) continue;

      const roadDist = distToNearestRoad(x, z);
      if (roadDist < 1.2) continue;
      if (isNearBuilding(x, z, 0)) continue;

      const osmW = inOsmWood(x, z);
      const osmS = inOsmScrub(x, z);
      const dop = sampleDop(x, z);

      // Real DOP20 canopy detector: Bavarian spruce/beech crowns are noticeably darker & greener than open sunlit pastures!
      const isDarkCanopy = dop.lum < 86 && dop.g >= dop.r * 0.98 && dop.g > dop.b + 4;
      const isLushCanopy = dop.lum < 104 && dop.greenDom > 7 && dop.contrast > 14;

      if (osmW === 1 || isDarkCanopy) {
        // Dense Bavarian forest interior & real dark woodland patches!
        // Keep a bit of natural breath so you can see trunks & light shafts
        if (rand() < 0.82) {
          const isConifer = dop.lum < 74 ? rand() < 0.78 : rand() < 0.58;
          const type = isConifer ? (rand() < 0.72 ? 0 : 1) : 2;
          const scale = 0.85 + rand() * 0.78;
          trees.push(x, z, scale, type);
        }
        // Rich forest-floor undergrowth bushes & shrubs!
        if (rand() < 0.42) {
          const bx = x + (rand() - 0.5) * 8.0;
          const bz = z + (rand() - 0.5) * 8.0;
          if (distToNearestRoad(bx, bz) > 1.5 && !isNearBuilding(bx, bz, 0)) {
            bushes.push(bx, bz, 0.75 + rand() * 0.85, rand() < 0.7 ? 0 : 1);
          }
        }
      } else if (osmW === 2 || isLushCanopy) {
        // Orchards, roadside tree lines, backyard groves, and copses!
        if (rand() < 0.62) {
          const type = osmW === 2 ? 2 : rand() < 0.68 ? 2 : 0;
          const scale = osmW === 2 ? 0.68 + rand() * 0.35 : 0.78 + rand() * 0.62;
          trees.push(x, z, scale, type);
        }
        if (rand() < 0.55) {
          const bx = x + (rand() - 0.5) * 6.5;
          const bz = z + (rand() - 0.5) * 6.5;
          if (distToNearestRoad(bx, bz) > 1.2 && !isNearBuilding(bx, bz, -1)) {
            bushes.push(bx, bz, 0.7 + rand() * 0.75, rand() < 0.3 ? 2 : 1);
          }
        }
      } else if (osmS) {
        // Natural scrubland: dense bushes + occasional small tree
        bushes.push(x, z, 0.85 + rand() * 0.9, rand() < 0.35 ? 2 : 1);
        if (rand() < 0.22) trees.push(x, z, 0.65 + rand() * 0.45, 2);
      } else if (roadDist > 2.2 && roadDist < 9.5 && rand() < 0.16) {
        // Authentic Bavarian roadside bushes & occasional shade trees framing country lanes!
        if (rand() < 0.72) {
          bushes.push(x, z, 0.65 + rand() * 0.7, rand() < 0.28 ? 2 : 1);
        } else {
          trees.push(x, z, 0.75 + rand() * 0.55, rand() < 0.65 ? 2 : 0);
        }
      }
    }
  }

  // 2. Explicit OSM hedges & tree rows (planted neatly along exact real coordinates!)
  for (const h of hedges) {
    for (let i = 0; i < h.pts.length - 1; i++) {
      const [ax, az] = h.pts[i];
      const [bx, bz] = h.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.floor(len / 5.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        if (x < WORLD_MIN_X + 20 || x > WORLD_MAX_X - 20 || z < WORLD_MIN_Z + 20 || z > WORLD_MAX_Z - 20) continue;
        if (distToNearestRoad(x, z) < 1.2 || isNearBuilding(x, z, -1)) continue;
        bushes.push(x, z, 0.85 + rand() * 0.55, 1);
        if (s % 2 === 0 && rand() < 0.55) {
          trees.push(x + (rand() - 0.5) * 1.5, z + (rand() - 0.5) * 1.5, 0.8 + rand() * 0.45, 2);
        }
      }
    }
  }

  const treeCount = trees.length / 4;
  const bushCount = bushes.length / 4;

  // Pack compact binary:
  // Header: 'FLOR' (4B) + treeCount (u32) + bushCount (u32)
  // Each item: Int16 x*10, Int16 z*10, Uint8 scale*100, Uint8 type (6 bytes per tree/bush!)
  const buf = Buffer.alloc(12 + (treeCount + bushCount) * 6);
  buf.write('FLOR', 0, 4, 'ascii');
  buf.writeUInt32LE(treeCount, 4);
  buf.writeUInt32LE(bushCount, 8);
  let off = 12;
  const packList = (arr) => {
    for (let i = 0; i < arr.length; i += 4) {
      buf.writeInt16LE(Math.max(-32760, Math.min(32760, Math.round(arr[i] * 10))), off);
      buf.writeInt16LE(Math.max(-32760, Math.min(32760, Math.round(arr[i + 1] * 10))), off + 2);
      buf.writeUInt8(Math.max(20, Math.min(255, Math.round(arr[i + 2] * 100))), off + 4);
      buf.writeUInt8(arr[i + 3], off + 5);
      off += 6;
    }
  };
  packList(trees);
  packList(bushes);

  const gz = zlib.gzipSync(buf, { level: 9 });
  const outPath = path.resolve('public/map/canopy_flora.zbin');
  fs.writeFileSync(outPath, gz);

  console.log('Compiled real Bavaria canopy flora!', {
    treeCount,
    bushCount,
    rawKB: Math.round(buf.length / 1024),
    zbinKB: Math.round(gz.length / 1024)
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
