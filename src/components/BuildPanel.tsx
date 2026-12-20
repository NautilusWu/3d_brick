import { tr } from '../i18n/language';
import { useLanguage } from '../i18n/useLanguage';
import { SolidGrid } from './SolidGrid';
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
import { objectTreeRows, KIND_EMOJI, KIND_LABELS } from '../scene/factory';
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
  useLanguage();
  return (
    <button
      type="button"
      className={'tree-item' + (selected ? ' selected' : '') + (obj.visible ? '' : ' hidden-obj')}
      style={{ paddingLeft: 8 + Math.min(depth, 6) * 16 }}
      onClick={(e) => select(obj.id, e.shiftKey || e.metaKey || e.ctrlKey)}
      title={tr(KIND_LABELS[obj.kind])}
    >
      <span className="tree-emoji">{KIND_EMOJI[obj.kind]}</span>
      <span className="tree-name">{obj.name}</span>
      {obj.script?.workspace ? <span className="tree-badge" title={tr('有程序')}>🧩</span> : null}
      {obj.faces && Object.values(obj.faces).some(Boolean) ? (
        <span className="tree-badge" title={tr('画过画')}>🎨</span>
      ) : null}
    </button>
  );
});

export function ObjectTree() {
  const objects = useStore((s) => s.project.objects);
  const selectedIds = useStore((s) => s.selectedIds);
  const selected = new Set(selectedIds);
  const rows = useMemo(() => objectTreeRows(objects), [objects]);
  const selectedIndex = selectedIds.length === 1 ? rows.findIndex(({ obj }) => obj.id === selectedIds[0]) : -1;
  return (
    <ObjectList count={rows.length} selectedIndex={selectedIndex} empty={tr('场景是空的，点上面的形状开始创造吧！')}>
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
          title={tr(b.label)}
        >
          <span className="bd-swatch" style={{ background: `linear-gradient(${b.sky} 55%, ${b.ground ?? b.section} 55%)` }}>
            {b.emoji}
          </span>
          <span className="bd-label">{tr(b.label)}</span>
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
          <b>{tr('模板库')}</b>
          <small>{tr('城堡 · 怪兽 · 小鸡 · 小羊 · 卫兵 · 我的模板')}</small>
        </span>
      </button>
      <div className="shape-entry">
        <button className="primary-btn" onClick={() => store.set({ shapeDialog: 'design' })}>{tr('✎ 形状设计')}</button>
        <button className="act-btn" onClick={() => store.set({ shapeDialog: 'library' })}>{tr('我的形状')}</button>
      </div>
      <Section title={tr('➕ 添加形状')}>
        <div className="shape-grid">
          {SHAPES.map((s) => (
            <button key={s.kind} type="button" className="shape-btn" title={tr(s.tip)} onClick={() => addObject(s.kind)}>
              <span className="shape-emoji">{KIND_EMOJI[s.kind]}</span>
              <span>{tr(KIND_LABELS[s.kind])}</span>
            </button>
          ))}
        </div>
        <details className="more-solids">
          <summary>{tr('更多形状 · 15 种')}</summary>
          <SolidGrid />
        </details>
      </Section>

      <Section title={tr('✋ 拖拽方式')}>
        <div className="seg">
          {(
            [
              ['translate', tr('↔️ 移动'), '1'],
              ['rotate', tr('🔄 旋转'), tr('2 或 E')],
              ['scale', tr('📐 缩放'), tr('3 或 R')],
            ] as const
          ).map(([m, label, key]) => (
            <button
              key={m}
              type="button"
              className={'seg-btn' + (transformMode === m ? ' active' : '')}
              onClick={() => store.set({ transformMode: m })}
              title={tr('快捷键 {0}', key)}
            >
              {label}
            </button>
          ))}
        </div>
        <Toggle checked={snap} onChange={(v) => store.set({ snap: v })} label={tr('🧲 自动对齐网格')} />
      </Section>

      <Section title={tr('🛠️ 操作')}>
        <div className="action-grid">
          <button type="button" className="act-btn" disabled={!selected.length} onClick={duplicateSelected} title="Ctrl+D">
            {tr('📄 复制')}
          </button>
          <button type="button" className="act-btn danger" disabled={!selected.length} onClick={deleteSelected} title="Delete">
            {tr('🗑️ 删除')}
          </button>
          <button type="button" className="act-btn" disabled={selected.length < 2} onClick={groupSelected} title="Ctrl+G">
            {tr('🧩 组合')}
          </button>
          <button type="button" className="act-btn" disabled={!hasGroup} onClick={ungroupSelected}>
            {tr('✂️ 拆开')}
          </button>
        </div>
        <button type="button" className="act-btn wide" onClick={resetCamera}>
          {tr('🎥 回到默认视角')}
        </button>
      </Section>

      <Section title={tr('🏞️ 舞台背景')}>
        <BackdropPicker />
      </Section>

      <Section title={tr('📋 场景里的物体')}>
        <ObjectTree />
      </Section>
    </div>
  );
}
