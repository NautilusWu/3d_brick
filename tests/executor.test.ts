import { describe, expect, it } from 'vitest';
import { Runtime, type RuntimeHost } from '../src/runtime/executor';
import type { Program } from '../src/runtime/program';
import type { SceneObject } from '../src/types/scene';
import { createObject } from '../src/scene/factory';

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
