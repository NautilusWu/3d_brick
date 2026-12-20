import { tr } from '../i18n/language';
import type { SceneObject, Vec3 } from '../types/scene';
import { createObject, indexChildren, MAX_OBJECTS, subtreeIds, uid } from '../scene/factory';
import { centroid, fromMatrix, round3, toMatrix, type TRS } from '../scene/transforms';
import { normalizeProject } from '../storage/projectIO';
import { footprintRadius } from '../scene/footprint';
import { compileWorkspace } from '../blocks/compiler';
import type { Stmt } from '../runtime/program';
import { remapObjectReferences } from '../blocks/objectReferences';

/**
 * 模板：一组可以反复放进场景的物体（带层级、几何参数、材质、变换、绘画和程序）。
 *
 * 数据约定：
 * - objects 里恰好有一个“根”（parentId 为 null），其余物体都挂在它下面；
 * - 根的 x、z 位置保存为 0（放进场景时再决定放在哪），y 保留（离地高度）；
 * - 子物体保存的都是相对父级的局部变换，所以放到任何地方、任何次数，内部结构都不变。
 */
export const TEMPLATE_VERSION = 1;

export interface Template {
  version: number;
  app: 'shapecraft-template';
  id: string;
  name: string;
  emoji: string;
  createdAt: number;
  updatedAt: number;
  objects: SceneObject[];
}

export interface TemplateInfo {
  id: string;
  name: string;
  emoji: string;
  updatedAt: number;
  objectCount: number;
}

export const rootOfTemplate = (t: Pick<Template, 'objects'>): SceneObject => t.objects.find((o) => !o.parentId)!;

function* actionsIn(body: Stmt[]): Generator<Stmt> {
  for (const s of body) {
    yield s;
    if (s.k === 'repeat' || s.k === 'forever') yield* actionsIn(s.body);
    if (s.k === 'if') {
      for (const branch of s.branches) yield* actionsIn(branch.body);
      if (s.otherwise) yield* actionsIn(s.otherwise);
    }
  }
}

/** 同时选中赛车和赛道时，提示把选区外唯一的自动发车信号一起带走。 */
export function raceSignals(objects: SceneObject[], selected: string[]): SceneObject[] {
  const included = subtreeIds(objects, selected);
  const messages = new Set<string>();
  const senders = new Map<string, Set<SceneObject>>();
  for (const obj of objects) {
    if (!obj.script?.workspace) continue;
    let handlers;
    try {
      handlers = compileWorkspace(obj.script.workspace).handlers;
    } catch {
      continue; // 无法编译的程序不应阻止保存模型
    }
    for (const h of handlers) {
      for (const s of actionsIn(h.body)) {
        if (h.event === 'message' && h.arg && included.has(obj.id) && s.k === 'driveLap' && included.has(s.route)) {
          messages.add(h.arg);
        }
        if (h.event === 'run' && s.k === 'broadcast') {
          if (!senders.has(s.name)) senders.set(s.name, new Set());
          senders.get(s.name)!.add(obj);
        }
      }
    }
  }
  const signals = new Set<SceneObject>();
  for (const message of messages) {
    const sources = senders.get(message);
    if (sources?.size !== 1) continue;
    const [source] = sources;
    if (!included.has(source.id)) signals.add(source);
  }
  return [...signals];
}

/** 一次遍历收集选区。只换算最外层选中物体的变换，其子树保留局部坐标。 */
function collectSelection(objects: SceneObject[], ids: string[]) {
  const selected = new Set(ids);
  const children = indexChildren(objects);
  const include = new Set<string>();
  const world = new Map<string, TRS>();
  const stack = [...(children.get(null) ?? [])];
  const matrices = new Map<string, ReturnType<typeof toMatrix>>();
  while (stack.length) {
    const o = stack.pop()!;
    const kids = children.get(o.id);
    if (o.parentId && include.has(o.parentId)) {
      include.add(o.id);
    } else if (kids || selected.has(o.id)) {
      const matrix = toMatrix(o);
      if (o.parentId) matrix.premultiply(matrices.get(o.parentId)!);
      if (selected.has(o.id)) {
        include.add(o.id);
        world.set(o.id, fromMatrix(matrix));
      } else {
        matrices.set(o.id, matrix);
      }
    }
    if (kids) stack.push(...kids);
  }
  return { include, world };
}

