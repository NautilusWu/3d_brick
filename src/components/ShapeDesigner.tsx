import { tr } from '../i18n/language';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Vector3 } from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { ExtrudeParams, Point2, SceneObject } from '../types/scene';
import { MAX_POINTS, profileError, dimensions } from '../geometry/profiles';
import { buildSolid } from '../geometry/solids';
import { addObject, updateObject, useStore } from '../scene/store';
import { createObject } from '../scene/factory';
import { saveAsset, shapeFile } from '../storage/assets';
import { NumberField } from '../ui/fields';
import { Modal } from './Overlays';
import { AssetList, closeShape, errorText, SaveShape } from './AssetLibrary';
import './shapeDesigner.css';

const examples: Record<string, Point2[]> = {
  赛车: [
    [-4, -1],
    [4, -1],
    [4, -0.3],
    [1.5, 0.25],
    [0.5, 1.25],
    [-1.5, 1.25],
    [-2.25, 0.5],
    [-4, 0.5],
  ],
  屋顶: [
    [-4, -1.5],
    [0, 2],
    [4, -1.5],
    [3, -1.5],
    [0, 1],
    [-3, -1.5],
  ],
  爱心: [
    [0, -3],
    [-3, 0],
    [-3, 2],
    [-1.5, 3],
    [0, 1.75],
    [1.5, 3],
    [3, 2],
    [3, 0],
  ],
};

