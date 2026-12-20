import { Runtime } from '../src/runtime/executor';
import { compileWorkspace } from '../src/blocks/compiler';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SceneObject, Vec3 } from '../src/types/scene';
import {
  deleteTemplate,
  duplicateTemplate,
  instantiateTemplate,
  listTemplates,
  loadTemplate,
  normalizeTemplate,
  raceSignals,
  renameTemplate,
  rootOfTemplate,
  saveTemplate,
  templateFromSelection,
  type Template,
} from '../src/templates/template';
import { BUILTIN_TEMPLATES, castleTemplate, chickenTemplate, monsterTemplate } from '../src/templates/builtin';
import { insertTemplate, replaceSelectedWith, saveSelectionAsTemplate, updateEditingTemplate } from '../src/templates/actions';
import { createEmptyProject, createObject, descendantIds, MAX_OBJECTS } from '../src/scene/factory';
import { worldTransformOf } from '../src/scene/transforms';
import { footprintRadius } from '../src/scene/footprint';
import { getState, loadProject, store, undo } from '../src/scene/store';
import { buildGeometry, isLowPoly } from '../src/geometry/buildGeometry';

/* 在 Node 里模拟浏览器的 localStorage */
class MemoryStorage {
  data = new Map<string, string>();
  quota = Infinity;
  failIndex = false;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (v.length > this.quota || (this.failIndex && k === 'shapecraft:templates')) throw new Error('QuotaExceededError');
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
    this.failIndex = false;
  }
}
const storage = new MemoryStorage();
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = storage;

const close3 = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));
const names = (t: Template) => t.objects.map((o) => o.name);
const byName = (t: Template, name: string) => t.objects.find((o) => o.name === name)!;

/** 检查结构：只有一个根，所有父级都存在且是组合 */
function checkStructure(objects: SceneObject[]) {
  const ids = new Set(objects.map((o) => o.id));
  expect(ids.size).toBe(objects.length);
  expect(objects.filter((o) => !o.parentId)).toHaveLength(1);
  for (const o of objects) {
    if (!o.parentId) continue;
    expect(ids.has(o.parentId)).toBe(true);
    expect(objects.find((p) => p.id === o.parentId)!.kind).toBe('group');
  }
}

/** 一种不依赖 id 的“形状指纹”：父级名字 + 名字 + 参数 + 变换 + 颜色 + 材质 */
function fingerprint(objects: SceneObject[]) {
  const byId = new Map(objects.map((o) => [o.id, o]));
  return objects
    .map((o) =>
      JSON.stringify([o.parentId ? byId.get(o.parentId)!.name : null, o.name, o.kind, o.params, o.rotation, o.scale, o.color, o.material, o.parentId ? o.position : o.position[1], o.faces ?? null]),
    )
    .sort();
}

