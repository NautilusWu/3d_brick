import { tr, getLanguage } from '../i18n/language';
import { useEffect, useRef, useState } from 'react';
import { loadProject, store, toast, useStore } from '../scene/store';
import { createEmptyProject } from '../scene/factory';
import { EXAMPLES } from '../scene/examples';
import {
  deleteProjectFromLibrary,
  exportProjectFile,
  importProjectFile,
  listOtherDrafts,
  loadDraftCopy,
  listSavedProjects,
  loadProjectFromLibrary,
  type BrowserSave,
  type DraftInfo,
  type SavedProjectInfo,
} from '../storage/projectIO';
import { resetProject, restartProject, runProject, stopProject } from '../runtime/controller';
import { saveBrowserProject, saveNow, saveToBrowser } from './TopBar';
import { flushPendingWorkspace } from '../blocks/pendingWorkspace';
import { exportGLB, exportSTL, STL_MM_PER_UNIT } from '../storage/exportModel';
import { isMuted, setMuted } from '../runtime/sound';
import { Toggle } from '../ui/fields';
import { listFolderProjects, loadFolderProject } from '../storage/folderProjects';
import { saveMyWork } from '../storage/saveMyWork';
import { PROJECT_FILE_EXTENSION, type FolderFile } from '../storage/projectFile';

export function ToastView() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  return (
    <div key={t.id} className={'toast toast-' + t.kind} role="status">
      {t.text}
    </div>
  );
}

