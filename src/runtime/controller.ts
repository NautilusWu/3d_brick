import { compileWorkspace } from '../blocks/compiler';
import { objectRegistry } from '../scene/registry';
import { playSound } from './sound';
import { normalizeKey } from './program';
import { findFaceBox } from '../scene/factory';
import { getState, store, toast } from '../scene/store';
import { Runtime } from './executor';
import type { Program } from './program';
import { buildHull, touchingPairsOf, type Hull } from './collision';

/** 场景 ↔ 执行器 的桥梁 */
export const runtime = new Runtime({
  now: () => performance.now(),
  frame: () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  onVisualChange: () => store.set((s) => ({ runtimeVersion: s.runtimeVersion + 1 })),
  onError: (msg) => {
    toast(msg, 'error');
    store.set({ runState: 'stopped' });
  },
  findFaceBox: (ownerId) => findFaceBox(getState().project.objects, ownerId)?.id,
  isKeyDown: (key) => (key === 'any' ? pressedKeys.size > 0 : pressedKeys.has(key)),
  isTouching: (ownerId, targetId) =>
    [...touchingPairs].some((p) => {
      const ids = p.split('|');
      return ids.includes(ownerId) && (!targetId || ids.includes(targetId));
    }),
  playSound,
  onStopAll: () => store.set({ runState: 'stopped' }),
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

/** 正在接触的角色对，形如 "idA|idB"（idA < idB） */
const touchingPairs = new Set<string>();
let touchLoop = 0;

/** 场景根部、正在显示的角色的碰撞外形 */
function currentHulls() {
  const out: { id: string; hull: Hull }[] = [];
  for (const o of getState().project.objects) {
    if (o.parentId) continue;
    const visible = runtime.active ? (runtime.overrides.get(o.id)?.visible ?? o.visible) : o.visible;
    const obj3d = objectRegistry.get(o.id);
    if (!visible || !obj3d) continue;
    const hull = buildHull(obj3d);
    if (hull) out.push({ id: o.id, hull });
  }
  return out;
}

/** 每帧检查角色的零件是否互相碰到；刚碰上时触发“当碰到其他角色” */
function checkTouches() {
  touchLoop = requestAnimationFrame(checkTouches);
  if (!runtime.active || getState().runState !== 'running') return;
  const now = touchingPairsOf(currentHulls());
  for (const pair of now) {
    if (touchingPairs.has(pair)) continue;
    const [a, b] = pair.split('|');
    runtime.fire('touch', a);
    runtime.fire('touch', b);
  }
  touchingPairs.clear();
  now.forEach((p) => touchingPairs.add(p));
}

function startTouchLoop() {
  cancelAnimationFrame(touchLoop);
  touchingPairs.clear();
  // 第一帧先记录“已经挨在一起”的角色，避免一开始就触发
  requestAnimationFrame(() => {
    touchingPairsOf(currentHulls()).forEach((p) => touchingPairs.add(p));
    touchLoop = requestAnimationFrame(checkTouches);
  });
}

function stopTouchLoop() {
  cancelAnimationFrame(touchLoop);
  touchingPairs.clear();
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
      toast(`“${o.name}”的程序有问题：${e instanceof Error ? e.message : e}`, 'error');
    }
  }
  if (warnings.length) toast(warnings[0], 'info');
  return programs;
}

/** 点击“运行”：进入试玩模式并触发“当点击运行” */
export function runProject() {
  const programs = compileAll();
  runtime.start(getState().project.objects, programs);
  store.set((s) => ({ runState: 'running', mode: 'play', selectedIds: [], runtimeVersion: s.runtimeVersion + 1 }));
  startTouchLoop();
  const n = runtime.fire('run');
  if (programs.size === 0) {
    toast('还没有程序哦～去“编程”模式拼积木吧', 'info');
  } else if (n === 0) {
    toast(runtime.hasAnyHandler('key') ? '按键盘或点一点你的角色试试看！' : '点一点你的角色试试看！', 'info');
  }
}

/** 停止：所有程序停下，物体停在当前位置 */
export function stopProject() {
  if (getState().runState === 'idle') return;
  runtime.halt();
  store.set({ runState: 'stopped' });
}

/** 重置：恢复到运行前 */
export function resetProject() {
  stopTouchLoop();
  runtime.reset();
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
