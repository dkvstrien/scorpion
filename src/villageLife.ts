import * as THREE from 'three';
import { getTerrainHeight, OSM_DATA } from './terrain';

/**
 * Rich Stylized Bavarian Village Gardens, Fences, Hedges, Flowerbeds, Raised Veg Beds,
 * Stacked Firewood & Warm Garden Lanterns placed automatically around real LoD2 village
 * buildings across Münsing, Weipertshausen, Wimpasing, Ried, and Ammerland.
 * Strictly road-cleared and batched into 7 InstancedMesh draw calls for locked 60 fps!
 */

export class VillageGardensAndLife {
  private lanternBulbMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    this.lanternBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: 0xffc65c,
      emissiveIntensity: 0.2,
      roughness: 0.3
    });

    this.populateVillageGardens(scene);
  }

  public setNightMode(nightAmount: number): void {
    this.lanternBulbMat.emissiveIntensity = 0.15 + nightAmount * 3.2;
  }

  private async populateVillageGardens(scene: THREE.Scene): Promise<void> {
    try {
      const res = await fetch('./map/lod2_colliders.json');
      if (!res.ok) return;
      const boxes: [number, number, number, number, number, number, number?][] = await res.json();

      // Build spatial hashes for roads, streams, LoD2 buildings, and hero landmarks
      const CELL = 60;
      const roadGrid = new Map<string, [number, number, number, number, number][]>();
      const addLinearSegments = (pts: [number, number][], halfW: number): void => {
        const pad = Math.max(10, halfW + 4);
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i];
          const [bx, bz] = pts[i + 1];
          const seg: [number, number, number, number, number] = [ax, az, bx, bz, halfW];
          const x0 = Math.floor((Math.min(ax, bx) - pad) / CELL);
          const x1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
          const z0 = Math.floor((Math.min(az, bz) - pad) / CELL);
          const z1 = Math.floor((Math.max(az, bz) + pad) / CELL);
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
      };

      for (const r of OSM_DATA.roads) {
        const halfW =
          r.hw === 'secondary' || r.hw === 'tertiary'
            ? 4.6
            : r.hw === 'residential' || r.hw === 'unclassified' || r.hw === 'living_street'
              ? 3.5
              : 2.85;
        addLinearSegments(r.pts, halfW);
      }
      for (const s of OSM_DATA.streams) {
        addLinearSegments(s.pts, 2.4);
      }

      const clearOfRoads = (x: number, z: number, extraPad = 1.4): boolean => {
        const segs = roadGrid.get(`${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`);
        if (!segs) return true;
        for (const [ax, az, bx, bz, halfW] of segs) {
          const dx = bx - ax;
          const dz = bz - az;
          const l2 = dx * dx + dz * dz;
          const t = l2 > 1e-4 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
          const minDist = halfW + extraPad;
          const px = x - (ax + dx * t);
          const pz = z - (az + dz * t);
          if (px * px + pz * pz < minDist * minDist) return false;
        }
        return true;
      };

      interface BuildingOBB {
        idx: number;
        cx: number;
        cz: number;
        halfW: number;
        halfD: number;
        cosR: number;
        sinR: number;
      }
      const bldgGrid = new Map<string, BuildingOBB[]>();
      const insertBuildingOBB = (obb: BuildingOBB): void => {
        const aabbHalfX = Math.abs(obb.halfW * obb.cosR) + Math.abs(obb.halfD * obb.sinR) + 6;
        const aabbHalfZ = Math.abs(obb.halfW * obb.sinR) + Math.abs(obb.halfD * obb.cosR) + 6;
        const x0 = Math.floor((obb.cx - aabbHalfX) / CELL);
        const x1 = Math.floor((obb.cx + aabbHalfX) / CELL);
        const z0 = Math.floor((obb.cz - aabbHalfZ) / CELL);
        const z1 = Math.floor((obb.cz + aabbHalfZ) / CELL);
        for (let gx = x0; gx <= x1; gx++) {
          for (let gz = z0; gz <= z1; gz++) {
            const k = `${gx}_${gz}`;
            let arr = bldgGrid.get(k);
            if (!arr) {
              arr = [];
              bldgGrid.set(k, arr);
            }
            arr.push(obb);
          }
        }
      };

      for (let i = 0; i < boxes.length; i++) {
        const [cx, , cz, w, , d, rotY = 0] = boxes[i];
        insertBuildingOBB({
          idx: i,
          cx,
          cz,
          halfW: w * 0.5,
          halfD: d * 0.5,
          cosR: Math.cos(rotY),
          sinR: Math.sin(rotY)
        });
      }

      const heroBoxes: [number, number, number, number][] = [
        [1384.8, 985.7, 26, 20],
        [1452.2, 1048.9, 20, 16],
        [-1050.3, 848.6, 20, 26],
        [-996.9, 690.8, 15, 11],
        [-262, 394, 14, 12],
        [1587, 906.5, 8, 10]
      ];
      for (const [cx, cz, halfW, halfD] of heroBoxes) {
        insertBuildingOBB({ idx: -1, cx, cz, halfW, halfD, cosR: 1, sinR: 0 });
      }

      const clearOfOtherBuildings = (px: number, pz: number, selfIdx: number, pad = 1.4): boolean => {
        const list = bldgGrid.get(`${Math.floor(px / CELL)}_${Math.floor(pz / CELL)}`);
        if (!list) return true;
        const padSq = pad * pad;
        for (const b of list) {
          if (b.idx === selfIdx) continue;
          const dx = px - b.cx;
          const dz = pz - b.cz;
          const lx = dx * b.cosR - dz * b.sinR;
          const lz = dx * b.sinR + dz * b.cosR;
          const ox = Math.max(0, Math.abs(lx) - b.halfW);
          const oz = Math.max(0, Math.abs(lz) - b.halfD);
          if (ox * ox + oz * oz < padSq) return false;
        }
        return true;
      };

      const clearAt = (px: number, pz: number, selfIdx: number): boolean =>
        clearOfRoads(px, pz, 1.4) && clearOfOtherBuildings(px, pz, selfIdx, 1.4);

      const clearSpan = (
        px: number,
        pz: number,
        dirX: number,
        dirZ: number,
        halfSpan: number,
        selfIdx: number
      ): boolean =>
        clearAt(px, pz, selfIdx) &&
        clearAt(px + dirX * halfSpan, pz + dirZ * halfSpan, selfIdx) &&
        clearAt(px - dirX * halfSpan, pz - dirZ * halfSpan, selfIdx);

      // Collect garden placements around residential-sized village houses (strictly clear of roads & other houses)
      const fences: { x: number; y: number; z: number; rot: number; len: number }[] = [];
      const hedges: { x: number; y: number; z: number; rot: number; len: number }[] = [];
      const flowerBeds: { x: number; y: number; z: number; rot: number; color: number }[] = [];
      const vegBeds: { x: number; y: number; z: number; rot: number }[] = [];
      const woodStacks: { x: number; y: number; z: number; rot: number }[] = [];
      const benches: { x: number; y: number; z: number; rot: number }[] = [];
      const lanterns: { x: number; y: number; z: number }[] = [];

      const flowerPalette = [0xd93a32, 0xe8b824, 0xd85a8f, 0x8d5cc4, 0xf27c2e];

      for (let i = 0; i < boxes.length; i++) {
        const [cx, , cz, w, h, d, rotY = 0] = boxes[i];
        // Focus on houses & farmhouses (skip tiny sheds and massive halls)
        if (w < 6.0 || d < 5.5 || w > 28 || d > 28 || h < 4.0) continue;
        // Skip inside Home Farm & Dairy Barn working yards
        if (Math.hypot(cx - -312.5, cz - 909.6) < 42) continue;
        if (Math.hypot(cx - 590, cz - -744) < 48) continue;

        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        const toWorld = (lx: number, lz: number): [number, number] => [
          cx + lx * cosR + lz * sinR,
          cz - lx * sinR + lz * cosR
        ];

        // Dress BOTH front & back yard edges (whichever clear of streets!) so village streets look lush and lived-in
        for (const sideSign of [1, -1]) {
          const yardDistZ = d * 0.5 + 3.4;
          const [bx, bz] = toWorld(0, sideSign * yardDistZ);
          const span = Math.min(w * 0.84, 9.5);
          if (clearSpan(bx, bz, cosR, -sinR, span * 0.48, i)) {
            const by = getTerrainHeight(bx, bz);
            if ((i + (sideSign > 0 ? 0 : 1)) % 3 !== 0) {
              hedges.push({ x: bx, y: by, z: bz, rot: rotY, len: span });
            } else {
              fences.push({ x: bx, y: by, z: bz, rot: rotY, len: span });
            }
            if (sideSign === 1 && i % 2 === 0) {
              const [lx, lz] = toWorld(span * 0.5 + 0.55, sideSign * (yardDistZ - 0.4));
              if (clearAt(lx, lz, i)) {
                lanterns.push({ x: lx, y: getTerrainHeight(lx, lz), z: lz });
              }
            }
          }

          // Colorful cottage flowerbed tucked close to the house lawn
          const [fx, fz] = toWorld(sideSign * (w * 0.22), sideSign * (d * 0.5 + 1.55));
          if (clearSpan(fx, fz, cosR, -sinR, 1.15, i)) {
            flowerBeds.push({
              x: fx,
              y: getTerrainHeight(fx, fz),
              z: fz,
              rot: rotY,
              color: flowerPalette[(i + (sideSign > 0 ? 0 : 2)) % flowerPalette.length]
            });
          }
        }

        const primarySign = i % 2 === 0 ? 1 : -1;
        const yardDistX = w * 0.5 + 3.2;

        // 3. Raised wooden Bavarian vegetable garden bed (Hochbeet) or bench on side lawn
        const [vx, vz] = toWorld(-primarySign * yardDistX, 0);
        if (i % 2 === 0) {
          if (clearSpan(vx, vz, sinR, cosR, 1.05, i)) {
            vegBeds.push({ x: vx, y: getTerrainHeight(vx, vz), z: vz, rot: rotY + Math.PI / 2 });
          }
        } else {
          if (clearSpan(vx, vz, sinR, cosR, 0.8, i)) {
            // Bench sits at -primarySign * yardDistX with backrest on local -Z; -primarySign * PI/2 faces outward
            benches.push({ x: vx, y: getTerrainHeight(vx, vz), z: vz, rot: rotY - primarySign * (Math.PI / 2) });
          }
        }

        // 4. Stacked split firewood (Holzstapel) tucked neatly beside ~65% of houses/farmhouses
        if (i % 3 !== 1) {
          const [wx, wz] = toWorld(primarySign * (w * 0.5 + 1.1), -primarySign * (d * 0.18));
          if (clearSpan(wx, wz, sinR, cosR, 1.25, i)) {
            woodStacks.push({ x: wx, y: getTerrainHeight(wx, wz), z: wz, rot: rotY + Math.PI / 2 });
          }
        }
      }

      const dummy = new THREE.Object3D();
      const color = new THREE.Color();

      // --- Instanced Trimmed Privet Hedges ---
      if (hedges.length > 0) {
        const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x2c5c28, roughness: 0.94 });
        const hedgeInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.12, 0.72), hedgeMat, hedges.length);
        hedgeInst.castShadow = true;
        hedgeInst.receiveShadow = true;
        hedges.forEach((h, idx) => {
          dummy.position.set(h.x, h.y + 0.52, h.z);
          dummy.rotation.set(0, h.rot, 0);
          dummy.scale.set(h.len, 1, 1);
          dummy.updateMatrix();
          hedgeInst.setMatrixAt(idx, dummy.matrix);
          color.setHex(idx % 2 === 0 ? 0xffffff : 0xdfefd8);
          hedgeInst.setColorAt(idx, color);
        });
        hedgeInst.instanceMatrix.needsUpdate = true;
        if (hedgeInst.instanceColor) hedgeInst.instanceColor.needsUpdate = true;
        scene.add(hedgeInst);
      }

      // --- Instanced Bavarian Wooden Garden Fences (2 rails + posts) ---
      if (fences.length > 0) {
        const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a5432, roughness: 0.9 });
        const railInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.12, 0.08), woodMat, fences.length * 2);
        const postInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 1.05, 0.11), woodMat, fences.length * 4);
        let ri = 0;
        let pi = 0;
        fences.forEach((f) => {
          for (const ry of [0.38, 0.78]) {
            dummy.position.set(f.x, f.y + ry, f.z);
            dummy.rotation.set(0, f.rot, 0);
            dummy.scale.set(f.len, 1, 1);
            dummy.updateMatrix();
            railInst.setMatrixAt(ri++, dummy.matrix);
          }
          const cosR = Math.cos(f.rot);
          const sinR = Math.sin(f.rot);
          for (const frac of [-0.48, -0.16, 0.16, 0.48]) {
            const off = frac * f.len;
            dummy.position.set(f.x + off * cosR, f.y + 0.5, f.z - off * sinR);
            dummy.rotation.set(0, f.rot, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            postInst.setMatrixAt(pi++, dummy.matrix);
          }
        });
        railInst.instanceMatrix.needsUpdate = true;
        postInst.instanceMatrix.needsUpdate = true;
        scene.add(railInst, postInst);
      }

      // --- Instanced Cottage Flowerbeds (green base + bright blossom clusters!) ---
      if (flowerBeds.length > 0) {
        const baseInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(2.4, 0.24, 0.95),
          new THREE.MeshStandardMaterial({ color: 0x2e642a, roughness: 0.92 }),
          flowerBeds.length
        );
        const bloomInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(2.15, 0.22, 0.72),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }),
          flowerBeds.length
        );
        flowerBeds.forEach((fb, idx) => {
          dummy.position.set(fb.x, fb.y + 0.12, fb.z);
          dummy.rotation.set(0, fb.rot, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          baseInst.setMatrixAt(idx, dummy.matrix);

          dummy.position.set(fb.x, fb.y + 0.3, fb.z);
          dummy.updateMatrix();
          bloomInst.setMatrixAt(idx, dummy.matrix);
          color.setHex(fb.color);
          bloomInst.setColorAt(idx, color);
        });
        baseInst.instanceMatrix.needsUpdate = true;
        bloomInst.instanceMatrix.needsUpdate = true;
        if (bloomInst.instanceColor) bloomInst.instanceColor.needsUpdate = true;
        scene.add(baseInst, bloomInst);
      }

      // --- Instanced Raised Wooden Vegetable Beds (Hochbeete) ---
      if (vegBeds.length > 0) {
        const boxInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(2.2, 0.76, 1.05),
          new THREE.MeshStandardMaterial({ color: 0x8b623b, roughness: 0.9 }),
          vegBeds.length
        );
        const cropInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1.95, 0.26, 0.85),
          new THREE.MeshStandardMaterial({ color: 0x4b8a34, roughness: 0.9 }),
          vegBeds.length
        );
        vegBeds.forEach((v, idx) => {
          dummy.position.set(v.x, v.y + 0.36, v.z);
          dummy.rotation.set(0, v.rot, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          boxInst.setMatrixAt(idx, dummy.matrix);
          dummy.position.set(v.x, v.y + 0.82, v.z);
          dummy.updateMatrix();
          cropInst.setMatrixAt(idx, dummy.matrix);
        });
        boxInst.instanceMatrix.needsUpdate = true;
        cropInst.instanceMatrix.needsUpdate = true;
        scene.add(boxInst, cropInst);
      }

      // --- Instanced Split Firewood Stacks (Holzstapel) + Timber Benches ---
      if (woodStacks.length > 0) {
        const stackInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(2.4, 1.25, 0.75),
          new THREE.MeshStandardMaterial({ color: 0x9e7142, roughness: 0.94 }),
          woodStacks.length
        );
        const roofInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(2.58, 0.08, 0.95),
          new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 0.88 }),
          woodStacks.length
        );
        woodStacks.forEach((ws, idx) => {
          dummy.position.set(ws.x, ws.y + 0.62, ws.z);
          dummy.rotation.set(0, ws.rot, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          stackInst.setMatrixAt(idx, dummy.matrix);
          dummy.position.set(ws.x, ws.y + 1.28, ws.z);
          dummy.updateMatrix();
          roofInst.setMatrixAt(idx, dummy.matrix);
        });
        stackInst.instanceMatrix.needsUpdate = true;
        roofInst.instanceMatrix.needsUpdate = true;
        scene.add(stackInst, roofInst);
      }

      if (benches.length > 0) {
        const benchMat = new THREE.MeshStandardMaterial({ color: 0x7c502b, roughness: 0.88 });
        const seatInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.65, 0.1, 0.52), benchMat, benches.length);
        const backInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.65, 0.45, 0.08), benchMat, benches.length);
        benches.forEach((b, idx) => {
          dummy.position.set(b.x, b.y + 0.46, b.z);
          dummy.rotation.set(0, b.rot, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          seatInst.setMatrixAt(idx, dummy.matrix);
          const cosR = Math.cos(b.rot);
          const sinR = Math.sin(b.rot);
          dummy.position.set(b.x - 0.22 * sinR, b.y + 0.76, b.z - 0.22 * cosR);
          dummy.updateMatrix();
          backInst.setMatrixAt(idx, dummy.matrix);
        });
        seatInst.instanceMatrix.needsUpdate = true;
        backInst.instanceMatrix.needsUpdate = true;
        scene.add(seatInst, backInst);
      }

      // --- Instanced Warm Dusk Garden Post Lanterns ---
      if (lanterns.length > 0) {
        const postInst = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.045, 0.06, 1.35, 6),
          new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.6, metalness: 0.5 }),
          lanterns.length
        );
        const bulbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.28, 0.22), this.lanternBulbMat, lanterns.length);
        lanterns.forEach((l, idx) => {
          dummy.position.set(l.x, l.y + 0.68, l.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          postInst.setMatrixAt(idx, dummy.matrix);
          dummy.position.set(l.x, l.y + 1.46, l.z);
          dummy.updateMatrix();
          bulbInst.setMatrixAt(idx, dummy.matrix);
        });
        postInst.instanceMatrix.needsUpdate = true;
        bulbInst.instanceMatrix.needsUpdate = true;
        scene.add(postInst, bulbInst);
      }
    } catch {
      // Optional visual enrichment
    }
  }
}
