import { useEffect, useRef, useState } from 'react';
import { loadProject, store, toast, useStore } from '../scene/store';
import { createEmptyProject } from '../scene/factory';
import { EXAMPLES } from '../scene/examples';
import {
  deleteProjectFromLibrary,
  exportProjectFile,
  importProjectFile,
  listSavedProjects,
  loadProjectFromLibrary,
  saveProjectToLibrary,
} from '../storage/projectIO';
import { resetProject, restartProject, runProject, stopProject } from '../runtime/controller';
import { saveNow } from './TopBar';
import { exportGLB, exportSTL, STL_MM_PER_UNIT } from '../storage/exportModel';
import { isMuted, setMuted } from '../runtime/sound';
import { Toggle } from '../ui/fields';

export function ToastView() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  return (
    <div key={t.id} className={'toast toast-' + t.kind} role="status">
      {t.text}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="close-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** 切换作品前，把有改动的当前作品自动存进“我的作品”，不会丢失 */
function confirmLeave(): boolean {
  const s = store.get();
  if (s.past.length === 0) return true;
  const err = saveProjectToLibrary(s.project);
  if (err) return window.confirm(`当前作品没能自动保存（${err}）。仍然要离开吗？`);
  toast(`“${s.project.meta.name}”已自动保存到“我的作品”`, 'success');
  return true;
}

export function ExamplesDialog() {
  const open = useStore((s) => s.showExamples);
  if (!open) return null;
  const close = () => store.set({ showExamples: false });
  const start = (create: () => ReturnType<typeof createEmptyProject>) => {
    if (!confirmLeave()) return;
    resetProject();
    const p = create();
    loadProject(p);
    store.set({ mode: 'build', showExamples: false });
    toast(`打开了“${p.meta.name}”`, 'success');
  };
  return (
    <Modal title="✨ 开始一个新作品" onClose={close}>
      <div className="example-grid">
        <button type="button" className="example-card blank" onClick={() => start(() => createEmptyProject('我的作品'))}>
          <div className="ex-emoji">📄</div>
          <b>空白作品</b>
          <span>从零开始自由创造</span>
        </button>
        {EXAMPLES.map((ex) => (
          <button key={ex.id} type="button" className="example-card" onClick={() => start(ex.create)}>
            <div className="ex-emoji">{ex.emoji}</div>
            <b>{ex.title}</b>
            <span>{ex.learn}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function OpenDialog() {
  const open = useStore((s) => s.showOpen);
  const project = useStore((s) => s.project);
  const [, force] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!open) return null;
  const close = () => store.set({ showOpen: false });
  const list = listSavedProjects();

  return (
    <Modal title="📂 我的作品" onClose={close}>
      <div className="open-actions">
        <button type="button" className="primary-btn" onClick={saveNow}>
          💾 保存当前作品
        </button>
        <button type="button" className="act-btn" onClick={() => exportProjectFile(project)}>
          ⬇️ 导出文件（.json）
        </button>
        <button type="button" className="act-btn" onClick={() => fileRef.current?.click()}>
          ⬆️ 从文件导入
        </button>
        <button
          type="button"
          className="act-btn"
          title="带颜色和绘画，可以用其他 3D 软件打开"
          onClick={async () => {
            try {
              const n = await exportGLB(project);
              toast(`导出了 ${n} 个立体零件（.glb）`, 'success');
            } catch (err) {
              toast(`导出失败：${err instanceof Error ? err.message : err}`, 'error');
            }
          }}
        >
          🧊 导出 3D 模型（.glb）
        </button>
        <button
          type="button"
          className="act-btn"
          title={`用于 3D 打印：1 格 = ${STL_MM_PER_UNIT} 毫米，Z 轴朝上`}
          onClick={() => {
            try {
              const n = exportSTL(project);
              toast(`导出了 ${n} 个零件（.stl），1 格 = ${STL_MM_PER_UNIT} 毫米`, 'success');
            } catch (err) {
              toast(`导出失败：${err instanceof Error ? err.message : err}`, 'error');
            }
          }}
        >
          🖨️ 导出 3D 打印（.stl）
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const p = await importProjectFile(file);
              if (!confirmLeave()) return;
              resetProject();
              loadProject(p);
              store.set({ showOpen: false, mode: 'build' });
              toast(`导入了“${p.meta.name}”`, 'success');
            } catch (err) {
              toast(`导入失败：${err instanceof Error ? err.message : err}`, 'error');
            }
          }}
        />
      </div>
      <div className="saved-list">
        {list.length === 0 && <div className="empty-tip">还没有保存过作品。点“保存当前作品”试试吧！</div>}
        {list.map((item) => (
          <div key={item.id} className={'saved-item' + (item.id === project.meta.id ? ' current' : '')}>
            <div className="saved-info">
              <b>{item.name}</b>
              <small>
                {new Date(item.updatedAt).toLocaleString('zh-CN')} · {item.objectCount} 个物体
                {item.id === project.meta.id && ' · 正在编辑'}
              </small>
            </div>
            <button
              type="button"
              className="act-btn"
              onClick={() => {
                try {
                  const p = loadProjectFromLibrary(item.id);
                  if (!confirmLeave()) return;
                  resetProject();
                  loadProject(p);
                  store.set({ showOpen: false, mode: 'build' });
                  toast(`打开了“${p.meta.name}”`, 'success');
                } catch (err) {
                  toast(`打开失败：${err instanceof Error ? err.message : err}`, 'error');
                }
              }}
            >
              打开
            </button>
            <button
              type="button"
              className="act-btn danger"
              onClick={() => {
                if (window.confirm(`确定删除“${item.name}”吗？删除后不能恢复。`)) {
                  deleteProjectFromLibrary(item.id);
                  force((n) => n + 1);
                }
              }}
            >
              删除
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function GuideCard() {
  const guide = useStore((s) => s.project.meta.guide);
  const open = useStore((s) => s.guideOpen);
  const [step, setStep] = useState(0);
  if (!guide?.length) return null;
  if (!open) {
    return (
      <button type="button" className="guide-reopen" onClick={() => store.set({ guideOpen: true })}>
        💡 小提示
      </button>
    );
  }
  const i = Math.min(step, guide.length - 1);
  return (
    <div className="guide-card">
      <div className="guide-head">
        <span>💡 小提示 {i + 1}/{guide.length}</span>
        <button type="button" className="close-btn small" onClick={() => store.set({ guideOpen: false })} aria-label="收起">
          ✕
        </button>
      </div>
      <p>{guide[i]}</p>
      <div className="guide-nav">
        <button type="button" className="mini-btn" disabled={i === 0} onClick={() => setStep(i - 1)}>
          ← 上一步
        </button>
        <button
          type="button"
          className="mini-btn primary"
          onClick={() => (i < guide.length - 1 ? setStep(i + 1) : store.set({ guideOpen: false }))}
        >
          {i < guide.length - 1 ? '下一步 →' : '知道啦！'}
        </button>
      </div>
    </div>
  );
}

export function PlayPanel() {
  const runState = useStore((s) => s.runState);
  const [muted, setMutedState] = useState(isMuted());
  return (
    <div className="side-panel play-panel">
      <div className="play-status">
        <div className="big-emoji">{runState === 'running' ? '🏃' : runState === 'stopped' ? '⏸️' : '🎮'}</div>
        <b>{runState === 'running' ? '程序运行中…' : runState === 'stopped' ? '已停止' : '准备好了吗？'}</b>
      </div>
      <button type="button" className="big-play" onClick={() => (runState === 'idle' ? runProject() : restartProject())}>
        {runState === 'idle' ? '▶ 开始' : '🔁 重新开始'}
      </button>
      <button type="button" className="act-btn wide" disabled={runState !== 'running'} onClick={stopProject}>
        ■ 停止
      </button>
      <button type="button" className="act-btn wide" disabled={runState === 'idle'} onClick={resetProject}>
        ⟲ 恢复到运行前
      </button>
      <Toggle
        checked={!muted}
        onChange={(v) => {
          setMuted(!v);
          setMutedState(!v);
        }}
        label="🔊 播放声音"
      />
      <div className="panel-section">
        <div className="section-title">🕹️ 怎么玩</div>
        <ul className="howto">
          <li>
            <b>点击</b>角色 → “当角色被点击”
          </li>
          <li>
            按<b>键盘</b> → “当按下…键”
          </li>
          <li>
            角色<b>撞到一起</b> → “当碰到其他角色”
          </li>
        </ul>
      </div>
    </div>
  );
}
