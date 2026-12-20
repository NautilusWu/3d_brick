import { describe, expect, it } from 'vitest';
import { Runtime, type RuntimeHost } from '../src/runtime/executor';
import type { Program } from '../src/runtime/program';
import type { SceneObject } from '../src/types/scene';
import { createObject } from '../src/scene/factory';
import { Euler, Vector3 } from 'three';

/** 假时钟：每一帧前进 50ms */
function makeHost() {
  let t = 0;
  const errors: string[] = [];
  const host: RuntimeHost = {
    now: () => t,
    frame: () =>
      new Promise((r) =>
        setTimeout(() => {
          t += 50;
          r();
        }, 0),
      ),
    onVisualChange: () => {},
    onError: (m) => errors.push(m),
    findFaceBox: (id) => id,
  };
  return { host, errors };
}

const n = (v: number) => ({ k: 'num' as const, v });
const until = async (cond: () => boolean, max = 2000) => {
  for (let i = 0; i < max && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
};

function setup(program: Program) {
  const { host, errors } = makeHost();
  const rt = new Runtime(host);
  const box: SceneObject = createObject('box', { position: [0, 0.5, 0] });
  rt.start([box], new Map([[box.id, program]]));
  return { rt, box, errors };
}

describe('受控执行器', () => {
  it('点击 → 跳跃 → 切换表情，跳完回到地面', async () => {
    const { rt, box } = setup({
      handlers: [{ event: 'click', body: [{ k: 'jump', height: n(2) }, { k: 'expression', name: 'preset:happy' }] }],
      variables: [],
      warnings: [],
    });
    expect(rt.fire('click', box.id)).toBe(1);
    let maxY = 0;
    await until(() => {
      maxY = Math.max(maxY, rt.overrides.get(box.id)?.position[1] ?? 0);
      return rt.threads === 0;
    });
    expect(maxY).toBeGreaterThan(1.5);
    const o = rt.overrides.get(box.id)!;
    expect(o.position[1]).toBeCloseTo(0.5);
    expect(o.scale).toEqual([1, 1, 1]);
    expect(o.expression).toBe('preset:happy');
  });

  it('向前移动按照朝向，旋转改变朝向', async () => {
    const { rt, box } = setup({
      handlers: [{ event: 'run', body: [{ k: 'turn', deg: n(90) }, { k: 'forward', dist: n(2) }] }],
      variables: [],
      warnings: [],
    });
    rt.fire('run');
    await until(() => rt.threads === 0);
    const o = rt.overrides.get(box.id)!;
    expect(o.rotation[1]).toBeCloseTo(90);
    expect(o.position[0]).toBeCloseTo(2);
    expect(o.position[2]).toBeCloseTo(0);
  });

  it.each([1, -1])('圆弧沿对应方向转弯，连续整圈回到同一位置（方向 %i）', async (direction) => {
    const quarter = { k: 'arc' as const, radius: n(2), angle: n(direction * 90), speed: n(30) };
    const { rt, box, errors } = setup({
      handlers: [
        { event: 'run', body: [quarter] },
        { event: 'click', body: [
          { k: 'repeat', times: n(6), body: [{ ...quarter, angle: n(direction * 360) }] },
        ] },
      ],
      variables: [],
      warnings: [],
    });
    rt.fire('run');
    await until(() => rt.threads === 0);
    expect(rt.positionOf(box.id)[0]).toBeCloseTo(2 * direction);
    expect(rt.positionOf(box.id)[2]).toBeCloseTo(2);
    expect(rt.overrides.get(box.id)?.rotation[1]).toBe(90 * direction);
    const start = [...rt.positionOf(box.id)];
    rt.fire('click', box.id);
    await until(() => rt.threads === 0);
    expect(rt.positionOf(box.id)).toEqual(start);
    expect(rt.overrides.get(box.id)?.rotation[1]).toBe(90 * direction);
    expect(errors).toEqual([]);
  });

  it('闭合立体路线可跟随高度和俯仰，平面行驶仍保留角色原有高度', async () => {
    let time = 0;
    let nextFrame: (() => void) | undefined;
    const errors: string[] = [];
    const rt = new Runtime({
      now: () => time,
      frame: () => new Promise<void>((resolve) => { nextFrame = resolve; }),
      onVisualChange: () => {},
      onError: (error) => errors.push(error),
      findFaceBox: () => undefined,
    });
    const car = createObject('group', { position: [0, 1, 0] });
    const route = createObject('polyline', {
      position: [0, 0, 0],
      params: { kind: 'polyline', closed: true, thickness: 0.1, points: [[0, 0, 0], [10, 7, 0], [20, 7, 0], [20, 0, 15], [0, 0, 15]] },
    });
    const drive = { k: 'driveLap' as const, route: route.id, start: n(0), speed: n(20), offset: n(0) };
    const programs = new Map<string, Program>([[car.id, {
      handlers: [
        { event: 'run', body: [{ ...drive, terrain: true }] },
        { event: 'click', body: [drive] },
      ],
      variables: [], warnings: [],
    }]]);
    rt.start([car, route], programs);
    const sampleLap = async () => {
      let highest = -Infinity;
      let steepestAscent = 0;
      for (let i = 0; i < 200 && rt.threads; i++) {
        for (let j = 0; j < 15; j++) await Promise.resolve();
        const pose = rt.overrides.get(car.id);
        if (pose) {
          highest = Math.max(highest, pose.position[1]);
          const [x, y, z] = pose.rotation.map(deg => deg * Math.PI / 180);
          steepestAscent = Math.max(steepestAscent, new Vector3(0, 0, 1).applyEuler(new Euler(x, y, z)).y);
        }
        time += 100;
        const frame = nextFrame;
        nextFrame = undefined;
        frame?.();
      }
      expect(rt.threads).toBe(0);
      return { highest, steepestAscent };
    };
    rt.fire('run');
    const hill = await sampleLap();
    expect(hill.highest).toBeGreaterThan(7);
    expect(hill.steepestAscent).toBeGreaterThan(0.4);
    expect(rt.positionOf(car.id)).toEqual([0, 0.05, 0]);

    rt.reset();
    expect(rt.positionOf(car.id)).toEqual(car.position);
    rt.start([car, route], programs);
    rt.fire('click', car.id);
    const flat = await sampleLap();
    expect(flat.highest).toBe(1);
    expect(flat.steepestAscent).toBe(0);
    expect(errors).toEqual([]);
  });

  it('变量、循环与条件', async () => {
    const { rt, box } = setup({
      handlers: [
        {
          event: 'run',
          body: [
            { k: 'set', name: 'a', value: n(0) },
            { k: 'repeat', times: n(5), body: [{ k: 'change', name: 'a', delta: n(2) }] },
            {
              k: 'if',
              branches: [{ cond: { k: 'cmp', op: '=', a: { k: 'var', name: 'a' }, b: n(10) }, body: [{ k: 'color', color: '#000000' }] }],
              otherwise: [{ k: 'color', color: '#ffffff' }],
            },
          ],
        },
      ],
      variables: ['a'],
      warnings: [],
    });
    rt.fire('run');
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(box.id)?.color).toBe('#000000');
  });

  it('重复次数被限制，步数超限会自动停下', async () => {
    const { rt, errors } = setup({
      handlers: [
        {
          event: 'run',
          body: [
            {
              k: 'repeat',
              times: n(1e9),
              body: [{ k: 'repeat', times: n(1e9), body: [{ k: 'repeat', times: n(1e9), body: [{ k: 'change', name: 'x', delta: n(1) }] }] }],
            },
          ],
        },
      ],
      variables: [],
      warnings: [],
    });
    rt.fire('run');
    await until(() => rt.threads === 0, 100000);
    expect(errors[0]).toMatch(/步数/);
  });

  it('停止后“一直重复”不再运行，重置后恢复原状', async () => {
    const { rt, box } = setup({
      handlers: [{ event: 'run', body: [{ k: 'forever', body: [{ k: 'turn', deg: n(30) }] }] }],
      variables: [],
      warnings: [],
    });
    rt.fire('run');
    await until(() => (rt.overrides.get(box.id)?.rotation[1] ?? 0) > 60);
    rt.halt();
    await until(() => rt.threads === 0);
    const r = rt.overrides.get(box.id)!.rotation[1];
    await new Promise((res) => setTimeout(res, 20));
    expect(rt.overrides.get(box.id)!.rotation[1]).toBe(r);
    rt.reset();
    expect(rt.overrides.size).toBe(0);
    expect(rt.active).toBe(false);
  });

  it('同一段程序运行中再次点击不会重复启动；点击零件会找到父级角色', async () => {
    const { host } = makeHost();
    const rt = new Runtime(host);
    const group = createObject('group');
    const part = createObject('sphere', { parentId: group.id });
    rt.start([group, part], new Map([[group.id, { handlers: [{ event: 'click', body: [{ k: 'wait', secs: n(0.2) }] }], variables: [], warnings: [] }]]));
    expect(rt.fire('click', part.id)).toBe(1);
    expect(rt.fire('click', part.id)).toBe(0);
    await until(() => rt.threads === 0);
    expect(rt.fire('click', part.id)).toBe(1);
  });
});

