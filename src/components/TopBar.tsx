import { tr, setLanguage } from '../i18n/language';
import { useLanguage } from '../i18n/useLanguage';
import type { WorkMode } from '../types/scene';
import { getState, redo, setProjectName, store, toast, undo, useStore } from '../scene/store';
import { resetProject, runProject, stopProject } from '../runtime/controller';
import { saveProjectToLibrary } from '../storage/projectIO';
import { saveMyWork } from '../storage/saveMyWork';
import { flushPendingWorkspace, undoWorkspace } from '../blocks/pendingWorkspace';

const MODES: { id: WorkMode; icon: string; label: string; tip: string }[] = [
  { id: 'build', icon: '🧱', label: '建造', tip: '添加形状，移动、旋转、缩放，拼成角色' },
  { id: 'paint', icon: '🎨', label: '绘画', tip: '在方块的每个面上画画、贴表情' },
  { id: 'code', icon: '🧩', label: '编程', tip: '拼积木，让角色动起来' },
  { id: 'play', icon: '🎮', label: '试玩', tip: '点击角色，看它执行你的程序' },
];

export async function saveBrowserProject(leaving = false) {
  const { project, folderFile, savedProject, browserSave, savingBrowser, savingFolder } = getState();
  if (savingBrowser || savingFolder) throw new Error(tr('正在保存，请稍等。'));
  store.set({ savingBrowser: true });
  try {
    const result = await saveProjectToLibrary({ project, edited: project !== savedProject, folderFile, browserSave }, leaving);
    const { saved } = result;
    store.set((s) => {
      const refresh = { libraryRevision: s.libraryRevision + 1 };
      if (leaving || s.project.meta.id !== project.meta.id || s.folderFile !== folderFile || s.browserSave !== browserSave) return refresh;
      // 另存后的撤销、重做及保存期间的新修改也属于新副本。
      const fork = saved.project.meta.id !== project.meta.id;
      const adopt = (p: typeof project) => !fork ? p : {
        ...p, meta: { ...p.meta, id: saved.project.meta.id, createdAt: saved.project.meta.createdAt },
      };
      return {
        ...refresh,
        browserSave: saved.browserSave,
        browserSnapshot: saved.project,
        savedProject: folderFile ? s.savedProject : saved.project,
        project: s.project === project ? saved.project : adopt(s.project),
        ...(fork ? { past: s.past.map(adopt), future: s.future.map(adopt) } : {}),
      };
    });
    return result;
  } finally {
    store.set({ savingBrowser: false });
  }
}

export async function saveToBrowser() {
  flushPendingWorkspace();
  try {
    const { copy } = await saveBrowserProject();
    toast(copy ? tr('原版本已保留，修改已另存为浏览器副本。') : tr('已保存到浏览器，可在「打开 → 浏览器里的作品」找到。'), 'success');
  } catch {
    toast(tr('无法保存到浏览器，请导出文件或另存到 mywork。'), 'error');
  }
}

export async function saveNow() {
  if (getState().savingFolder || getState().savingBrowser) return;
  if (!getState().folderFile) return saveToBrowser();
  try {
    const name = await saveMyWork();
    toast(tr('已保存回 mywork/{0}', name), 'success');
  } catch (error) {
    toast(error instanceof Error ? error.message : tr('无法保存回原文件。'), 'error');
  }
}

export function doUndo() {
  if (getState().mode === 'code') undoWorkspace(false);
  else undo();
}
export function doRedo() {
  if (getState().mode === 'code') undoWorkspace(true);
  else redo();
}

export function TopBar() {
  const language = useLanguage();
  const name = useStore((s) => s.project.meta.name);
  const folderFile = useStore((s) => s.folderFile);
  const saving = useStore((s) => s.savingFolder || s.savingBrowser);
  const mode = useStore((s) => s.mode);
  const canUndo = useStore((s) => s.past.length > 0 || s.mode === 'code');
  const canRedo = useStore((s) => s.future.length > 0 || s.mode === 'code');
  const runState = useStore((s) => s.runState);
  const idle = runState === 'idle';

  const switchMode = (m: WorkMode) => {
    if (mode === 'code' && m !== 'code') flushPendingWorkspace();
    if (m !== 'play' && runState !== 'idle') resetProject();
    const selected = getState().selectedIds[0];
    store.set(m === 'code' && selected ? { mode: m, codeTargetId: selected } : { mode: m });
  };

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">🧊</span>
        <div className="brand-text">
          <b>{tr('形状魔法工坊')}</b>
          {language === 'zh-CN' && <small>ShapeCraft 3D</small>}
        </div>
      </div>

      <input
        className="project-name"
        value={name}
        maxLength={40}
        onChange={(e) => setProjectName(e.target.value)}
        aria-label={tr('作品名称')}
        title={folderFile ? tr('当前文件：mywork/{0}', folderFile.name) : tr('点击修改作品名称')}
      />

      <div className="tb-group">
        <button type="button" className="tb-btn" aria-label={tr('新建')} disabled={saving} onClick={() => store.set({ showExamples: true })} title={tr('新建作品或打开示例')}>
          ✨<span>{tr('新建')}</span>
        </button>
        <button type="button" className="tb-btn" aria-label={tr('保存')} disabled={saving} onClick={saveNow} title={folderFile ? tr('保存回 mywork/{0}（Ctrl+S）', folderFile.name) : tr('保存到浏览器（Ctrl+S）')}>
          💾<span>{tr('保存')}</span>
        </button>
        <button type="button" className="tb-btn" aria-label={tr('打开')} disabled={saving} onClick={() => store.set({ showOpen: true })} title={tr('打开作品、导入/导出文件')}>
          📂<span>{tr('打开')}</span>
        </button>
      </div>

      <div className="tb-group">
        <button type="button" className="tb-btn icon" onClick={doUndo} disabled={!canUndo || !idle} title={tr('撤销（Ctrl+Z）')}>
          ↩️
        </button>
        <button type="button" className="tb-btn icon" onClick={doRedo} disabled={!canRedo || !idle} title={tr('重做（Ctrl+Y）')}>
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
            title={tr(m.tip)}
          >
            <span className="mode-icon">{m.icon}</span>
            {tr(m.label)}
          </button>
        ))}
      </nav>

      <div className="tb-group run-group">
        <button type="button" className="run-btn go" onClick={runProject} title={tr('运行程序')}>
          {tr('▶ 运行')}
        </button>
        <button type="button" className="run-btn stop" onClick={stopProject} disabled={runState !== 'running'} title={tr('停止所有程序')}>
          {tr('■ 停止')}
        </button>
        <button type="button" className="run-btn reset" onClick={resetProject} disabled={idle} title={tr('恢复到运行前的样子')}>
          {tr('⟲ 重置')}
        </button>
      </div>
      <label className="language-picker" title={tr('语言')}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <circle cx="10" cy="10" r="8" />
          <ellipse cx="10" cy="10" rx="3.5" ry="8" />
          <path d="M2 10h16" />
        </svg>
        <select aria-label={tr('语言')} value={language} onChange={(event) => {
          flushPendingWorkspace();
          setLanguage(event.target.value === 'en' ? 'en' : 'zh-CN');
        }}>
          <option value="zh-CN" lang="zh-CN">简体中文</option>
          <option value="en" lang="en">English</option>
        </select>
      </label>
    </header>
  );
}
