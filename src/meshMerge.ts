import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Draw-call reducer for hand-built models.
 *
 * Within every group of `root`, direct child meshes that share a material are baked into one mesh (their
 * local transforms applied to the geometry). Groups themselves are untouched, so anything that animates a
 * group (wheels, boom, steering wheel, a horse's neck) keeps working. Meshes that are referenced by code
 * must be passed in `keep`; meshes with a `name` (looked up with getObjectByName), mirrored meshes, hidden
 * meshes and meshes with children are always left alone.
 *
 * Returns how many meshes were removed.
 */
export function mergeStaticMeshes(root: THREE.Object3D, keep: Iterable<THREE.Object3D> = []): number {
  const keepSet = new Set(keep);
  const parents: THREE.Object3D[] = [];
  root.traverse((o) => parents.push(o));
  let removed = 0;

  for (const parent of parents) {
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of parent.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) continue;
      if (keepSet.has(m) || m.name || !m.visible || m.children.length > 0 || Array.isArray(m.material)) continue;
      if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) continue;
      m.updateMatrix();
      if (m.matrix.determinant() <= 0) continue;
      const mat = m.material as THREE.Material;
      let list = byMat.get(mat);
      if (!list) byMat.set(mat, (list = []));
      list.push(m);
    }

    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const needsUv = 'map' in mat && !!(mat as THREE.MeshStandardMaterial).map;
      const needsColor = (mat as THREE.MeshStandardMaterial).vertexColors === true;
      if (needsUv && list.some((m) => !m.geometry.attributes.uv)) continue;
      if (needsColor && list.some((m) => !m.geometry.attributes.color)) continue;
      const geos: THREE.BufferGeometry[] = [];
      for (const m of list) {
        const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', src.attributes.position);
        if (src.attributes.normal) g.setAttribute('normal', src.attributes.normal);
        else {
          g.computeVertexNormals();
        }
        if (needsUv) g.setAttribute('uv', src.attributes.uv);
        if (needsColor) g.setAttribute('color', src.attributes.color);
        g.applyMatrix4(m.matrix);
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const out = new THREE.Mesh(merged, mat);
      out.castShadow = list.some((m) => m.castShadow);
      out.receiveShadow = list.some((m) => m.receiveShadow);
      out.renderOrder = Math.max(...list.map((m) => m.renderOrder));
      parent.add(out);
      for (const m of list) parent.remove(m);
      removed += list.length - 1;
    }
  }
  return removed;
}
