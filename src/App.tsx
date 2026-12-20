import { tr } from './i18n/language';
import { useLanguage } from './i18n/useLanguage';
import { lazy, Suspense, useEffect } from 'react';
import { TopBar, doRedo, doUndo, saveNow } from './components/TopBar';
import { Viewport } from './components/Viewport';
import { BuildPanel } from './components/BuildPanel';
import { PropertyPanel } from './components/PropertyPanel';
import { PaintSidePanel, PaintWorkspace } from './components/PaintEditor';
import { ExamplesDialog, GuideCard, OpenDialog, PlayPanel, ToastView } from './components/Overlays';
import { deleteSelected, duplicateSelected, getState, groupSelected, loadProject, store, toast, useStore } from './scene/store';
import { autosave, loadAutosave, onDraftWritten, type ProjectDraft } from './storage/projectIO';
import { nudgeSelected, nudgeVectorForKey } from './scene/editing';
import { monsterExample } from './scene/examples';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SaveTemplateDialog, TemplateLibrary } from './components/TemplateLibrary';
import { flushPendingWorkspace } from './blocks/pendingWorkspace';

// 建造和试玩只需积木编译器，第一次进入编程时再加载 Blockly 编辑器。
const ShapeDesigner = lazy(() => import('./components/ShapeDesigner'));
const CodeSidePanel = lazy(() => import('./components/CodeEditor').then((m) => ({ default: m.CodeSidePanel })));
const CodeWorkspace = lazy(() => import('./components/CodeEditor').then((m) => ({ default: m.CodeWorkspace })));

export async function initializeProject() {
  const saved = await loadAutosave().catch(() => {
    toast(tr('无法恢复浏览器草稿，可在「打开」中选择作品文件。'), 'error');
    return null;
  });
  loadProject(saved?.project ?? monsterExample(), saved ?? {});
  // 自动保存（停止操作 0.8 秒后写入浏览器）
  let timer: ReturnType<typeof setTimeout> | undefined;
  const currentDraft = (): ProjectDraft => {
    const { project, savedProject, folderFile, browserSave, browserSnapshot } = store.get();
    return { project, edited: project !== savedProject, folderFile, browserSave, inLibrary: project === browserSnapshot };
  };
  const sameDraft = (a: ProjectDraft, b: ProjectDraft) =>
    a.project === b.project && a.folderFile === b.folderFile && a.browserSave === b.browserSave &&
    a.edited === b.edited && a.inLibrary === b.inLibrary;
  let last = currentDraft();
  let savedDraft = last;
  let saving: ProjectDraft | undefined;
  let warned = false;
  onDraftWritten((draft) => { savedDraft = draft; });
  async function saveDraft() {
    clearTimeout(timer);
    const state = currentDraft();
    if (saving ? sameDraft(state, saving) : sameDraft(state, savedDraft)) return;
    saving = state;
    const ok = await autosave(state);
    if (saving === state) saving = undefined;
    if (!ok && !warned) toast(tr('草稿自动保存失败，请用「导出文件」保留修改。'), 'error');
    warned = !ok;
  }
  store.subscribe(() => {
    const state = currentDraft();
    if (sameDraft(state, last)) return;
    last = state;
    clearTimeout(timer);
    timer = setTimeout(() => void saveDraft(), 800);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    flushPendingWorkspace();
    void saveDraft();
  });
  window.addEventListener('beforeunload', (event) => {
    flushPendingWorkspace();
    const s = currentDraft();
    if (!saving && sameDraft(s, savedDraft)) return;
    void saveDraft();
    if (!s.edited) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return (
    t.tagName === 'INPUT' ||
    t.tagName === 'TEXTAREA' ||
    t.tagName === 'SELECT' ||
    t.isContentEditable ||
    !!t.closest?.('.blockly-host')
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (getState().shapeDialog || getState().showTemplates || getState().showSaveTemplate) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const s = getState();
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveNow();
        return;
      }
      if (isTyping(e)) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        doRedo();
        return;
      }
      if (s.mode !== 'build' || s.runState !== 'idle') return;
      if (s.showTemplates || s.showSaveTemplate || s.showOpen || s.showExamples) return; // 对话框打开时不动场景
      // 键盘移动选中的物体（方向键 / WASD / PageUp / PageDown，Shift = 10 倍）
      if (!mod && !e.altKey && s.prefs.keyTarget === 'object' && s.selectedIds.length) {
        const v = nudgeVectorForKey(e.key, s.prefs.movePlane, s.prefs.moveStep, e.shiftKey);
        if (v) {
          e.preventDefault();
          nudgeSelected(v);
          return;
        }
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (mod && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        groupSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteSelected();
      } else if (mod || e.altKey) {
        return;
      } else if (e.key === '1') store.set({ transformMode: 'translate' });
      else if (e.key === '2' || e.key === 'e' || e.key === 'E') store.set({ transformMode: 'rotate' });
      else if (e.key === '3' || e.key === 'r' || e.key === 'R') store.set({ transformMode: 'scale' });
      else if (e.key === 'Escape') store.set({ selectedIds: [] });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export default function App() {
  const mode = useStore((s) => s.mode);
  const shapeDialog = useStore(s => s.shapeDialog);
  useShortcuts();
  const language = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = tr('形状魔法工坊 ShapeCraft 3D');
  }, [language]);

  return (
    <div className={'app mode-' + mode}>
      <TopBar />
      <main className="main">
        <aside className="left">
          {mode === 'build' && <BuildPanel />}
          {mode === 'paint' && <PaintSidePanel />}
          {mode === 'code' && (
            <ErrorBoundary name={tr('角色列表')}>
              <Suspense fallback={null}><CodeSidePanel /></Suspense>
            </ErrorBoundary>
          )}
          {mode === 'play' && <PlayPanel />}
        </aside>
        <section className="center">
          {mode === 'paint' && (
            <ErrorBoundary name={tr('绘画')}>
              <PaintWorkspace />
            </ErrorBoundary>
          )}
          {mode === 'code' && (
            <ErrorBoundary name={tr('编程')}>
              <Suspense fallback={<div className="empty-tip" role="status">{tr('正在加载积木…')}</div>}>
                <CodeWorkspace />
              </Suspense>
            </ErrorBoundary>
          )}
          <div className="viewport-wrap">
            <ErrorBoundary name={tr('3D 场景')}>
              <Viewport />
            </ErrorBoundary>
            <GuideCard />
          </div>
        </section>
        {(mode === 'build' || mode === 'paint') && (
          <aside className="right">
            <PropertyPanel />
          </aside>
        )}
      </main>
      <ExamplesDialog />
      <OpenDialog />
      <TemplateLibrary />
      <SaveTemplateDialog />
      {shapeDialog && <ErrorBoundary name={tr('形状设计')}>
        <Suspense fallback={null}><ShapeDesigner key={shapeDialog} /></Suspense>
      </ErrorBoundary>}
      <ToastView />
    </div>
  );
}