function Preview({ params, color }: { params: ExtrudeParams; color: string }) {
  const geometry = useMemo(() => buildSolid(params), [params]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const size = geometry.boundingBox!.getSize(new Vector3());
  return (
    <mesh geometry={geometry} scale={3.2 / size.length()}>
      <meshStandardMaterial color={color} roughness={0.52} />
    </mesh>
  );
}

function Designer({ obj }: { obj?: SceneObject }) {
  const existing = obj?.params.kind === 'extrude' ? obj.params : undefined;
  const [name, setName] = useState(obj?.name ?? tr('我的轮廓'));
  const [color, setColor] = useState(obj?.color ?? '#7561e9');
  const [params, setParams] = useState<ExtrudeParams>(
    existing ?? { kind: 'extrude', points: [], round: 0, depth: 1.5 },
  );
  const [past, setPast] = useState<ExtrudeParams[]>([]);
  const [future, setFuture] = useState<ExtrudeParams[]>([]);
  const [selected, select] = useState(0);
  const [snap, setSnap] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [zoom, setZoom] = useState(() => {
    const extent = Math.max(1, ...params.points.map(([x, y]) => Math.max(Math.abs(x) / 5, Math.abs(y) / 4)));
    return Math.pow(2, Math.ceil(Math.log2(extent)));
  });
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; before: ExtrudeParams; moved: boolean }>();
  const { points, depth, round } = params;
  const issue = profileError(points);
  const unit = 40 / zoom;
  const step = zoom / 4;
  const px = ([x, y]: Point2) => [240 + x * unit, 180 - y * unit];
  const point = points[selected];
  const clipped = points.some(([x, y]) => Math.abs(x) >= 6 * zoom || Math.abs(y) >= 4.5 * zoom);
  function fitView() {
    const extent = Math.max(0.125, ...points.map(([x, y]) => Math.max(Math.abs(x) / 5, Math.abs(y) / 4)));
    setZoom(Math.pow(2, Math.ceil(Math.log2(extent))));
  }
  const title = name.trim() || tr('我的轮廓');
  const previous = useRef<{ params: ExtrudeParams; name: string; color: string }>();
  const saved =
    previous.current?.params === params && previous.current.name === name && previous.current.color === color;
  const dirty =
    (params !== existing && (existing || points.length > 0)) || (obj && (obj.name !== name || obj.color !== color));
  function close() {
    if (!busy && (!dirty || saved || window.confirm(tr('放弃尚未应用的轮廓修改？')))) closeShape();
  }
  function remember(value: ExtrudeParams) {
    setPast((history) => [...history.slice(-79), value]);
    setFuture([]);
    setFeedback('');
  }
  function change(patch: Partial<ExtrudeParams>) {
    remember(params);
    setParams({ ...params, ...patch });
  }
  function undo(redo = false) {
    const [from, to] = redo ? [future, past] : [past, future];
    if (!from.length) return;
    const next = from[from.length - 1];
    (redo ? setPast : setFuture)([...to, params]);
    (redo ? setFuture : setPast)(from.slice(0, -1));
    setParams(next);
    select(Math.max(0, Math.min(selected, next.points.length - 1)));
    setFeedback('');
  }
  function remove() {
    if (!point) return;
    change({ points: points.filter((_, i) => i !== selected) });
    select(Math.max(0, selected - 1));
  }
  function coordinate(e: PointerEvent): Point2 {
    const mat = svg.current!.getScreenCTM()!;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(mat.inverse());
    const quantize = (x: number, limit: number) => {
      const v = snap ? Math.round(x / step) * step : Math.round(x * 1000) / 1000;
      const max = Math.min(1000, limit * zoom);
      return Math.min(max, Math.max(-max, v));
    };
    return [quantize((p.x - 240) / unit, 6), quantize((180 - p.y) / unit, 4.5)];
  }
  function insert(pt: Point2, index = points.length) {
    if (points.length >= MAX_POINTS) {
      setFeedback(tr('已达到 100 个点，删掉一些点后再添加。'));
      return;
    }
    change({ points: [...points.slice(0, index), pt, ...points.slice(index)] });
    select(index);
  }
  function apply() {
    if (issue) return;
    if (obj) updateObject(obj.id, { params, name: title, color });
    else if (!addObject('extrude', { params, name: title, color })) return;
    closeShape();
  }
  async function save() {
    if (issue || busy) return;
    setBusy(true);
    try {
      const shape = obj ? { ...obj, params, color } : createObject('extrude', { params, color });
      const file = await saveAsset(shapeFile(shape, title));
      previous.current = { params, name, color };
      setFeedback(tr('已保存到 myshapes/{0}', file.name));
    } catch (e) {
      setFeedback(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={obj ? tr('编辑轮廓') : tr('形状设计')} className="designer" onClose={close}>
      <div
        className="designer-content"
        onKeyDown={(e) => {
          if (e.target instanceof HTMLInputElement) return;
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            undo(e.shiftKey);
          }
          if (e.key === 'Delete' || e.key === 'Backspace') remove();
        }}
      >
        <div className="drawing">
          <div className="draw-tools">
            <b>{tr('二维轮廓')}</b>
            <button className="mini-btn" disabled={!past.length} onClick={() => undo()}>
              {tr('↶ 撤销')}
            </button>
            <button className="mini-btn" disabled={!future.length} onClick={() => undo(true)}>
              {tr('↷ 重做')}
            </button>
            <button className="mini-btn" onClick={remove} disabled={!point}>
              {tr('删除点')}
            </button>
            <button
              className="mini-btn"
              onClick={() => {
                change({ points: [] });
                select(0);
              }}
              disabled={!points.length}
            >
              {tr('清空')}
            </button>
          </div>
          <svg
            className="draw-grid"
            tabIndex={0}
            aria-label={tr('轮廓绘图区')}
            ref={svg}
            viewBox="0 0 480 360"
            onPointerDown={(e) => {
              if (e.button !== 0 || drag.current) return;
              svg.current!.focus();
              insert(coordinate(e));
            }}
            onPointerMove={(e) => {
              const state = drag.current;
              if (!state || !svg.current?.hasPointerCapture(e.pointerId)) return;
              const pt = coordinate(e);
              if (!state.moved) remember(state.before);
              state.moved = true;
              setParams({ ...state.before, points: state.before.points.map((v, i) => (i === state.i ? pt : v)) });
            }}
            onLostPointerCapture={() => {
              drag.current = undefined;
            }}
            onPointerUp={() => {
              drag.current = undefined;
            }}
            onPointerCancel={() => {
              drag.current = undefined;
            }}
          >
            <defs>
              <pattern id="fine" width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M10 0H0V10" fill="none" stroke="#e8edfb" />
              </pattern>
              <pattern id="major" width="40" height="40" y="20" patternUnits="userSpaceOnUse">
                <path d="M40 0H0V40" fill="none" stroke="#c4d2ee" strokeWidth="1.4" />
              </pattern>
            </defs>
            <rect width="480" height="360" fill="url(#fine)" />
            <rect width="480" height="360" fill="url(#major)" />
            <path d="M0 180H480M240 0V360" stroke="#92a4c9" strokeWidth="1.4" />
            <g fill="#687da6" fontSize="11">
              <text x="464" y="174">
                X
              </text>
              <text x="247" y="15">
                Y
              </text>
              <text x="245" y="194">
                0
              </text>
            </g>
            {points.length >= 2 && (
              <polygon
                strokeWidth="2"
                points={points.map((p) => px(p).join(',')).join(' ')}
                fill={color}
                fillOpacity=".18"
                stroke={issue && points.length >= 3 ? '#db4764' : '#6551cf'}
              />
            )}
            {points.length >= 3 &&
              points.length < MAX_POINTS &&
              points.map(([x, y], i) => {
                const next = points[(i + 1) % points.length];
                const mid: Point2 = [(x + next[0]) / 2, (y + next[1]) / 2];
                const [a, b] = px(mid);
                return (
                  <circle
                    className="midpoint"
                    key={i}
                    cx={a}
                    cy={b}
                    r={4}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      insert(mid, i + 1);
                    }}
                  >
                    <title>{tr('在这条边上插入一点')}</title>
                  </circle>
                );
              })}
            {points.map((p, i) => {
              const [x, y] = px(p);
              return (
                <circle
                  key={i}
                  className="vertex"
                  cx={x}
                  cy={y}
                  r={6}
                  fill={i === selected ? '#ff952f' : '#6551cf'}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    svg.current!.focus();
                    svg.current!.setPointerCapture(e.pointerId);
                    select(i);
                    drag.current = { i, before: params, moved: false };
                  }}
                >
                  <title>{tr('点 {0}  ({1})', i + 1, p.join(', '))}</title>
                </circle>
              );
            })}
          </svg>
          <div className="draw-tools">
            <label>
              <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
              {tr('吸附 ·')} {step} {tr('格')}
            </label>
            <button className="mini-btn" disabled={zoom <= 0.125} onClick={() => setZoom(zoom / 2)}>
              {tr('放大')}
            </button>
            <button className="mini-btn" disabled={zoom >= 256} onClick={() => setZoom(zoom * 2)}>
              {tr('缩小')}
            </button>
            {clipped && (
              <button className="mini-btn" onClick={fitView}>
                {tr('显示全部')}
              </button>
            )}
            <span className="hint">
              {points.length} / {MAX_POINTS} {tr('点')}
            </span>
          </div>
          <div className="draw-tools">
            <b>{tr('试试轮廓')}</b>
            {Object.entries(examples).map(([label, pts]) => (
              <button
                key={label}
                className="mini-btn"
                onClick={() => {
                  change({ points: pts, round: label === '爱心' ? 42 : 0 });
                  select(0);
                  setZoom(1);
                }}
              >
                {tr(label)}
              </button>
            ))}
          </div>
          <div className="hint">{tr('点空白处依次加点，末点自动连回起点。拖实心点调整轮廓，点空心点插入新点。')}</div>
        </div>
        <div className="design-model">
          <div className="draw-tools">
            <b>{tr('立体预览')}</b>
            <span className="hint">{tr('拖动旋转 · 滚轮缩放')}</span>
          </div>
          <div className="model-preview">
            <Canvas frameloop="demand" dpr={[1, 2]} camera={{ position: [3, 2, 6], fov: 32 }}>
              <hemisphereLight intensity={1.7} groundColor="#969bc5" />
              <directionalLight position={[3, 5, 6]} intensity={2.4} />
              <directionalLight position={[-4, 2, -2]} intensity={1.3} />
              {!issue && <Preview params={params} color={color} />}
              <OrbitControls makeDefault enablePan={false} minDistance={3} maxDistance={14} />
            </Canvas>
            {issue && (
              <div className={points.length >= 3 ? 'error-text' : ''} role="status">
                {issue}
              </div>
            )}
          </div>
          <div className="hint">
            {!issue
              ? dimensions(params)
                  .map((x) => Number(x.toFixed(3)))
                  .join(' × ') + tr(' 格')
              : tr('按轮廓沿 Z 轴拉伸')}
          </div>
          <div className="draw-tools">
            <input
              aria-label={tr('形状名称')}
              className="name-input"
              maxLength={40}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFeedback('');
              }}
            />
            <input
              aria-label={tr('形状颜色')}
              type="color"
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
                setFeedback('');
              }}
            />
          </div>
          <div className="field-col">
            <NumberField
              label={tr('厚度')}
              ariaLabel={tr('拉伸厚度')}
              min={0.05}
              max={2000}
              value={depth}
              onChange={(depth) => change({ depth })}
            />
            <NumberField
              label={tr('圆角 %')}
              ariaLabel={tr('圆角比例')}
              min={0}
              max={49}
              step={1}
              value={round}
              onChange={(round) => change({ round })}
            />
            {point && (
              <div className="draw-coords" key={selected}>
                <b>{tr('点 {0}', selected + 1)}</b>
                {point.map((value, i) => (
                  <NumberField
                    key={i}
                    label={i ? 'Y' : 'X'}
                    ariaLabel={i ? tr('坐标 Y') : tr('坐标 X')}
                    value={value}
                    step={step}
                    onChange={(v) => {
                      const pt: Point2 = [...point];
                      pt[i] = v;
                      change({ points: points.map((p, j) => (j === selected ? pt : p)) });
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="design-footer">
        <span role="status">{feedback}</span>
        <button className="act-btn" disabled={!!issue || busy} onClick={save}>
          {tr('保存为形状')}
        </button>
        <button className="primary-btn" disabled={!!issue || busy} onClick={apply}>
          {obj ? tr('应用修改') : tr('放到场景')}
        </button>
      </div>
    </Modal>
  );
}

export default function ShapeDesigner() {
  const mode = useStore((s) => s.shapeDialog);
  const obj = useStore((s) => s.project.objects.find((o) => o.id === s.selectedIds[0]));
  if (mode === 'library')
    return (
      <Modal title={tr('我的形状')} onClose={closeShape}>
        <p className="hint">{tr('放到场景后是独立副本。选择「编辑」可以把修改写回原文件。')}</p>
        <AssetList folder="myshapes" />
      </Modal>
    );
  if (mode === 'save' && obj) return <SaveShape obj={obj} />;
  return <Designer obj={mode === 'edit' ? obj : undefined} />;
}
