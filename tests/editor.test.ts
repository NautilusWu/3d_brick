import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HOLD_DELAY, intervalFor, Repeater, type Timers } from '../src/ui/holdRepeat';
import {
  colorizeGroup,
  moveSelectedToOrigin,
  nudgeSelected,
  nudgeVectorForKey,
  setTransform,
  snapSelectedToGrid,
  transformIn,
  transformPatch,
} from '../src/scene/editing';
import {
  localFromWorld,
  localPositionFromWorld,
  snapValue,
  toMatrix,
  worldDeltaToLocal,
  worldMatrixOf,
  worldTransformOf,
} from '../src/scene/transforms';
import { createEmptyProject, createObject, MAX_OBJECTS } from '../src/scene/factory';
import { addObject, DEFAULT_PREFS, deleteSelected, duplicateSelected, getState, groupSelected, loadProject, sanitizePrefs, setPrefs, store, undo, ungroupSelected } from '../src/scene/store';
import type { SceneObject, Vec3 } from '../src/types/scene';
import { compileWorkspace } from '../src/blocks/compiler';
import { instantiateTemplate } from '../src/templates/template';

it('多选父子层级只复制或删除一次，同时拆开嵌套组合保持世界位置', () => {
  const a = createObject('group', { position: [7, 1, 1], rotation: [0, 90, 0] });
  const b = createObject('group', { parentId: a.id, position: [1, 2, 3], scale: [2, 2, 2] });
  const child = createObject('box', { parentId: b.id, position: [2, 0, 0] });
  const other = createObject('sphere');
  const p = { ...createEmptyProject(), objects: [a, child, b, other] };
  const select = [a.id, b.id, child.id];
  loadProject(p, { select });
  store.set({ runState: 'idle' });
  duplicateSelected();
  const [copy, box, inner] = getState().project.objects.slice(4);
  expect(getState().project.objects).toHaveLength(7);
  expect(inner.parentId).toBe(copy.id);
  expect(box.parentId).toBe(inner.id);
  expect(getState().selectedIds).toEqual([copy.id]);
  store.set({ selectedIds: [copy.id, box.id] });
  deleteSelected();
  expect(getState().project.objects).toEqual(p.objects);
  store.set({ selectedIds: select });
  ungroupSelected();
  const result = getState().project.objects;
  expect(result).toHaveLength(2);
  expect(result[0].parentId).toBeNull();
  expect(getState().selectedIds).toEqual([child.id]);
  expect(worldTransformOf(result, child.id)).toEqual(worldTransformOf(p.objects, child.id));
  undo();
  expect(getState().project.objects).toEqual(p.objects);
});

it('复制赛车和赛道时重连内部分支中的路线，保留指向场景其他物体的引用', () => {
  const route = createObject('polyline');
  const external = createObject('box');
  const car = createObject('box', { script: { workspace: { blocks: { blocks: [
    { type: 'event_run', next: { block: {
      type: 'control_repeat', inputs: { DO: { block: {
        type: 'motion_drive_lap', fields: { ROUTE: route.id }, next: { block: {
          type: 'motion_drive_lap', fields: { ROUTE: external.id },
        } },
      } } },
    } } },
  ] } } } });
  const p = createEmptyProject('复制赛车');
  p.objects = [car, route, external];
  loadProject(p, { select: [car.id, route.id] });
  store.set({ runState: 'idle' });
  duplicateSelected();
  const [copiedCar, copiedRoute] = getState().project.objects.slice(3);
  const [placedCar, placedRoute] = instantiateTemplate({ objects: [car, route] });
  const routesUsedBy = (owner: SceneObject) => {
    const [loop] = compileWorkspace(owner.script?.workspace).handlers[0].body;
    if (loop.k !== 'repeat') throw new Error('应保留重复积木');
    return loop.body.map((block) => block.k === 'driveLap' ? block.route : undefined);
  };
  expect(routesUsedBy(car)).toEqual([route.id, external.id]);
  expect(routesUsedBy(copiedCar)).toEqual([copiedRoute.id, external.id]);
  expect(routesUsedBy(placedCar)).toEqual([placedRoute.id, external.id]);
});

