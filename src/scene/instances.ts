import * as THREE from 'three';
import type { GeometryParams, SceneObject } from '../types/scene';
import { buildGeometry, isLowPoly, segmentsOf } from '../geometry/buildGeometry';
import { applyTransform, objectRegistry } from './registry';

export const BATCH_THRESHOLD = 256;
const CELL = 32;
const keyCache = new WeakMap<SceneObject, string | null>();

// 同一父级下按局部空间分区，移动组合只需移动父节点。不可变的零件可以复用分区键。
function batchKey(obj: SceneObject) {
  const known = keyCache.get(obj);
  if (known !== undefined) return known;
  const p = obj.params, m = obj.material;
  let key = null;
  if (obj.visible && !obj.script && !m.glow && m.opacity === 1 &&
      !obj.expressions?.length && !Object.values(obj.faces ?? {}).some(Boolean) &&
      obj.scale.every(s => s > 0) &&
      (p.kind === 'box' ? p.width > 0 && p.height > 0 && p.depth > 0 :
       p.kind === 'sphere' || p.kind === 'cone' || p.kind === 'cylinder' ||
       p.kind === 'solid' || p.kind === 'extrude')) {
    const shape = p.kind === 'box' ? 'box' : JSON.stringify(p);
    const [x,y,z] = obj.position;
    key = [Math.floor(x/CELL), Math.floor(y/CELL), Math.floor(z/CELL), m.roughness, m.metalness, shape].join('|');
  }
  keyCache.set(obj, key);
  return key;
}

export function partitionParts(parts: SceneObject[], editing?: string) {
  const singles: SceneObject[] = [];
  const cells = new Map<string, SceneObject[]>();
  for (const part of parts) {
    const key = part.id === editing ? null : batchKey(part);
    if (!key) singles.push(part);
    else {
      const cell = cells.get(key);
      if (cell) cell.push(part);
      else cells.set(key, [part]);
    }
  }
  // 稀疏的区域不值得额外分配实例缓冲。
  for (const [key, cell] of cells) {
    if (cell.length < 2) {
      singles.push(cell[0]);
      cells.delete(key);
    }
  }
  return { singles, cells };
}

export function shadowResolution(count: number) {
  return count >= 10000 ? 512 : count >= 3000 ? 1024 : 2048;
}

function previewGeometry(p: GeometryParams, simplified: boolean) {
  if (p.kind === 'box') return new THREE.BoxGeometry();
  if (simplified && (p.kind === 'sphere' || p.kind === 'cone' || p.kind === 'cylinder') && segmentsOf(p) > 20) {
    return buildGeometry({ ...p, segments: 16 }).geometry!;
  }
  return buildGeometry(p).geometry!;
}

/** 仅绘制使用实例。碰撞、选框和导出仍能访问每个零件的完整精度与颜色。 */
export function createCell(parts: SceneObject[], adaptive: boolean) {
  const first = parts[0], p = first.params;
  const full = previewGeometry(p, false);
  const low = adaptive && (p.kind === 'sphere' || p.kind === 'cone' || p.kind === 'cylinder') && segmentsOf(p) > 20
    ? previewGeometry(p, true) : null;
  const material = new THREE.MeshStandardMaterial({
    metalness: first.material.metalness, roughness: first.material.roughness, flatShading: isLowPoly(p),
  });
  const mesh = new THREE.InstancedMesh(full, material, parts.length);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.noExport = true;
  // 代理不加入场景树，避免每帧逐一更新矩阵和提交绘制。
  const proxies = parts.map((part, index) => {
    const proxy = new THREE.Mesh(full, material);
    applyTransform(proxy, part);
    const params = part.params;
    if (params.kind === 'box') {
      proxy.scale.x *= params.width;
      proxy.scale.y *= params.height;
      proxy.scale.z *= params.depth;
    }
    proxy.name = part.name;
    proxy.userData.objectId = part.id;
    proxy.userData.instanceColor = part.color;
    proxy.updateMatrix();
    mesh.setMatrixAt(index, proxy.matrix);
    mesh.setColorAt(index, new THREE.Color(part.color));
    return proxy;
  });
  // 每个分区独立参与 Three.js 视锥剔除和射线粗筛。使用完整精度包围盒，远景不会缩小判定范围。
  mesh.computeBoundingBox();
  mesh.boundingSphere = mesh.boundingBox!.getBoundingSphere(new THREE.Sphere());
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  full.computeBoundingBox();
  const diameter = full.boundingBox!.getSize(size).length();
  const maxScale = proxies.reduce((v, proxy) => Math.max(v, proxy.matrix.getMaxScaleOnAxis()), 0);
  return {
    mesh,
    register() {
      for (const proxy of proxies) {
        proxy.parent = mesh.parent;
        objectRegistry.set(proxy.userData.objectId, proxy);
      }
    },
    updateDetail(camera: THREE.PerspectiveCamera, height: number) {
      if (!low) return;
      const scale = mesh.matrixWorld.getMaxScaleOnAxis();
      const sphere = mesh.boundingSphere!;
      const distance = camera.position.distanceTo(center.copy(sphere.center).applyMatrix4(mesh.matrixWorld)) - sphere.radius * scale;
      const pixels = diameter * maxScale * scale * height * camera.projectionMatrix.elements[5] / (2 * Math.max(0.01, distance));
      // 两个阈值避免相机在临界距离附近时反复切换。
      if (pixels < 30) mesh.geometry = low;
      else if (pixels > 42) mesh.geometry = full;
    },
    dispose() {
      for (const proxy of proxies) {
        const id = proxy.userData.objectId;
        if (objectRegistry.get(id) === proxy) objectRegistry.delete(id);
        proxy.parent = null;
      }
      mesh.dispose();
      full.dispose();
      low?.dispose();
      material.dispose();
    },
  };
}
