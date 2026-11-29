import * as THREE from 'three';
import { foliageWind } from './treeKit';

/**
 * Starnberger See: stylised but convincing lake water, plus a hazy far (western) shore.
 *
 * The water is one ShaderMaterial: layered moving wave normals, a Fresnel blend between the lake's own
 * colour and the current sky gradient, sun glitter, a shallow-to-deep tint and a soft foam line exactly
 * where the terrain meets the water (the edge is pre-computed per metre of shoreline into a 1D texture).
 * Sky and sun uniforms are fed from the time-of-day / weather system every time it changes.
 */

export const lakeUniforms = {
  uTime: { value: 0 },
  uSkyTop: { value: new THREE.Color(0x4c89c8) },
  uSkyHorizon: { value: new THREE.Color(0xc8dff0) },
  uSunDir: { value: new THREE.Vector3(0.5, 0.65, 0.35).normalize() },
  uSunColor: { value: new THREE.Color(0xfff4d6) },
  uSunStrength: { value: 1 },
  uDeep: { value: new THREE.Color(0x0f4652) },
  uShallow: { value: new THREE.Color(0x3f8f86) },
  uWind: foliageWind.uWind,
  uEdgeTex: { value: null as THREE.DataTexture | null },
  uEdgeZ0: { value: 0 },
  uEdgeZ1: { value: 1 }
};

/** Feed the lake from the sky dome (call whenever time of day or weather changes). */
export function setLakeSky(top: THREE.Color, horizon: THREE.Color, sunDir: THREE.Vector3, sunColor: THREE.Color, sunStrength: number): void {
  lakeUniforms.uSkyTop.value.copy(top);
  lakeUniforms.uSkyHorizon.value.copy(horizon);
  lakeUniforms.uSunDir.value.copy(sunDir).normalize();
  lakeUniforms.uSunColor.value.copy(sunColor);
  lakeUniforms.uSunStrength.value = sunStrength;
}

export function updateLake(elapsed: number): void {
  lakeUniforms.uTime.value = elapsed;
}

/**
 * Build the lake surface. `heightAt` is the terrain height function and `shoreX` the rough eastern
 * shoreline (water lies at x < shoreX). The true water edge per z is found by marching the terrain.
 */
