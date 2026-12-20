import { tr } from '../i18n/language';
import { compileWorkspace } from '../blocks/compiler';
import { flushPendingWorkspace } from '../blocks/pendingWorkspace';
import { applyTransform, objectRegistry } from '../scene/registry';
import { playSound } from './sound';
import { normalizeKey } from './program';
import { findFaceBox, objectTreeRows } from '../scene/factory';
import { getState, store, toast } from '../scene/store';
import { Runtime } from './executor';
import type { Program } from './program';
import { buildHull, forEachTouch, type Hull, type HullCache } from './collision';

/** 场景 ↔ 执行器 的桥梁 */
export const runtime = new Runtime({
  now: () => performance.now(),
  frame: () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  onVisualChange: () => store.set((s) => ({ runtimeVersion: s.runtimeVersion + 1 })),
  onError: (msg) => {
    stopTouchLoop();
    toast(msg, 'error');
    store.set({ runState: 'stopped' });
  },
  findFaceBox: (ownerId) => findFaceBox(getState().project.objects, ownerId)?.id,
  isKeyDown: (key) => (key === 'any' ? pressedKeys.size > 0 : pressedKeys.has(key)),
  isTouching: (ownerId, targetId) => {
    const targets = contacts.get(ownerId);
    return targetId ? !!targets?.has(targetId) : !!targets?.size;
  },
  playSound,
  onStopAll: () => {
    stopTouchLoop();
    store.set({ runState: 'stopped' });
  },
});

/* ------------------------------ 键盘 ------------------------------ */

const pressedKeys = new Set<string>();

function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    const s = getState();
    if (s.mode !== 'play' || isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = normalizeKey(e.key);
    pressedKeys.add(key);
    // 试玩时方向键和空格不要滚动页面
    if (['space', 'up', 'down', 'left', 'right'].includes(key)) e.preventDefault();
    if (s.runState === 'stopped') return;
    if (s.runState === 'idle') runProject();
    runtime.fire('key', undefined, key);
  });
  window.addEventListener('keyup', (e) => pressedKeys.delete(normalizeKey(e.key)));
  window.addEventListener('blur', () => pressedKeys.clear());
}

/* ------------------------------ 碰撞 ------------------------------ */

/** 只为使用碰撞积木的角色记录接触对象，条件积木可直接查询。 */
let contacts = new Map<string, Set<string>>();
let touchLoop = 0;
const touchOwners = new Set<string>();
let hullCache: HullCache = new WeakMap();

// 每个实际零件只检测一次。路径由外到内，便于排除共同祖先，区分同一模板里的角色。
const partPaths = new Map<string, string[]>();
const watchedParts = new Set<string>();
// 只有自身和所有祖先都没有程序的零件，才能在同一次试玩内复用世界碰撞体。
const dynamicPaths = new Map<string, string[]>();
const staticHulls: { id: string; hull: Hull }[] = [];

function currentHulls() {
  const out = staticHulls.slice();
  for (const [id, path] of dynamicPaths) {
    const obj = objectRegistry.get(id);
    if (!obj || path.some((ancestor) => objectRegistry.get(ancestor)?.visible === false)) continue;
    const hull = buildHull(obj, hullCache);
    if (hull) out.push({ id, hull });
  }
  return out;
}

function checkTouches(initial = false) {
  if (!runtime.active || getState().runState !== 'running') return;
  const now = new Map<string, Set<string>>();
  const entered = new Set<string>();
  function record(path: string[], other: string[], split: number) {
    for (let i = split; i < path.length; i++) {
      const owner = path[i];
      if (!touchOwners.has(owner)) continue;
      let targets = now.get(owner);
      if (!targets) {
        targets = new Set();
        now.set(owner, targets);
      }
      // 从车头碰到车尾仍是同一辆车。条件可以指定零件，事件按角色触发。
      if (!initial && !contacts.get(owner)?.has(other[split])) entered.add(owner);
      for (let j = split; j < other.length; j++) targets.add(other[j]);
    }
  }
  forEachTouch(currentHulls(), watchedParts, (a, b) => {
    const left = partPaths.get(a)!;
    const right = partPaths.get(b)!;
    let split = 0;
    while (left[split] === right[split]) split++;
    record(left, right, split);
    record(right, left, split);
  });
  contacts = now;
  for (const id of entered) if (runtime.hasHandler(id, 'touch')) runtime.fire('touch', id);
  touchLoop = requestAnimationFrame(() => checkTouches());
}

