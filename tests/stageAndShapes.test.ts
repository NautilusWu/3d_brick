import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildGeometry } from '../src/geometry/buildGeometry';
import { buildHull, hullsTouch, touchingPairsOf } from '../src/runtime/collision';
import { compileWorkspace } from '../src/blocks/compiler';
import { Runtime, type RuntimeHost } from '../src/runtime/executor';
import { createEmptyProject, createObject } from '../src/scene/factory';
import { normalizeProject } from '../src/storage/projectIO';
import { buildExportRoot } from '../src/storage/exportModel';
import { objectRegistry } from '../src/scene/registry';
import { paintSlotsFor, resolvePaintSlot } from '../src/types/scene';
import { getBackdrop } from '../src/scene/stage';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** 找到某个材质组里所有顶点的 (位置, uv) */
function capSamples(g: THREE.BufferGeometry, materialIndex: number) {
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const idx = g.index!;
  const out: { x: number; z: number; u: number; v: number }[] = [];
  for (const grp of g.groups) {
    if (grp.materialIndex !== materialIndex) continue;
    for (let i = grp.start; i < grp.start + grp.count; i++) {
      const vi = idx.getX(i);
      out.push({ x: pos.getX(vi), z: pos.getZ(vi), u: uv.getX(vi), v: uv.getY(vi) });
    }
  }
  return out;
}

describe('圆柱/圆锥的底面绘画', () => {
  it('绘画槽：圆柱有侧面+顶面+底面，圆锥有侧面+底面', () => {
    expect(paintSlotsFor('cylinder')).toEqual(['surface', 'capTop', 'capBottom']);
    expect(paintSlotsFor('cone')).toEqual(['surface', 'capBottom']);
    expect(resolvePaintSlot('cone', 'capTop')).toBe('surface');
    expect(resolvePaintSlot('box', 'capTop')).toBe('front');
    expect(resolvePaintSlot('cylinder', 'capBottom')).toBe('capBottom');
  });

  it('顶面 UV 摆正：右边 = +X，画布上方 = 后面(-Z)', () => {
    const g = buildGeometry({ kind: 'cylinder', radiusTop: 2, radiusBottom: 1, height: 1 }).geometry!;
    const top = capSamples(g, 1);
    expect(top.length).toBeGreaterThan(0);
    for (const s of top) {
      expect(s.u).toBeCloseTo(0.5 + s.x / 4, 5);
      expect(s.v).toBeCloseTo(0.5 - s.z / 4, 5);
    }
    const bottom = capSamples(g, 2);
    for (const s of bottom) {
      expect(s.u).toBeCloseTo(0.5 + s.x / 2, 5);
      expect(s.v).toBeCloseTo(0.5 + s.z / 2, 5);
    }
  });

  it('圆锥只有底面，UV 在 0~1 之内', () => {
    const g = buildGeometry({ kind: 'cone', radius: 1, height: 2 }).geometry!;
    expect(capSamples(g, 1)).toHaveLength(0);
    const bottom = capSamples(g, 2);
    expect(bottom.length).toBeGreaterThan(0);
    for (const s of bottom) {
      expect(s.u).toBeGreaterThanOrEqual(-1e-6);
      expect(s.u).toBeLessThanOrEqual(1 + 1e-6);
    }
  });

  it('读档时保留底面的画，丢掉不属于这个形状的面', () => {
    const p = createEmptyProject('t');
    const cyl = createObject('cylinder');
    cyl.faces = { surface: PNG, capTop: PNG, capBottom: PNG };
    const cone = createObject('cone');
    cone.faces = { capTop: PNG, capBottom: PNG };
    p.objects = [cyl, cone];
    const out = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(out.objects[0].faces).toEqual({ surface: PNG, capTop: PNG, capBottom: PNG });
    expect(out.objects[1].faces).toEqual({ capBottom: PNG });
  });
});