export function createLakeWater(
  scene: THREE.Scene,
  waterLevel: number,
  heightAt: (x: number, z: number) => number,
  shoreX: (z: number) => number,
  zMin: number,
  zMax: number
): THREE.Mesh {
  const z0 = zMin - 400;
  const z1 = zMax + 400;
  const n = 1024;
  const EDGE_BIAS = 1200; // stored relative to x = -1200 so half-float precision stays ~0.25 m
  const edge = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const z = z0 + ((z1 - z0) * i) / (n - 1);
    const zc = Math.min(zMax - 1, Math.max(zMin + 1, z));
    const sx = shoreX(zc);
    let ex = sx - 50;
    for (let x = sx + 40; x > sx - 60; x -= 0.5) {
      if (heightAt(x, zc) < waterLevel) {
        ex = x;
        break;
      }
    }
    edge[i] = THREE.DataUtils.toHalfFloat(ex + EDGE_BIAS);
  }
  const edgeTex = new THREE.DataTexture(edge, n, 1, THREE.RedFormat, THREE.HalfFloatType);
  edgeTex.minFilter = THREE.LinearFilter;
  edgeTex.magFilter = THREE.LinearFilter;
  edgeTex.wrapS = THREE.ClampToEdgeWrapping;
  edgeTex.needsUpdate = true;
  lakeUniforms.uEdgeTex.value = edgeTex;
  lakeUniforms.uEdgeZ0.value = z0;
  lakeUniforms.uEdgeZ1.value = z1;

  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    fog: true,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunStrength;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform float uWind;
      uniform sampler2D uEdgeTex;
      uniform float uEdgeZ0;
      uniform float uEdgeZ1;
      varying vec3 vWorld;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      // Height field of the lake surface: a few long swells plus wind-driven noise ripples.
      float waveH(vec2 p, float t) {
        float chop = 0.55 + 0.45 * uWind;
        float h = 0.0;
        h += sin(dot(p, vec2(0.80, 0.60)) * 0.21 + t * 0.9) * 0.16;
        h += sin(dot(p, vec2(-0.45, 0.89)) * 0.33 + t * 1.25) * 0.09;
        h += sin(dot(p, vec2(0.98, -0.2)) * 0.57 + t * 1.7) * 0.05;
        h += (vnoise(p * 0.35 + vec2(t * 0.35, t * 0.22)) - 0.5) * 0.22 * chop;
        h += (vnoise(p * 1.1 - vec2(t * 0.6, -t * 0.4)) - 0.5) * 0.09 * chop;
        h += (vnoise(p * 3.3 + vec2(t * 1.1, t * 0.7)) - 0.5) * 0.035 * chop;
        return h * chop;
      }

      void main() {
        vec2 p = vWorld.xz;
        float t = uTime;
        float dist = length(cameraPosition - vWorld);
        // Fade fine ripples with distance so the far lake reads as a calm mirror (and avoids shimmer).
        float eps = 0.35 + dist * 0.004;
        float h0 = waveH(p, t);
        float hx = waveH(p + vec2(eps, 0.0), t);
        float hz = waveH(p + vec2(0.0, eps), t);
        float detail = 1.0 / (1.0 + dist * 0.004);
        vec3 n = normalize(vec3(-(hx - h0) / eps * detail, 1.0, -(hz - h0) / eps * detail));

        vec3 V = normalize(cameraPosition - vWorld);
        float ndv = max(dot(n, V), 0.0);
        float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);

        vec3 R = reflect(-V, n);
        float ry = max(R.y, 0.0);
        vec3 sky = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.45, ry));
        vec3 sunD = normalize(uSunDir);
        float sunR = max(dot(R, sunD), 0.0);
        sky += uSunColor * pow(sunR, 9.0) * 0.18 * uSunStrength;

        // Shoreline: true water edge from the terrain march
        float u = clamp((vWorld.z - uEdgeZ0) / (uEdgeZ1 - uEdgeZ0), 0.0, 1.0);
        float edgeX = texture2D(uEdgeTex, vec2(u, 0.5)).r - 1200.0;
        float off = edgeX - vWorld.x; // metres out into the lake from the waterline
        float depthT = smoothstep(0.0, 70.0, off);
        vec3 body = mix(uShallow, uDeep, depthT);
        float lightAmt = clamp(uSunDir.y * 1.6, 0.18, 1.0) * (0.55 + 0.45 * uSunStrength);
        body *= lightAmt;
        body += uSkyTop * 0.08;

        vec3 col = mix(body, sky, fres * 0.92);

        // Sun glitter: a tight highlight plus sparkly broken specular on the wave facets
        float spec = pow(sunR, 380.0) * 6.0 + pow(sunR, 60.0) * 0.35;
        float sparkle = step(0.985, vnoise(p * 2.2 + t * 2.0)) * pow(sunR, 18.0) * 1.6;
        col += uSunColor * (spec + sparkle) * uSunStrength;

        // Foam line lapping at the shore
        float lap = sin(t * 1.4 + vWorld.z * 0.12) * 0.7;
        float foamBand = 1.0 - smoothstep(0.0, 2.6 + lap, off);
        float foamNoise = vnoise(p * 1.6 + vec2(0.0, t * 0.5)) * 0.6 + vnoise(p * 4.0 - t * 0.3) * 0.4;
        float foam = foamBand * smoothstep(0.35, 0.75, foamNoise + foamBand * 0.35);
        col = mix(col, vec3(0.93, 0.96, 0.96) * (0.45 + 0.55 * lightAmt), foam * 0.75);

        // Clearer in the shallows so the lake bed shows through right at the edge
        float alpha = mix(0.62, 0.95, smoothstep(0.0, 10.0, off));
        alpha = max(alpha, foam * 0.9);
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `
  });
  Object.assign(mat.uniforms, lakeUniforms);

  const geo = new THREE.PlaneGeometry(3200, zMax - zMin + 1600, 8, 8);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(-2650, waterLevel, (zMin + zMax) * 0.5);
  mesh.renderOrder = 1;
  scene.add(mesh);
  return mesh;
}

/** Make a MeshStandardMaterial see fog as if it were `scale` times closer (for distant backdrops). */
export function softenFog(mat: THREE.Material, scale: number): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `#ifdef USE_FOG
        float fogFactorSoft = smoothstep(fogNear, fogFar, vFogDepth * ${scale.toFixed(3)});
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactorSoft);
      #endif`
    );
  };
  mat.customProgramCacheKey = () => `softfog-${scale}`;
}

/**
 * The far western shore of Starnberger See (Possenhofen, Garatshausen, Tutzing, Bernried) as a hazy
 * backdrop: wooded moraine hills, meadows sloping to the water, reed fringe, and white villages with
 * red roofs and church towers. Not walkable; it gives the lake its other side.
 */
