import { tr } from '../i18n/language';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FaceName, PaintSlot, SceneObject } from '../types/scene';
import { FACE_LABELS, isCapSlot, isPaintable, paintCanvasSize, paintSlotsFor, resolvePaintSlot, SLOT_LABELS } from '../types/scene';
import { addObject, getObject, store, toast, undo, updateObject, useStore } from '../scene/store';
import { KIND_EMOJI, uid } from '../scene/factory';
import { composeLive, loadImage } from '../texture/faceTextures';
import { EXPRESSIONS, STICKERS, TEXTURE_SIZE } from '../texture/stickers';
import { paintBridge } from '../texture/paintBridge';
import { Section } from '../ui/fields';
import { ObjectList } from '../ui/ObjectList';

const BRUSH_COLORS = ['#222222', '#ffffff', '#ff4d4f', '#ff922b', '#ffd43b', '#51cf66', '#339af0', '#845ef7', '#f06595', '#8d5524'];

type Tool = 'brush' | 'eraser' | 'sticker';
type Pt = { x: number; y: number };

const SLOT_LABEL = (slot: PaintSlot) => tr(SLOT_LABELS[slot]);

/** 当前绘画目标：选中的可绘画物体 */
function usePaintTarget(): SceneObject | undefined {
  return useStore((s) => s.project.objects.find((o) => o.id === s.selectedIds[0] && isPaintable(o.kind)));
}

/** 立方体展开图：点哪个面就画哪个面 */
export function FaceNet({ obj, face }: { obj: SceneObject; face: PaintSlot }) {
  const cells: (FaceName | null)[][] = [
    [null, 'top', null, null],
    ['left', 'front', 'right', 'back'],
    [null, 'bottom', null, null],
  ];
  return (
    <div className="face-net">
      {cells.flat().map((f, i) =>
        f ? (
          <button
            key={i}
            type="button"
            className={'face-cell' + (f === face ? ' active' : '') + (obj.faces?.[f] ? ' painted' : '')}
            style={{ background: obj.color }}
            onClick={() => store.set({ paintFace: f })}
            title={tr(FACE_LABELS[f])}
          >
            {obj.faces?.[f] && <img src={obj.faces[f]!} alt="" />}
            <span>{tr(FACE_LABELS[f])}</span>
          </button>
        ) : (
          <div key={i} />
        ),
      )}
    </div>
  );
}

/** 球、圆柱、圆锥：选择侧面 / 顶面 / 底面，并说明画布怎么包到物体上 */
function CurvedSlotPanel({ obj, slot }: { obj: SceneObject; slot: PaintSlot }) {
  const slots = paintSlotsFor(obj.kind);
  const isSphere = obj.kind === 'sphere';
  return (
    <Section title={tr('{0} 选择要画的地方', KIND_EMOJI[obj.kind])}>
      {slots.length > 1 && (
        <div className="slot-tabs">
          {slots.map((s) => (
            <button
              key={s}
              type="button"
              className={'slot-tab' + (s === slot ? ' active' : '') + (obj.faces?.[s] ? ' painted' : '')}
              onClick={() => store.set({ paintFace: s })}
            >
              {s === 'surface' ? '🌀' : s === 'capTop' ? '⬆️' : '⬇️'} {SLOT_LABEL(s)}
            </button>
          ))}
        </div>
      )}
      {obj.kind === 'solid' || obj.kind === 'extrude' ? (
        <div className="hint">{tr('上排依次为正面、右面、顶面，下排为背面、左面、底面。也可以直接在模型上画。')}</div>
      ) : slot === 'surface' ? (
        <>
          <div className="surface-diagram">
            <span>{tr('背后')}</span>
            <b>{tr('正面')}</b>
            <span>{tr('背后')}</span>
          </div>
          <div className="hint">
            {tr('画布会像包装纸一样包住{0}：', isSphere ? tr('整个球') : tr('侧面').toLowerCase())}<b>{tr('中间')}</b>{tr('是正面，左右两边在背后接起来。')}
            {isSphere && tr('靠近上下边的图案会被挤到球的两极。')}
          </div>
        </>
      ) : (
        <div className="hint">
          {slot === 'capTop'
            ? tr('顶面是一个圆：从上往下看时，画布的下边朝向正面。')
            : tr('底面是一个圆：把物体往后翻过来看底面时，画布的上边朝向正面。')}
          {tr('圆圈外面的部分不会显示。')}
        </div>
      )}
      {slots.length > 1 && <div className="hint">{tr('也可以直接在右边的 3D 物体上点击顶面或底面。')}</div>}
    </Section>
  );
}

