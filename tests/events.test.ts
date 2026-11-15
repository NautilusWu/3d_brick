import { describe, expect, it } from 'vitest';
import { compileWorkspace } from '../src/blocks/compiler';
import { Runtime, type RuntimeHost } from '../src/runtime/executor';
import { normalizeKey, type Program } from '../src/runtime/program';
import { createObject } from '../src/scene/factory';

const num = (v: number) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const n = (v: number) => ({ k: 'num' as const, v });

function makeHost(extra: Partial<RuntimeHost> = {}) {
  let t = 0;
  const sounds: string[] = [];
  let stopped = 0;
  const host: RuntimeHost = {
    now: () => t,
    frame: () => new Promise((r) => setTimeout(() => ((t += 50), r()), 0)),
    onVisualChange: () => {},
    onError: () => {},
    findFaceBox: (id) => id,
    playSound: (s) => sounds.push(s),
    onStopAll: () => stopped++,
    ...extra,
  };
  return { host, sounds, stopped: () => stopped };
}
const until = async (cond: () => boolean, max = 3000) => {
  for (let i = 0; i < max && !cond(); i++) await new Promise((r) => setTimeout(r, 0));
};

describe('新的事件积木：编译', () => {
  it('按键、消息、碰撞事件带上参数', () => {
    const p = compileWorkspace({
      blocks: {
        blocks: [
          { type: 'event_key', fields: { KEY: 'up' }, next: { block: { type: 'motion_forward', inputs: { STEPS: num(1) } } } },
          { type: 'event_message', fields: { MSG: '  胜利  ' } },
          { type: 'event_touch', next: { block: { type: 'sound_play', fields: { SOUND: 'tada' } } } },
        ],
      },
    });
    expect(p.handlers.map((h) => [h.event, h.arg])).toEqual([
      ['key', 'up'],
      ['message', '胜利'],
      ['touch', undefined],
    ]);
    expect(p.handlers[2].body).toEqual([{ k: 'sound', name: 'tada' }]);
  });

  it('广播、说话、侦测、停止全部', () => {
    const p = compileWorkspace({
      blocks: {
        blocks: [
          {
            type: 'event_run',
            next: {
              block: {
                type: 'event_broadcast',
                fields: { MSG: '开始' },
                next: {
                  block: {
                    type: 'looks_say_for',
                    fields: { TEXT: 'x'.repeat(200) },
                    inputs: { SECS: num(2) },
                    next: {
                      block: {
                        type: 'control_if',
                        inputs: {
                          COND: { block: { type: 'sensing_key', fields: { KEY: 'space' } } },
                          DO: { block: { type: 'control_stop' } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    });
    const body = p.handlers[0].body;
    expect(body[0]).toEqual({ k: 'broadcast', name: '开始' });
    expect(body[1]).toMatchObject({ k: 'say', secs: { k: 'num', v: 2 } });
    expect((body[1] as { text: string }).text.length).toBe(60); // 文字长度有上限
    expect(body[2]).toMatchObject({ k: 'if', branches: [{ cond: { k: 'keyDown', key: 'space' }, body: [{ k: 'stopAll' }] }] });
  });

  it('键名统一', () => {
    expect(normalizeKey(' ')).toBe('space');
    expect(normalizeKey('ArrowLeft')).toBe('left');
    expect(normalizeKey('W')).toBe('w');
  });
});

describe('新的事件积木：执行', () => {
  const box = () => createObject('box', { position: [0, 0.5, 0] });

  it('按键事件只触发对应的键，“任意键”都能触发', async () => {
    const { host } = makeHost();
    const rt = new Runtime(host);
    const a = box();
    const prog: Program = {
      handlers: [
        { event: 'key', arg: 'up', body: [{ k: 'forward', dist: n(1) }] },
        { event: 'key', arg: 'any', body: [{ k: 'color', color: '#000000' }] },
      ],
      variables: [],
      warnings: [],
    };
    rt.start([a], new Map([[a.id, prog]]));
    expect(rt.fire('key', undefined, 'left')).toBe(1); // 只有“任意键”
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(a.id)?.position[2]).toBe(0);
    expect(rt.fire('key', undefined, 'up')).toBe(2); // “↑”和“任意键”都会触发
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(a.id)?.position[2]).toBeCloseTo(1);
  });

  it('广播会启动所有收到同名消息的程序', async () => {
    const { host } = makeHost();
    const rt = new Runtime(host);
    const a = box();
    const b = box();
    rt.start(
      [a, b],
      new Map([
        [a.id, { handlers: [{ event: 'run', body: [{ k: 'broadcast', name: '跳' }] }], variables: [], warnings: [] }],
        [
          b.id,
          {
            handlers: [
              { event: 'message', arg: '跳', body: [{ k: 'color', color: '#ff0000' }] },
              { event: 'message', arg: '别的', body: [{ k: 'color', color: '#00ff00' }] },
            ],
            variables: [],
            warnings: [],
          },
        ],
      ]),
    );
    rt.fire('run');
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(b.id)?.color).toBe('#ff0000');
  });

  it('说话气泡按时收起；声音交给宿主播放', async () => {
    const { host, sounds } = makeHost();
    const rt = new Runtime(host);
    const a = box();
    rt.start(
      [a],
      new Map([
        [
          a.id,
          {
            handlers: [{ event: 'run', body: [{ k: 'sound', name: 'ding' }, { k: 'say', text: '你好', secs: n(0.2) }] }],
            variables: [],
            warnings: [],
          },
        ],
      ]),
    );
    rt.fire('run');
    await until(() => rt.overrides.get(a.id)?.say === '你好');
    expect(sounds).toEqual(['ding']);
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(a.id)?.say).toBeUndefined();
  });

  it('侦测：按键和碰撞来自宿主；停止全部会停下所有程序', async () => {
    const touching = new Set<string>();
    const { host, stopped } = makeHost({ isKeyDown: (k) => k === 'space', isTouching: (id) => touching.has(id) });
    const rt = new Runtime(host);
    const a = box();
    touching.add(a.id);
    rt.start(
      [a],
      new Map([
        [
          a.id,
          {
            handlers: [
              {
                event: 'run',
                body: [
                  {
                    k: 'if',
                    branches: [{ cond: { k: 'logic', op: 'and', a: { k: 'keyDown', key: 'space' }, b: { k: 'touching' } }, body: [{ k: 'color', color: '#123456' }] }],
                    otherwise: null,
                  },
                  { k: 'stopAll' },
                  { k: 'color', color: '#ffffff' },
                ],
              },
              { event: 'run', body: [{ k: 'forever', body: [{ k: 'turn', deg: n(10) }] }] },
            ],
            variables: [],
            warnings: [],
          },
        ],
      ]),
    );
    rt.fire('run');
    await until(() => rt.threads === 0);
    expect(rt.overrides.get(a.id)?.color).toBe('#123456'); // 停止后面的积木没有执行
    expect(stopped()).toBe(1);
    expect(rt.threads).toBe(0); // “一直重复”也停下了
  });
});
