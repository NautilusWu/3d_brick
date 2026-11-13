import { useCallback, useEffect, useRef, useState } from 'react';
import type { FaceName, SceneObject } from '../types/scene';
import { FACE_LABELS } from '../types/scene';
import { addObject, getObject, store, toast, undo, updateObject, useStore } from '../scene/store';
import { uid } from '../scene/factory';
import { composeLive, loadImage } from '../texture/faceTextures';
import { EXPRESSIONS, STICKERS, TEXTURE_SIZE } from '../texture/stickers';
import { Section } from '../ui/fields';

const BRUSH_COLORS = ['#222222', '#ffffff', '#ff4d4f', '#ff922b', '#ffd43b', '#51cf66', '#339af0', '#845ef7', '#f06595', '#8d5524'];

type Tool = 'brush' | 'eraser' | 'sticker';

/** 立方体展开图：点哪个面就画哪个面 */
export function FaceNet({ obj, face }: { obj: SceneObject; face: FaceName }) {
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
            title={FACE_LABELS[f]}
          >
            {obj.faces?.[f] && <img src={obj.faces[f]!} alt="" />}
            <span>{FACE_LABELS[f]}</span>
          </button>
        ) : (
          <div key={i} />
        ),
      )}
    </div>
  );
}

export function PaintSidePanel() {
  const selectedIds = useStore((s) => s.selectedIds);
  const objects = useStore((s) => s.project.objects);
  const face = useStore((s) => s.paintFace);
  const obj = objects.find((o) => o.id === selectedIds[0] && o.kind === 'box');
  const boxes = objects.filter((o) => o.kind === 'box');

  return (
    <div className="side-panel">
      {obj ? (
        <Section title="🧊 选择要画的面">
          <FaceNet obj={obj} face={face} />
          <div className="hint">也可以直接在右边的 3D 方块上点击某个面。</div>
        </Section>
      ) : null}
      <Section title="📦 场景里的方块">
        {boxes.length === 0 && <div className="empty-tip">还没有方块哦</div>}
        <div className="tree">
          {boxes.map((b) => (
            <button
              key={b.id}
              type="button"
              className={'tree-item' + (b.id === obj?.id ? ' selected' : '')}
              onClick={() => store.set({ selectedIds: [b.id] })}
            >
              <span className="tree-emoji" style={{ color: b.color }}>
                ■
              </span>
              <span className="tree-name">{b.name}</span>
              {b.faces && Object.values(b.faces).some(Boolean) && <span className="tree-badge">🎨</span>}
            </button>
          ))}
        </div>
        <button type="button" className="act-btn wide" onClick={() => addObject('box', { params: { kind: 'box', width: 1.5, height: 1.5, depth: 1.5 } })}>
          ➕ 添加一个新方块
        </button>
      </Section>
    </div>
  );
}