describe('更准确的碰撞检测（OBB）', () => {
  const cube = (x: number, rotY = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    m.position.set(x, 0, 0);
    m.rotation.y = rotY;
    const g = new THREE.Group();
    g.add(m);
    return g;
  };

  it('两个方块重叠时算碰到，分开时不算', () => {
    expect(hullsTouch(buildHull(cube(0))!, buildHull(cube(0.8))!)).toBe(true);
    expect(hullsTouch(buildHull(cube(0))!, buildHull(cube(1.5))!)).toBe(false);
  });

  it('斜放的方块：包围盒重叠但实际没碰到', () => {
    // 两个转了 45° 的方块，角对角放置：轴对齐包围盒会重叠，OBB 不会
    const a = cube(0, Math.PI / 4);
    const b = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    m.rotation.y = Math.PI / 4;
    m.position.set(0.7, 0, 0.7);
    b.add(m);
    const ha = buildHull(a)!;
    const hb = buildHull(b)!;
    expect(ha.aabb.intersectsBox(hb.aabb)).toBe(true);
    expect(hullsTouch(ha, hb)).toBe(false);
  });

  it('组合角色的零件之间有空隙：从空隙穿过不算碰到', () => {
    // 一个“门”：左右两根柱子，中间是空的
    const gate = new THREE.Group();
    for (const x of [-1.5, 1.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2, 0.4));
      post.position.set(x, 0, 0);
      gate.add(post);
    }
    const ball = cube(0);
    ball.scale.setScalar(0.5);
    expect(hullsTouch(buildHull(gate)!, buildHull(ball)!)).toBe(false);
    ball.position.x = 1.3;
    expect(hullsTouch(buildHull(gate)!, buildHull(ball)!)).toBe(true);
  });

  it('只有一方使用碰撞积木时保留两侧的接触，跳过无关角色对', () => {
    const hulls = [0.3, 0, 5, -0.3].map((x, i) => ({ id: String(i), hull: buildHull(cube(x))! }));
    expect(touchingPairsOf(hulls, new Set(['1']))).toEqual(new Set(['0|1', '1|3']));
    expect(touchingPairsOf(hulls, new Set())).toEqual(new Set());
    expect(touchingPairsOf(hulls)).toEqual(new Set(['0|1', '1|3', '0|3']));
  });

  it('隐藏的零件不参与碰撞；结果是排好序的角色对', () => {
    const hidden = cube(0);
    hidden.children[0].visible = false;
    expect(buildHull(hidden)).toBeNull();
    const pairs = touchingPairsOf([
      { id: 'b', hull: buildHull(cube(0))! },
      { id: 'a', hull: buildHull(cube(0.5))! },
      { id: 'c', hull: buildHull(cube(5))! },
    ]);
    expect([...pairs]).toEqual(['a|b']);
  });
});

