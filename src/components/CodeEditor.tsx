import { tr } from '../i18n/language';
import { useLanguage } from '../i18n/useLanguage';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as Blockly from 'blockly/core';
import { registerBlocks, setCharacterProvider, setCustomExpressionProvider, setRouteProvider, shapecraftTheme, localizedToolbox } from '../blocks/blockDefs';
import { compileWorkspace } from '../blocks/compiler';
import { flushPendingWorkspace, registerWorkspaceFlush } from '../blocks/pendingWorkspace';
import { findFaceBox, KIND_EMOJI, objectTreeRows } from '../scene/factory';
import { getState, store, updateObject, useStore } from '../scene/store';
import { Section } from '../ui/fields';
import { ObjectList } from '../ui/ObjectList';
import type { SceneObject } from '../types/scene';

function starterWorkspace() {
  return {
    blocks: {
      languageVersion: 0,
      blocks: [{ type: 'event_click', x: 40, y: 40 }],
    },
  };
}

/** 从建造进入时优先沿用选中的物体，试玩返回时恢复上次的编程目标。 */
export function useCodeTarget(): SceneObject | undefined {
  return useStore((s) => {
    const objects = s.project.objects;
    const current = s.codeTargetId;
    const selected = s.selectedIds[0];
    return (selected && objects.find((o) => o.id === selected))
      || (current && objects.find((o) => o.id === current))
      || objects.find((o) => !o.parentId);
  });
}

const CharacterButton = memo(function CharacterButton({ obj, depth, selected }: { obj: SceneObject; depth: number; selected: boolean }) {
  const language = useLanguage();
  const workspace = obj.script?.workspace;
  const summary = useMemo(() => {
    if (!workspace) return '';
    try {
      const count = compileWorkspace(workspace).handlers.length;
      return count ? tr('{0} 段程序', count) : '';
    } catch {
      return '⚠️';
    }
  }, [workspace, language]);
  return (
    <button
      type="button"
      className={'tree-item' + (selected ? ' selected' : '')}
      title={obj.name}
      style={{ paddingLeft: 8 + Math.min(depth, 6) * 16 }}
      onClick={() => {
        flushPendingWorkspace();
        store.set({ codeTargetId: obj.id, selectedIds: [obj.id] });
      }}
    >
      <span className="tree-emoji">{KIND_EMOJI[obj.kind]}</span>
      <span className="tree-name">{obj.name}</span>
      {summary && <span className="tree-badge small">{summary}</span>}
    </button>
  );
});

export function CodeSidePanel() {
  const objects = useStore((s) => s.project.objects);
  const target = useCodeTarget();
  const [search, setSearch] = useState('');
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const tree = objectTreeRows(objects);
    return query ? tree.filter(({ obj }) => obj.name.toLowerCase().includes(query)) : tree;
  }, [objects, search]);
  return (
    <div className="side-panel">
      <Section title={tr('🎭 选择角色')}>
        <div className="hint">{tr('组合和里面的零件都能单独编程。也可以在画面中点选零件。')}</div>
        <input
          className="name-input"
          type="search"
          style={{ width: '100%', marginBottom: 6 }}
          placeholder={tr('查找角色')}
          aria-label={tr('搜索角色或零件')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ObjectList count={rows.length} selectedIndex={rows.findIndex(({ obj }) => obj === target)}
          empty={objects.length ? tr('没有找到匹配的角色或零件') : tr('场景里还没有角色，先去“建造”吧')}>
          {(i) => {
            const { obj, depth } = rows[i];
            return <CharacterButton key={obj.id} obj={obj} depth={depth} selected={obj === target} />;
          }}
        </ObjectList>
      </Section>
      <Section title={tr('💡 怎么编程')}>
        <ol className="howto">
          <li>{tr('从积木区拖出积木')}</li>
          <li>
            {tr('接在黄色的')} <b>{tr('“当…”')}</b> {tr('积木下面')}
          </li>
          <li>
            {tr('点顶部')} <b>{tr('▶ 运行')}</b>{tr('，再点一点角色')}
          </li>
        </ol>
      </Section>
    </div>
  );
}