describe('场景物体上限', () => {
  it('可添加、复制和组合到同一上限，超过上限时保留场景', () => {
    const p = createEmptyProject('大型场景');
    p.objects = Array.from({ length: MAX_OBJECTS - 3 }, () => createObject('box'));
    loadProject(p);
    store.set({ runState: 'idle' });
    expect(addObject('box', { position: [2, 0.5, 0] })).not.toBeNull();
    duplicateSelected();
    expect(getState().project.objects).toHaveLength(MAX_OBJECTS - 1);

    const selection = p.objects.slice(0, 2).map((o) => o.id);
    store.set({ selectedIds: selection });
    groupSelected();
    const full = getState().project;
    expect(full.objects).toHaveLength(MAX_OBJECTS);
    expect(addObject('box')).toBeNull();
    store.set({ selectedIds: p.objects.slice(2, 4).map((o) => o.id) });
    duplicateSelected();
    groupSelected();
    expect(getState().project).toBe(full);
    expect(getState().toast?.text).toContain(String(MAX_OBJECTS));
  });
});

/* ---------------------------- 假的计时器 ---------------------------- */

function fakeTimers() {
  let t = 0;
  let queue: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const timers: Timers = {
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      queue.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimeout: (h) => {
      queue = queue.filter((q) => q.id !== h);
    },
  };
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      queue.sort((a, b) => a.at - b.at);
      const next = queue[0];
      if (!next || next.at > end) break;
      queue.shift();
      t = next.at;
      next.fn();
    }
    t = end;
  };
  return { timers, advance, pending: () => queue.length };
}

describe('长按连续调整', () => {
  it('单击只调整一次', () => {
    const { timers, advance } = fakeTimers();
    let n = 0;
    const r = new Repeater(() => n++, timers);
    r.press();
    advance(100);
    r.release();
    advance(5000);
    expect(n).toBe(1);
  });

  it('按住后连续变化，并且越来越快；松开立即停止', () => {
    const { timers, advance, pending } = fakeTimers();
    let n = 0;
    const r = new Repeater(() => n++, timers);
    r.press();
    expect(n).toBe(1);
    advance(HOLD_DELAY - 1);
    expect(n).toBe(1); // 还没到长按时间
    advance(1);
    expect(n).toBe(2); // 开始连续
    advance(1100);
    const slow = n; // 前 1.2 秒每 110ms 一次
    expect(slow).toBeGreaterThanOrEqual(11);
    advance(1000);
    const mid = n - slow;
    advance(2000);
    const fast = n - slow - mid;
    expect(mid / 1000).toBeGreaterThan(1 / 111); // 加速后比开始快
    expect(fast / 2000).toBeGreaterThan(mid / 1000);
    r.release();
    const stoppedAt = n;
    advance(3000);
    expect(n).toBe(stoppedAt);
    expect(pending()).toBe(0);
    expect(r.running).toBe(false);
  });

  it('再次按下会重新计时，不会叠加两个计时器', () => {
    const { timers, advance, pending } = fakeTimers();
    let n = 0;
    const r = new Repeater(() => n++, timers);
    r.press();
    r.press();
    expect(pending()).toBe(1);
    advance(HOLD_DELAY);
    expect(n).toBe(3);
  });

  it('间隔随按住时间逐级变短', () => {
    expect(intervalFor(0)).toBe(110);
    expect(intervalFor(1500)).toBe(60);
    expect(intervalFor(5000)).toBe(30);
  });
});

describe('键盘移动', () => {
  it('方向键和 WASD 在水平面里移动，Shift 是 10 倍', () => {
    expect(nudgeVectorForKey('ArrowLeft', 'xz', 0.25, false)).toEqual([-0.25, 0, 0]);
    expect(nudgeVectorForKey('d', 'xz', 1, false)).toEqual([1, 0, 0]);
    expect(nudgeVectorForKey('W', 'xz', 1, false)).toEqual([0, 0, -1]);
    expect(nudgeVectorForKey('s', 'xz', 1, true)).toEqual([0, 0, 10]);
    expect(nudgeVectorForKey('PageUp', 'xz', 0.1, false)).toEqual([0, 0.1, 0]);
  });
  it('竖直面里上下键改变高度；其他键不是移动键', () => {
    expect(nudgeVectorForKey('ArrowUp', 'xy', 1, false)).toEqual([0, 1, 0]);
    expect(nudgeVectorForKey('s', 'xy', 1, false)).toEqual([0, -1, 0]);
    expect(nudgeVectorForKey('e', 'xz', 1, false)).toBeNull();
    expect(nudgeVectorForKey('Enter', 'xz', 1, false)).toBeNull();
  });
});

