import type { GeometryParams, SceneObject, Vec3 } from '../types/scene';
import { groupSelected, store, updateObject, updateParams, useStore } from '../scene/store';
import { KIND_EMOJI, KIND_LABELS } from '../scene/factory';
import { ColorField, NumberField, Section, SliderField, Toggle } from '../ui/fields';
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

function GeometryFields({ obj }: { obj: SceneObject }) {
  const p = obj.params;
  const set = (patch: Partial<GeometryParams>, key: string) => updateParams(obj.id, patch, { coalesce: `${key}-${obj.id}` });
  const size = (label: string, key: string, value: number, step = 0.1, min = 0.05, max = 50) => (
    <NumberField key={key} label={label} value={value} step={step} min={min} max={max} onChange={(v) => set({ [key]: v } as Partial<GeometryParams>, key)} />
  );
  switch (p.kind) {
    case 'box':
      return (
        <Section title="📏 尺寸">
          <div className="field-col">
            {size('宽', 'width', p.width)}
            {size('高', 'height', p.height)}
            {size('厚', 'depth', p.depth)}
          </div>
        </Section>
      );
    case 'sphere':
      return <Section title="📏 尺寸">{size('半径', 'radius', p.radius, 0.05)}</Section>;
    case 'cylinder':
      return (
        <Section title="📏 尺寸">
          <div className="field-col">
            {size('顶部半径', 'radiusTop', p.radiusTop, 0.05, 0)}
            {size('底部半径', 'radiusBottom', p.radiusBottom, 0.05, 0)}
            {size('高', 'height', p.height)}
          </div>
        </Section>
      );
    case 'cone':
      return (
        <Section title="📏 尺寸">
          <div className="field-col">
            {size('底面半径', 'radius', p.radius, 0.05)}
            {size('高', 'height', p.height)}
          </div>
        </Section>
      );
    case 'line':
      return (
        <Section title="📍 两个端点">
          <Vec3Field label="起点 A" value={p.start} step={0.25} onChange={(v) => set({ start: v }, 'start')} />
          <Vec3Field label="终点 B" value={p.end} step={0.25} onChange={(v) => set({ end: v }, 'end')} />
          {size('粗细', 'thickness', p.thickness, 0.01, 0.01, 1)}
          <div className="hint">长度：{Math.hypot(p.end[0] - p.start[0], p.end[1] - p.start[1], p.end[2] - p.start[2]).toFixed(2)}</div>
        </Section>
      );
    case 'polyline':
      return (
        <Section
          title={`📍 折线的点（${p.points.length}）`}
          extra={
            <button
              type="button"
              className="mini-btn"
              disabled={p.points.length >= 50}
              onClick={() => {
                const last = p.points[p.points.length - 1];
                updateParams(obj.id, { points: [...p.points, [last[0] + 1, last[1], last[2]]] });
              }}
            >
              ＋ 加一个点
            </button>
          }
        >
          {p.points.map((pt, i) => (
            <div key={i} className="point-row">
              <Vec3Field
                label={`点 ${i + 1}`}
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
                onClick={() => updateParams(obj.id, { points: p.points.filter((_, j) => j !== i) })}
                title="删除这个点"
              >
                ✕
              </button>
            </div>
          ))}
          {size('粗细', 'thickness', p.thickness, 0.01, 0.01, 1)}
          <Toggle checked={p.closed} onChange={(v) => updateParams(obj.id, { closed: v })} label="首尾相连" />
        </Section>
      );
    case 'curve':
      return <CurveEditor obj={obj} />;
    case 'group':
      return null;
  }
}

