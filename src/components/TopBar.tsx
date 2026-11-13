import type { WorkMode } from '../types/scene';
import { getState, redo, setProjectName, store, toast, undo, useStore } from '../scene/store';
import { resetProject, runProject, stopProject } from '../runtime/controller';
import { saveProjectToLibrary } from '../storage/projectIO';
import { activeWorkspace } from './CodeEditor';

const MODES: { id: WorkMode; icon: string; label: string; tip: string }[] = [
  { id: 'build', icon: '🧱', label: '建造', tip: '添加形状，移动、旋转、缩放，拼成角色' },
  { id: 'paint', icon: '🎨', label: '绘画', tip: '在方块的每个面上画画、贴表情' },
  { id: 'code', icon: '🧩', label: '编程', tip: '拼积木，让角色动起来' },
  { id: 'play', icon: '🎮', label: '试玩', tip: '点击角色，看它执行你的程序' },
];

export function saveNow() {
  const err = saveProjectToLibrary(getState().project);
  if (err) toast(err, 'error');
  else {
    store.set({ lastSavedAt: Date.now() });
    toast('保存好啦！可以在“打开”里找到它 💾', 'success');
  }
}

export function doUndo() {
  if (getState().mode === 'code' && activeWorkspace) activeWorkspace.undo(false);
  else undo();
}
export function doRedo() {
  if (getState().mode === 'code' && activeWorkspace) activeWorkspace.undo(true);
  else redo();
}

export function TopBar() {
  const name = useStore((s) => s.project.meta.name);
  const mode = useStore((s) => s.mode);
  const canUndo = useStore((s) => s.past.length > 0 || s.mode === 'code');
  const canRedo = useStore((s) => s.future.length > 0 || s.mode === 'code');
  const runState = useStore((s) => s.runState);
  const idle = runState === 'idle';

  const switchMode = (m: WorkMode) => {
    if (m !== 'play' && runState !== 'idle') resetProject();
    store.set({ mode: m });
  };

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">🧊</span>
        <div className="brand-text">
          <b>形状魔法工坊</b>
          <small>ShapeCraft 3D</small>
        </div>
      </div>

      <input
        className="project-name"
        value={name}
        maxLength={40}
        onChange={(e) => setProjectName(e.target.value)}
        aria-label="作品名称"
        title="点击修改作品名称"
      />

      <div className="tb-group">
        <button type="button" className="tb-btn" onClick={() => store.set({ showExamples: true })} title="新建作品或打开示例">
          ✨<span>新建</span>
        </button>
        <button type="button" className="tb-btn" onClick={saveNow} title="保存到浏览器（Ctrl+S）">
          💾<span>保存</span>
        </button>
        <button type="button" className="tb-btn" onClick={() => store.set({ showOpen: true })} title="打开作品、导入/导出文件">
          📂<span>打开</span>
        </button>
      </div>

      <div className="tb-group">
        <button type="button" className="tb-btn icon" onClick={doUndo} disabled={!canUndo || !idle} title="撤销（Ctrl+Z）">
          ↩️
        </button>
        <button type="button" className="tb-btn icon" onClick={doRedo} disabled={!canRedo || !idle} title="重做（Ctrl+Y）">
          ↪️
        </button>
      </div>

      <nav className="modes">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={'mode-btn mode-' + m.id + (mode === m.id ? ' active' : '')}
            onClick={() => switchMode(m.id)}
            title={m.tip}
          >
            <span className="mode-icon">{m.icon}</span>
            {m.label}
          </button>
        ))}
      </nav>

      <div className="tb-group run-group">
        <button type="button" className="run-btn go" onClick={() => (idle ? runProject() : (resetProject(), runProject()))} title="运行程序">
          ▶ 运行
        </button>
        <button type="button" className="run-btn stop" onClick={stopProject} disabled={runState !== 'running'} title="停止所有程序">
          ■ 停止
        </button>
        <button type="button" className="run-btn reset" onClick={resetProject} disabled={idle} title="恢复到运行前的样子">
          ⟲ 重置
        </button>
      </div>
    </header>
  );
}