describe('内置模板', () => {
  it('每个内置模板结构正确，能通过校验，不超过物体上限', () => {
    for (const entry of BUILTIN_TEMPLATES) {
      const t = entry.create();
      checkStructure(t.objects);
      expect(t.objects.length).toBeLessThanOrEqual(MAX_OBJECTS / 3); // 一个场景至少能放 3 份
      const root = rootOfTemplate(t);
      expect(root.position[0]).toBe(0);
      expect(root.position[2]).toBe(0);
      const n = normalizeTemplate(JSON.parse(JSON.stringify(t)));
      expect(fingerprint(n.objects)).toEqual(fingerprint(t.objects));
      // 每个零件都能生成几何体
      for (const o of t.objects) if (o.kind !== 'group') expect(buildGeometry(o.params).geometry ?? buildGeometry(o.params).linePoints).toBeTruthy();
    }
  });

  it('城堡：城墙、城门、塔楼、主建筑、屋顶、装饰都是独立可编辑的零件', () => {
    const t = castleTemplate();
    const root = rootOfTemplate(t);
    const top = t.objects.filter((o) => o.parentId === root.id).map((o) => o.name);
    expect(top).toEqual(expect.arrayContaining(['城墙', '城门', '塔楼', '主建筑', '装饰']));
    expect(names(t).filter((n) => n.endsWith('塔楼'))).toHaveLength(5); // “塔楼”组 + 4 座塔楼
    expect(names(t)).toEqual(expect.arrayContaining(['屋顶', '塔顶', '旗子', '城垛', '大门']));
    expect(t.objects.length).toBeGreaterThan(20);
  });

  it('怪兽：头、身体、手臂、腿、尾巴、角、翅膀', () => {
    const t = monsterTemplate();
    expect(names(t)).toEqual(expect.arrayContaining(['怪兽', '头', '身体', '左臂', '右臂', '左腿', '右腿', '尾巴', '角', '左翅膀', '右翅膀']));
    // 手臂是组合：手臂 + 手，保持层级
    const arm = byName(t, '左臂');
    expect(arm.kind).toBe('group');
    expect(t.objects.filter((o) => o.parentId === arm.id).map((o) => o.name)).toEqual(['手臂', '手']);
  });

  it('小鸡：低多边形、黄色身体、橙色嘴和脚、黑眼睛、左右翅膀独立', () => {
    const t = chickenTemplate();
    expect(names(t)).toEqual(expect.arrayContaining(['小鸡', '身体', '头部', '头', '左眼', '右眼', '嘴巴', '左翅膀', '右翅膀', '左脚', '右脚', '尾巴', '鸡冠']));
    const body = byName(t, '身体');
    expect(body.color).toBe('#ffd43b');
    expect(isLowPoly(body.params)).toBe(true);
    expect(byName(t, '嘴巴').color).toBe('#ff922b');
    expect(byName(t, '脚掌').color).toBe('#ff922b');
    expect(byName(t, '左眼').color).toBe('#212529');
    // 眼睛、嘴巴、鸡冠都在“头部”组合里：移动头部时一起动
    const head = byName(t, '头部');
    const headParts = new Set(descendantIds(t.objects, head.id).map((id) => t.objects.find((o) => o.id === id)!.name));
    for (const n of ['头', '左眼', '右眼', '嘴巴', '鸡冠']) expect(headParts.has(n)).toBe(true);
    // 左右翅膀是两个独立物体，角度可以分别调整
    const l = byName(t, '左翅膀');
    const r = byName(t, '右翅膀');
    expect(l.id).not.toBe(r.id);
    expect(l.parentId).toBe(rootOfTemplate(t).id);
    expect(l.rotation[2]).toBe(-r.rotation[2]);
  });
});