export function Modal({ title, onClose, children, className = '' }: { className?: string; title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (e.key === 'Escape' && dialogs[dialogs.length-1]?.getAttribute('aria-label') === title) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, title]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={('modal ' + className).trim()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="close-btn" onClick={onClose} aria-label={tr('关闭')}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** 离开时只能新建记录，即使即将打开的存档与当前作品同 ID。 */
async function confirmLeave(): Promise<boolean> {
  flushPendingWorkspace();
  const s = store.get();
  if (s.project === s.savedProject) return true;
  try {
    // 当前文件可能刚刚手动保存到浏览器。仅当这份存档仍存在且没有变化时跳过备份。
    if (s.browserSnapshot === s.project && s.browserSave) {
      const source = s.browserSave;
      const matches = (await listSavedProjects()).some((p) => p.id === source.id && p.updatedAt === source.updatedAt);
      if (matches && store.get().project === s.project) return true;
    }
    await saveBrowserProject(true);
    if (store.get().project === s.project) return true;
    toast(tr('保存时作品又有修改，请重新选择要打开的作品。'), 'info');
    return false;
  } catch {
    return window.confirm(tr('当前修改未能保存到浏览器。仍要离开并放弃修改吗？'));
  }
}

export function ExamplesDialog() {
  const open = useStore((s) => s.showExamples);
  const [switching, setSwitching] = useState(false);
  if (!open) return null;
  const close = () => {
    if (!switching) store.set({ showExamples: false });
  };
  const start = async (create: () => ReturnType<typeof createEmptyProject>) => {
    setSwitching(true);
    try {
      if (!(await confirmLeave())) return;
      resetProject();
      const p = create();
      loadProject(p);
      store.set({ mode: 'build', showExamples: false });
      toast(tr('打开了“{0}”', p.meta.name), 'success');
    } finally {
      setSwitching(false);
    }
  };
  return (
    <Modal title={tr('✨ 开始一个新作品')} onClose={close}>
      <div className="example-grid">
        <button type="button" className="example-card blank" disabled={switching} onClick={() => void start(() => createEmptyProject(tr('我的作品')))}>
          <div className="ex-emoji">📄</div>
          <b>{tr('空白作品')}</b>
          <span>{tr('从零开始自由创造')}</span>
        </button>
        {EXAMPLES.map((ex) => (
          <button key={ex.id} type="button" className="example-card" disabled={switching} onClick={() => void start(ex.create)}>
            <div className="ex-emoji">{ex.emoji}</div>
            <b>{tr(ex.title)}</b>
            <span>{tr(ex.learn)}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function OpenDialog() {
  const open = useStore((s) => s.showOpen);
  const project = useStore((s) => s.project);
  const folderFile = useStore((s) => s.folderFile);
  const savingFolder = useStore((s) => s.savingFolder);
  const savingBrowser = useStore((s) => s.savingBrowser);
  const browserSave = useStore((s) => s.browserSave);
  const revision = useStore((s) => s.libraryRevision);
  const [list, setList] = useState<SavedProjectInfo[]>([]);
  const [drafts, setDrafts] = useState<DraftInfo[]>([]);
  const [libraryStatus, setLibraryStatus] = useState('');
  const [switching, setSwitching] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRequest = useRef<AbortController | null>(null);
  const [folderFiles, setFolderFiles] = useState<string[]>([]);
  const [folderStatus, setFolderStatus] = useState('');
  const [folderAvailable, setFolderAvailable] = useState(false);
  const [openingFile, setOpeningFile] = useState<string | null>(null);
  const [saveAsName, setSaveAsName] = useState<string | null>(null);
  const [saveAsError, setSaveAsError] = useState('');
  const busy = switching || savingFolder || savingBrowser;

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    folderRequest.current = request;
    setFolderFiles([]);
    setFolderAvailable(false);
    setFolderStatus(tr('正在读取 mywork…'));
    setOpeningFile(null);
    setSaveAsName(null);
    setSaveAsError('');
    listFolderProjects(request.signal).then((files) => {
      if (request.signal.aborted) return;
      setFolderFiles(files);
      setFolderAvailable(true);
      setFolderStatus(files.length ? '' : tr('mywork 文件夹里还没有作品文件。'));
    }).catch((error: unknown) => {
      if (!request.signal.aborted) setFolderStatus(error instanceof Error ? error.message : tr('无法读取 mywork'));
    });
    return () => {
      request.abort();
      folderRequest.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLibraryStatus(tr('正在读取浏览器作品…'));
    Promise.all([listSavedProjects(), listOtherDrafts()]).then(([items, drafts]) => {
      if (cancelled) return;
      setDrafts(drafts);
      setList(items);
      setLibraryStatus(items.length ? '' : tr('这个浏览器里还没有保存过作品。'));
    }).catch(() => {
      if (cancelled) return;
      setDrafts([]);
      setList([]);
      setLibraryStatus(tr('无法读取浏览器里的作品。'));
    });
    return () => { cancelled = true; };
  }, [open, revision]);

  if (!open) return null;
  const close = () => {
    folderRequest.current?.abort();
    store.set({ showOpen: false });
  };

  function showProject(p: typeof project, message: string, opts: { folderFile?: FolderFile; browserSave?: BrowserSave; edited?: boolean } = {}) {
    resetProject();
    loadProject(p, opts);
    close();
    store.set({ mode: 'build' });
    toast(`${message}“${p.meta.name}”`, 'success');
  }

  async function openFolderFile(name: string) {
    const request = folderRequest.current;
    if (!request || busy) return;
    setSwitching(true);
    setOpeningFile(name);
    try {
      const { project: loaded, file } = await loadFolderProject(name, request.signal);
      if (!request.signal.aborted && await confirmLeave()) showProject(loaded, tr('打开了'), { folderFile: file });
    } catch (error) {
      if (!request.signal.aborted) toast(tr('打开失败：{0}', error instanceof Error ? error.message : error), 'error');
    } finally {
      setOpeningFile(null);
      setSwitching(false);
    }
  }

  async function saveAs(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveAsName === null || busy) return;
    setSaveAsError('');
    try {
      const name = await saveMyWork(saveAsName);
      setFolderFiles((files) => [...new Set([...files, name])].sort((a, b) => a.localeCompare(b, getLanguage())));
      setFolderStatus('');
      setSaveAsName(null);
      toast(tr('已保存到 mywork/{0}', name), 'success');
    } catch (error) {
      setSaveAsError(error instanceof Error ? error.message : tr('无法另存到 mywork。'));
    }
  }

  return (
    <Modal title={tr('📂 我的作品')} onClose={() => { if (!busy) close(); }}>
      <div className="open-actions">
        {folderFile && <button type="button" className="primary-btn" disabled={busy} onClick={saveNow}>{tr('💾 保存回原文件')}</button>}
        <button type="button" className="primary-btn" disabled={busy} onClick={saveToBrowser}>
          {tr('💾 保存到浏览器')}
        </button>
        <button type="button" className="act-btn" onClick={() => {
          flushPendingWorkspace();
          try {
            exportProjectFile(store.get().project);
          } catch (error) {
            toast(error instanceof Error ? error.message : tr('作品导出失败，请重试。'), 'error');
          }
        }}>
          {tr('⬇️ 导出文件（.json）')}
        </button>
        <button type="button" className="act-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
          {tr('⬆️ 从文件导入')}
        </button>
        <button
          type="button"
          className="act-btn"
          title={tr('带颜色和绘画，可以用其他 3D 软件打开')}
          onClick={async () => {
            try {
              const n = await exportGLB(project);
              toast(tr('导出了 {0} 个立体零件（.glb）', n), 'success');
            } catch (err) {
              toast(tr('导出失败：{0}', err instanceof Error ? err.message : err), 'error');
            }
          }}
        >
          {tr('🧊 导出 3D 模型（.glb）')}
        </button>
        <button
          type="button"
          className="act-btn"
          title={tr('用于 3D 打印：1 格 = {0} 毫米，Z 轴朝上', STL_MM_PER_UNIT)}
          onClick={async () => {
            try {
              const n = await exportSTL(project);
              toast(tr('导出了 {0} 个零件（.stl），1 格 = {1} 毫米', n, STL_MM_PER_UNIT), 'success');
            } catch (err) {
              toast(tr('导出失败：{0}', err instanceof Error ? err.message : err), 'error');
            }
          }}
        >
          {tr('🖨️ 导出 3D 打印（.stl）')}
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
            setSwitching(true);
            try {
              const p = await importProjectFile(file);
              if (await confirmLeave()) showProject(p, tr('导入了'));
            } catch (err) {
              toast(tr('导入失败：{0}', err instanceof Error ? err.message : err), 'error');
            } finally {
              setSwitching(false);
            }
          }}
        />
      </div>
      <section className="saved-list" aria-label={tr('作品文件夹')}>
        <h3 className="tpl-h">{tr('📁 项目文件夹 · mywork')}</h3>
        {folderStatus && <div className="empty-tip">{folderStatus}</div>}
        {folderAvailable && saveAsName === null && (
          <button type="button" className="act-btn" disabled={busy} onClick={() => {
            setSaveAsError('');
            setSaveAsName(folderFile ? folderFile.name.slice(0, -PROJECT_FILE_EXTENSION.length) + tr(' 副本') : project.meta.name);
          }}>{tr('另存到 mywork')}</button>
        )}
        {saveAsName !== null && (
          <form className="folder-save-form" onSubmit={(event) => void saveAs(event)}>
            <label htmlFor="folder-save-name">{tr('文件名')}</label>
            <input id="folder-save-name" value={saveAsName} onChange={(e) => setSaveAsName(e.target.value)} autoFocus required disabled={busy} />
            <button type="submit" className="primary-btn" disabled={busy}>{savingFolder ? tr('保存中…') : tr('另存')}</button>
            <button type="button" className="act-btn" disabled={busy} onClick={() => setSaveAsName(null)}>{tr('取消')}</button>
            {saveAsError && <p role="alert">{saveAsError}</p>}
          </form>
        )}
        {folderFiles.map((name) => (
          <div key={name} className={'saved-item' + (folderFile?.name === name ? ' current' : '')}>
            <div className="saved-info">
              <b>{name.slice(0, -PROJECT_FILE_EXTENSION.length)}</b>
              {folderFile?.name === name && <small>{tr('正在编辑 · 保存回此文件')}</small>}
            </div>
            <button type="button" className="act-btn" disabled={busy} onClick={() => void openFolderFile(name)}>
              {openingFile === name ? tr('打开中…') : tr('打开')}
            </button>
          </div>
        ))}
      </section>
      <section className="saved-list" aria-label={tr('浏览器里的作品')}>
        <h3 className="tpl-h">{tr('💾 浏览器里的作品')}</h3>
        <div className="hint">{tr('切换作品时，未保存的修改会单独保留在这里。其他窗口已更新的作品也会保留原版。')}</div>
        {libraryStatus && <div className="empty-tip">{libraryStatus}</div>}
        {list.map((item) => (
          <div key={item.id} className={'saved-item' + (!folderFile && item.id === browserSave?.id ? ' current' : '')}>
            <div className="saved-info">
              <b>{item.name}</b>
              <small>
                {new Date(item.updatedAt).toLocaleString(getLanguage())} · {item.objectCount} {tr('个物体')}
                {item.copy && tr(' · 副本')}
                {!folderFile && item.id === browserSave?.id && tr(' · 正在编辑')}
              </small>
            </div>
            <button
              type="button"
              className="act-btn"
              disabled={busy}
              onClick={async () => {
                setSwitching(true);
                try {
                  const p = await loadProjectFromLibrary(item.id);
                  if (!(await confirmLeave())) return;
                  showProject(p, tr('打开了'), { browserSave: { id: p.meta.id, updatedAt: p.meta.updatedAt } });
                } catch (err) {
                  toast(tr('打开失败：{0}', err instanceof Error ? err.message : err), 'error');
                } finally {
                  setSwitching(false);
                }
              }}
            >
              {tr('打开')}
            </button>
            <button
              type="button"
              className="act-btn danger"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(tr('确定删除“{0}”吗？删除后不能恢复。', item.name))) return;
                try {
                  await deleteProjectFromLibrary(item);
                } catch (err) {
                  toast(err instanceof Error ? err.message : tr('无法删除浏览器里的作品。'), 'error');
                } finally {
                  store.set((s) => ({ libraryRevision: s.libraryRevision + 1 }));
                }
              }}
            >
              {tr('删除')}
            </button>
          </div>
        ))}
      </section>
      {drafts.length > 0 && (
        <section className="saved-list" aria-label={tr('其他窗口的草稿')}>
          <h3 className="tpl-h">{tr('📝 其他窗口的草稿')}</h3>
          {drafts.map((draft) => (
            <div key={draft.key} className="saved-item">
              <div className="saved-info">
                <b>{draft.name}</b>
                <small>{new Date(draft.updatedAt).toLocaleString(getLanguage())} · {draft.objectCount} {tr('个物体')}</small>
              </div>
              <button type="button" className="act-btn" disabled={busy} onClick={async () => {
                setSwitching(true);
                try {
                  const p = await loadDraftCopy(draft.key);
                  if (await confirmLeave()) showProject(p, tr('已复制草稿'), { edited: true });
                } catch (err) {
                  toast(err instanceof Error ? err.message : tr('无法读取草稿。'), 'error');
                } finally {
                  setSwitching(false);
                }
              }}>{tr('打开副本')}</button>
            </div>
          ))}
        </section>
      )}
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
        {tr('💡 小提示')}
      </button>
    );
  }
  const i = Math.min(step, guide.length - 1);
  return (
    <div className="guide-card">
      <div className="guide-head">
        <span>{tr('💡 小提示')} {i + 1}/{guide.length}</span>
        <button type="button" className="close-btn small" onClick={() => store.set({ guideOpen: false })} aria-label={tr('收起')}>
          ✕
        </button>
      </div>
      <p>{tr(guide[i])}</p>
      <div className="guide-nav">
        <button type="button" className="mini-btn" disabled={i === 0} onClick={() => setStep(i - 1)}>
          {tr('← 上一步')}
        </button>
        <button
          type="button"
          className="mini-btn primary"
          onClick={() => (i < guide.length - 1 ? setStep(i + 1) : store.set({ guideOpen: false }))}
        >
          {i < guide.length - 1 ? tr('下一步 →') : tr('知道啦！')}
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
        <b>{runState === 'running' ? tr('程序运行中…') : runState === 'stopped' ? tr('已停止') : tr('准备好了吗？')}</b>
      </div>
      <button type="button" className="big-play" onClick={() => (runState === 'idle' ? runProject() : restartProject())}>
        {runState === 'idle' ? tr('▶ 开始') : tr('🔁 重新开始')}
      </button>
      <button type="button" className="act-btn wide" disabled={runState !== 'running'} onClick={stopProject}>
        {tr('■ 停止')}
      </button>
      <button type="button" className="act-btn wide" disabled={runState === 'idle'} onClick={resetProject}>
        {tr('⟲ 恢复到运行前')}
      </button>
      <Toggle
        checked={!muted}
        onChange={(v) => {
          setMuted(!v);
          setMutedState(!v);
        }}
        label={tr('🔊 播放声音')}
      />
      <div className="panel-section">
        <div className="section-title">{tr('🕹️ 怎么玩')}</div>
        <ul className="howto">
          <li>
            <b>{tr('点击')}</b>{tr('角色 → “当角色被点击”')}
          </li>
          <li>
            {tr('按')}<b>{tr('键盘')}</b> {tr('→ “当按下…键”')}
          </li>
          <li>
            {tr('角色')}<b>{tr('撞到一起')}</b> {tr('→ “当碰到其他角色”')}
          </li>
        </ul>
      </div>
    </div>
  );
}
