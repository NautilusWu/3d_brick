import { useEffect, useRef } from 'react';
import * as Blockly from 'blockly/core';
import { registerBlocks, setCharacterProvider, setCustomExpressionProvider, setRouteProvider, shapecraftTheme, TOOLBOX } from '../blocks/blockDefs';
import { compileWorkspace } from '../blocks/compiler';
import { findFaceBox, KIND_EMOJI } from '../scene/factory';
import { getState, store, updateObject, useStore } from '../scene/store';
import { Section } from '../ui/fields';
import type { SceneObject } from '../types/scene';

/** 当前打开的 Blockly 工作区（给顶部撤销按钮用） */
export let activeWorkspace: Blockly.WorkspaceSvg | null = null;

function starterWorkspace() {
  return {
    blocks: {
      languageVersion: 0,
      blocks: [{ type: 'event_click', x: 40, y: 40 }],
    },
  };
}

/** 找到当前要编程的角色（场景根部的物体） */
export function useCodeTarget(): SceneObject | undefined {
  return useStore((s) => {
    const roots = s.project.objects.filter((o) => !o.parentId);
    return roots.find((o) => o.id === s.codeTargetId) ?? roots.find((o) => o.id === s.selectedIds[0]) ?? roots[0];
  });
}

export function CodeSidePanel() {
  const objects = useStore((s) => s.project.objects);
  const target = useCodeTarget();
  const roots = objects.filter((o) => !o.parentId);
  return (
    <div className="side-panel">
      <Section title="🎭 选择角色">
        <div className="hint">每个角色都可以有自己的程序。组合起来的物体是一个角色。</div>
        <div className="tree">
          {roots.map((o) => {
            let summary = '';
            if (o.script?.workspace) {
              try {
                const p = compileWorkspace(o.script.workspace);
                summary = p.handlers.length ? `${p.handlers.length} 段程序` : '';
              } catch {
                summary = '⚠️';
              }
            }
            return (
              <button
                key={o.id}
                type="button"
                className={'tree-item' + (o.id === target?.id ? ' selected' : '')}
                onClick={() => store.set({ codeTargetId: o.id, selectedIds: [o.id] })}
              >
                <span className="tree-emoji">{KIND_EMOJI[o.kind]}</span>
                <span className="tree-name">{o.name}</span>
                {summary && <span className="tree-badge small">{summary}</span>}
              </button>
            );
          })}
          {roots.length === 0 && <div className="empty-tip">场景里还没有角色，先去“建造”吧</div>}
        </div>
      </Section>
      <Section title="💡 怎么编程">
        <ol className="howto">
          <li>从积木区拖出积木</li>
          <li>
            接在黄色的 <b>“当…”</b> 积木下面
          </li>
          <li>
            点顶部 <b>▶ 运行</b>，再点一点角色
          </li>
        </ol>
      </Section>
    </div>
  );
}

export function CodeWorkspace() {
  const divRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const target = useCodeTarget();
  const targetId = target?.id;
  const loadedRef = useRef<{ id: string | null; data: unknown }>({ id: null, data: undefined });
  const loading = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();

  // 创建工作区
  useEffect(() => {
    registerBlocks();
    setRouteProvider(() => getState().project.objects
      .filter((o) => o.params.kind === 'polyline' && o.params.closed && o.params.points.length >= 3)
      .map((o) => [o.name, o.id]));
    const div = divRef.current!;
    const ws = Blockly.inject(div, {
      toolbox: TOOLBOX,
      renderer: 'zelos',
      theme: shapecraftTheme(),
      trashcan: true,
      sounds: false,
      grid: { spacing: 24, length: 2, colour: '#dfe6f5', snap: true },
      zoom: { controls: true, wheel: true, startScale: 0.75, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
      maxBlocks: 500,
    });
    wsRef.current = ws;
    activeWorkspace = ws;
    const ro = new ResizeObserver(() => Blockly.svgResize(ws));
    ro.observe(div);
    return () => {
      ro.disconnect();
      clearTimeout(saveTimer.current);
      ws.dispose();
      wsRef.current = null;
      if (activeWorkspace === ws) activeWorkspace = null;
      loadedRef.current = { id: null, data: undefined };
    };
  }, []);

  // 自定义表情下拉菜单
  useEffect(() => {
    setCustomExpressionProvider(() => {
      if (!targetId) return [];
      const box = findFaceBox(getState().project.objects, targetId);
      return (box?.expressions ?? []).map((e) => ({ id: e.id, name: e.name }));
    });
    setCharacterProvider(() =>
      getState()
        .project.objects.filter((o) => !o.parentId && o.id !== targetId)
        .map((o) => ({ id: o.id, name: o.name })),
    );
  }, [targetId]);

  // 保存修改
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || !targetId) return;
    const flush = () => {
      if (!wsRef.current) return;
      const data = Blockly.serialization.workspaces.save(ws);
      loadedRef.current = { id: targetId, data };
      updateObject(targetId, { script: { workspace: data } }, { coalesce: `script-${targetId}` });
    };
    const listener = (e: Blockly.Events.Abstract) => {
      if (loading.current || e.isUiEvent) return;
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flush, 300);
    };
    ws.addChangeListener(listener);
    return () => {
      ws.removeChangeListener(listener);
      // 切换角色前立即保存
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = undefined;
        if (getState().project.objects.some((o) => o.id === targetId)) flush();
      }
    };
  }, [targetId]);

  // 载入角色的程序（切换角色 / 撤销时）
  const scriptData = target?.script?.workspace;
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    if (loadedRef.current.id === (targetId ?? null) && loadedRef.current.data === scriptData) return;
    loading.current = true;
    try {
      ws.clear();
      if (targetId) {
        const data = scriptData ?? starterWorkspace();
        try {
          Blockly.serialization.workspaces.load(data as object, ws);
        } catch (err) {
          console.warn('程序载入失败', err);
        }
      }
      ws.clearUndo();
      ws.scrollCenter();
    } finally {
      loadedRef.current = { id: targetId ?? null, data: scriptData };
      // Blockly 的事件是异步触发的，稍后再允许保存
      setTimeout(() => (loading.current = false), 0);
    }
  }, [targetId, scriptData]);

  return (
    <div className="code-workspace">
      <div className="code-header">
        {target ? (
          <>
            正在给 <b>{KIND_EMOJI[target.kind]} {target.name}</b> 编程
          </>
        ) : (
          '场景里还没有角色'
        )}
        <span className="hint">拖积木到右边空白处，接在黄色“当…”积木下面</span>
      </div>
      <div ref={divRef} className="blockly-host" />
    </div>
  );
}