describe('计时器、距离、指定角色的碰撞、换背景', () => {
  it('编译新积木', () => {
    const p = compileWorkspace({
      blocks: {
        blocks: [
          {
            type: 'event_run',
            next: {
              block: {
                type: 'sensing_reset_timer',
                next: {
                  block: {
                    type: 'looks_backdrop',
                    fields: { BACKDROP: 'night' },
                    next: {
                      block: {
                        type: 'variables_set',
                        fields: { VAR: { id: 'v1' } },
                        inputs: {
                          VALUE: {
                            block: {
                              type: 'math_arithmetic',
                              fields: { OP: 'ADD' },
                              inputs: {
                                A: { block: { type: 'sensing_timer' } },
                                B: { block: { type: 'sensing_distance', fields: { TARGET: 'gem' } } },
                              },
                            },
                          },
                        },
                        next: {
                          block: {
                            type: 'control_if',
                            inputs: { COND: { block: { type: 'sensing_touching', fields: { TARGET: 'gem' } } } },
                          },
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
      variables: [{ name: '分数', id: 'v1' }],
    });
    const body = p.handlers[0].body;
    expect(body[0]).toEqual({ k: 'resetTimer' });
    expect(body[1]).toEqual({ k: 'backdrop', name: 'night' });
    expect(body[2]).toEqual({
      k: 'set',
      name: '分数',
      value: { k: 'arith', op: '+', a: { k: 'timer' }, b: { k: 'distance', target: 'gem' } },
    });
    expect(body[3]).toMatchObject({ k: 'if', branches: [{ cond: { k: 'touching', target: 'gem' } }] });
    // “任何角色”和旧版没有下拉框的积木都表示碰到任何角色
    const any = compileWorkspace({
      blocks: { blocks: [{ type: 'event_run', next: { block: { type: 'control_if', inputs: { COND: { block: { type: 'sensing_touching', fields: { TARGET: '_any' } } } } } } }] },
    });
    expect(any.handlers[0].body[0]).toMatchObject({ branches: [{ cond: { k: 'touching' } }] });
    expect((any.handlers[0].body[0] as { branches: { cond: object }[] }).branches[0].cond).not.toHaveProperty('target');
  });

  it('执行：计时器、距离、碰到指定角色、换背景和重置', async () => {
    let t = 1000;
    let visual = 0;
    const touchArgs: (string | undefined)[] = [];
    const host: RuntimeHost = {
      now: () => t,
      frame: () => new Promise((r) => setTimeout(() => ((t += 100), r()), 0)),
      onVisualChange: () => visual++,
      onError: (m) => {
        throw new Error(m);
      },
      findFaceBox: () => undefined,
      isTouching: (_owner, target) => (touchArgs.push(target), target === 'gem'),
    };
    const rt = new Runtime(host);
    const me = { ...createObject('box', { position: [0, 0, 0] }), id: 'me' };
    const gem = { ...createObject('sphere', { position: [3, 0, 4] }), id: 'gem' };
    const program = {
      handlers: [
        {
          event: 'run' as const,
          body: [
            { k: 'set' as const, name: 'd', value: { k: 'distance' as const, target: 'gem' } },
            { k: 'set' as const, name: 'missing', value: { k: 'distance' as const, target: 'nobody' } },
            { k: 'set' as const, name: 'hit', value: { k: 'touching' as const, target: 'gem' } },
            { k: 'set' as const, name: 'hitAny', value: { k: 'touching' as const } },
            { k: 'backdrop' as const, name: 'space' },
            { k: 'wait' as const, secs: { k: 'num' as const, v: 1 } },
            { k: 'set' as const, name: 't1', value: { k: 'timer' as const } },
            { k: 'resetTimer' as const },
            { k: 'set' as const, name: 't2', value: { k: 'timer' as const } },
          ],
        },
      ],
      variables: [],
      warnings: [],
    };
    rt.start([me, gem], new Map([['me', program]]));
    rt.fire('run');
    await new Promise<void>((resolve) => {
      const tick = () => (rt.threads === 0 ? resolve() : setTimeout(tick, 0));
      setTimeout(tick, 0);
    });
    const vars = (rt as unknown as { ownerVars: Map<string, Map<string, number>> }).ownerVars.get('me')!;
    expect(vars.get('d')).toBe(5);
    expect(vars.get('missing')).toBe(0);
    expect(vars.get('hit')).toBe(1);
    expect(vars.get('hitAny')).toBe(0);
    expect(touchArgs).toEqual(['gem', undefined]);
    expect(vars.get('t1')).toBeGreaterThanOrEqual(1);
    expect(vars.get('t2')).toBe(0);
    expect(rt.backdrop).toBe('space');
    expect(visual).toBeGreaterThan(0);
    rt.reset();
    expect(rt.backdrop).toBeUndefined();
  });
});

describe('舞台背景', () => {
  it('保存并读回背景；不认识的背景被丢掉', () => {
    const p = createEmptyProject('t');
    p.stage = { backdrop: 'night' };
    expect(normalizeProject(JSON.parse(JSON.stringify(p))).stage).toEqual({ backdrop: 'night' });
    const bad = { ...p, stage: { backdrop: '<script>' } };
    expect(normalizeProject(bad).stage).toBeUndefined();
    expect(normalizeProject({ ...p, stage: undefined }).stage).toBeUndefined();
  });

  it('没有背景时用默认的天空', () => {
    expect(getBackdrop(undefined).id).toBe('sky');
    expect(getBackdrop('nope').id).toBe('sky');
    expect(getBackdrop('beach').ground).toBeTruthy();
  });
});

describe('导出：细线曲线变成管子', () => {
  it('带 exportLine 的细线会被换成一根管子网格', () => {
    const p = createEmptyProject('t');
    const curve = createObject('curve');
    p.objects = [curve];
    const holder = new THREE.Group();
    holder.userData.exportLine = { points: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], color: '#ff0000' };
    const thin = new THREE.Mesh(new THREE.BufferGeometry());
    thin.userData.noExport = true;
    holder.add(thin);
    const root3d = new THREE.Group();
    root3d.add(holder);
    objectRegistry.set(curve.id, root3d);
    try {
      const { root, count } = buildExportRoot(p);
      expect(count).toBe(1);
      const meshes: THREE.Mesh[] = [];
      root.traverse((c) => (c as THREE.Mesh).isMesh && meshes.push(c as THREE.Mesh));
      expect(meshes).toHaveLength(1);
      expect(meshes[0].geometry).toBeInstanceOf(THREE.TubeGeometry);
      expect((meshes[0].material as THREE.MeshStandardMaterial).color.getHexString()).toBe('ff0000');
    } finally {
      objectRegistry.delete(curve.id);
    }
  });
});
