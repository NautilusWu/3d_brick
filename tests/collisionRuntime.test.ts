import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { buildHull, forEachTouch, hullsTouch, type HullCache } from '../src/runtime/collision';
import { resetProject, restartProject, runProject, runtime, stopProject } from '../src/runtime/controller';
import { createEmptyProject, createObject } from '../src/scene/factory';
import { objectRegistry } from '../src/scene/registry';
import { loadProject } from '../src/scene/store';

const cube = () => new THREE.Mesh(new THREE.BoxGeometry());

describe('碰撞外形复用', () => {
  it('相同的零件复用外形，修改父级、子级、可见性或几何后与重新构建结果一致', () => {
    const cache: HullCache = new WeakMap();
    const root = new THREE.Group();
    const group = new THREE.Group();
    const mesh = cube();
    group.add(mesh);
    root.add(group);
    const original = buildHull(root, cache)!;
    const other = buildHull(cube())!;
    expect(buildHull(root, cache)!.parts[0]).toBe(original.parts[0]);
    expect(hullsTouch(original, other)).toBe(true);

    root.position.x = 3;
    expect(hullsTouch(buildHull(root, cache)!, other)).toBe(false);
    mesh.position.z = -1.5;
    group.rotation.y = Math.PI / 2;
    group.scale.setScalar(2);
    expect(hullsTouch(buildHull(root, cache)!, other)).toBe(true);
    group.visible = false;
    expect(buildHull(root, cache)).toBeNull();
    group.visible = true;
    group.rotation.y = 0.3;
    mesh.geometry = new THREE.BoxGeometry(2, 3, 4);
    expect(buildHull(root, cache)).toEqual(buildHull(root));
    expect(buildHull(root, new WeakMap())!.parts[0]).not.toBe(original.parts[0]);
  });

  it('只有少数角色监听或所有角色都监听时，沿任意轴排布的接触对均不漏不重', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const hulls = Array.from({ length: 40 }, (_, i) => {
        const mesh = cube();
        mesh.position[axis] = i * 0.65;
        return { id: String(i), hull: buildHull(mesh)! };
      });
      for (const owners of [new Set(['9', '10']), new Set(hulls.map((h) => h.id))]) {
        const pairs: string[] = [];
        forEachTouch(hulls, owners, (a, b) => pairs.push([a, b].sort().join('|')));
        const expected = [];
        for (let i = 1; i < hulls.length; i++) {
          const a = String(i - 1);
          const b = String(i);
          if (owners.has(a) || owners.has(b)) expected.push([a, b].sort().join('|'));
        }
        expect(pairs.sort()).toEqual(expected.sort());
      }
    }
  });
});

describe('碰撞事件与条件', () => {
  afterEach(() => {
    resetProject();
    objectRegistry.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('同一模板里的零件能感知对方，不会触发外层组合的自碰撞，重跑先恢复姿态', async () => {
    let next: FrameRequestCallback;
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { next = fn; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const touch = { type: 'event_touch' };
    const outer = createObject('group', { script: { workspace: { blocks: { blocks: [touch] } } } });
    const target = createObject('box', { parentId: outer.id });
    const actor = createObject('box', { parentId: outer.id });
    const whenTouching = { type: 'control_if', inputs: {
      COND: { block: { type: 'sensing_touching', fields: { TARGET: target.id } } },
      DO: { block: { type: 'looks_color', fields: { COLOR: '#123456' } } },
    } };
    actor.script = { workspace: { blocks: { blocks: [touch, { type: 'event_run', next: { block: whenTouching } }] } } };
    const g = new THREE.Group();
    const a = cube(), b = cube();
    g.add(a, b);
    a.position.set(...actor.position);
    b.position.set(...target.position);
    objectRegistry.set(outer.id, g);
    objectRegistry.set(actor.id, a);
    objectRegistry.set(target.id, b);
    loadProject({ ...createEmptyProject(), objects: [actor, target, outer] });
    const fire = vi.spyOn(runtime, 'fire');
    const touches = () => fire.mock.calls.filter(([event]) => event === 'touch');
    runProject();
    await vi.waitFor(() => expect(runtime.overrides.get(actor.id)?.color).toBe('#123456'));
    a.position.x = 10;
    a.visible = false;
    next!(0);
    restartProject();
    expect(a.visible).toBe(true);
    expect(a.position.toArray()).toEqual(actor.position);
    await vi.waitFor(() => expect(runtime.overrides.get(actor.id)?.color).toBe('#123456'));
    expect(touches()).toHaveLength(0);
    g.visible = false;
    next!(0);
    g.visible = true;
    next!(0);
    next!(0);
    expect(touches()).toEqual([['touch', actor.id]]);
  });

  it('初始接触只供查询，重新接触触发一次，重置或停止时清除查询和检测任务', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let index = 0;
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.set(++index, fn);
      return index;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    function tick() {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((fn) => fn(0));
    }

    const actor = createObject('box', { script: { workspace: { blocks: { blocks: [{ type: 'event_touch' }] } } } });
    const target = createObject('box');
    target.id = 'target|1';
    const mesh = cube();
    objectRegistry.set(actor.id, cube());
    objectRegistry.set(target.id, mesh);
    loadProject({ ...createEmptyProject(), objects: [actor, target] });
    const fire = vi.spyOn(runtime, 'fire');
    const touches = () => fire.mock.calls.filter(([event]) => event === 'touch');
    const sense = (target?: string) =>
      runtime.evalExpr({ k: 'touching', target }, { ownerId: actor.id, gen: 0, vars: new Map() });

    runProject();
    expect(sense(target.id)).toBe(1);
    tick();
    expect(touches()).toHaveLength(0);
    expect(sense()).toBe(1);
    expect(sense(target.id)).toBe(1);
    expect(sense('target')).toBe(0);
    mesh.visible = false;
    tick();
    expect(sense()).toBe(0);
    mesh.visible = true;
    tick();
    tick();
    expect(touches()).toEqual([['touch', actor.id]]);
    restartProject();
    expect(frames.size).toBe(1);
    expect(sense()).toBe(1);
    tick();
    expect(sense(target.id)).toBe(1);
    expect(touches()).toHaveLength(1);
    stopProject();
    expect(frames.size).toBe(0);
    expect(sense()).toBe(0);
    restartProject();
    resetProject();
    expect(frames.size).toBe(0);
    expect(sense()).toBe(0);
  });
});
