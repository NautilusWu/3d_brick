import { tr } from '../i18n/language';
import { AssetButtons } from './AssetLibrary';
import { SOLIDS } from '../geometry/profiles';
import type { GeometryParams, PolylineParams, SceneObject, Vec3 } from '../types/scene';
import { isPaintable } from '../types/scene';
import { getState, groupSelected, MOVE_STEPS, ROTATE_STEPS, SCALE_STEPS, setPrefs, store, updateObject, updateParams, useStore } from '../scene/store';
import {
  colorizeGroup,
  moveSelectedToOrigin,
  resetRotation,
  resetScale,
  setTransform,
  snapSelectedToGrid,
  transformIn,
  type TransformKind,
} from '../scene/editing';
import { worldTransformOf } from '../scene/transforms';
import { WORLD_LIMIT } from '../scene/world';
import { updateEditingTemplate } from '../templates/actions';
import { descendantIds, KIND_EMOJI, KIND_LABELS } from '../scene/factory';
import { AxisVecField, ChipGroup, ColorField, NumberField, Section, SliderField, Toggle } from '../ui/fields';
import { ObjectList } from '../ui/ObjectList';
import { CurveEditor } from './CurveEditor';

function Vec3Field({
  label,
  value,
  onChange,
  step = 0.25,
  min,
  max,
}: {
  label: string;
  value: Vec3;
  onChange: (v: Vec3) => void;
  step?: number;
  min?: number;
  max?: number;
}) {
  const axes = ['X', 'Y', 'Z'];
  return (
    <div className="vec3">
      <div className="vec3-label">{label}</div>
      <div className="vec3-fields">
        {axes.map((a, i) => (
          <NumberField
            key={a}
            label={<span className={'axis axis-' + a.toLowerCase()}>{a}</span>}
            value={value[i]}
            step={step}
            min={min}
            max={max}
            onChange={(v) => {
              const next = [...value] as Vec3;
              next[i] = v;
              onChange(next);
            }}
          />
        ))}
      </div>
    </div>
  );
}

const SEGMENT_OPTIONS = [48, 16, 10, 8, 6, 4, 3] as const;

/** 边数：越少越有棱角（低多边形风格）；圆锥选 4 就是金字塔 */
function SegmentsField({ obj }: { obj: SceneObject }) {
  const p = obj.params as { segments?: number };
  const value = (SEGMENT_OPTIONS as readonly number[]).includes(p.segments ?? 48) ? (p.segments ?? 48) : 48;
  return (
    <div className="segments-field">
      <ChipGroup
        label={tr('边数')}
        options={SEGMENT_OPTIONS}
        value={value as (typeof SEGMENT_OPTIONS)[number]}
        format={(v) => (v === 48 ? tr('平滑') : String(v))}
        onChange={(v) => updateParams(obj.id, { segments: v === 48 ? undefined : v } as Partial<GeometryParams>)}
      />
      <div className="hint">{tr('边数少 = 低多边形（Low Poly）风格')}{obj.kind === 'cone' ? tr('；圆锥选 4 就是金字塔') : ''}</div>
    </div>
  );
}

