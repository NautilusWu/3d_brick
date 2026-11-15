import { useSyncExternalStore } from 'react';
import type {
  PaintSlot,
  GeometryParams,
  ObjectKind,
  Project,
  SceneObject,
  TransformMode,
  WorkMode,
} from '../types/scene';
import { createEmptyProject, createObject, descendantIds, MAX_OBJECTS, uid } from './factory';
import { centroid, fromMatrix, toMatrix } from './transforms';
import { footprintRadius } from './footprint';
import { AUTO_PLACE_RINGS } from './world';
import { disposeObjectTextures } from '../texture/faceTextures';

/* ------------------------- 一个极小的状态容器 ------------------------- */

type Listener = () => void;

function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      listeners.forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export type RunState = 'idle' | 'running' | 'stopped';

/** 编辑器偏好（保存在浏览器里，不属于作品） */
export interface EditorPrefs {
  /** 属性面板显示世界坐标还是局部坐标 */
  coordSpace: 'world' | 'local';
  /** 位置的调整步长（键盘移动也用它） */
  moveStep: number;
  rotateStep: number;
  scaleStep: number;
  /** 键盘方向键 / WASD 控制：移动物体，还是转动相机 */
  keyTarget: 'object' | 'camera';
  /** WASD 移动的平面：水平面（X-Z）或竖直面（X-Y） */
  movePlane: 'xz' | 'xy';
  showAxes: boolean;
  showGrid: boolean;
  /** 网格间距（也是吸附的步长） */
  gridSize: number;
  /** 缩放时三个方向一起变 */
  lockScale: boolean;
}

export const MOVE_STEPS = [0.1, 0.25, 1, 10] as const;
export const ROTATE_STEPS = [1, 15, 45, 90] as const;
export const SCALE_STEPS = [0.01, 0.1, 0.5] as const;
export const GRID_SIZES = [0.25, 0.5, 1, 2] as const;

export const DEFAULT_PREFS: EditorPrefs = {
  coordSpace: 'local',
  moveStep: 0.25,
  rotateStep: 15,
  scaleStep: 0.1,
  keyTarget: 'object',
  movePlane: 'xz',
  showAxes: true,
  showGrid: true,
  gridSize: 0.5,
  lockScale: true,
};

const PREFS_KEY = 'shapecraft:prefs';

/** 读取偏好：只接受合法的值，坏数据用默认值 */
export function sanitizePrefs(raw: unknown): EditorPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <T,>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const D = DEFAULT_PREFS;
  return {
    coordSpace: pick(r.coordSpace, ['world', 'local'] as const, D.coordSpace),
    moveStep: pick(r.moveStep, MOVE_STEPS, D.moveStep as (typeof MOVE_STEPS)[number]),
    rotateStep: pick(r.rotateStep, ROTATE_STEPS, D.rotateStep as (typeof ROTATE_STEPS)[number]),
    scaleStep: pick(r.scaleStep, SCALE_STEPS, D.scaleStep as (typeof SCALE_STEPS)[number]),
    keyTarget: pick(r.keyTarget, ['object', 'camera'] as const, D.keyTarget),
    movePlane: pick(r.movePlane, ['xz', 'xy'] as const, D.movePlane),
    showAxes: bool(r.showAxes, D.showAxes),
    showGrid: bool(r.showGrid, D.showGrid),
    gridSize: pick(r.gridSize, GRID_SIZES, D.gridSize as (typeof GRID_SIZES)[number]),
    lockScale: bool(r.lockScale, D.lockScale),
  };
}

function loadPrefs(): EditorPrefs {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_PREFS;
    return sanitizePrefs(JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null'));
  } catch {
    return DEFAULT_PREFS;
  }
}

export interface AppState {
  project: Project;
  selectedIds: string[];
  mode: WorkMode;
  transformMode: TransformMode;
  snap: boolean;
  paintFace: PaintSlot;
  /** 编程模式下正在编辑哪个角色 */
  codeTargetId: string | null;
  past: Project[];
  future: Project[];
  lastCoalesce: { key: string; time: number } | null;
  runState: RunState;
  /** 运行时的外观变化（颜色、表情、显示）发生时 +1，触发重绘 */
  runtimeVersion: number;
  toast: Toast | null;
  showExamples: boolean;
  showOpen: boolean;
  guideOpen: boolean;
  lastSavedAt: number | null;
  prefs: EditorPrefs;
  showTemplates: boolean;
  showSaveTemplate: boolean;
  /** 正在编辑“我的模板”：场景里的哪个物体来自哪个模板 */
  editingTemplate: { templateId: string; rootId: string } | null;
}