/* ---------------------------- 世界 / 局部坐标 ---------------------------- */

/** 一个转了 90°、放大 2 倍的组合里放一个零件 */
function nestedScene() {
  const group = createObject('group', { position: [5, 0, 0], rotation: [0, 90, 0], scale: [2, 2, 2] });
  const part = createObject('box', { parentId: group.id, position: [1, 0.5, 0] });
  const free = createObject('sphere', { position: [-3, 1, 2] });
  return { group, part, free, objects: [group, part, free] };
}

const close3 = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));

describe('世界坐标与局部坐标', () => {
  it('计算零件在世界中的位置（考虑父级的位置、旋转、缩放）', () => {
    const { part, objects } = nestedScene();
    // 局部 (1, 0.5, 0) → 放大 2 倍 (2, 1, 0) → 绕 Y 转 90°：(0, 1, -2) → 加上 (5, 0, 0)
    close3(worldTransformOf(objects, part.id).position, [5, 1, -2]);
    close3(worldTransformOf(objects, part.id).scale, [2, 2, 2]);
    close3(worldTransformOf(objects, part.id).rotation, [0, 90, 0]);
  });

  it('不在组合里的物体：世界坐标 = 局部坐标', () => {
    const { free, objects } = nestedScene();
    expect(transformIn(objects, free.id, 'world')).toEqual(transformIn(objects, free.id, 'local'));
    expect(transformPatch(objects, free.id, 'world', 'position', [1, 2, 3])).toEqual({ position: [1, 2, 3] });
  });

  it('输入世界位置后，保存的局部位置能还原出同样的世界位置', () => {
    const { part, objects } = nestedScene();
    const patch = transformPatch(objects, part.id, 'world', 'position', [7, 3, 1]);
    const moved = objects.map((o) => (o.id === part.id ? { ...o, ...patch } : o));
    close3(worldTransformOf(moved, part.id).position, [7, 3, 1]);
    // 旋转和缩放没有被改动
    const p2 = moved.find((o) => o.id === part.id)!;
    expect(p2.rotation).toEqual(part.rotation);
    expect(p2.scale).toEqual(part.scale);
  });

  it('输入世界旋转后，世界旋转正确、位置不变', () => {
    const { part, objects } = nestedScene();
    const before = worldTransformOf(objects, part.id).position;
    const patch = transformPatch(objects, part.id, 'world', 'rotation', [0, 0, 30]);
    const moved = objects.map((o) => (o.id === part.id ? { ...o, ...patch } : o));
    const w = worldTransformOf(moved, part.id);
    close3(w.rotation, [0, 0, 30]);
    close3(w.position, before);
  });

  it('localFromWorld 和 worldMatrixOf 互为逆运算', () => {
    const { part, objects } = nestedScene();
    const world = { position: [1, 2, 3] as Vec3, rotation: [10, 20, 30] as Vec3, scale: [2, 2, 2] as Vec3 };
    const local = localFromWorld(objects, part.id, world);
    const moved = objects.map((o) => (o.id === part.id ? { ...o, ...local } : o));
    const m = worldMatrixOf(moved, part.id);
    const expected = toMatrix(world);
    m.elements.forEach((v, i) => expect(v).toBeCloseTo(expected.elements[i], 2));
    expect(localPositionFromWorld(objects, part.id, [5, 1, -2])).toEqual([1, 0.5, 0]);
  });

  it('世界里的移动换算成局部移动（父级转了 90° 又放大 2 倍）', () => {
    const { part, objects } = nestedScene();
    const d = worldDeltaToLocal(objects, part.id, [1, 0, 0]);
    // 世界 +X 1 格 = 局部 +Z 0.5 格
    close3(d, [0, 0, 0.5]);
  });

  it('对齐网格', () => {
    expect(snapValue(1.13, 0.25)).toBe(1.25);
    expect(snapValue(-0.6, 0.5)).toBe(-0.5);
    expect(snapValue(3.3, 0)).toBe(3.3);
  });
});

