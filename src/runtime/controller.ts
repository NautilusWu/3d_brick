import { compileWorkspace } from '../blocks/compiler';
import { findFaceBox } from '../scene/factory';
import { getState, store, toast } from '../scene/store';
import { Runtime } from './executor';
import type { Program } from './program';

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
});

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
  const n = runtime.fire('run');
  if (programs.size === 0) {
    toast('还没有程序哦～去“编程”模式拼积木吧', 'info');
  } else if (n === 0) {
    toast('点一点你的角色试试看！', 'info');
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