const HISTORY_LIMIT = 80;

export const store = createStore<AppState>({
  project: createEmptyProject(),
  selectedIds: [],
  mode: 'build',
  transformMode: 'translate',
  snap: true,
  paintFace: 'front',
  codeTargetId: null,
  past: [],
  future: [],
  lastCoalesce: null,
  runState: 'idle',
  runtimeVersion: 0,
  toast: null,
  showExamples: false,
  showOpen: false,
  guideOpen: true,
  lastSavedAt: null,
  prefs: loadPrefs(),
  showTemplates: false,
  showSaveTemplate: false,
  editingTemplate: null,
});

/** 修改编辑器偏好（立即保存到浏览器） */
export function setPrefs(patch: Partial<EditorPrefs>) {
  const prefs = { ...store.get().prefs, ...patch };
  store.set({ prefs });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* 存不下就算了，偏好不重要 */
  }
}

export function useStore<R>(selector: (s: AppState) => R): R {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}

export const getState = store.get;

/* ------------------------------- 提示 ------------------------------- */

let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId;
  store.set({ toast: { id, text, kind } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (store.get().toast?.id === id) store.set({ toast: null });
  }, 2600);
}

/* ------------------------------- 修改 ------------------------------- */

export interface CommitOptions {
  /** 相同 key 的连续修改合并为一步撤销 */
  coalesce?: string;
  /** false：不进入撤销历史 */
  history?: boolean;
}

export function commit(updater: (p: Project) => Project, opts: CommitOptions = {}) {
  const s = store.get();
  if (s.runState !== 'idle') {
    toast('程序运行中，先点“重置”再修改哦', 'info');
    return;
  }
  const next = updater(s.project);
  if (next === s.project) return;
  const now = Date.now();
  const merge =
    opts.history === false ||
    (opts.coalesce && s.lastCoalesce && s.lastCoalesce.key === opts.coalesce && now - s.lastCoalesce.time < 1500);
  store.set({
    project: next,
    past: merge ? s.past : [...s.past, s.project].slice(-HISTORY_LIMIT),
    future: merge ? s.future : [],
    lastCoalesce: opts.coalesce ? { key: opts.coalesce, time: now } : null,
  });
}

const mapObjects = (p: Project, fn: (o: SceneObject) => SceneObject): Project => ({
  ...p,
  objects: p.objects.map(fn),
});

export function getObject(id: string | null | undefined): SceneObject | undefined {
  if (!id) return undefined;
  return store.get().project.objects.find((o) => o.id === id);
}

/**
 * 从中心向外一圈圈找一个离其它角色足够远的空位（x, z）。
 * clearance：新东西自己的“半径”，大模板（比如城堡）需要更大的空地。
 */
export function findFreeSpot(objects: SceneObject[], clearance = 0.6): [number, number] {
  const taken = objects.filter((o) => !o.parentId).map((o) => ({ p: o.position, r: footprintRadius(objects, o.id) }));
  const GAP = 0.8;
  const isFree = (x: number, z: number) =>
    taken.every(({ p, r }) => Math.hypot(p[0] - x, p[2] - z) > Math.max(2.6, r + clearance + GAP));
  const ringStep = Math.max(1.5, clearance);
  for (let ring = 0; ring < AUTO_PLACE_RINGS; ring++) {
    const r = ring * ringStep;
    const steps = ring === 0 ? 1 : 8 + ring * 2;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 + Math.PI / 2; // 优先放在前面（靠近镜头）
      const x = Math.round(Math.cos(a) * r * 2) / 2;
      const z = Math.round(Math.sin(a) * r * 2) / 2;
      if (isFree(x, z)) return [x, z];
    }
  }
  return [0, 0];
}