export function PaintWorkspace() {
  const selectedIds = useStore((s) => s.selectedIds);
  const face = useStore((s) => s.paintFace);
  const obj = useStore((s) => s.project.objects.find((o) => o.id === s.selectedIds[0] && o.kind === 'box'));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>('brush');
  const [color, setColor] = useState('#222222');
  const [size, setSize] = useState(14);
  const [sticker, setSticker] = useState(STICKERS[0].id);
  const [stickerSize, setStickerSize] = useState(220);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const committed = useRef<{ key: string; data: string | null } | null>(null);
  const liveFrame = useRef(0);

  const objId = obj?.id;
  const layerData = obj?.faces?.[face] ?? null;
  const key = `${objId}:${face}`;

  // 切换面 / 撤销 时，从项目数据重新载入画布
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !objId) return;
    if (committed.current && committed.current.key === key && committed.current.data === layerData) return;
    committed.current = { key, data: layerData };
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    if (layerData) {
      let cancelled = false;
      loadImage(layerData).then((img) => {
        if (cancelled) return;
        ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
        ctx.drawImage(img, 0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [key, layerData, objId]);

  const live = useCallback(() => {
    if (liveFrame.current) return;
    liveFrame.current = requestAnimationFrame(() => {
      liveFrame.current = 0;
      const o = objId ? getObject(objId) : undefined;
      if (o && canvasRef.current) composeLive(o.id, face, o.color, canvasRef.current);
    });
  }, [objId, face]);

  const commitLayer = useCallback(
    (empty = false) => {
      const canvas = canvasRef.current;
      if (!canvas || !objId) return;
      const data = empty ? null : canvas.toDataURL('image/png');
      committed.current = { key, data };
      updateObject(objId, (o) => ({ faces: { ...o.faces, [face]: data } }));
    },
    [objId, face, key],
  );

  const toCanvas = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * TEXTURE_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * TEXTURE_SIZE,
    };
  };

  const strokeTo = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const ctx = canvasRef.current!.getContext('2d')!;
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

  const onPointerDown = (e: React.PointerEvent) => {
    if (!obj || store.get().runState !== 'idle') return;
    const p = toCanvas(e);
    if (tool === 'sticker') {
      const def = STICKERS.find((s) => s.id === sticker);
      const ctx = canvasRef.current!.getContext('2d')!;
      ctx.globalCompositeOperation = 'source-over';
      def?.draw(ctx, p.x, p.y, stickerSize);
      live();
      commitLayer();
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drawing.current = p;
    strokeTo(p, p);
    live();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const p = toCanvas(e);
    strokeTo(drawing.current, p);
    drawing.current = p;
    live();
  };

  const onPointerUp = () => {
    if (!drawing.current) return;
    drawing.current = null;
    commitLayer();
  };

  const drawExpression = (id: string) => {
    const def = EXPRESSIONS.find((x) => x.id === id);
    if (!def || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d')!;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    def.draw(ctx);
    live();
    commitLayer();
  };

  const clear = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    live();
    commitLayer(true);
  };

  const saveExpression = () => {
    if (!obj || !layerData) {
      toast('先画点什么，再保存成表情吧', 'info');
      return;
    }
    const n = (obj.expressions?.length ?? 0) + 1;
    if (n > 30) {
      toast('表情太多啦（最多 30 个）', 'error');
      return;
    }
    updateObject(obj.id, (o) => ({
      expressions: [...(o.expressions ?? []), { id: uid('expr'), name: `我的表情${n}`, data: layerData }],
    }));
    toast(`保存成“我的表情${n}”啦！编程时可以用“换成…表情”积木切换`, 'success');
  };

  if (!obj) {
    return (
      <div className="paint-workspace empty">
        <div className="big-emoji">🎨</div>
        <p>
          {selectedIds.length ? '绘画需要选择一个方块（长方体）。' : '先选择一个方块，再开始画画。'}
          <br />
          在右边的 3D 场景里点一下方块，或在左边列表中选择。
        </p>
      </div>
    );
  }

  return (
    <div className="paint-workspace">
      <div className="paint-tools">
        <div className="tool-row">
          {(
            [
              ['brush', '🖌️', '画笔'],
              ['eraser', '🧽', '橡皮'],
              ['sticker', '⭐', '贴纸'],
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
            <div className="tool-label">粗细：{size}</div>
            <input type="range" min={2} max={60} value={size} onChange={(e) => setSize(Number(e.target.value))} />
            <div className="brush-preview">
              <span style={{ width: Math.max(4, size / 1.5), height: Math.max(4, size / 1.5), background: tool === 'eraser' ? '#fff' : color }} />
            </div>
          </>
        ) : (
          <>
            <div className="tool-label">选一个贴纸，再点画布贴上去</div>
            <div className="sticker-grid">
              {STICKERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={'sticker-btn' + (sticker === s.id ? ' active' : '')}
                  onClick={() => setSticker(s.id)}
                  title={s.label}
                >
                  {s.emoji}
                </button>
              ))}
            </div>
            <div className="tool-label">贴纸大小：{stickerSize}</div>
            <input type="range" min={60} max={480} value={stickerSize} onChange={(e) => setStickerSize(Number(e.target.value))} />
          </>
        )}

        <div className="tool-label">颜色</div>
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
          <label className="swatch custom" title="自己调颜色">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />🎨
          </label>
        </div>

        <div className="tool-row">
          <button type="button" className="act-btn" onClick={undo} title="Ctrl+Z">
            ↩️ 撤销
          </button>
          <button type="button" className="act-btn danger" onClick={clear}>
            🧹 清空
          </button>
        </div>
      </div>

      <div className="paint-center">
        <div className="paint-title">
          正在画：<b>{obj.name}</b> 的 <b>{FACE_LABELS[face]}</b>
        </div>
        <div className="canvas-frame" style={{ background: obj.color }}>
          <canvas
            ref={canvasRef}
            width={TEXTURE_SIZE}
            height={TEXTURE_SIZE}
            className={'paint-canvas tool-' + tool}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        </div>
        <div className="expr-bar">
          <span className="tool-label">一键表情：</span>
          {EXPRESSIONS.map((ex) => (
            <button key={ex.id} type="button" className="expr-btn" title={ex.label} onClick={() => drawExpression(ex.id)}>
              {ex.emoji}
            </button>
          ))}
        </div>
        <div className="expr-bar">
          <button type="button" className="act-btn" onClick={saveExpression} title="保存后可以用积木切换">
            ⭐ 存为我的表情
          </button>
          {(obj.expressions ?? []).map((ex) => (
            <span key={ex.id} className="my-expr" style={{ background: obj.color }}>
              <img src={ex.data} alt={ex.name} title={`${ex.name}（点击画到当前面）`} onClick={() => {
                const ctx = canvasRef.current?.getContext('2d');
                if (!ctx) return;
                loadImage(ex.data).then((img) => {
                  ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
                  ctx.drawImage(img, 0, 0);
                  live();
                  commitLayer();
                });
              }} />
              <button
                type="button"
                className="x"
                title="删除这个表情"
                onClick={() => updateObject(obj.id, (o) => ({ expressions: (o.expressions ?? []).filter((x) => x.id !== ex.id) }))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