function GeometryFields({ obj }: { obj: SceneObject }) {
  const p = obj.params;
  const set = (patch: Partial<GeometryParams>, key: string) => updateParams(obj.id, patch, { coalesce: `${key}-${obj.id}` });
  const size = (label: string, key: string, value: number, step = 0.1, min = 0.05, max = Math.max(WORLD_LIMIT * 2, value)) => (
    <NumberField key={key} label={label} value={value} step={step} min={min} max={max} onChange={(v) => set({ [key]: v } as Partial<GeometryParams>, key)} />
  );
  switch (p.kind) {
    case 'mesh':
      return <Section title={tr('曲面网格')}>
        <div className="hint">{p.vertices.length/3} {tr('个顶点 ·')} {p.triangles.length/3} {tr('个三角面')}</div>
        {size(tr('平滑角度'),'crease',p.crease,1,0,180)}
      </Section>;
    case 'solid': {
      const [title, , , , label, , min, max] = SOLIDS[p.type];
      return <Section title={tr(title)}>
        <div className="field-col">
          {size(tr('宽'), 'width', p.width)}
          {size(tr('高'), 'height', p.height)}
          {size(tr('厚'), 'depth', p.depth)}
          {label && <NumberField label={tr(label)} ariaLabel={tr(label)} value={p.detail} step={1} min={min} max={max}
            onChange={v => set({detail:Math.round(v)},'detail')} />}
        </div>
      </Section>;
    }
    case 'extrude':
      return <Section title={tr('轮廓 · {0} 个点', p.points.length)}>
        <div className="field-col">
          {size(tr('拉伸厚度'),'depth',p.depth)}
          {size(tr('圆角 %'),'round',p.round,1,0,49)}
          <button className="primary-btn" onClick={() => store.set({ shapeDialog: 'edit' })}>{tr('✎ 编辑轮廓')}</button>
        </div>
      </Section>;
    case 'box':
      return (
        <Section title={tr('📏 尺寸')}>
          <div className="field-col">
            {size(tr('宽'), 'width', p.width)}
            {size(tr('高'), 'height', p.height)}
            {size(tr('厚'), 'depth', p.depth)}
          </div>
        </Section>
      );
    case 'sphere':
      return (
        <Section title={tr('📏 尺寸')}>
          {size(tr('半径'), 'radius', p.radius, 0.05)}
          <SegmentsField obj={obj} />
        </Section>
      );
    case 'cylinder':
      return (
        <Section title={tr('📏 尺寸')}>
          <div className="field-col">
            {size(tr('顶部半径'), 'radiusTop', p.radiusTop, 0.05, 0)}
            {size(tr('底部半径'), 'radiusBottom', p.radiusBottom, 0.05, 0)}
            {size(tr('高'), 'height', p.height)}
          </div>
          <SegmentsField obj={obj} />
        </Section>
      );
    case 'cone':
      return (
        <Section title={tr('📏 尺寸')}>
          <div className="field-col">
            {size(tr('底面半径'), 'radius', p.radius, 0.05)}
            {size(tr('高'), 'height', p.height)}
          </div>
          <SegmentsField obj={obj} />
        </Section>
      );
    case 'line':
      return (
        <Section title={tr('📍 两个端点')}>
          <Vec3Field label={tr('起点 A')} value={p.start} step={0.25} onChange={(v) => set({ start: v }, 'start')} />
          <Vec3Field label={tr('终点 B')} value={p.end} step={0.25} onChange={(v) => set({ end: v }, 'end')} />
          {size(tr('粗细'), 'thickness', p.thickness, 0.01, 0.01, 1)}
          <div className="hint">{tr('长度：')}{Math.hypot(p.end[0] - p.start[0], p.end[1] - p.start[1], p.end[2] - p.start[2]).toFixed(2)}</div>
        </Section>
      );
    case 'polyline': {
      const road = p.road;
      const spans = p.points.length - (p.closed ? 0 : 1);
      const editPoints = (points: Vec3[], closed: boolean, removed?: number) => {
        const patch: Partial<PolylineParams> = { points, closed };
        if (road) {
          const last = points.length - (closed ? 0 : 1);
          const boundary = (i: number) => removed !== undefined && i > removed ? i - 1 : i;
          const from = Math.min(boundary(road.from), last - 1);
          patch.road = { ...road, from, to: road.to === spans ? last : Math.min(last, Math.max(from + 1, boundary(road.to))) };
        }
        updateParams(obj.id, patch);
      };
      const limits = p.speedLimits ?? [];
      return (
        <Section
          title={tr('📍 折线的点（{0}）', p.points.length)}
          extra={
            <button
              type="button"
              className="mini-btn"
              disabled={p.points.length >= (road ? 200 : 50)}
              onClick={() => {
                const last = p.points[p.points.length - 1];
                editPoints([...p.points, [last[0] + 1, last[1], last[2]]], p.closed);
              }}
            >
              {tr('＋ 加一个点')}
            </button>
          }
        >
          {p.points.map((pt, i) => (
            <div key={i} className="point-row">
              <Vec3Field
                label={tr('点 {0}', i + 1)}
                value={pt}
                onChange={(v) => {
                  const pts = [...p.points];
                  pts[i] = v;
                  set({ points: pts }, `pt${i}`);
                }}
              />
              <button
                type="button"
                className="mini-btn danger"
                disabled={p.points.length <= 2}
                onClick={() => editPoints(p.points.filter((_, j) => j !== i), p.closed, i)}
                title={tr('删除这个点')}
              >
                ✕
              </button>
            </div>
          ))}
          {road
            ? <NumberField label={tr('路宽')} value={road.width} min={0.1} max={50} onChange={(width) => set({ road: { ...road, width } }, 'road-width')} />
            : size(tr('粗细'), 'thickness', p.thickness, 0.01, 0.01, 1)}
          <Toggle checked={p.closed} onChange={(v) => editPoints(p.points, v)} label={tr('首尾相连')} />
          {road && (
            <Section title={tr('分段限速')}>
              {limits.map((zone, i) => {
                const change = (key: keyof typeof zone, value: number) => {
                  set({ speedLimits: limits.map((item, j) => j === i ? { ...item, [key]: value } : item) }, `limit-${i}-${key}`);
                };
                return (
                  <div key={i} className="field-col">
                    <NumberField label={tr('起点 %')} value={zone.from} min={0} max={zone.to - 0.01} onChange={(v) => change('from', v)} />
                    <NumberField label={tr('终点 %')} value={zone.to} min={zone.from + 0.01} max={100} onChange={(v) => change('to', v)} />
                    <NumberField label={tr('格 / 秒')} value={zone.speed} min={0.5} max={65} onChange={(v) => change('speed', v)} />
                    <button type="button" className="mini-btn danger" onClick={() => updateParams(obj.id, { speedLimits: limits.filter((_, j) => j !== i) })}>{tr('删除限速')}</button>
                  </div>
                );
              })}
              <button type="button" className="mini-btn" disabled={limits.length >= 12}
                onClick={() => updateParams(obj.id, { speedLimits: [...limits, { from: 0, to: 100, speed: 12 }] })}>{tr('＋ 添加限速')}</button>
            </Section>
          )}
        </Section>
      );
    }
    case 'curve':
      return <CurveEditor obj={obj} />;
    case 'group':
      return null;
  }
}