export function addObject(
  kind: ObjectKind,
  opts: Parameters<typeof createObject>[1] = {},
): string | null {
  const { project } = store.get();
  if (project.objects.length >= MAX_OBJECTS) {
    toast(`物体太多啦（最多 ${MAX_OBJECTS} 个）`, 'error');
    return null;
  }
  const obj = createObject(kind, opts);
  // 新物体稍微错开，避免叠在一起
  if (!opts.position && !opts.parentId) {
    const spot = findFreeSpot(project.objects, footprintRadius([obj], obj.id));
    obj.position = [spot[0], obj.position[1], spot[1]];
  }
  commit((p) => ({ ...p, objects: [...p.objects, obj] }));
  store.set({ selectedIds: [obj.id] });
  return obj.id;
}

export function updateObject(
  id: string,
  patch: Partial<SceneObject> | ((o: SceneObject) => Partial<SceneObject>),
  opts?: CommitOptions,
) {
  commit(
    (p) =>
      mapObjects(p, (o) => {
        if (o.id !== id) return o;
        const change = typeof patch === 'function' ? patch(o) : patch;
        return { ...o, ...change };
      }),
    opts,
  );
}

export function updateParams(id: string, patch: Partial<GeometryParams>, opts?: CommitOptions) {
  updateObject(id, (o) => ({ params: { ...o.params, ...patch } as GeometryParams }), opts);
}

export function setProjectName(name: string) {
  commit((p) => ({ ...p, meta: { ...p.meta, name } }), { coalesce: 'project-name' });
}

/** 换舞台背景（可以撤销） */
export function setBackdrop(backdrop: string) {
  commit((p) => ({ ...p, stage: { ...p.stage, backdrop } }));
}

/* ------------------------------- 选择 ------------------------------- */

export function select(id: string | null, additive = false) {
  const s = store.get();
  if (!id) {
    store.set({ selectedIds: [] });
    return;
  }
  if (additive) {
    store.set({
      selectedIds: s.selectedIds.includes(id) ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id],
    });
  } else {
    store.set({ selectedIds: [id] });
  }
}

/* --------------------------- 删除 / 复制 --------------------------- */

/** 去掉“祖先也被选中”的物体 */
export function topLevelSelection(objects: SceneObject[], ids: string[]): string[] {
  const set = new Set(ids);
  const map = new Map(objects.map((o) => [o.id, o]));
  return ids.filter((id) => {
    let cur = map.get(id)?.parentId;
    let guard = 0;
    while (cur && guard++ < 100) {
      if (set.has(cur)) return false;
      cur = map.get(cur)?.parentId ?? null;
    }
    return map.has(id);
  });
}

export function deleteSelected() {
  const { project, selectedIds } = store.get();
  if (!selectedIds.length) return;
  const remove = new Set<string>();
  for (const id of selectedIds) {
    remove.add(id);
    descendantIds(project.objects, id).forEach((d) => remove.add(d));
  }
  commit((p) => ({ ...p, objects: p.objects.filter((o) => !remove.has(o.id)) }));
  remove.forEach((id) => disposeObjectTextures(id));
  store.set({ selectedIds: [] });
  toast(`删除了 ${remove.size} 个物体`);
}

export function duplicateSelected() {
  const { project, selectedIds } = store.get();
  const tops = topLevelSelection(project.objects, selectedIds);
  if (!tops.length) return;
  const all = new Set<string>();
  tops.forEach((id) => {
    all.add(id);
    descendantIds(project.objects, id).forEach((d) => all.add(d));
  });
  if (project.objects.length + all.size > MAX_OBJECTS) {
    toast(`物体太多啦（最多 ${MAX_OBJECTS} 个）`, 'error');
    return;
  }
  const idMap = new Map<string, string>();
  all.forEach((id) => idMap.set(id, uid(getObject(id)?.kind ?? 'obj')));
  const copies: SceneObject[] = project.objects
    .filter((o) => all.has(o.id))
    .map((o) => {
      const isTop = tops.includes(o.id);
      const copy: SceneObject = structuredClone(o);
      copy.id = idMap.get(o.id)!;
      copy.parentId = o.parentId && idMap.has(o.parentId) ? idMap.get(o.parentId)! : o.parentId;
      if (isTop) {
        copy.position = [o.position[0] + 1, o.position[1], o.position[2] + 1];
        copy.name = o.name + ' 副本';
      }
      return copy;
    });
  commit((p) => ({ ...p, objects: [...p.objects, ...copies] }));
  store.set({ selectedIds: tops.map((id) => idMap.get(id)!) });
  toast('复制好啦');
}

