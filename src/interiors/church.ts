import * as THREE from 'three';
import { InteriorRoom, StaticBatch, roomShell, std } from './kit';

/** Stub room (quill/interiors) — replaced by the full interior. */
export function buildChurchInterior(): InteriorRoom {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101010);
  const b = new StaticBatch();
  roomShell(b, { minX: -5, maxX: 5, minZ: -10, height: 3.2, floor: std(0x886644), wall: std(0xeeeeee), ceiling: std(0xdddddd), doorW: 1.4, doorH: 2.2 });
  scene.add(b.bake());
  scene.add(new THREE.HemisphereLight(0xfff0d0, 0x443322, 1.2));
  return {
    scene,
    bounds: { minX: -5, maxX: 5, minZ: -10, maxZ: -0.2 },
    ceiling: 3.2,
    blockers: [],
    platforms: [],
    hotspots: [],
    spawn: { x: 0, z: -1.2, heading: 0 },
    exit: { x: 0, z: -0.6 },
    surface: 'stone',
    update: () => {},
    setDaylight: () => {}
  };
}