export function PaintSidePanel() {
  const objects = useStore((s) => s.project.objects);
  const face = useStore((s) => s.paintFace);
  const obj = usePaintTarget();
  const paintables = useMemo(() => objects.filter((o) => isPaintable(o.kind)), [objects]);

  return (
    <div className="side-panel">
      {obj?.kind === 'box' && (
        <Section title={tr('🧊 选择要画的面')}>
          <FaceNet obj={obj} face={face} />
          <div className="hint">{tr('也可以直接在右边的 3D 方块上点击某个面。')}</div>
        </Section>
      )}
      {obj && obj.kind !== 'box' && <CurvedSlotPanel obj={obj} slot={resolvePaintSlot(obj.kind, face)} />}
      <Section title={tr('✏️ 两种画法')}>
        <ol className="howto">
          <li>{tr('在中间的画布上画')}</li>
          <li>
            {tr('或者直接在右边的')} <b>{tr('3D 物体上')}</b>{tr('按住拖动来画')}
          </li>
        </ol>
        <div className="hint">{tr('在 3D 上画画时视角不会转动；在空白处拖动可以转视角。')}</div>
      </Section>
      <Section title={tr('🎨 可以画画的物体')}>
        <ObjectList count={paintables.length} selectedIndex={obj ? paintables.indexOf(obj) : -1} empty={tr('还没有方块、球或圆柱哦')}>
          {(i) => {
            const b = paintables[i];
            return (
              <button
                key={b.id}
                type="button"
                className={'tree-item' + (b.id === obj?.id ? ' selected' : '')}
                onClick={() => store.set({ selectedIds: [b.id] })}
              >
                <span className="tree-emoji">{KIND_EMOJI[b.kind]}</span>
                <span className="tree-name">{b.name}</span>
                {b.faces && Object.values(b.faces).some(Boolean) && <span className="tree-badge">🎨</span>}
              </button>
            );
          }}
        </ObjectList>
        <div className="action-grid" style={{ marginTop: 6 }}>
          <button type="button" className="act-btn" onClick={() => addObject('box', { params: { kind: 'box', width: 1.5, height: 1.5, depth: 1.5 } })}>
            {tr('➕ 方块')}
          </button>
          <button type="button" className="act-btn" onClick={() => addObject('sphere', { params: { kind: 'sphere', radius: 0.9 } })}>
            {tr('➕ 球')}
          </button>
        </div>
      </Section>
    </div>
  );
}