export function CodeWorkspace() {
  const language = useLanguage();
  const renderedLanguage = useRef(language);
  const divRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const target = useCodeTarget();
  const targetId = target?.id;
  const loadedRef = useRef<{ id: string | null; data: unknown; snapshot: string } | null>(null);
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
      toolbox: localizedToolbox(),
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
    const flush = () => {
      clearTimeout(saveTimer.current);
      const loaded = loadedRef.current;
      const state = getState();
      if (!loaded?.id || loading.current || state.runState !== 'idle') return;
      const owner = state.project.objects.find((o) => o.id === loaded.id);
      if (!owner || owner.script?.workspace !== loaded.data) return;
      const data = Blockly.serialization.workspaces.save(ws);
      const snapshot = JSON.stringify(data);
      if (snapshot === loaded.snapshot) return;
      loadedRef.current = { id: loaded.id, data, snapshot };
      updateObject(loaded.id, { script: { workspace: data } }, { coalesce: `script-${loaded.id}` });
    };
    const finishEditing = () => {
      Blockly.WidgetDiv.hideIfOwnerIsInWorkspace(ws);
      flush();
    };
    const unregister = registerWorkspaceFlush(finishEditing, (redo) => ws.undo(redo));
    const onChange = (e: Blockly.Events.Abstract) => {
      if (loading.current || e.isUiEvent) return;
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flush, 300);
    };
    ws.addChangeListener(onChange);
    const ro = new ResizeObserver(() => Blockly.svgResize(ws));
    ro.observe(div);
    return () => {
      ro.disconnect();
      ws.removeChangeListener(onChange);
      finishEditing();
      unregister();
      ws.dispose();
      wsRef.current = null;
      loadedRef.current = null;
    };
  }, []);

  // 保留工作区和积木 ID。不要调用 clearUndo，它还会清掉正在排队的编辑事件。
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || renderedLanguage.current === language) return;
    const data = Blockly.serialization.workspaces.save(ws);
    const { scrollX, scrollY } = ws;
    loading.current = true;
    Blockly.Events.disable();
    try {
      registerBlocks();
      ws.updateToolbox(localizedToolbox());
      Blockly.serialization.workspaces.load(data, ws);
      ws.scroll(scrollX, scrollY);
      renderedLanguage.current = language;
      if (loadedRef.current) loadedRef.current.snapshot = JSON.stringify(Blockly.serialization.workspaces.save(ws));
    } finally {
      Blockly.Events.enable();
      loading.current = false;
    }
  }, [language]);

  // 自定义表情下拉菜单
  useEffect(() => {
    setCustomExpressionProvider(() => {
      if (!targetId) return [];
      const box = findFaceBox(getState().project.objects, targetId);
      return (box?.expressions ?? []).map((e) => ({ id: e.id, name: e.name }));
    });
    setCharacterProvider(() => {
      const objects = getState().project.objects;
      const names = new Map(objects.map((o) => [o.id, o.name]));
      return objectTreeRows(objects)
        .filter(({ obj }) => obj.id !== targetId)
        .map(({ obj }) => ({ id: obj.id, name: obj.parentId ? `${names.get(obj.parentId)} / ${obj.name}` : obj.name }));
    });
  }, [targetId]);

  // 载入角色的程序（切换角色 / 撤销时）
  const scriptData = target?.script?.workspace;
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    if (loadedRef.current?.id === (targetId ?? null) && loadedRef.current.data === scriptData) return;
    clearTimeout(saveTimer.current);
    loading.current = true;
    try {
      ws.clear();
      if (targetId) {
        const data = scriptData ?? starterWorkspace();
        try {
          Blockly.serialization.workspaces.load(data as object, ws);
        } catch (err) {
          console.warn(tr('程序载入失败'), err);
        }
      }
      ws.clearUndo();
      ws.scrollCenter();
    } finally {
      loadedRef.current = { id: targetId ?? null, data: scriptData, snapshot: JSON.stringify(Blockly.serialization.workspaces.save(ws)) };
      loading.current = false;
    }
  }, [targetId, scriptData]);

  return (
    <div className="code-workspace">
      <div className="code-header">
        <b>{target ? tr('正在给 {0} 编程', KIND_EMOJI[target.kind] + ' ' + target.name) : tr('场景里还没有角色')}</b>
        <span className="hint">{tr('拖积木到右边空白处，接在黄色“当…”积木下面')}</span>
      </div>
      <div ref={divRef} className="blockly-host" />
    </div>
  );
}