function startTouchLoop(programs: Map<string, Program>) {
  stopTouchLoop();
  for (const [id, program] of programs) if (program.usesTouch) touchOwners.add(id);
  if (!touchOwners.size) return;
  const path: string[] = [];
  for (const { obj, depth } of objectTreeRows(getState().project.objects)) {
    path.length = depth;
    path.push(obj.id);
    if (obj.kind === 'group') continue;
    const ancestors = path.slice();
    partPaths.set(obj.id, ancestors);
    if (path.some((id) => touchOwners.has(id))) watchedParts.add(obj.id);
    const proxy = objectRegistry.get(obj.id);
    if (proxy?.userData.instanceColor && !path.some(id => programs.has(id))) {
      if (path.every(id => objectRegistry.get(id)?.visible !== false)) {
        const hull = buildHull(proxy, hullCache);
        if (hull) staticHulls.push({ id: obj.id, hull });
      }
    } else dynamicPaths.set(obj.id, ancestors);
  }
  // 启动积木马上可以查询初始接触，但开场不算新碰撞。
  checkTouches(true);
}

function stopTouchLoop() {
  if (touchLoop) cancelAnimationFrame(touchLoop);
  touchLoop = 0;
  touchOwners.clear();
  partPaths.clear();
  watchedParts.clear();
  staticHulls.length = 0;
  dynamicPaths.clear();
  contacts.clear();
  hullCache = new WeakMap();
}

function compileAll(): Map<string, Program> {
  const programs = new Map<string, Program>();
  const warnings: string[] = [];
  for (const o of getState().project.objects) {
    if (!o.script?.workspace) continue;
    try {
      const p = compileWorkspace(o.script.workspace);
      if (p.handlers.length) programs.set(o.id, p);
      warnings.push(...p.warnings);
    } catch (e) {
      toast(tr('“{0}”的程序有问题：{1}', o.name, e instanceof Error ? e.message : e), 'error');
    }
  }
  if (warnings.length) toast(warnings[0], 'info');
  return programs;
}

/** 点击“运行”：进入试玩模式并触发“当点击运行” */
export function runProject() {
  flushPendingWorkspace();
  if (runtime.active) resetProject();
  const programs = compileAll();
  runtime.start(getState().project.objects, programs);
  store.set((s) => ({ runState: 'running', mode: 'play', selectedIds: [], runtimeVersion: s.runtimeVersion + 1 }));
  startTouchLoop(programs);
  const n = runtime.fire('run');
  if (programs.size === 0) {
    toast(tr('还没有程序哦～去“编程”模式拼积木吧'), 'info');
  } else if (n === 0) {
    toast(runtime.hasAnyHandler('key') ? tr('按键盘或点一点你的角色试试看！') : tr('点一点你的角色试试看！'), 'info');
  }
}

/** 停止：所有程序停下，物体停在当前位置 */
export function stopProject() {
  if (getState().runState === 'idle') return;
  stopTouchLoop();
  runtime.halt();
  store.set({ runState: 'stopped' });
}

/** 重置：恢复到运行前 */
export function resetProject() {
  stopTouchLoop();
  // 重跑可能发生在下一次渲染之前，不能让初始碰撞读到上一轮的姿态或隐藏状态。
  if (runtime.overrides.size) {
    for (const obj of getState().project.objects) {
      if (!runtime.overrides.has(obj.id)) continue;
      const group = objectRegistry.get(obj.id);
      if (!group) continue;
      applyTransform(group, obj);
      group.visible = obj.visible;
    }
  }
  runtime.reset({ releaseScene: true });
  store.set({ runState: 'idle' });
}

export function restartProject() {
  resetProject();
  runProject();
}

/** 试玩模式下点击了某个物体 */
export function clickObject(objectId: string) {
  const s = getState();
  if (s.mode !== 'play') return;
  if (s.runState !== 'running') {
    if (s.runState === 'idle') runProject();
    else return;
  }
  runtime.fire('click', objectId);
}

export function isClickable(objectId: string): boolean {
  return runtime.active && !!runtime.findHandlerOwner(objectId, 'click');
}