/**
 * 把场景里选中的物体（连同它们的零件）做成模板。
 * - 选中一个物体：它就是模板的根；
 * - 选中多个物体：自动套一个组合作为根。
 * 选中的物体如果在某个组合里，会先换算成世界坐标，保证样子和场景里看到的一样。
 */
export function templateFromSelection(objects: SceneObject[], selectedIds: string[], name: string, emoji = '⭐'): Template {
  const { include, world } = collectSelection(objects, selectedIds);
  if (!world.size) throw new Error(tr('先选中要保存的物体'));
  if (include.size + Number(world.size > 1) > MAX_OBJECTS) {
    throw new Error(tr('模板最多可包含 {0} 个物体（含外层组合）', MAX_OBJECTS));
  }
  let picked: SceneObject[] = objects
    .filter((o) => include.has(o.id))
    .map((o) => {
      const copy: SceneObject = structuredClone(o);
      const w = world.get(o.id);
      if (w) {
        Object.assign(copy, w);
        copy.parentId = null;
      }
      return copy;
    });

  if (world.size > 1) {
    const c = centroid([...world.values()].map((w) => w.position));
    const root = createObject('group', { name: name || tr('我的组合'), position: [0, 0, 0] });
    picked = picked.map((o) =>
      world.has(o.id)
        ? { ...o, parentId: root.id, position: [round3(o.position[0] - c[0]), round3(o.position[1]), round3(o.position[2] - c[2])] as Vec3 }
        : o,
    );
    picked.unshift(root);
  } else {
    const root = rootOfTemplate({ objects: picked });
    root.position = [0, root.position[1], 0];
  }
  const now = Date.now();
  return { version: TEMPLATE_VERSION, app: 'shapecraft-template', id: uid('tpl'), name: name || tr('我的模板'), emoji, createdAt: now, updatedAt: now, objects: picked };
}

/**
 * 用模板生成一份新的物体（全部换成新 id），根放到 (x, z)。
 * 不会动场景里已有的物体。
 */
export function instantiateTemplate(t: Pick<Template, 'objects'>, at: [number, number] = [0, 0]): SceneObject[] {
  const idMap = new Map<string, string>();
  for (const o of t.objects) idMap.set(o.id, uid(o.kind));
  return t.objects.map((o) => {
    const copy: SceneObject = structuredClone(o);
    copy.id = idMap.get(o.id)!;
    copy.parentId = o.parentId ? (idMap.get(o.parentId) ?? null) : null;
    remapObjectReferences(copy.script, idMap);
    if (!o.parentId) copy.position = [at[0], o.position[1], at[1]];
    return copy;
  });
}

/** 模板大概占多大地方（用来给它找一块空地） */
export function templateRadius(t: Pick<Template, 'objects'>): number {
  return footprintRadius(t.objects, rootOfTemplate(t).id);
}

const str = (v: unknown, fb: string, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fb);

