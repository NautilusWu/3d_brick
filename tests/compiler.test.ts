import { describe, expect, it } from 'vitest';
import { compileWorkspace } from '../src/blocks/compiler';
import { LIMITS } from '../src/runtime/program';

const num = (v: number) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });

describe('积木 → 结构化指令', () => {
  it('编译“点击角色 → 跳跃 → 切换表情”', () => {
    const ws = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'event_click',
            next: {
              block: {
                type: 'motion_jump',
                inputs: { HEIGHT: num(2) },
                next: { block: { type: 'looks_expression', fields: { EXPR: 'preset:happy' } } },
              },
            },
          },
        ],
      },
    };
    const p = compileWorkspace(ws);
    expect(p.handlers).toEqual([
      {
        event: 'click',
        body: [
          { k: 'jump', height: { k: 'num', v: 2 } },
          { k: 'expression', name: 'preset:happy' },
        ],
      },
    ]);
  });

  it('不在事件下面的积木不会运行', () => {
    const p = compileWorkspace({ blocks: { blocks: [{ type: 'motion_jump', inputs: { HEIGHT: num(1) } }] } });
    expect(p.handlers).toHaveLength(0);
  });

  it('循环、条件、变量与运算', () => {
    const ws = {
      variables: [{ name: '分数', id: 'v1' }],
      blocks: {
        blocks: [
          {
            type: 'event_run',
            next: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'v1' } },
                inputs: { VALUE: num(0) },
                next: {
                  block: {
                    type: 'control_repeat',
                    inputs: {
                      TIMES: num(3),
                      DO: {
                        block: {
                          type: 'math_change',
                          fields: { VAR: { id: 'v1' } },
                          inputs: { DELTA: num(1) },
                        },
                      },
                    },
                    next: {
                      block: {
                        type: 'control_if_else',
                        inputs: {
                          COND: {
                            block: {
                              type: 'logic_compare',
                              fields: { OP: 'GT' },
                              inputs: {
                                A: { block: { type: 'variables_get', fields: { VAR: { id: 'v1' } } } },
                                B: num(2),
                              },
                            },
                          },
                          DO: { block: { type: 'looks_color', fields: { COLOR: '#ff6b6b' } } },
                          ELSE: { block: { type: 'looks_hide' } },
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
    };
    const p = compileWorkspace(ws);
    expect(p.variables).toEqual(['分数']);
    const body = p.handlers[0].body;
    expect(body[0]).toEqual({ k: 'set', name: '分数', value: { k: 'num', v: 0 } });
    expect(body[1]).toMatchObject({ k: 'repeat', body: [{ k: 'change', name: '分数' }] });
    expect(body[2]).toMatchObject({
      k: 'if',
      branches: [{ cond: { k: 'cmp', op: '>' }, body: [{ k: 'color' }] }],
      otherwise: [{ k: 'visible', visible: false }],
    });
  });

  it('未知积木只给出警告', () => {
    const p = compileWorkspace({ blocks: { blocks: [{ type: 'event_run', next: { block: { type: 'js_eval' } } }] } });
    expect(p.handlers[0].body).toEqual([]);
    expect(p.warnings[0]).toMatch(/js_eval/);
  });

  it('积木数量有上限', () => {
    let chain: Record<string, unknown> | undefined;
    for (let i = 0; i < LIMITS.maxBlocks + 5; i++) chain = { type: 'looks_show', next: chain ? { block: chain } : undefined };
    expect(() => compileWorkspace({ blocks: { blocks: [{ type: 'event_run', next: { block: chain } }] } })).toThrow(/太多/);
  });

  it('空数据不会崩溃', () => {
    expect(compileWorkspace(undefined).handlers).toEqual([]);
    expect(compileWorkspace({}).handlers).toEqual([]);
  });
});

it('只有启用的碰撞事件或条件才启动碰撞检测，包括循环内的条件', () => {
  const compile = (...blocks: unknown[]) => compileWorkspace({ blocks: { blocks } }).usesTouch;
  const cond = { type: 'logic_negate', inputs: { BOOL: { block: { type: 'sensing_touching' } } } };
  const branch = { type: 'control_if', inputs: { COND: { block: cond } } };
  const loop = { type: 'control_forever', inputs: { DO: { block: branch } } };
  expect(compile({ type: 'event_run', next: { block: loop } })).toBe(true);
  expect(compile({ type: 'event_touch' })).toBe(true);
  expect(compile({ type: 'event_touch', enabled: false }, branch)).toBe(false);
  expect(compile({ type: 'event_run', next: { block: { type: 'motion_drive_lap' } } })).toBe(false);
});
