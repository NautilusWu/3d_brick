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
async function confirmLeave(): Promise<boolean> {
  flushPendingWorkspace();
  const s = store.get();
  if (s.project === s.savedProject) return true;
  const err = await saveBrowserProject(s.project);
  if (err) return window.confirm(`当前作品没能自动保存（${err}）。仍然要离开吗？`);
  toast(`“${s.project.meta.name}”已自动保存到“我的作品”`, 'success');
  return true;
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
      toast(`打开了“${p.meta.name}”`, 'success');
    } finally {
      setSwitching(false);
    }
  };
  return (
    <Modal title="✨ 开始一个新作品" onClose={close}>
      <div className="example-grid">
        <button type="button" className="example-card blank" disabled={switching} onClick={() => void start(() => createEmptyProject('我的作品'))}>
          <div className="ex-emoji">📄</div>
          <b>空白作品</b>
          <span>从零开始自由创造</span>
        </button>
        {EXAMPLES.map((ex) => (
          <button key={ex.id} type="button" className="example-card" disabled={switching} onClick={() => void start(ex.create)}>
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
  const folderFile = useStore((s) => s.folderFile);
  const savingFolder = useStore((s) => s.savingFolder);
  const revision = useStore((s) => s.libraryRevision);
  const [list, setList] = useState<SavedProjectInfo[]>([]);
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
  const busy = switching || savingFolder;

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    folderRequest.current = request;
    setFolderFiles([]);
    setFolderAvailable(false);
    setFolderStatus('正在读取 mywork…');
    setOpeningFile(null);
    setSaveAsName(null);
    setSaveAsError('');
    listFolderProjects(request.signal).then((files) => {
      if (request.signal.aborted) return;
      setFolderFiles(files);
      setFolderAvailable(true);
      setFolderStatus(files.length ? '' : 'mywork 文件夹里还没有作品文件。');
    }).catch((error: unknown) => {
      if (!request.signal.aborted) setFolderStatus(error instanceof Error ? error.message : '无法读取 mywork');
    });
    return () => {
      request.abort();
      folderRequest.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLibraryStatus('正在读取浏览器作品…');
    listSavedProjects().then((items) => {
      if (cancelled) return;
      setList(items);
      setLibraryStatus(items.length ? '' : '这个浏览器里还没有保存过作品。');
    }).catch(() => {
      if (cancelled) return;
      setList([]);
      setLibraryStatus('无法读取浏览器里的作品。');
    });
    return () => { cancelled = true; };
  }, [open, revision]);

  if (!open) return null;
  const close = () => {
    folderRequest.current?.abort();
    store.set({ showOpen: false });
  };

  function showProject(p: typeof project, message: string, file?: FolderFile) {
    resetProject();
    loadProject(p, { folderFile: file });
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
      if (!request.signal.aborted && await confirmLeave()) showProject(loaded, '打开了', file);
    } catch (error) {
      if (!request.signal.aborted) toast(`打开失败：${error instanceof Error ? error.message : error}`, 'error');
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
      setFolderFiles((files) => [...new Set([...files, name])].sort((a, b) => a.localeCompare(b, 'zh-CN')));
      setFolderStatus('');
      setSaveAsName(null);
      toast(`已保存到 mywork/${name}`, 'success');
    } catch (error) {
      setSaveAsError(error instanceof Error ? error.message : '无法另存到 mywork。');
    }
  }

  return (
    <Modal title="📂 我的作品" onClose={() => { if (!busy) close(); }}>
      <div className="open-actions">
        {folderFile && <button type="button" className="primary-btn" disabled={busy} onClick={saveNow}>💾 保存回原文件</button>}
        <button type="button" className="primary-btn" disabled={busy} onClick={saveToBrowser}>
          💾 保存到浏览器
        </button>
        <button type="button" className="act-btn" onClick={() => {
          flushPendingWorkspace();
          try {
            exportProjectFile(store.get().project);
          } catch (error) {
            toast(error instanceof Error ? error.message : '作品导出失败，请重试。', 'error');
          }
        }}>
          ⬇️ 导出文件（.json）
        </button>
        <button type="button" className="act-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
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
          onClick={async () => {
            try {
              const n = await exportSTL(project);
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
            setSwitching(true);
            try {
              const p = await importProjectFile(file);
              if (await confirmLeave()) showProject(p, '导入了');
            } catch (err) {
              toast(`导入失败：${err instanceof Error ? err.message : err}`, 'error');
            } finally {
              setSwitching(false);
            }
          }}
        />
      </div>
      <section className="saved-list" aria-label="作品文件夹">
        <h3 className="tpl-h">📁 项目文件夹 · mywork</h3>
        {folderStatus && <div className="empty-tip">{folderStatus}</div>}
        {folderAvailable && saveAsName === null && (
          <button type="button" className="act-btn" disabled={busy} onClick={() => {
            setSaveAsError('');
            setSaveAsName(folderFile ? folderFile.name.slice(0, -PROJECT_FILE_EXTENSION.length) + ' 副本' : project.meta.name);
          }}>另存到 mywork</button>
        )}
        {saveAsName !== null && (
          <form className="folder-save-form" onSubmit={(event) => void saveAs(event)}>
            <label htmlFor="folder-save-name">文件名</label>
            <input id="folder-save-name" value={saveAsName} onChange={(e) => setSaveAsName(e.target.value)} autoFocus required disabled={busy} />
            <button type="submit" className="primary-btn" disabled={busy}>{savingFolder ? '保存中…' : '另存'}</button>
            <button type="button" className="act-btn" disabled={busy} onClick={() => setSaveAsName(null)}>取消</button>
            {saveAsError && <p role="alert">{saveAsError}</p>}
          </form>
        )}
        {folderFiles.map((name) => (
          <div key={name} className={'saved-item' + (folderFile?.name === name ? ' current' : '')}>
            <div className="saved-info">
              <b>{name.slice(0, -PROJECT_FILE_EXTENSION.length)}</b>
              {folderFile?.name === name && <small>正在编辑 · 保存回此文件</small>}
            </div>
            <button type="button" className="act-btn" disabled={busy} onClick={() => void openFolderFile(name)}>
              {openingFile === name ? '打开中…' : '打开'}
            </button>
          </div>
        ))}
      </section>
      <section className="saved-list" aria-label="浏览器里的作品">
        <h3 className="tpl-h">💾 浏览器里的作品</h3>
        {libraryStatus && <div className="empty-tip">{libraryStatus}</div>}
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
              disabled={busy}
              onClick={async () => {
                setSwitching(true);
                try {
                  if (!(await confirmLeave())) return;
                  const p = await loadProjectFromLibrary(item.id);
                  showProject(p, '打开了');
                } catch (err) {
                  toast(`打开失败：${err instanceof Error ? err.message : err}`, 'error');
                } finally {
                  setSwitching(false);
                }
              }}
            >
              打开
            </button>
            <button
              type="button"
              className="act-btn danger"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`确定删除“${item.name}”吗？删除后不能恢复。`)) return;
                try {
                  await deleteProjectFromLibrary(item.id);
                  store.set((s) => ({ libraryRevision: s.libraryRevision + 1 }));
                } catch {
                  toast('无法删除浏览器里的作品。', 'error');
                }
              }}
            >
              删除
            </button>
          </div>
        ))}
      </section>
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