describe('重新运行和嵌套角色', () => {
  it('连续满额重跑时旧程序不占名额，也不能改动或结束新一轮程序', async () => {
    const { host, errors } = makeHost();
    const rt = new Runtime(host);
    const actors = Array.from({ length: 64 }, () => createObject('box'));
    const programs = (body: Program['handlers'][number]['body']) =>
      new Map(actors.map((o) => [o.id, { handlers: [{ event: 'run' as const, body }], variables: [], warnings: [] }]));
    const waits = programs([{ k: 'wait', secs: n(1) }]);
    rt.start(actors, waits);
    expect(rt.fire('run')).toBe(64);
    await Promise.resolve();
    rt.start(actors, programs([{ k: 'color', color: '#abcdef' }]));
    expect(rt.fire('run')).toBe(64);
    rt.start(actors, waits);
    expect(rt.fire('run')).toBe(64);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rt.threads).toBe(64);
    expect(rt.overrides.size).toBe(0);
    rt.halt();
    expect(rt.threads).toBe(0);
    expect(rt.fire('run')).toBe(0);
    expect(errors).toEqual([]);
  });

  it('点击优先运行零件自己的程序，距离包含各自的父级变换', async () => {
    const { host } = makeHost();
    const rt = new Runtime(host);
    const group = createObject('group', { position: [3, 0, 0], rotation: [0, 90, 0], scale: [2, 2, 2] });
    const part = createObject('box', { parentId: group.id, position: [0, 0, 1] });
    const other = createObject('box', { position: [0, 0, 0] });
    const onClick: Program = { handlers: [{ event: 'click', body: [{ k: 'color', color: '#123456' }] }], variables: [], warnings: [] };
    rt.start([group, part, other], new Map([[group.id, onClick], [part.id, onClick]]));
    expect(rt.evalExpr({ k: 'distance', target: other.id }, { ownerId: part.id, gen: 0, vars: new Map() })).toBe(5);
    expect(rt.fire('click', part.id)).toBe(1);
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(part.id)?.color).toBe('#123456');
    expect(rt.overrides.has(group.id)).toBe(false);
  });
});