/** 保存为模板 / 更新正在编辑的模板 */
function TemplateButtons({ obj }: { obj: SceneObject }) {
  const edit = useStore((s) => s.editingTemplate);
  const objects = useStore((s) => s.project.objects);
  const editingThis = !!edit && (edit.rootId === obj.id || descendantIds(objects, edit.rootId).includes(obj.id));
  return (
    <div className="tpl-buttons">
      {editingThis && (
        <div className="editing-banner">
          {tr('✏️ 正在编辑模板')}
          <button type="button" className="mini-btn primary" onClick={updateEditingTemplate}>
            {tr('💾 更新模板')}
          </button>
          <button type="button" className="mini-btn" onClick={() => store.set({ editingTemplate: null })} title={tr('不再和模板关联')}>
            {tr('完成')}
          </button>
        </div>
      )}
      <button type="button" className="act-btn wide" onClick={() => store.set({ showSaveTemplate: true })}>
        {tr('⭐ 保存为模板')}
      </button>
    </div>
  );
}

function groupColor(group: SceneObject, objects: SceneObject[]): string {
  const ids = new Set(descendantIds(objects, group.id));
  return objects.find((o) => ids.has(o.id) && o.kind !== 'group')?.color ?? '#ffffff';
}

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

/** 位置 / 旋转 / 缩放：分开的三个区域，X 红 Y 绿 Z 蓝，可切换世界 / 局部坐标 */
function TransformEditor({ obj, objects }: { obj: SceneObject; objects: SceneObject[] }) {
  const prefs = useStore((s) => s.prefs);
  const space = prefs.coordSpace;
  const t = transformIn(objects, obj.id, space)!;
  const parent = obj.parentId ? objects.find((o) => o.id === obj.parentId) : undefined;
  const worldPos = parent && space === 'local' ? worldTransformOf(objects, obj.id).position : null;

  // 用调用时的最新数据（长按连续调整时不会用到旧值）
  const current = () => transformIn(getState().project.objects, obj.id, getState().prefs.coordSpace);
  const setAxis = (kind: TransformKind) => (axis: 0 | 1 | 2, v: number) => {
    const cur = current();
    if (!cur) return;
    const next = [...cur[kind]] as Vec3;
    if (kind === 'scale' && getState().prefs.lockScale) {
      const old = cur.scale[axis];
      const f = Math.abs(old) > 1e-6 ? v / old : NaN;
      for (let i = 0; i < 3; i++) next[i] = Number.isFinite(f) ? Math.max(0.01, cur.scale[i] * f) : v;
    } else next[axis] = v;
    setTransform(obj.id, kind, next);
  };

  return (
    <Section
      title={tr('📍 位置 · 旋转 · 缩放')}
      extra={
        <div className="space-toggle" role="radiogroup" aria-label={tr('坐标系')}>
          {(
            [
              ['world', tr('🌍 世界')],
              ['local', tr('📦 局部')],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={space === v}
              className={space === v ? 'active' : ''}
              onClick={() => setPrefs({ coordSpace: v })}
              title={v === 'world' ? tr('以场景原点 (0,0,0) 为参考') : tr('以父级（所在的组合）为参考')}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <div className={'space-note ' + space}>
        {space === 'world'
          ? tr('世界坐标：以场景原点 (0, 0, 0) 为参考')
          : parent
            ? tr('局部坐标：以所在组合“{0}”为参考', parent.name)
            : tr('局部坐标：它不在组合里，局部坐标 = 世界坐标')}
      </div>

      <div className="tf-block">
        <div className="tf-head">
          <b>{tr('位置')}</b>
          <span className="tf-en">Position</span>
          <ChipGroup options={MOVE_STEPS} value={prefs.moveStep as (typeof MOVE_STEPS)[number]} onChange={(v) => setPrefs({ moveStep: v })} label={tr('步长')} />
        </div>
        <AxisVecField label={tr('位置')} value={t.position} step={prefs.moveStep} min={-WORLD_LIMIT} max={WORLD_LIMIT} onChange={setAxis('position')} />
        {worldPos && (
          <div className="world-readout" title={tr('物体在场景中的实际位置')}>
            {tr('🌍 世界位置：')}<span className="axis-x">{fmt(worldPos[0])}</span>, <span className="axis-y">{fmt(worldPos[1])}</span>,{' '}
            <span className="axis-z">{fmt(worldPos[2])}</span>
          </div>
        )}
      </div>

      <div className="tf-block">
        <div className="tf-head">
          <b>{tr('旋转')}</b>
          <span className="tf-en">Rotation</span>
          <ChipGroup
            options={ROTATE_STEPS}
            value={prefs.rotateStep as (typeof ROTATE_STEPS)[number]}
            onChange={(v) => setPrefs({ rotateStep: v })}
            label={tr('步长')}
            format={(v) => `${v}°`}
          />
        </div>
        <AxisVecField label={tr('旋转')} value={t.rotation} step={prefs.rotateStep} min={-3600} max={3600} unit="°" onChange={setAxis('rotation')} />
      </div>

      <div className="tf-block">
        <div className="tf-head">
          <b>{tr('缩放')}</b>
          <span className="tf-en">Scale</span>
          <ChipGroup options={SCALE_STEPS} value={prefs.scaleStep as (typeof SCALE_STEPS)[number]} onChange={(v) => setPrefs({ scaleStep: v })} label={tr('步长')} />
        </div>
        <AxisVecField label={tr('缩放')} value={t.scale} step={prefs.scaleStep} min={0.01} max={50} unit="×" onChange={setAxis('scale')} />
        <Toggle checked={prefs.lockScale} onChange={(v) => setPrefs({ lockScale: v })} label={tr('🔗 等比缩放（三个方向一起变）')} />
      </div>

      <div className="tf-actions">
        <button type="button" className="mini-btn" onClick={moveSelectedToOrigin} title={tr('把物体放到世界原点 (0,0,0)')}>
          {tr('🎯 移到原点')}
        </button>
        <button type="button" className="mini-btn" onClick={snapSelectedToGrid} title={tr('位置对齐到 {0} 格的网格', prefs.gridSize)}>
          {tr('🧲 对齐网格')}
        </button>
        <button type="button" className="mini-btn" onClick={() => resetRotation(obj.id)}>
          {tr('↺ 旋转归零')}
        </button>
        <button type="button" className="mini-btn" onClick={() => resetScale(obj.id)}>
          {tr('↺ 缩放复原')}
        </button>
      </div>
      <div className="hint">
        {tr('⌨️ 选中后用')} <b>{tr('方向键')}</b> {tr('或')} <b>W A S D</b> {tr('移动，')}<b>Shift</b> {tr('一次走 10 倍，')}<b>PageUp / PageDown</b> {tr('上下。')}
      </div>
    </Section>
  );
}

export function PropertyPanel() {
  const selectedIds = useStore((s) => s.selectedIds);
  const objects = useStore((s) => s.project.objects);
  const byId = selectedIds.length > 1 ? new Map(objects.map((o) => [o.id, o])) : null;
  const selected = selectedIds.map((id) => byId ? byId.get(id) : objects.find((o) => o.id === id)).filter((o): o is SceneObject => !!o);

  if (selected.length === 0) {
    return (
      <div className="side-panel props">
        <div className="props-empty">
          <div className="big-emoji">👆</div>
          <p>{tr('点一下场景里的物体，就可以在这里修改它的位置、大小和颜色。')}</p>
          <p className="hint">{tr('小技巧：按住 Shift 点选多个物体，再点“组合”变成一个角色。')}</p>
        </div>
      </div>
    );
  }
  if (selected.length > 1) {
    return (
      <div className="side-panel props">
        <div className="props-empty">
          <div className="big-emoji">🧩</div>
          <p>{tr('选中了')} {selected.length} {tr('个物体')}</p>
          <button type="button" className="primary-btn" onClick={groupSelected}>
            {tr('组合成一个角色')}
          </button>
          <button type="button" className="act-btn wide" onClick={() => store.set({ showSaveTemplate: true })}>
            {tr('⭐ 把它们保存为模板')}
          </button>
          <div className="sel-list">
            <ObjectList count={selected.length} selectedIndex={-1} empty="">
              {i => <div key={selected[i].id} className="tree-item">{KIND_EMOJI[selected[i].kind]} {selected[i].name}</div>}
            </ObjectList>
          </div>
        </div>
      </div>
    );
  }

  const obj = selected[0];
  const patch = (p: Partial<SceneObject>, key: string) => updateObject(obj.id, p, { coalesce: `${key}-${obj.id}` });
  const childCount = objects.filter((o) => o.parentId === obj.id).length;

  return (
    <div className="side-panel props">
      <div className="props-header">
        <span className="props-kind">{KIND_EMOJI[obj.kind]}</span>
        <input
          className="name-input"
          value={obj.name}
          maxLength={40}
          onChange={(e) => patch({ name: e.target.value }, 'name')}
          aria-label={tr('名称')}
        />
      </div>
      <div className="props-sub">
        {tr(obj.params.kind === 'solid' ? SOLIDS[obj.params.type][0] : KIND_LABELS[obj.kind])}
        {obj.kind === 'group' && tr(' · 包含 {0} 个零件', childCount)}
      </div>

      {isPaintable(obj.kind) && (
        <button type="button" className="go-btn paint" onClick={() => store.set({ mode: 'paint' })}>
          {obj.kind === 'box' ? tr('🎨 在方块上画画') : tr('🎨 在表面上画画')}
        </button>
      )}
      <button
        type="button"
        className="go-btn code"
        onClick={() => store.set({ mode: 'code', codeTargetId: obj.id })}
      >
        {tr('🧩 给它编程')}{obj.script?.workspace ? tr('（已有程序）') : ''}
      </button>

      <AssetButtons obj={obj} />
      <TemplateButtons obj={obj} />

      <GeometryFields obj={obj} />

      <TransformEditor obj={obj} objects={objects} />

      {obj.kind === 'group' && (
        <Section title={tr('🎨 整个组合统一换色')}>
          <ColorField value={groupColor(obj, objects)} onChange={(c) => colorizeGroup(obj.id, c)} />
          <div className="hint">{tr('会把组合里所有零件变成同一种颜色；想单独改某个零件，在左边列表里选中它。')}</div>
        </Section>
      )}

      {obj.kind !== 'group' && (
        <Section title={tr('🎨 颜色')}>
          <ColorField value={obj.color} onChange={(c) => patch({ color: c }, 'color')} />
          <details className="advanced">
            <summary>{tr('材质（光滑 / 金属 / 发光 / 透明）')}</summary>
            <SliderField
              label={tr('粗糙')}
              value={obj.material.roughness}
              min={0}
              max={1}
              onChange={(v) => patch({ material: { ...obj.material, roughness: v } }, 'rough')}
            />
            <SliderField
              label={tr('金属感')}
              value={obj.material.metalness}
              min={0}
              max={1}
              onChange={(v) => patch({ material: { ...obj.material, metalness: v } }, 'metal')}
            />
            <SliderField
              label={tr('自发光')}
              value={obj.material.glow ?? 0}
              min={0}
              max={8}
              onChange={(glow) => patch({ material: { ...obj.material, glow } }, 'glow')}
            />
            <SliderField
              label={tr('不透明')}
              value={obj.material.opacity}
              min={0.1}
              max={1}
              onChange={(v) => patch({ material: { ...obj.material, opacity: v } }, 'opacity')}
            />
          </details>
        </Section>
      )}

      <Section title={tr('👁️ 显示')}>
        <Toggle checked={obj.visible} onChange={(v) => updateObject(obj.id, { visible: v })} label={tr('在场景中显示')} />
      </Section>
    </div>
  );
}