/* ---------------------------- 编辑操作（store） ---------------------------- */

function load(objects: SceneObject[]) {
  const p = createEmptyProject('t');
  p.objects = objects;
  loadProject(p);
  store.set({ runState: 'idle', mode: 'build' });
}
const find = (id: string) => getState().project.objects.find((o) => o.id === id)!;

describe('编辑操作', () => {
  beforeEach(() => store.set({ prefs: { ...DEFAULT_PREFS } }));

  it('切换世界 / 局部显示不会改变作品数据', () => {
    const { part, objects } = nestedScene();
    load(objects);
    const before = getState().project;
    setPrefs({ coordSpace: 'world' });
    setPrefs({ coordSpace: 'local' });
    expect(getState().project).toBe(before);
    expect(find(part.id).position).toEqual([1, 0.5, 0]);
  });

  it('在世界坐标模式下修改零件的 X，零件在世界里正好移到那里', () => {
    const { part, objects } = nestedScene();
    load(objects);
    setPrefs({ coordSpace: 'world' });
    setTransform(part.id, 'position', [8, 1, -2]);
    close3(worldTransformOf(getState().project.objects, part.id).position, [8, 1, -2]);
  });

  it('键盘移动组合里的零件：按世界方向移动；连续按只算一步撤销', () => {
    const { part, objects } = nestedScene();
    load(objects);
    store.set({ selectedIds: [part.id] });
    nudgeSelected([1, 0, 0]);
    nudgeSelected([1, 0, 0]);
    close3(worldTransformOf(getState().project.objects, part.id).position, [7, 1, -2]);
    undo();
    close3(worldTransformOf(getState().project.objects, part.id).position, [5, 1, -2]);
  });

  it('同时选中组合和它的零件时，只移动组合（零件不会被移动两次）', () => {
    const { group, part, objects } = nestedScene();
    load(objects);
    store.set({ selectedIds: [group.id, part.id] });
    nudgeSelected([0, 1, 0]);
    expect(find(group.id).position).toEqual([5, 1, 0]);
    expect(find(part.id).position).toEqual([1, 0.5, 0]);
  });

  it('移到世界原点、对齐网格', () => {
    const { part, free, objects } = nestedScene();
    load(objects);
    store.set({ selectedIds: [part.id] });
    moveSelectedToOrigin();
    close3(worldTransformOf(getState().project.objects, part.id).position, [0, 0, 0]);
    store.set({ selectedIds: [free.id] });
    nudgeSelected([0.13, 0, 0.3]);
    setPrefs({ gridSize: 0.5 });
    snapSelectedToGrid();
    expect(find(free.id).position).toEqual([-3, 1, 2.5]);
  });

  it('组合统一换色只改零件', () => {
    const { group, part, objects } = nestedScene();
    load(objects);
    colorizeGroup(group.id, '#123456');
    expect(find(part.id).color).toBe('#123456');
  });

  it('偏好设置：坏数据用默认值', () => {
    expect(sanitizePrefs({ moveStep: 3, gridSize: 1, coordSpace: 'world', showAxes: 'yes' })).toMatchObject({
      moveStep: DEFAULT_PREFS.moveStep,
      gridSize: 1,
      coordSpace: 'world',
      showAxes: true,
    });
    expect(sanitizePrefs(null)).toEqual(DEFAULT_PREFS);
  });

  it('three.js 的场景层级和数据算出的世界位置一致', () => {
    const { group, part, objects } = nestedScene();
    const g = new THREE.Group();
    const m = toMatrix(group);
    m.decompose(g.position, g.quaternion, g.scale);
    const c = new THREE.Object3D();
    toMatrix(part).decompose(c.position, c.quaternion, c.scale);
    g.add(c);
    g.updateMatrixWorld(true);
    const wp = c.getWorldPosition(new THREE.Vector3());
    close3([wp.x, wp.y, wp.z], worldTransformOf(objects, part.id).position);
  });
});