export function PropertyPanel() {
  const selectedIds = useStore((s) => s.selectedIds);
  const objects = useStore((s) => s.project.objects);
  const selected = selectedIds.map((id) => objects.find((o) => o.id === id)).filter((o): o is SceneObject => !!o);

  if (selected.length === 0) {
    return (
      <div className="side-panel props">
        <div className="props-empty">
          <div className="big-emoji">👆</div>
          <p>点一下场景里的物体，就可以在这里修改它的位置、大小和颜色。</p>
          <p className="hint">小技巧：按住 Shift 点选多个物体，再点“组合”变成一个角色。</p>
        </div>
      </div>
    );
  }
  if (selected.length > 1) {
    return (
      <div className="side-panel props">
        <div className="props-empty">
          <div className="big-emoji">🧩</div>
          <p>选中了 {selected.length} 个物体</p>
          <button type="button" className="primary-btn" onClick={groupSelected}>
            组合成一个角色
          </button>
          <ul className="sel-list">
            {selected.map((o) => (
              <li key={o.id}>
                {KIND_EMOJI[o.kind]} {o.name}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  const obj = selected[0];
  const patch = (p: Partial<SceneObject>, key: string) => updateObject(obj.id, p, { coalesce: `${key}-${obj.id}` });
  const childCount = objects.filter((o) => o.parentId === obj.id).length;
  const uniform = obj.scale[0] === obj.scale[1] && obj.scale[1] === obj.scale[2];

  return (
    <div className="side-panel props">
      <div className="props-header">
        <span className="props-kind">{KIND_EMOJI[obj.kind]}</span>
        <input
          className="name-input"
          value={obj.name}
          maxLength={40}
          onChange={(e) => patch({ name: e.target.value }, 'name')}
          aria-label="名称"
        />
      </div>
      <div className="props-sub">
        {KIND_LABELS[obj.kind]}
        {obj.kind === 'group' && ` · 包含 ${childCount} 个零件`}
      </div>

      {obj.kind === 'box' && (
        <button type="button" className="go-btn paint" onClick={() => store.set({ mode: 'paint' })}>
          🎨 在方块上画画
        </button>
      )}
      {!obj.parentId && (
        <button
          type="button"
          className="go-btn code"
          onClick={() => store.set({ mode: 'code', codeTargetId: obj.id })}
        >
          🧩 给它编程{obj.script?.workspace ? '（已有程序）' : ''}
        </button>
      )}

      <GeometryFields obj={obj} />

      <Section title="📍 位置和方向">
        <Vec3Field label="位置" value={obj.position} onChange={(v) => patch({ position: v }, 'pos')} />
        <Vec3Field label="旋转（度）" value={obj.rotation} step={15} onChange={(v) => patch({ rotation: v }, 'rot')} />
        {uniform ? (
          <NumberField
            label="整体缩放"
            value={obj.scale[0]}
            step={0.1}
            min={0.01}
            max={50}
            onChange={(v) => patch({ scale: [v, v, v] }, 'scale')}
          />
        ) : null}
        <details className="advanced">
          <summary>分别缩放 X / Y / Z</summary>
          <Vec3Field label="缩放" value={obj.scale} step={0.1} min={0.01} max={50} onChange={(v) => patch({ scale: v }, 'scale')} />
        </details>
      </Section>

      {obj.kind !== 'group' && (
        <Section title="🎨 颜色">
          <ColorField value={obj.color} onChange={(c) => patch({ color: c }, 'color')} />
          <details className="advanced">
            <summary>材质（光滑 / 金属 / 透明）</summary>
            <SliderField
              label="粗糙"
              value={obj.material.roughness}
              min={0}
              max={1}
              onChange={(v) => patch({ material: { ...obj.material, roughness: v } }, 'rough')}
            />
            <SliderField
              label="金属感"
              value={obj.material.metalness}
              min={0}
              max={1}
              onChange={(v) => patch({ material: { ...obj.material, metalness: v } }, 'metal')}
            />
            <SliderField
              label="不透明"
              value={obj.material.opacity}
              min={0.1}
              max={1}
              onChange={(v) => patch({ material: { ...obj.material, opacity: v } }, 'opacity')}
            />
          </details>
        </Section>
      )}

      <Section title="👁️ 显示">
        <Toggle checked={obj.visible} onChange={(v) => updateObject(obj.id, { visible: v })} label="在场景中显示" />
      </Section>
    </div>
  );
}