/** 校验并修复模板数据（来自浏览器存储或文件）。坏数据会抛出错误 */
export function normalizeTemplate(raw: unknown): Template {
  if (!raw || typeof raw !== 'object') throw new Error(tr('这不是一个模板'));
  const r = raw as Record<string, unknown>;
  if (r.app !== 'shapecraft-template') throw new Error(tr('这不是形状魔法工坊的模板'));
  if (typeof r.version === 'number' && r.version > TEMPLATE_VERSION) throw new Error(tr('这个模板来自更新版本的工坊'));
  if (!Array.isArray(r.objects) || r.objects.length === 0) throw new Error(tr('模板里没有物体'));
  // 复用作品的校验：修复非法字段、重复 id、丢失或循环的父级
  const objects = normalizeProject({ app: 'shapecraft-3d', objects: r.objects }).objects;
  if (!objects.length) throw new Error(tr('模板里没有可用的物体'));
  let roots = objects.filter((o) => !o.parentId);
  let list = objects;
  if (roots.length !== 1) {
    // 不止一个根：套一个组合
    if (objects.length >= MAX_OBJECTS) throw new Error(tr('模板最多可包含 {0} 个物体（含外层组合）', MAX_OBJECTS));
    const root = createObject('group', { name: str(r.name, tr('我的模板'), 30), position: [0, 0, 0] });
    list = [root, ...objects.map((o) => (o.parentId ? o : { ...o, parentId: root.id }))];
    roots = [root];
  }
  const now = Date.now();
  const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
  return {
    version: TEMPLATE_VERSION,
    app: 'shapecraft-template',
    id: str(r.id, uid('tpl'), 80),
    name: str(r.name, tr('我的模板'), 30),
    emoji: str(r.emoji, '⭐', 8),
    createdAt: num(r.createdAt, now),
    updatedAt: num(r.updatedAt, now),
    objects: list,
  };
}

/* ------------------------------ 浏览器存储（我的模板） ------------------------------ */

const INDEX_KEY = 'shapecraft:templates';
const ITEM_PREFIX = 'shapecraft:template:';
export const MAX_MY_TEMPLATES = 60;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** localStorage 没有事务，列表写入失败时恢复原记录，避免留下找不到的模板。 */
function writeTemplate(id: string, value: string | null, list: TemplateInfo[]) {
  const key = ITEM_PREFIX + id;
  const previous = localStorage.getItem(key);
  const index = JSON.stringify(list);
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
  try {
    localStorage.setItem(INDEX_KEY, index);
  } catch (error) {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
    throw error;
  }
}

export function listTemplates(): TemplateInfo[] {
  try {
    const list = JSON.parse(get(INDEX_KEY) ?? '[]');
    return Array.isArray(list) ? (list as TemplateInfo[]).filter((x) => x && typeof x.id === 'string').sort((a, b) => b.updatedAt - a.updatedAt) : [];
  } catch {
    return [];
  }
}

/** 保存（新建或覆盖）。返回错误信息或 null */
export function saveTemplate(t: Template): string | null {
  const list = listTemplates().filter((x) => x.id !== t.id);
  if (list.length >= MAX_MY_TEMPLATES) return tr('“我的模板”最多 {0} 个，先删掉一些吧', MAX_MY_TEMPLATES);
  const data: Template = { ...t, updatedAt: Date.now() };
  list.unshift({ id: t.id, name: t.name, emoji: t.emoji, updatedAt: data.updatedAt, objectCount: t.objects.length });
  try {
    writeTemplate(t.id, JSON.stringify(data), list);
    return null;
  } catch {
    return tr('无法保存模板，浏览器存储空间满了或不允许写入。');
  }
}

export function loadTemplate(id: string): Template {
  const raw = get(ITEM_PREFIX + id);
  if (!raw) throw new Error(tr('找不到这个模板'));
  return normalizeTemplate(JSON.parse(raw));
}

export function deleteTemplate(id: string) {
  try {
    writeTemplate(id, null, listTemplates().filter((x) => x.id !== id));
  } catch {
    throw new Error(tr('无法删除模板，请检查浏览器存储权限。'));
  }
}

export function renameTemplate(id: string, name: string): string | null {
  const t = loadTemplate(id);
  return saveTemplate({ ...t, name: str(name, t.name, 30) });
}

/** 复制一个模板（新的 id，名字加“副本”）。返回新模板 */
export function duplicateTemplate(id: string): Template {
  const t = loadTemplate(id);
  const copy: Template = { ...structuredClone(t), id: uid('tpl'), name: (t.name + tr(' 副本')).slice(0, 30), createdAt: Date.now() };
  const err = saveTemplate(copy);
  if (err) throw new Error(err);
  return copy;
}
