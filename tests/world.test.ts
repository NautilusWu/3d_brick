import { describe, expect, it } from 'vitest';
import { createEmptyProject, createObject, MAX_OBJECTS } from '../src/scene/factory';
import { insertTemplate } from '../src/templates/actions';
import { sheepTemplate } from '../src/templates/builtin';
import { addObject, findFreeSpot, getState, loadProject, undo } from '../src/scene/store';
import { footprintRadius } from '../src/scene/footprint';
import { AUTO_PLACE_RINGS, CAMERA_FAR, CAMERA_MAX_DISTANCE, GROUND_RADIUS, WORLD_LIMIT } from '../src/scene/world';

describe('世界大小', () => {
  it('各个范围互相配合：地面盖住位置上限，远平面够远', () => {
    expect(GROUND_RADIUS).toBeGreaterThan(WORLD_LIMIT);
    expect(CAMERA_FAR).toBeGreaterThan(CAMERA_MAX_DISTANCE + WORLD_LIMIT);
    expect(CAMERA_MAX_DISTANCE).toBeGreaterThanOrEqual(200);
  });

  it('原点附近被一个大物体占满时，新物体会放到更远的空地，而不是叠回原点', () => {
    const big = createObject('box', { position: [0, 0, 0] });
    big.params = { kind: 'box', width: 60, height: 2, depth: 60 };
    const objects = [big];
    const r = footprintRadius(objects, big.id);
    expect(r).toBeGreaterThan(30); // 以前最多只找到 28 格远
    const [x, z] = findFreeSpot(objects)!;
    expect(Math.hypot(x, z)).toBeGreaterThan(r);
    expect(Math.hypot(x, z)).toBeLessThanOrEqual(AUTO_PLACE_RINGS * 1.5 + 1);
  });
});

describe('大场景自动摆放', () => {
  it('考虑嵌套组合的平移、缩放和倾斜，移开后原点可再次使用', () => {
    const root = createObject('group', { scale: [2, 1, 1] });
    const child = createObject('group', { position: [80, 0, 0], parentId: root.id, rotation: [0, 0, 90] });
    const post = createObject('box', {
      parentId: child.id, position: [0, 0, 0], params: { kind: 'box', width: 1, height: 40, depth: 1 },
    });
    const objects = [post, root, child];
    expect(footprintRadius(objects, root.id)).toBeCloseTo(200, 2);
    const [x, z] = findFreeSpot(objects)!;
    expect(Math.hypot(x, z)).toBeGreaterThan(201);
    root.position = [500, 0, 0];
    expect(findFreeSpot(objects)).toEqual([0, 0]);
  });

  it('能从多个大型占地区域之间找到边界附近的空地，完全覆盖时返回空', () => {
    const objects = [-500, 500].map((x) => createObject('sphere', {
      position: [x, 0, 0], params: { kind: 'sphere', radius: 1115 },
    }));
    const [x, z] = findFreeSpot(objects)!;
    expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThanOrEqual(WORLD_LIMIT);
    for (const o of objects) expect(Math.hypot(x - o.position[0], z)).toBeGreaterThan(1116.4);
    expect(findFreeSpot(objects, 5)).toBeNull();
  });

  it('添加至上限仍有独立空位，撤销不影响原场景', () => {
    const project = createEmptyProject();
    project.objects = Array.from({ length: MAX_OBJECTS - 1 }, (_, i) => createObject('box', {
      position: [(i % 45 - 22) * 4, 0.5, (Math.floor(i / 45) - 22) * 4],
    }));
    loadProject(project);
    const id = addObject('box');
    const added = getState().project.objects.find((o) => o.id === id)!;
    const [x, , z] = added.position;
    expect(project.objects.every((o) => Math.hypot(x - o.position[0], z - o.position[2]) > 2.6)).toBe(true);
    undo();
    expect(getState().project).toBe(project);
  });

  it('无空位时零件和模板都不落回原点，不改变选择、历史或作品', () => {
    const project = createEmptyProject();
    const base = createObject('box', { params: { kind: 'box', width: 2200, depth: 2200, height: 1 } });
    project.objects = [base];
    loadProject(project, { select: [base.id] });
    const before = getState();
    expect(addObject('sphere')).toBeNull();
    expect(insertTemplate(sheepTemplate())).toBeNull();
    expect(getState().toast?.text).toContain('空位');
    expect(getState().project).toBe(before.project);
    expect(getState().selectedIds).toBe(before.selectedIds);
    expect(getState().past).toBe(before.past);
    expect(getState().future).toBe(before.future);
    expect(addObject('sphere', { position: [1, 1, 1] })).toBeTruthy();
  });
});