/* ---------------------------- 组合 / 拆分 ---------------------------- */

export function groupSelected() {
  const { project, selectedIds } = store.get();
  const tops = topLevelSelection(project.objects, selectedIds);
  if (tops.length < 2) {
    toast('按住 Shift 点选两个以上的物体，再点“组合”', 'info');
    return;
  }
  const items = tops.map((id) => getObject(id)!);
  const parentId = items[0].parentId;
  if (!items.every((o) => o.parentId === parentId)) {
    toast('只能组合同一层的物体', 'error');
    return;
  }
  const c = centroid(items.map((o) => o.position));
  const groupCount = project.objects.filter((o) => o.kind === 'group').length;
  const group = createObject('group', {
    name: `角色 ${groupCount + 1}`,
    position: c,
    parentId,
  });
  const set = new Set(tops);
  commit((p) => {
    const objects = p.objects.map((o) =>
      set.has(o.id)
        ? {
            ...o,
            parentId: group.id,
            position: [o.position[0] - c[0], o.position[1] - c[1], o.position[2] - c[2]] as SceneObject['position'],
          }
        : o,
    );
    const firstIndex = objects.findIndex((o) => set.has(o.id));
    objects.splice(firstIndex, 0, group);
    return { ...p, objects };
  });
  store.set({ selectedIds: [group.id] });
  toast('组合成一个角色啦！可以给它编程了', 'success');
}

export function ungroupSelected() {
  const { selectedIds } = store.get();
  const groups = selectedIds.map((id) => getObject(id)).filter((o): o is SceneObject => o?.kind === 'group');
  if (!groups.length) {
    toast('先选中一个组合', 'info');
    return;
  }
  const newSelection: string[] = [];
  commit((p) => {
    let objects = p.objects;
    for (const g of groups) {
      const gm = toMatrix(g);
      objects = objects
        .filter((o) => o.id !== g.id)
        .map((o) => {
          if (o.parentId !== g.id) return o;
          newSelection.push(o.id);
          const m = gm.clone().multiply(toMatrix(o));
          return { ...o, ...fromMatrix(m), parentId: g.parentId };
        });
    }
    return { ...p, objects };
  });
  store.set({ selectedIds: newSelection });
  toast('拆开啦');
}

/* ---------------------------- 撤销 / 重做 ---------------------------- */

function validSelection(project: Project, ids: string[]) {
  const set = new Set(project.objects.map((o) => o.id));
  return ids.filter((id) => set.has(id));
}

export function undo() {
  const s = store.get();
  if (s.runState !== 'idle' || !s.past.length) return;
  const prev = s.past[s.past.length - 1];
  store.set({
    project: prev,
    past: s.past.slice(0, -1),
    future: [s.project, ...s.future].slice(0, HISTORY_LIMIT),
    selectedIds: validSelection(prev, s.selectedIds),
    lastCoalesce: null,
  });
}

export function redo() {
  const s = store.get();
  if (s.runState !== 'idle' || !s.future.length) return;
  const next = s.future[0];
  store.set({
    project: next,
    past: [...s.past, s.project].slice(-HISTORY_LIMIT),
    future: s.future.slice(1),
    selectedIds: validSelection(next, s.selectedIds),
    lastCoalesce: null,
  });
}

/* ------------------------------ 项目 ------------------------------ */

export function loadProject(project: Project, opts: { select?: string[] } = {}) {
  const s = store.get();
  s.project.objects.forEach((o) => disposeObjectTextures(o.id));
  store.set({
    project,
    past: [],
    future: [],
    selectedIds: opts.select ?? [],
    lastCoalesce: null,
    codeTargetId: null,
    guideOpen: !!project.meta.guide?.length,
  });
}

export function setMode(mode: WorkMode) {
  store.set({ mode });
}