export function createFarShore(scene: THREE.Scene, waterLevel: number, shoreX: number, zMin: number, zMax: number): THREE.Group {
  const group = new THREE.Group();
  const rows = 14;
  const cols = 120;
  const depth = 1400;
  const pos: number[] = [];
  const colr: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const hash = (a: number, b: number): number => {
    const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise1 = (z: number): number =>
    Math.sin(z * 0.0021) * 0.5 + Math.sin(z * 0.0057 + 1.3) * 0.3 + Math.sin(z * 0.013 + 2.1) * 0.2;

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let k = 0; k <= cols; k++) {
      const u = k / cols;
      const z = zMin + (zMax - zMin) * u;
      const shoreWiggle = Math.sin(z * 0.004) * 60 + Math.sin(z * 0.011 + 0.7) * 25;
      const x = shoreX + shoreWiggle - v * depth;
      const ridge = 70 + noise1(z) * 35;
      const rise = Math.pow(Math.min(1, v * 2.2), 0.8);
      let y = waterLevel - 4 + rise * (ridge + 4) + (hash(r, k) - 0.5) * 6 * v;
      if (r === 0) y = waterLevel - 6;
      pos.push(x, y, z);
      // colours: beach/reed fringe -> meadows -> forested ridge, with patchy fields
      const forest = smoothstep01(0.25, 0.55, v + (hash(k * 0.3, 7) - 0.5) * 0.25);
      if (r <= 1) c.setHex(0x8a8a5c);
      else {
        const meadow = hash(Math.floor(k / 4), Math.floor(r / 2)) > 0.5 ? 0x7fa34f : 0x93b05c;
        c.setHex(meadow).lerp(new THREE.Color(0x2c4d2e), forest);
      }
      colr.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const a = r * (cols + 1) + k;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const landMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  softenFog(landMat, 0.42);
  group.add(new THREE.Mesh(geo, landMat));

  // Villages: clusters of white houses with red/brown roofs, each with an onion-dome or spire church
  const villages: [number, number][] = [
    [zMin + (zMax - zMin) * 0.12, 26],
    [zMin + (zMax - zMin) * 0.36, 14],
    [zMin + (zMax - zMin) * 0.62, 34],
    [zMin + (zMax - zMin) * 0.9, 20]
  ];
  const houseCount = villages.reduce((s, v) => s + v[1], 0);
  const wallGeo = new THREE.BoxGeometry(1, 1, 1);
  wallGeo.translate(0, 0.5, 0);
  const roofGeo = new THREE.ConeGeometry(0.75, 0.55, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 1.27, 0);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  softenFog(wallMat, 0.42);
  softenFog(roofMat, 0.42);
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, houseCount + villages.length);
  const roofs = new THREE.InstancedMesh(roofGeo, roofMat, houseCount + villages.length);
  const dummy = new THREE.Object3D();
  let i = 0;
  const shoreAt = (z: number): number => shoreX + Math.sin(z * 0.004) * 60 + Math.sin(z * 0.011 + 0.7) * 25;
  villages.forEach(([vz, count], vi) => {
    for (let h = 0; h < count; h++) {
      const a = hash(vi, h);
      const b = hash(h, vi + 3);
      const z = vz + (a - 0.5) * 260;
      const back = 18 + b * 160;
      const x = shoreAt(z) - back;
      const v = back / depth;
      const y = waterLevel - 4 + Math.pow(Math.min(1, v * 2.2), 0.8) * (74 + noise1(z) * 35) - 1;
      const w = 10 + hash(h, 9) * 8;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, (hash(h, 4) - 0.5) * 0.6, 0);
      dummy.scale.set(w, 7 + hash(h, 5) * 4, w * 1.3);
      dummy.updateMatrix();
      walls.setMatrixAt(i, dummy.matrix);
      roofs.setMatrixAt(i, dummy.matrix);
      roofs.setColorAt(i, c.setHex(hash(h, 6) > 0.35 ? 0xa4442e : 0x5d4a40));
      i++;
    }
    // church tower
    const x = shoreAt(vz) - 70;
    const y = waterLevel - 4 + Math.pow(Math.min(1, (70 / depth) * 2.2), 0.8) * (74 + noise1(vz) * 35) - 1;
    dummy.position.set(x, y, vz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(6, 30, 6);
    dummy.updateMatrix();
    walls.setMatrixAt(i, dummy.matrix);
    dummy.scale.set(7, 18, 7);
    dummy.position.set(x, y + 30 - 1.27 * 18 + 5, vz);
    dummy.updateMatrix();
    roofs.setMatrixAt(i, dummy.matrix);
    roofs.setColorAt(i, c.setHex(vi % 2 === 0 ? 0x5f8f72 : 0x7a3b2a));
    i++;
  });
  walls.count = i;
  roofs.count = i;
  walls.instanceMatrix.needsUpdate = true;
  roofs.instanceMatrix.needsUpdate = true;
  if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
  group.add(walls, roofs);
  scene.add(group);
  return group;
}

function smoothstep01(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