describe('生成模板 / 放进场景', () => {
  it('放进场景：全部是新 id，层级和相对位置不变，根放到指定位置', () => {
    const t = chickenTemplate();
    const a = instantiateTemplate(t, [4, -2]);
    const b = instantiateTemplate(t, [0, 0]);
    checkStructure(a);
    const oldIds = new Set(t.objects.map((o) => o.id));
    expect(a.some((o) => oldIds.has(o.id))).toBe(false);
    expect(a.some((o) => b.some((x) => x.id === o.id))).toBe(false); // 多次放入不会冲突
    const root = a.find((o) => !o.parentId)!;
    expect(root.position).toEqual([4, 0, -2]);
    expect(fingerprint(a)).toEqual(fingerprint(t.objects));
  });

  it('把组合里的一个零件保存为模板：换算成世界坐标，看起来和场景里一样', () => {
    const group = createObject('group', { position: [3, 0, 0], rotation: [0, 90, 0] });
    const part = createObject('box', { parentId: group.id, position: [1, 2, 0], rotation: [0, 0, 20], color: '#ff0000' });
    const objects = [group, part];
    const t = templateFromSelection(objects, [part.id], '小方块');
    expect(t.objects).toHaveLength(1);
    const r = t.objects[0];
    expect(r.parentId).toBeNull();
    expect(r.position[0]).toBe(0);
    expect(r.position[2]).toBe(0);
    expect(r.position[1]).toBeCloseTo(2, 3);
    close3(r.rotation, worldTransformOf(objects, part.id).rotation);
    expect(r.color).toBe('#ff0000');
  });

  it('多选保存：自动套一个组合，组合内的相对位置不变，零件的子物体一起保存', () => {
    const m = monsterTemplate();
    const placed = instantiateTemplate(m, [10, 10]);
    const ball = createObject('sphere', { position: [12, 1, 10] });
    const objects = [...placed, ball];
    const monsterRoot = placed.find((o) => !o.parentId)!;
    const t = templateFromSelection(objects, [monsterRoot.id, ball.id], '怪兽和球');
    checkStructure(t.objects);
    expect(t.objects).toHaveLength(placed.length + 2);
    const root = rootOfTemplate(t);
    expect(root.kind).toBe('group');
    const kids = t.objects.filter((o) => o.parentId === root.id);
    expect(kids).toHaveLength(2);
    const mm = kids.find((k) => k.name === '怪兽')!;
    const bb = kids.find((k) => k.kind === 'sphere')!;
    // 两者的相对位置：球在怪兽右边 2 格、高 1 格
    expect(bb.position[0] - mm.position[0]).toBeCloseTo(2, 3);
    expect(bb.position[1] - mm.position[1]).toBeCloseTo(1, 3);
  });

  it('同时选中组合和它的零件：零件不会被保存两次', () => {
    const t = chickenTemplate();
    const placed = instantiateTemplate(t);
    const root = placed.find((o) => !o.parentId)!;
    const wing = placed.find((o) => o.name === '左翅膀')!;
    const saved = templateFromSelection(placed, [root.id, wing.id], 'x');
    expect(saved.objects).toHaveLength(placed.length);
  });

  it('接近上限的多选只遍历一次层级，支持父级在最后的组合和重复选中', () => {
    const parent = createObject('group', { position: [8, 1, -3], rotation: [0, 90, 0], scale: [2, 2, 2] });
    const parts = Array.from({ length: MAX_OBJECTS - 1 }, (_, i) =>
      createObject('box', { parentId: parent.id, position: [i / 10, 1, 0] }),
    );
    const saved = templateFromSelection([...parts, parent], [parts[0].id, ...parts.map((p) => p.id)], '大组合');
    expect(saved.objects).toHaveLength(MAX_OBJECTS);
    const [root, first] = saved.objects;
    const last = saved.objects[saved.objects.length - 1];
    expect(saved.objects.slice(1).every((o) => o.parentId === root.id)).toBe(true);
    close3(first.position, [0, 3, (parts.length - 1) / 10]);
    close3(last.position, [0, 3, -(parts.length - 1) / 10]);
    close3(last.scale, [2, 2, 2]);
    expect(parts[0].parentId).toBe(parent.id);
  });

  it('没有选中物体时报错；坏的模板数据报错或被修复', () => {
    expect(() => templateFromSelection([], [], 'x')).toThrow();
    expect(() => normalizeTemplate({ app: 'other', objects: [] })).toThrow();
    expect(() => normalizeTemplate({ app: 'shapecraft-template', objects: [] })).toThrow();
    // 两个根 → 自动套一个组合
    const a = createObject('box');
    const b = createObject('sphere');
    const fixed = normalizeTemplate({ app: 'shapecraft-template', name: '两个', objects: [a, b] });
    checkStructure(fixed.objects);
    expect(fixed.objects).toHaveLength(3);
  });
});

