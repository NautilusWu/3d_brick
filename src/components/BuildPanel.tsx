import { memo, useMemo } from 'react';
import type { ObjectKind, SceneObject } from '../types/scene';
import {
  addObject,
  deleteSelected,
  duplicateSelected,
  groupSelected,
  select,
  selectionHasGroup,
  setBackdrop,
  store,
  ungroupSelected,
  useStore,
} from '../scene/store';
import { indexChildren, KIND_EMOJI, KIND_LABELS } from '../scene/factory';
import { Section, Toggle } from '../ui/fields';
import { ObjectList } from '../ui/ObjectList';
import { resetCamera } from './Viewport';
import { BACKDROPS, DEFAULT_BACKDROP } from '../scene/stage';

const SHAPES: { kind: ObjectKind; tip: string }[] = [
  { kind: 'box', tip: '立方体 / 长方体，可以在每个面上画画' },
  { kind: 'sphere', tip: '圆圆的球' },
  { kind: 'cylinder', tip: '圆柱，可以做腿、柱子、轮子' },
  { kind: 'cone', tip: '圆锥，可以做角、帽子、屋顶' },
  { kind: 'line', tip: '用两个点连成的线段' },
  { kind: 'polyline', tip: '用很多点连成的折线' },
  { kind: 'curve', tip: '用数学公式画出的空间曲线（进阶）' },
];

const TreeItem = memo(function TreeItem({ obj, depth, selected }: { obj: SceneObject; depth: number; selected: boolean }) {
  return (
    <button
      type="button"
      className={'tree-item' + (selected ? ' selected' : '') + (obj.visible ? '' : ' hidden-obj')}
      style={{ paddingLeft: 8 + depth * 16 }}
      onClick={(e) => select(obj.id, e.shiftKey || e.metaKey || e.ctrlKey)}
      title={KIND_LABELS[obj.kind]}
    >
      <span className="tree-emoji">{KIND_EMOJI[obj.kind]}</span>
      <span className="tree-name">{obj.name}</span>
      {obj.script?.workspace ? <span className="tree-badge" title="有程序">🧩</span> : null}
      {obj.faces && Object.values(obj.faces).some(Boolean) ? (
        <span className="tree-badge" title="画过画">🎨</span>
      ) : null}
    </button>
  );
});

export function ObjectTree() {
  const objects = useStore((s) => s.project.objects);
  const selectedIds = useStore((s) => s.selectedIds);
  const selected = new Set(selectedIds);
  const rows = useMemo(() => {
    const children = indexChildren(objects);
    const result: { obj: SceneObject; depth: number }[] = [];
    const append = (parent: string | null, depth: number) => {
      for (const obj of children.get(parent) ?? []) {
        result.push({ obj, depth });
        append(obj.id, depth + 1);
      }
    };
    append(null, 0);
    return result;
  }, [objects]);
  const selectedIndex = selectedIds.length === 1 ? rows.findIndex(({ obj }) => obj.id === selectedIds[0]) : -1;
  return (
    <ObjectList count={rows.length} selectedIndex={selectedIndex} empty="场景是空的，点上面的形状开始创造吧！">
      {(i) => {
        const { obj, depth } = rows[i];
        return <TreeItem key={obj.id} obj={obj} depth={depth} selected={selected.has(obj.id)} />;
      }}
    </ObjectList>
  );
}

function BackdropPicker() {
  const current = useStore((s) => s.project.stage?.backdrop ?? DEFAULT_BACKDROP);
  return (
    <div className="backdrop-grid">
      {BACKDROPS.map((b) => (
        <button
          key={b.id}
          type="button"
          className={'backdrop-btn' + (b.id === current ? ' active' : '')}
          onClick={() => b.id !== current && setBackdrop(b.id)}
          title={b.label}
        >
          <span className="bd-swatch" style={{ background: `linear-gradient(${b.sky} 55%, ${b.ground ?? b.section} 55%)` }}>
            {b.emoji}
          </span>
          <span className="bd-label">{b.label}</span>
        </button>
      ))}
    </div>
  );
}

export function BuildPanel() {
  const transformMode = useStore((s) => s.transformMode);
  const snap = useStore((s) => s.snap);
  const selected = useStore((s) => s.selectedIds);
  const hasGroup = useStore(selectionHasGroup);

  return (
    <div className="side-panel">
      <button type="button" className="library-btn" onClick={() => store.set({ showTemplates: true })}>
        <span>📚</span>
        <span>
          <b>模板库</b>
          <small>城堡 · 怪兽 · 小鸡 · 小羊 · 卫兵 · 我的模板</small>
        </span>
      </button>
      <Section title="➕ 添加形状">
        <div className="shape-grid">
          {SHAPES.map((s) => (
            <button key={s.kind} type="button" className="shape-btn" title={s.tip} onClick={() => addObject(s.kind)}>
              <span className="shape-emoji">{KIND_EMOJI[s.kind]}</span>
              <span>{KIND_LABELS[s.kind]}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="✋ 拖拽方式">
        <div className="seg">
          {(
            [
              ['translate', '↔️ 移动', '1'],
              ['rotate', '🔄 旋转', '2 或 E'],
              ['scale', '📐 缩放', '3 或 R'],
            ] as const
          ).map(([m, label, key]) => (
            <button
              key={m}
              type="button"
              className={'seg-btn' + (transformMode === m ? ' active' : '')}
              onClick={() => store.set({ transformMode: m })}
              title={`快捷键 ${key}`}
            >
              {label}
            </button>
          ))}
        </div>
        <Toggle checked={snap} onChange={(v) => store.set({ snap: v })} label="🧲 自动对齐网格" />
      </Section>

      <Section title="🛠️ 操作">
        <div className="action-grid">
          <button type="button" className="act-btn" disabled={!selected.length} onClick={duplicateSelected} title="Ctrl+D">
            📄 复制
          </button>
          <button type="button" className="act-btn danger" disabled={!selected.length} onClick={deleteSelected} title="Delete">
            🗑️ 删除
          </button>
          <button type="button" className="act-btn" disabled={selected.length < 2} onClick={groupSelected} title="Ctrl+G">
            🧩 组合
          </button>
          <button type="button" className="act-btn" disabled={!hasGroup} onClick={ungroupSelected}>
            ✂️ 拆开
          </button>
        </div>
        <button type="button" className="act-btn wide" onClick={resetCamera}>
          🎥 回到默认视角
        </button>
      </Section>

      <Section title="🏞️ 舞台背景">
        <BackdropPicker />
      </Section>

      <Section title="📋 场景里的物体">
        <ObjectTree />
      </Section>
    </div>
  );
}