export function PaintWorkspace() {
  const selectedIds = useStore((s) => s.selectedIds);
  const face = useStore((s) => s.paintFace);
  const obj = usePaintTarget();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>('brush');
  const [color, setColor] = useState('#222222');
  const [size, setSize] = useState(14);
  const [sticker, setSticker] = useState(STICKERS[0].id);
  const [stickerSize, setStickerSize] = useState(220);
  const last = useRef<Pt | null>(null);
  const stroking = useRef(false);
  const committed = useRef<{ key: string; data: string | null } | null>(null);
  const liveFrame = useRef(0);
  const loadingLayer = useRef(false);

  const objId = obj?.id;
  const slot: PaintSlot = obj ? resolvePaintSlot(obj.kind, face) : face;
  const [W, H] = paintCanvasSize(slot);
  const layerData = obj?.faces?.[slot] ?? null;
  const key = `${objId}:${slot}`;

  const cancelPreview = useCallback(() => {
    if (liveFrame.current) cancelAnimationFrame(liveFrame.current);
    liveFrame.current = 0;
    stroking.current = false;
    last.current = null;
  }, []);

  // 画布会在物体间复用，切换目标时立即取消旧画笔和上一面的实时预览。
  useLayoutEffect(() => cancelPreview, [key, cancelPreview]);

  // 只跳过画笔自己刚提交的那一帧。切换目标或撤销时，重新读取最新图层。
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ownCommit = committed.current;
    committed.current = null;
    if (!canvas || !objId || (ownCommit?.key === key && ownCommit.data === layerData)) return;
    cancelPreview();
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!layerData) return;

    let cancelled = false;
    loadingLayer.current = true;
    loadImage(layerData).then((img) => {
      if (cancelled) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      loadingLayer.current = false;
    }).catch(() => {
      if (cancelled) return;
      loadingLayer.current = false;
      toast(tr('无法读取这面的图画，重新绘画会替换原图。'), 'error');
    });
    return () => {
      cancelled = true;
      loadingLayer.current = false;
    };
  }, [key, layerData, objId, cancelPreview]);

  const live = useCallback(() => {
    if (liveFrame.current) return;
    liveFrame.current = requestAnimationFrame(() => {
      liveFrame.current = 0;
      const o = objId ? getObject(objId) : undefined;
      if (o && canvasRef.current) composeLive(o.id, slot, o.color, canvasRef.current);
    });
  }, [objId, slot]);

  const commitLayer = useCallback(
    (empty = false) => {
      const canvas = canvasRef.current;
      if (!canvas || !objId) return;
      const data = empty ? null : canvas.toDataURL('image/png');
      committed.current = { key, data };
      updateObject(objId, (o) => ({ faces: { ...o.faces, [slot]: data } }));
    },
    [objId, slot, key],
  );

  const ctx2d = () => canvasRef.current!.getContext('2d')!;

  const strokeTo = (from: Pt, to: Pt) => {
    const ctx = ctx2d();
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = color;
    ctx.lineWidth = tool === 'eraser' ? size * 2 : size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x + 0.01, to.y + 0.01);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  };

  /* --------- 画笔动作：2D 画布和 3D 表面共用同一套逻辑 --------- */

  const beginAt = (p: Pt) => {
    if (!obj || store.get().runState !== 'idle' || !canvasRef.current) return false;
    if (loadingLayer.current) {
      toast(tr('正在读取图画，请稍后再画。'));
      return false;
    }
    if (tool === 'sticker') {
      const def = STICKERS.find((s) => s.id === sticker);
      ctx2d().globalCompositeOperation = 'source-over';
      def?.draw(ctx2d(), p.x, p.y, stickerSize);
      live();
      commitLayer();
      return false;
    }
    stroking.current = true;
    last.current = p;
    strokeTo(p, p);
    live();
    return true;
  };

  const moveTo = (p: Pt) => {
    if (!stroking.current) return;
    // 跨过 UV 接缝（画布左右两边）时不要画出横穿整张画布的线
    if (last.current && Math.abs(p.x - last.current.x) < W / 2) strokeTo(last.current, p);
    else strokeTo(p, p);
    last.current = p;
    live();
  };

  const endStroke = () => {
    if (!stroking.current) return;
    stroking.current = false;
    last.current = null;
    commitLayer();
  };

  // 让 3D 视口可以用同一套工具在表面上画
  const actions = useRef({ beginAt, moveTo, endStroke });
  actions.current = { beginAt, moveTo, endStroke };
  useLayoutEffect(() => {
    if (!objId) return;
    paintBridge.current = {
      objectId: objId,
      slot,
      width: W,
      height: H,
      begin: (x, y) => void actions.current.beginAt({ x, y }),
      move: (x, y) => actions.current.moveTo({ x, y }),
      lift: () => {
        last.current = null;
      },
      end: () => actions.current.endStroke(),
    };
    return () => {
      if (paintBridge.current?.objectId === objId) paintBridge.current = null;
    };
  }, [objId, slot, W, H]);

  const toCanvas = (e: React.PointerEvent): Pt => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (beginAt(toCanvas(e))) (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const drawExpression = (id: string) => {
    const def = EXPRESSIONS.find((x) => x.id === id);
    if (!def || !canvasRef.current) return;
    const ctx = ctx2d();
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    // 表面画布更宽：把表情画在中间（正面）
    ctx.translate((W - TEXTURE_SIZE) / 2, (H - TEXTURE_SIZE) / 2);
    def.draw(ctx);
    ctx.restore();
    live();
    commitLayer();
  };

  const clear = () => {
    if (!canvasRef.current) return;
    ctx2d().clearRect(0, 0, W, H);
    live();
    commitLayer(true);
  };

  const saveExpression = () => {
    if (!obj || !layerData) {
      toast(tr('先画点什么，再保存成表情吧'), 'info');
      return;
    }
    const n = (obj.expressions?.length ?? 0) + 1;
    if (n > 30) {
      toast(tr('表情太多啦（最多 30 个）'), 'error');
      return;
    }
    updateObject(obj.id, (o) => ({
      expressions: [...(o.expressions ?? []), { id: uid('expr'), name: tr('我的表情{0}', n), data: layerData }],
    }));
    toast(tr('保存成“我的表情{0}”啦！编程时可以用“换成…表情”积木切换', n), 'success');
  };

  if (!obj) {
    return (
      <div className="paint-workspace empty">
        <div className="big-emoji">🎨</div>
        <p>
          {selectedIds.length ? tr('这个物体还不能画画，选一个方块、球、圆柱或圆锥吧。') : tr('先选择一个方块、球、圆柱或圆锥，再开始画画。')}
          <br />
          {tr('在右边的 3D 场景里点一下它，或在左边列表中选择。')}
        </p>
      </div>
    );
  }

  const isBox = obj.kind === 'box';

  return (
    <div className="paint-workspace">
      <div className="paint-tools">
        <div className="tool-row">
          {(
            [
              ['brush', '🖌️', tr('画笔')],
              ['eraser', '🧽', tr('橡皮')],
              ['sticker', '⭐', tr('贴纸')],
            ] as const
          ).map(([t, icon, label]) => (
            <button key={t} type="button" className={'tool-btn' + (tool === t ? ' active' : '')} onClick={() => setTool(t)}>
              <span>{icon}</span>
              {label}
            </button>
          ))}
        </div>

        {tool !== 'sticker' ? (
          <>
            <div className="tool-label">{tr('粗细：')}{size}</div>
            <input type="range" min={2} max={60} value={size} onChange={(e) => setSize(Number(e.target.value))} />
            <div className="brush-preview">
              <span style={{ width: Math.max(4, size / 1.5), height: Math.max(4, size / 1.5), background: tool === 'eraser' ? '#fff' : color }} />
            </div>
          </>
        ) : (
          <>
            <div className="tool-label">{tr('选一个贴纸，再点画布或 3D 物体贴上去')}</div>
            <div className="sticker-grid">
              {STICKERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={'sticker-btn' + (sticker === s.id ? ' active' : '')}
                  onClick={() => setSticker(s.id)}
                  title={tr(s.label)}
                >
                  {s.emoji}
                </button>
              ))}
            </div>
            <div className="tool-label">{tr('贴纸大小：')}{stickerSize}</div>
            <input type="range" min={60} max={480} value={stickerSize} onChange={(e) => setStickerSize(Number(e.target.value))} />
          </>
        )}

        <div className="tool-label">{tr('颜色')}</div>
        <div className="brush-colors">
          {BRUSH_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={'swatch' + (color === c ? ' active' : '')}
              style={{ background: c }}
              onClick={() => {
                setColor(c);
                if (tool === 'eraser') setTool('brush');
              }}
              aria-label={c}
            />
          ))}
          <label className="swatch custom" title={tr('自己调颜色')}>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />🎨
          </label>
        </div>

        <div className="tool-row">
          <button type="button" className="act-btn" onClick={undo} title="Ctrl+Z">
            {tr('↩️ 撤销')}
          </button>
          <button type="button" className="act-btn danger" onClick={clear}>
            {tr('🧹 清空')}
          </button>
        </div>
      </div>

      <div className="paint-center">
        <div className="paint-title">
          {tr('正在画：')}<b>{obj.name}</b> {tr('的')} <b>{SLOT_LABEL(slot)}</b>
        </div>
        <div className={'canvas-frame' + (slot === 'surface' ? ' wide' : '')} style={{ background: obj.color }}>
          <canvas
            ref={canvasRef}
            key={slot === 'surface' ? 'wide' : 'square'}
            width={W}
            height={H}
            className={'paint-canvas tool-' + tool}
            onPointerDown={onPointerDown}
            onPointerMove={(e) => moveTo(toCanvas(e))}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
          />
          {slot === 'surface' && <div className="front-guide" aria-hidden />}
          {isCapSlot(slot) && (
            <div className="cap-guide" aria-hidden>
              <span className={slot === 'capTop' ? 'at-bottom' : 'at-top'}>{tr('正面')}</span>
            </div>
          )}
        </div>
        <div className="expr-bar">
          <span className="tool-label">{tr('一键表情：')}</span>
          {EXPRESSIONS.map((ex) => (
            <button key={ex.id} type="button" className="expr-btn" title={tr(ex.label)} onClick={() => drawExpression(ex.id)}>
              {ex.emoji}
            </button>
          ))}
        </div>
        {isBox && (
          <div className="expr-bar">
            <button type="button" className="act-btn" onClick={saveExpression} title={tr('保存后可以用积木切换')}>
              {tr('⭐ 存为我的表情')}
            </button>
            {(obj.expressions ?? []).map((ex) => (
              <span key={ex.id} className="my-expr" style={{ background: obj.color }}>
                <img
                  src={ex.data}
                  alt={ex.name}
                  title={tr('{0}（点击画到当前面）', ex.name)}
                  onClick={(event) => {
                    // 直接使用已显示的原图，避免异步回调写入切换后的画布。
                    const img = event.currentTarget;
                    if (!img.complete || !img.naturalWidth) {
                      toast(tr('表情尚未载入，请稍后再试。'), 'error');
                      return;
                    }
                    ctx2d().clearRect(0, 0, W, H);
                    ctx2d().drawImage(img, 0, 0, W, H);
                    live();
                    commitLayer();
                  }}
                />
                <button
                  type="button"
                  className="x"
                  title={tr('删除这个表情')}
                  onClick={() => updateObject(obj.id, (o) => ({ expressions: (o.expressions ?? []).filter((x) => x.id !== ex.id) }))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