describe('我的模板：保存、读取、改名、复制、删除', () => {
  beforeEach(() => {
    storage.clear();
    storage.quota = Infinity;
  });

  it('保存后重新读取：几何、材质、变换、层级、绘画完全一样', () => {
    const t = monsterTemplate();
    byName(t, '身体').material = { roughness: 0.2, metalness: 0.8, opacity: 0.7 };
    byName(t, '头').faces = { front: 'data:image/png;base64,AAAA' };
    expect(saveTemplate(t)).toBeNull();
    const back = loadTemplate(t.id);
    expect(back.name).toBe('怪兽');
    expect(back.objects).toEqual(t.objects);
    expect(listTemplates().map((x) => x.id)).toEqual([t.id]);
  });

  it('改名、复制、删除', () => {
    const t = chickenTemplate();
    saveTemplate(t);
    expect(renameTemplate(t.id, '  黄色小鸡  ')).toBeNull();
    expect(loadTemplate(t.id).name).toBe('黄色小鸡');
    const copy = duplicateTemplate(t.id);
    expect(copy.id).not.toBe(t.id);
    expect(copy.name).toBe('黄色小鸡 副本');
    expect(listTemplates()).toHaveLength(2);
    deleteTemplate(t.id);
    expect(listTemplates().map((x) => x.id)).toEqual([copy.id]);
    expect(() => loadTemplate(t.id)).toThrow();
  });

  it('存储空间满了时给出提示，不会崩溃', () => {
    storage.quota = 100;
    expect(saveTemplate(castleTemplate())).toMatch(/存储空间满了/);
    expect(listTemplates()).toHaveLength(0);
  });

  it('列表写入失败时新建、覆盖和删除都报告失败，原模板和列表保持原样', () => {
    const original = chickenTemplate();
    expect(saveTemplate(original)).toBeNull();
    const before = new Map(storage.data);
    storage.failIndex = true;
    expect(saveTemplate(monsterTemplate())).toMatch(/无法保存/);
    expect(storage.data).toEqual(before);
    expect(renameTemplate(original.id, '新名字')).toMatch(/无法保存/);
    expect(storage.data).toEqual(before);
    expect(() => deleteTemplate(original.id)).toThrow(/无法删除/);
    expect(storage.data).toEqual(before);
    expect(loadTemplate(original.id).name).toBe(original.name);
  });

  it('损坏的索引不会让列表崩溃', () => {
    storage.setItem('shapecraft:templates', '{不是 JSON');
    expect(listTemplates()).toEqual([]);
  });
});

/* ---------------------------- 场景操作（store） ---------------------------- */

function loadScene(objects: SceneObject[]) {
  const p = createEmptyProject('t');
  p.objects = objects;
  loadProject(p);
  store.set({ runState: 'idle', mode: 'build', editingTemplate: null });
}

