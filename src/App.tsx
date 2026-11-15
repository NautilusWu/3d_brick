import { useEffect } from 'react';
import { TopBar, doRedo, doUndo, saveNow } from './components/TopBar';
import { Viewport } from './components/Viewport';
import { BuildPanel } from './components/BuildPanel';
import { PropertyPanel } from './components/PropertyPanel';
import { PaintSidePanel, PaintWorkspace } from './components/PaintEditor';
import { CodeSidePanel, CodeWorkspace } from './components/CodeEditor';
import { ExamplesDialog, GuideCard, OpenDialog, PlayPanel, ToastView } from './components/Overlays';
import { deleteSelected, duplicateSelected, getState, groupSelected, loadProject, store, useStore } from './scene/store';
import { autosave, loadAutosave } from './storage/projectIO';
import { nudgeSelected, nudgeVectorForKey } from './scene/editing';
import { monsterExample } from './scene/examples';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SaveTemplateDialog, TemplateLibrary } from './components/TemplateLibrary';

let booted = false;
function boot() {
  if (booted) return;
  booted = true;
  const saved = loadAutosave();
  loadProject(saved ?? monsterExample());
  // 自动保存（停止操作 0.8 秒后写入浏览器）
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = store.get().project;
  store.subscribe(() => {
    const p = store.get().project;
    if (p === last) return;
    last = p;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!autosave(store.get().project)) console.warn('自动保存失败：存储空间不足');
    }, 800);
  });
  window.addEventListener('beforeunload', () => autosave(store.get().project));
}
boot();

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
  useShortcuts();

  return (
    <div className={'app mode-' + mode}>
      <TopBar />
      <main className="main">
        <aside className="left">
          {mode === 'build' && <BuildPanel />}
          {mode === 'paint' && <PaintSidePanel />}
          {mode === 'code' && <CodeSidePanel />}
          {mode === 'play' && <PlayPanel />}
        </aside>
        <section className="center">
          {mode === 'paint' && (
            <ErrorBoundary name="绘画">
              <PaintWorkspace />
            </ErrorBoundary>
          )}
          {mode === 'code' && (
            <ErrorBoundary name="编程">
              <CodeWorkspace />
            </ErrorBoundary>
          )}
          <div className="viewport-wrap">
            <ErrorBoundary name="3D 场景">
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
      <ToastView />
    </div>
  );
}
