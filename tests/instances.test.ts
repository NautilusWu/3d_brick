import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createEmptyProject, createObject, MAX_OBJECTS } from '../src/scene/factory';
import { createCell, partitionParts, shadowResolution } from '../src/scene/instances';
import { objectRegistry } from '../src/scene/registry';
import { buildHull } from '../src/runtime/collision';
import { buildExportRoot } from '../src/storage/exportModel';
import { paintSlotForHit } from '../src/texture/paintBridge';

afterEach(() => objectRegistry.clear());

describe('大场景实例绘制', () => {
  it('不同颜色和尺寸的方块按空间分区，编辑、绘画、镜像和程序独立处理', () => {
    const parts = Array.from({ length: MAX_OBJECTS }, (_, i) =>
      createObject('box', { position: [i % 140, 1, Math.floor(i / 140)] }));
    const [edit, painted, scripted, mirrored, hidden, transparent] = parts;
    painted.faces = { front: 'data:image/png;base64,AA==' };
    scripted.script = { workspace: {} };
    mirrored.scale[0] = -1;
    hidden.visible = false;
    transparent.material.opacity = 0.5;
    const { cells, singles } = partitionParts(parts, edit.id);
    expect(singles).toEqual(parts.slice(0, 6));
    expect(cells.size).toBe(25);
    expect([...cells.values()].flat()).toHaveLength(MAX_OBJECTS - 6);
    expect(partitionParts(parts).singles).not.toContain(edit);
  });

  it('实例点击可定位零件和面，碰撞和导出保留组合变换、尺寸、颜色，不导出实例副本', () => {
    const parent = createObject('group', { position: [10, 0, 0] });
    const a = createObject('box', { parentId: parent.id, color: '#ff0000', position: [1, 1, 1] });
    const b = createObject('box', { parentId: parent.id, color: '#00ff00', position: [6, 1, 1],
      params: { kind: 'box', width: 4, height: 2, depth: 3 } });
    const group = new THREE.Group();
    group.position.set(...parent.position);
    group.userData.objectId = parent.id;
    objectRegistry.set(parent.id, group);
    const cell = createCell([a, b], true);
    group.add(cell.mesh);
    group.updateMatrixWorld();
    cell.register();
    const hit = new THREE.Raycaster(new THREE.Vector3(16, 1, 10), new THREE.Vector3(0, 0, -1)).intersectObject(cell.mesh)[0];
    expect(hit.instanceId).toBe(1);
    expect(paintSlotForHit('box', hit)).toBe('front');
    const hull = buildHull(objectRegistry.get(b.id)!)!;
    expect(hull.aabb.getCenter(new THREE.Vector3()).toArray()).toEqual([16, 1, 1]);
    expect(hull.aabb.getSize(new THREE.Vector3()).toArray()).toEqual([4, 2, 3]);
    const { root, count } = buildExportRoot({ ...createEmptyProject(), objects: [b, a, parent] });
    expect(count).toBe(2);
    const copy = root.children[0].children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    expect(copy.material.color.getHexString()).toBe('00ff00');
    expect(new THREE.Box3().setFromObject(copy)).toEqual(hull.aabb);
    const newer = new THREE.Group();
    objectRegistry.set(a.id, newer);
    cell.dispose();
    expect(objectRegistry.get(a.id)).toBe(newer);
    expect(objectRegistry.has(b.id)).toBe(false);
  });

  it('远景使用简化几何，近看恢复，导出始终保留完整精度', () => {
    const parts = [createObject('sphere'), createObject('sphere')];
    const cell = createCell(parts, true);
    cell.register();
    const full = cell.mesh.geometry;
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000);
    camera.position.z = 500;
    cell.updateDetail(camera, 900);
    expect(cell.mesh.geometry.attributes.position.count).toBeLessThan(full.attributes.position.count);
    const { root, count } = buildExportRoot({ ...createEmptyProject(), objects: parts });
    expect(count).toBe(2);
    expect((root.children[0] as THREE.Mesh).geometry).toBe(full);
    camera.position.z = 2;
    cell.updateDetail(camera, 900);
    expect(cell.mesh.geometry).toBe(full);
    expect(shadowResolution(MAX_OBJECTS)).toBeLessThan(shadowResolution(480));
    cell.dispose();
  });
});
