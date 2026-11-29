import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Classic varnished-mahogany electric launch, the kind you see on Starnberger See (private motorboats
 * on the lake have to be electric). Lofted hull with deadrise, flare and a sheer that sweeps up to the
 * bow; planked mahogany deck with white caulking; two leather cockpits, a curved windscreen, a chrome
 * wheel, navigation lights and the Bavarian lozenge flag on the stern staff.
 *
 * Bow points to -Z, the waterline sits at y = 0. Length ~6.7 m, beam ~2.35 m.
 */

export interface LaunchModel {
  group: THREE.Group;
  lampMat: THREE.MeshStandardMaterial;
  propeller: THREE.Object3D;
  flag: THREE.Mesh;
  wheel: THREE.Object3D;
  /** Animate flag flutter, propeller spin and wheel turn. */
  animate: (elapsed: number, speed: number, steer: number) => void;
}

function mahoganyTexture(planks: number, along: boolean): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#6e2f15');
  grad.addColorStop(0.5, '#7c3818');
  grad.addColorStop(1, '#662a12');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  let seed = 11;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // grain streaks
  for (let i = 0; i < 260; i++) {
    g.strokeStyle = `rgba(${40 + rnd() * 40}, ${12 + rnd() * 16}, 4, ${0.12 + rnd() * 0.2})`;
    g.lineWidth = 0.6 + rnd() * 1.6;
    g.beginPath();
    if (along) {
      const y = rnd() * H;
      g.moveTo(0, y);
      g.bezierCurveTo(W * 0.3, y + (rnd() - 0.5) * 6, W * 0.6, y + (rnd() - 0.5) * 6, W, y + (rnd() - 0.5) * 4);
    } else {
      const x = rnd() * W;
      g.moveTo(x, 0);
      g.bezierCurveTo(x + (rnd() - 0.5) * 6, H * 0.3, x + (rnd() - 0.5) * 6, H * 0.6, x + (rnd() - 0.5) * 4, H);
    }
    g.stroke();
  }
  // varnish sheen band
  const sheen = g.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,200,150,0.0)');
  sheen.addColorStop(0.45, 'rgba(255,210,160,0.10)');
  sheen.addColorStop(1, 'rgba(255,200,150,0.0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, W, H);
  // pale caulking seams between planks
  g.fillStyle = 'rgba(236, 226, 200, 0.9)';
  for (let i = 1; i < planks; i++) {
    if (along) g.fillRect(0, (i / planks) * H - 1, W, 2);
    else g.fillRect((i / planks) * W - 1, 0, 2, H);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

function bavarianFlagTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 160;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  // Rautenflagge: diagonal white and blue lozenges
  g.fillStyle = '#1f6fc4';
  const step = 32;
  g.save();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.clip();
  for (let row = -2; row < 8; row++) {
    for (let col = -2; col < 12; col++) {
      if ((row + col) % 2 !== 0) continue;
      const cx = col * step + (row % 2) * (step / 2);
      const cy = row * (step * 0.62);
      g.beginPath();
      g.moveTo(cx, cy - step * 0.36);
      g.lineTo(cx + step * 0.5, cy);
      g.lineTo(cx, cy + step * 0.36);
      g.lineTo(cx - step * 0.5, cy);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildElectricLaunch(): LaunchModel {
  const group = new THREE.Group();

  const topsideMat = new THREE.MeshStandardMaterial({ map: mahoganyTexture(6, true), roughness: 0.22, metalness: 0.05 });
  const deckMat = new THREE.MeshStandardMaterial({ map: mahoganyTexture(9, false), roughness: 0.18, metalness: 0.05 });
  const bottomMat = new THREE.MeshStandardMaterial({ color: 0x17304f, roughness: 0.5 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0xf3efe4, roughness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe8eef2, roughness: 0.12, metalness: 1.0 });
  const leather = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.62 });
  const leatherPiping = new THREE.MeshStandardMaterial({ color: 0x8a2a20, roughness: 0.55 });
  const cockpitFloor = new THREE.MeshStandardMaterial({ color: 0x3a2416, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xcfe8f5,
    roughness: 0.05,
    metalness: 0.1,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff7d6, emissive: 0xffe2a0, emissiveIntensity: 0.3 });
  const redLamp = new THREE.MeshStandardMaterial({ color: 0xc0201a, emissive: 0xff2a1a, emissiveIntensity: 0.6 });
  const greenLamp = new THREE.MeshStandardMaterial({ color: 0x1a9a3a, emissive: 0x2aff5a, emissiveIntensity: 0.6 });

  // ---------- Lofted hull ----------
  const stations = 22;
  const sternZ = 2.75;
  const bowZ = -3.95;
  const halfW = (s: number): number => {
    if (s < 0.38) return THREE.MathUtils.lerp(1.0, 1.18, Math.sin((s / 0.38) * Math.PI * 0.5));
    const u = (s - 0.38) / 0.62;
    return 1.18 * Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.5)), 0.72);
  };
  const sheerY = (s: number): number => 0.6 + 0.24 * s * s;
  const keelY = (s: number): number => -0.36 + 0.62 * Math.pow(Math.max(0, (s - 0.55) / 0.45), 2);
  const chineY = (s: number): number => -0.02 + 0.3 * Math.pow(Math.max(0, (s - 0.5) / 0.5), 2);

  // Section profile, one side, from keel (index 0) up to sheer (index 4)
  const profile = (s: number): [number, number][] => {
    const w = halfW(s);
    const k = keelY(s);
    const ch = Math.max(chineY(s), k + 0.05);
    const sh = sheerY(s);
    return [
      [0, k],
      [0.5 * w, k + 0.1 + 0.08 * s],
      [0.93 * w, ch],
      [1.0 * w, (ch + sh) * 0.5],
      [0.97 * w, sh]
    ];
  };

  const bottomPos: number[] = [];
  const bottomIdx: number[] = [];
  const topPos: number[] = [];
  const topUv: number[] = [];
  const topIdx: number[] = [];
  const bootPos: number[] = [];
  const bootIdx: number[] = [];
  const ringBottom = 6; // k, p1, chine for each side = 2*3 points (we build sides separately)

  for (let side = -1; side <= 1; side += 2) {
    const bBase = bottomPos.length / 3;
    const tBase = topPos.length / 3;
    const wBase = bootPos.length / 3;
    for (let i = 0; i <= stations; i++) {
      const s = i / stations;
      const z = THREE.MathUtils.lerp(sternZ, bowZ, s);
      const pr = profile(s);
      // bottom: keel, p1, chine
      for (let j = 0; j < 3; j++) bottomPos.push(side * pr[j][0], pr[j][1], z);
      // boot stripe: chine -> chine + 6 cm
      bootPos.push(side * pr[2][0], pr[2][1], z, side * (pr[2][0] + (pr[3][0] - pr[2][0]) * 0.18), pr[2][1] + 0.06, z);
      // topsides: chine+6cm, flare, sheer
      const y0 = pr[2][1] + 0.06;
      const x0 = pr[2][0] + (pr[3][0] - pr[2][0]) * 0.18;
      topPos.push(side * x0, y0, z, side * pr[3][0], pr[3][1], z, side * pr[4][0], pr[4][1], z);
      topUv.push(s * 2.2, 0, s * 2.2, 0.5, s * 2.2, 1);
    }
    const flip = side < 0;
    for (let i = 0; i < stations; i++) {
      for (let j = 0; j < 2; j++) {
        const a = bBase + i * 3 + j;
        const b = a + 1;
        const c = a + 3;
        const d = c + 1;
        if (flip) bottomIdx.push(a, c, b, b, c, d);
        else bottomIdx.push(a, b, c, b, d, c);
        const ta = tBase + i * 3 + j;
        const tb = ta + 1;
        const tc = ta + 3;
        const td = tc + 1;
        if (flip) topIdx.push(ta, tc, tb, tb, tc, td);
        else topIdx.push(ta, tb, tc, tb, td, tc);
      }
      const wa = wBase + i * 2;
      const wb = wa + 1;
      const wc = wa + 2;
      const wd = wa + 3;
      if (flip) bootIdx.push(wa, wc, wb, wb, wc, wd);
      else bootIdx.push(wa, wb, wc, wb, wd, wc);
    }
  }
  void ringBottom;
  const mk = (pos: number[], idx: number[], mat: THREE.Material, uv?: number[]): THREE.Mesh => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  bottomMat.side = THREE.DoubleSide;
  topsideMat.side = THREE.DoubleSide;
  bootMat.side = THREE.DoubleSide;
  group.add(mk(bottomPos, bottomIdx, bottomMat), mk(bootPos, bootIdx, bootMat), mk(topPos, topIdx, topsideMat, topUv));

  // Transom (flat mahogany stern board)
  {
    const pr = profile(0);
    const shape = new THREE.Shape();
    shape.moveTo(-pr[4][0], pr[4][1]);
    for (let j = 3; j >= 0; j--) shape.lineTo(-pr[j][0], pr[j][1]);
    for (let j = 1; j <= 4; j++) shape.lineTo(pr[j][0], pr[j][1]);
    shape.closePath();
    const tg = new THREE.ShapeGeometry(shape);
    const tr = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: mahoganyTexture(5, true), roughness: 0.22, side: THREE.DoubleSide }));
    tr.position.z = sternZ;
    group.add(tr);
  }

  // Deck: strip between left and right sheer lines with a gentle crown
  {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const across = 6;
    for (let i = 0; i <= stations; i++) {
      const s = i / stations;
      const z = THREE.MathUtils.lerp(sternZ, bowZ, s);
      const pr = profile(s);
      const w = pr[4][0];
      for (let k = 0; k <= across; k++) {
        const u = k / across;
        const x = THREE.MathUtils.lerp(-w, w, u);
        const crown = (1 - Math.pow(2 * u - 1, 2)) * 0.07 * (w / 1.18);
        pos.push(x, pr[4][1] + crown + 0.005, z);
        uv.push(u * 1.0, s * 3.0);
      }
    }
    for (let i = 0; i < stations; i++) {
      for (let k = 0; k < across; k++) {
        const a = i * (across + 1) + k;
        const b = a + 1;
        const c = a + across + 1;
        const d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const deck = mk(pos, idx, deckMat, uv);
    group.add(deck);
  }

  // Rub rail (chrome strip along the sheer)
  {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= stations; i++) {
      const s = i / stations;
      const pr = profile(s);
      pts.push(new THREE.Vector3(-pr[4][0] - 0.02, pr[4][1] - 0.02, THREE.MathUtils.lerp(sternZ, bowZ, s)));
    }
    for (let i = stations; i >= 0; i--) {
      const s = i / stations;
      const pr = profile(s);
      pts.push(new THREE.Vector3(pr[4][0] + 0.02, pr[4][1] - 0.02, THREE.MathUtils.lerp(sternZ, bowZ, s)));
    }
    const curve = new THREE.CatmullRomCurve3(pts, false);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.028, 5, false), chrome));
  }

  // ---------- Cockpits ----------
  const deckYAt = (z: number): number => {
    const s = (sternZ - z) / (sternZ - bowZ);
    return sheerY(THREE.MathUtils.clamp(s, 0, 1)) + 0.06;
  };
  const addCockpit = (zc: number, len: number): void => {
    const y = deckYAt(zc);
    const well = new THREE.Mesh(new RoundedBoxGeometry(1.7, 0.4, len, 3, 0.12), cockpitFloor);
    well.position.set(0, y - 0.16, zc);
    group.add(well);
    // coaming (raised varnished rim)
    const rimShape = new THREE.Shape();
    const hw = 0.92;
    const hl = len / 2 + 0.06;
    rimShape.moveTo(-hw, -hl);
    rimShape.lineTo(hw, -hl);
    rimShape.lineTo(hw, hl);
    rimShape.lineTo(-hw, hl);
    rimShape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-hw + 0.07, -hl + 0.07);
    hole.lineTo(-hw + 0.07, hl - 0.07);
    hole.lineTo(hw - 0.07, hl - 0.07);
    hole.lineTo(hw - 0.07, -hl + 0.07);
    hole.closePath();
    rimShape.holes.push(hole);
    const rimGeo = new THREE.ExtrudeGeometry(rimShape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    rimGeo.rotateX(-Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, topsideMat);
    rim.position.set(0, y + 0.01, zc);
    group.add(rim);
    // bench seat with back + piping
    const seat = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.2, 0.55, 3, 0.07), leather);
    seat.position.set(0, y + 0.02, zc + len / 2 - 0.36);
    const back = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.5, 0.16, 3, 0.07), leather);
    back.position.set(0, y + 0.24, zc + len / 2 - 0.07);
    back.rotation.x = -0.18;
    const pipe = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.03, 0.03), leatherPiping);
    pipe.position.set(0, y + 0.48, zc + len / 2 - 0.02);
    for (const m of [seat, back]) {
      m.castShadow = true;
      group.add(m);
    }
    group.add(pipe);
  };
  addCockpit(-0.05, 1.25);
  addCockpit(1.55, 1.15);

  // Engine hatch between cockpits with chrome vents
  {
    const y = deckYAt(0.78);
    const hatch = new THREE.Mesh(new RoundedBoxGeometry(1.45, 0.08, 0.32, 2, 0.03), topsideMat);
    hatch.position.set(0, y + 0.02, 0.78);
    group.add(hatch);
  }

  // Curved windscreen with chrome frame
  {
    const y = deckYAt(-0.78);
    const r = 1.35;
    const arc = 1.25;
    const screenGeo = new THREE.CylinderGeometry(r, r, 0.42, 24, 1, true, -arc / 2, arc);
    const screen = new THREE.Mesh(screenGeo, glass);
    screen.rotation.y = Math.PI;
    screen.position.set(0, y + 0.22, -0.78 + r * 0.92);
    screen.scale.set(1, 1, 0.55);
    group.add(screen);
    const frameGeo = new THREE.TorusGeometry(r, 0.018, 5, 24, arc);
    const frame = new THREE.Mesh(frameGeo, chrome);
    frame.rotation.set(Math.PI / 2, 0, Math.PI / 2 - arc / 2 + Math.PI);
    frame.position.set(0, y + 0.43, -0.78 + r * 0.92);
    frame.scale.set(1, 0.55, 1);
    group.add(frame);
  }

  // Dashboard + chrome steering wheel (driver on the right, as on many classic launches)
  const wheel = new THREE.Group();
  {
    const y = deckYAt(-0.45);
    const dash = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.24, 0.12, 2, 0.04), topsideMat);
    dash.position.set(0, y + 0.06, -0.62);
    group.add(dash);
    for (let gx = -0.35; gx <= 0.36; gx += 0.35) {
      const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), chrome);
      gauge.rotation.x = Math.PI / 2;
      gauge.position.set(gx, y + 0.08, -0.555);
      group.add(gauge);
    }
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 6, 24), new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.35 }));
    wheel.add(rim);
    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.014, 0.012), chrome);
      spoke.position.x = 0.095;
      const holder = new THREE.Group();
      holder.rotation.z = (k / 3) * Math.PI * 2;
      holder.add(spoke);
      wheel.add(holder);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), chrome);
    hub.rotation.x = Math.PI / 2;
    wheel.add(hub);
    wheel.position.set(0.42, y + 0.24, -0.4);
    wheel.rotation.x = -0.55;
    group.add(wheel);
  }

  // Driver: seated, hands on the wheel, straw boater hat
  {
    const shirt = new THREE.MeshStandardMaterial({ color: 0x2f5f9e, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf0c39c, roughness: 0.7 });
    const straw = new THREE.MeshStandardMaterial({ color: 0xe2c983, roughness: 0.85 });
    const band = new THREE.MeshStandardMaterial({ color: 0x1c2d4f, roughness: 0.6 });
    const y = deckYAt(0.25);
    const d = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.36, 4, 10), shirt);
    torso.position.set(0, y + 0.42, 0);
    torso.rotation.x = -0.12;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), skin);
    head.position.set(0, y + 0.9, -0.03);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 18), straw);
    brim.position.set(0, y + 1.0, -0.03);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.1, 18), straw);
    crown.position.set(0, y + 1.06, -0.03);
    const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.03, 18), band);
    hatBand.position.set(0, y + 1.03, -0.03);
    d.add(torso, head, brim, crown, hatBand);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 3, 8), shirt);
      arm.position.set(sx * 0.15, y + 0.52, -0.25);
      arm.rotation.set(-1.15, 0, sx * -0.25);
      d.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin);
      hand.position.set(sx * 0.12, y + 0.42, -0.5);
      d.add(hand);
    }
    d.position.set(0.42, 0, 0.26);
    for (const m of d.children) m.castShadow = true;
    group.add(d);
  }

  // Bow: chrome stem band, bow light, cleat, rope coil, navigation lights
  {
    const yb = sheerY(1);
    const bowLight = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), lampMat);
    bowLight.position.set(0, yb + 0.18, bowZ + 0.35);
    const lightPost = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.16, 6), chrome);
    lightPost.position.set(0, yb + 0.09, bowZ + 0.35);
    const cleat = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.05, 0.06, 2, 0.02), chrome);
    cleat.position.set(0, deckYAt(-2.6) + 0.04, -2.6);
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 5, 18), new THREE.MeshStandardMaterial({ color: 0xd9cba4, roughness: 0.9 }));
    rope.rotation.x = Math.PI / 2;
    rope.position.set(-0.28, deckYAt(-2.2) + 0.04, -2.2);
    const s = 0.82;
    const z = THREE.MathUtils.lerp(sternZ, bowZ, s);
    const pr = profile(s);
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.12), redLamp);
    port.position.set(-pr[4][0] - 0.03, pr[4][1] - 0.06, z);
    const stbd = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.12), greenLamp);
    stbd.position.set(pr[4][0] + 0.03, pr[4][1] - 0.06, z);
    group.add(bowLight, lightPost, cleat, rope, port, stbd);
  }

  // Stern staff with the Bavarian flag
  const flagGeo = new THREE.PlaneGeometry(0.62, 0.4, 8, 4);
  flagGeo.translate(0.31, 0, 0);
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ map: bavarianFlagTexture(), side: THREE.DoubleSide, roughness: 0.8 }));
  {
    const y = sheerY(0) + 0.05;
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 1.05, 6), chrome);
    staff.position.set(0, y + 0.5, sternZ - 0.08);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), chrome);
    finial.position.set(0, y + 1.04, sternZ - 0.08);
    flag.rotation.y = -Math.PI / 2;
    flag.position.set(0, y + 0.8, sternZ - 0.08);
    const sternLight = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), lampMat);
    sternLight.position.set(0.35, y + 0.12, sternZ - 0.12);
    group.add(staff, finial, flag, sternLight);
  }

  // Rudder & bronze propeller under the stern
  const propeller = new THREE.Group();
  {
    const bronze = new THREE.MeshStandardMaterial({ color: 0xb98a4a, roughness: 0.3, metalness: 0.9 });
    const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.32, 0.26), bronze);
    rudder.position.set(0, -0.32, sternZ - 0.05);
    group.add(rudder);
    for (let k = 0; k < 3; k++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.02), bronze);
      blade.position.y = 0.08;
      const h = new THREE.Group();
      h.rotation.z = (k / 3) * Math.PI * 2;
      blade.rotation.y = 0.5;
      h.add(blade);
      propeller.add(h);
    }
    propeller.position.set(0, -0.3, sternZ - 0.35);
    group.add(propeller);
  }

  const flagBase = (flag.geometry.attributes.position.array as Float32Array).slice();
  const animate = (elapsed: number, speed: number, steer: number): void => {
    propeller.rotation.z += speed * 0.08;
    wheel.rotation.z = -steer * 1.4;
    const p = flag.geometry.attributes.position;
    const flutter = 0.03 + Math.min(1, Math.abs(speed) / 9) * 0.06;
    for (let i = 0; i < p.count; i++) {
      const x = flagBase[i * 3];
      const y = flagBase[i * 3 + 1];
      p.setZ(i, Math.sin(elapsed * 7 + x * 9 + y * 2) * flutter * (x / 0.62));
    }
    p.needsUpdate = true;
  };

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o !== flag) (o as THREE.Mesh).castShadow = true;
  });

  return { group, lampMat, propeller, flag, wheel, animate };
}

/** Foam texture for the V-wake: speckled white streaks that fade out away from the stern. */
export function createWakeFoamTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  let seed = 5;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 900; i++) {
    const y = Math.pow(rnd(), 1.6) * H;
    const fade = 1 - y / H;
    const x = W * 0.5 + (rnd() - 0.5) * W * (0.35 + 0.6 * (y / H));
    g.fillStyle = `rgba(255,255,255,${(0.25 + rnd() * 0.5) * fade})`;
    g.beginPath();
    g.ellipse(x, y, 1 + rnd() * 3, 2 + rnd() * 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