describe('模板与场景', () => {
  beforeEach(() => storage.clear());

  it('放入模板不会改动场景里已有的物体；可以撤销', () => {
    const existing = [createObject('box', { position: [0, 0.5, 0] }), createObject('sphere', { position: [3, 0.6, 0] })];
    loadScene(existing);
    const before = getState().project.objects;
    const rootId = insertTemplate(castleTemplate())!;
    const after = getState().project.objects;
    expect(after.slice(0, 2)).toEqual(before); // 原来的物体完全没变
    expect(after.length).toBe(before.length + castleTemplate().objects.length);
    expect(getState().selectedIds).toEqual([rootId]);
    // 放在空地上，不和已有物体重叠
    const root = after.find((o) => o.id === rootId)!;
    expect(Math.hypot(root.position[0], root.position[2])).toBeGreaterThan(3);
    undo();
    expect(getState().project.objects).toEqual(before);
  });

  it('放入的模板不会和城堡这样的大模型叠在一起', () => {
    loadScene([]);
    const castleId = insertTemplate(castleTemplate())!;
    const monsterId = insertTemplate(monsterTemplate())!;
    const chickId = insertTemplate(chickenTemplate())!;
    const objs = getState().project.objects;
    const pos = (id: string) => objs.find((o) => o.id === id)!.position;
    const dist = (a: string, b: string) => Math.hypot(pos(a)[0] - pos(b)[0], pos(a)[2] - pos(b)[2]);
    const rc = footprintRadius(objs, castleId);
    expect(rc).toBeGreaterThan(3.5);
    expect(dist(castleId, monsterId)).toBeGreaterThan(rc + footprintRadius(objs, monsterId));
    expect(dist(castleId, chickId)).toBeGreaterThan(rc + footprintRadius(objs, chickId));
    expect(dist(monsterId, chickId)).toBeGreaterThan(footprintRadius(objs, monsterId) + footprintRadius(objs, chickId));
  });

  it('同一个模板可以放很多次（例如多只小鸡）', () => {
    loadScene([]);
    insertTemplate(chickenTemplate());
    insertTemplate(chickenTemplate());
    const roots = getState().project.objects.filter((o) => !o.parentId);
    expect(roots).toHaveLength(2);
    expect(roots[0].position).not.toEqual(roots[1].position);
    checkStructure(getState().project.objects.filter((o) => o.id === roots[0].id || descendantIds(getState().project.objects, roots[0].id).includes(o.id)));
  });

  it('超过物体上限时拒绝放入', () => {
    const many = Array.from({ length: MAX_OBJECTS - 5 }, () => createObject('box'));
    loadScene(many);
    expect(insertTemplate(castleTemplate())).toBeNull();
    expect(getState().project.objects).toHaveLength(MAX_OBJECTS - 5);
  });

  it('替换零件：新零件在原来的位置、朝向和组合里，旧零件（连同子零件）被删除', () => {
    loadScene([]);
    insertTemplate(monsterTemplate());
    const objs = getState().project.objects;
    const tail = objs.find((o) => o.name === '尾巴')!;
    store.set({ selectedIds: [tail.id] });
    const curly = BUILTIN_TEMPLATES.find((t) => t.id === 'curly-tail')!.create();
    const newId = replaceSelectedWith(curly)!;
    const after = getState().project.objects;
    expect(after.find((o) => o.id === tail.id)).toBeUndefined();
    const n = after.find((o) => o.id === newId)!;
    expect(n.name).toBe('卷尾巴');
    expect(n.parentId).toBe(tail.parentId);
    expect(n.position).toEqual(tail.position);
    expect(n.rotation).toEqual(tail.rotation);
    expect(after).toHaveLength(objs.length);
    // 替换一个组合零件（手臂 = 手臂 + 手）
    const arm = after.find((o) => o.name === '左臂')!;
    store.set({ selectedIds: [arm.id] });
    replaceSelectedWith(BUILTIN_TEMPLATES.find((t) => t.id === 'monster-wing')!.create());
    const after2 = getState().project.objects;
    expect(after2.find((o) => o.id === arm.id)).toBeUndefined();
    expect(after2.filter((o) => o.parentId === arm.id)).toHaveLength(0);
    expect(after2).toHaveLength(after.length - 2);
  });

  it('自定义组合：保存为模板 → 重新放入，几何、材质、坐标和层级都正确恢复', () => {
    loadScene([]);
    const rootId = insertTemplate(chickenTemplate())!;
    // 改一改：左翅膀抬起来、换颜色
    const wing = getState().project.objects.find((o) => o.name === '左翅膀')!;
    store.set({
      project: {
        ...getState().project,
        objects: getState().project.objects.map((o) => (o.id === wing.id ? { ...o, rotation: [0, 0, 60] as Vec3, color: '#ff00ff' } : o)),
      },
    });
    const sceneObjects = getState().project.objects;
    store.set({ selectedIds: [rootId] });
    const t = saveSelectionAsTemplate('我的小鸡', '🐤')!;
    expect(listTemplates().map((x) => x.name)).toEqual(['我的小鸡']);

    loadScene([]);
    const newRoot = insertTemplate(loadTemplate(t.id))!;
    const placed = getState().project.objects;
    expect(fingerprint(placed)).toEqual(fingerprint(sceneObjects));
    const w = placed.find((o) => o.name === '左翅膀')!;
    expect(w.rotation).toEqual([0, 0, 60]);
    expect(w.color).toBe('#ff00ff');
    // 每个零件相对根的世界位置都和保存前一样
    const oldRoot = sceneObjects.find((o) => o.id === rootId)!;
    const nr = placed.find((o) => o.id === newRoot)!;
    const path = (list: SceneObject[], o: SceneObject): string => {
      const parent = o.parentId ? list.find((x) => x.id === o.parentId) : undefined;
      return (parent ? path(list, parent) + '/' : '') + o.name + JSON.stringify(o.params);
    };
    for (const o of placed) {
      const twins = sceneObjects.filter((x) => path(sceneObjects, x) === path(placed, o));
      expect(twins).toHaveLength(1);
      const twin = twins[0];
      const a = worldTransformOf(placed, o.id).position;
      const b = worldTransformOf(sceneObjects, twin.id).position;
      close3([a[0] - nr.position[0], a[1], a[2] - nr.position[2]], [b[0] - oldRoot.position[0], b[1], b[2] - oldRoot.position[2]]);
    }
  });

  it('编辑我的模板：放进场景修改后更新，模板 id 不变', () => {
    loadScene([]);
    const t = chickenTemplate();
    t.id = 'tpl-edit';
    saveTemplate(t);
    const rootId = insertTemplate(loadTemplate('tpl-edit'))!;
    store.set({ editingTemplate: { templateId: 'tpl-edit', rootId } });
    const beak = getState().project.objects.find((o) => o.name === '嘴巴')!;
    store.set({
      project: { ...getState().project, objects: getState().project.objects.map((o) => (o.id === beak.id ? { ...o, color: '#000000' } : o)) },
    });
    expect(updateEditingTemplate()).toBe(true);
    const back = loadTemplate('tpl-edit');
    expect(back.objects.find((o) => o.name === '嘴巴')!.color).toBe('#000000');
    expect(listTemplates()).toHaveLength(1);
  });
});

describe('赛车模板', () => {
  it('识别自动发车灯，赛车和赛道在旋转缩放的副本里能跑完一圈', async () => {
    const track = createObject('group', { position: [3, 0, 2], rotation: [0, 90, 0] });
    const road = createObject('polyline', {
      parentId: track.id, position: [0, 0, 1],
      params: { kind: 'polyline', closed: true, thickness: 0.1, points: [[0, 0, 0], [3, 1, 0], [3, 0, 3], [0, 0, 3]] },
    });
    const drive = { type: 'motion_drive_lap', fields: { ROUTE: road.id, TERRAIN: 'TRUE' } };
    const repeat = { type: 'control_repeat', inputs: {
      TIMES: { shadow: { type: 'math_number', fields: { NUM: 1 } } }, DO: { block: drive },
    } };
    const car = createObject('box', {
      position: [4, 0.05, 2],
      script: { workspace: { blocks: { blocks: [{ type: 'event_message', fields: { MSG: '绿灯' }, next: { block: repeat } }] } } },
    });
    const light = createObject('box', { script: { workspace: { blocks: { blocks: [
      { type: 'event_run', next: { block: { type: 'event_broadcast', fields: { MSG: '绿灯' } } } },
    ] } } } });
    const objects = [track, road, car, light];
    const ids = [track.id, car.id];
    expect(raceSignals(objects, ids)).toEqual([light]);
    expect(raceSignals(objects, [car.id])).toEqual([]);
    ids.push(light.id);
    expect(raceSignals(objects, ids)).toEqual([]);
    const template = templateFromSelection(objects, ids, '赛车');
    const copy = instantiateTemplate(normalizeTemplate(template), [20, 30]);
    const root = rootOfTemplate({ objects: copy });
    root.rotation = [12, 37, 0];
    root.scale = [0.5, 1.5, 2];
    const copyCar = copy.find((o) => o.script && o.position[1] === 0.05)!;
    const programs = new Map(copy.filter((o) => o.script).map((o) => [o.id, compileWorkspace(o.script!.workspace)]));
    const errors: string[] = [];
    let time = 0;
    let highest = 0;
    const rt: Runtime = new Runtime({
      now: () => time,
      frame: async () => {
        time += 100;
        highest = Math.max(highest, rt.positionOf(copyCar.id)[1]);
      },
      onError: (m) => errors.push(m), onVisualChange: () => {}, findFaceBox: () => undefined,
    });
    rt.start(copy, programs);
    rt.fire('run');
    for (let i = 0; i < 2000 && rt.threads; i++) await Promise.resolve();
    expect(rt.threads).toBe(0);
    expect(errors).toEqual([]);
    expect(highest).toBeGreaterThan(1);
    rt.positionOf(copyCar.id).forEach((x, i) => expect(x).toBeCloseTo(copyCar.position[i], 6));
  });
});
