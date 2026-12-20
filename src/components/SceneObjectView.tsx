import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import type { PaintSlot, PolylineParams, SceneObject } from '../types/scene';
import { FACE_NAMES, isPaintable, resolvePaintSlot } from '../types/scene';
import { buildGeometry, isLowPoly } from '../geometry/buildGeometry';
import { editableTexture, sharedTexture } from '../texture/faceTextures';
import { expressionDataURL } from '../texture/stickers';
import { store, useStore } from '../scene/store';
import { paintBridge, paintSlotForHit, uvToCanvas } from '../texture/paintBridge';
import { runtime } from '../runtime/controller';
import { DEG } from '../scene/transforms';

import { StaticParts } from './StaticParts';
import { BATCH_THRESHOLD, partitionParts } from '../scene/instances';
import { objectRegistry } from '../scene/registry';
export { objectRegistry };

export interface PickHandler {
  (obj: SceneObject, e: ThreeEvent<MouseEvent>): void;
}

interface PartProps {
  childrenMap?: Map<string | null, SceneObject[]>;
  staticParts?: boolean;
  onPick: PickHandler;
  onHover: (obj: SceneObject | null) => void;
}

interface Props extends PartProps {
  obj: SceneObject;
}

interface ChildrenProps extends PartProps {
  parts: SceneObject[];
}

/** 改动单件时只重建它所在的分区。正在绘画或拖动的零件使用普通网格。 */
export function SceneChildren({ parts, childrenMap, staticParts = true, onPick, onHover }: ChildrenProps) {
  const batching = useStore(s => staticParts && s.project.objects.length >= BATCH_THRESHOLD);
  const adaptive = useStore(s => s.project.objects.length >= 3000);
  const editing = useStore(s => s.mode === 'paint' || (s.mode === 'build' && s.selectedIds.length === 1)
    ? s.selectedIds[0] : undefined);
  const { singles, cells } = useMemo(() => batching
    ? partitionParts(parts, editing)
    : { singles: parts, cells: new Map<string, SceneObject[]>() }, [parts, editing, batching]);
  return <>
    {singles.map(o => <SceneObjectView key={o.id} obj={o}
      staticParts={staticParts && !o.script} childrenMap={o.kind === 'group' ? childrenMap : undefined}
      onPick={onPick} onHover={onHover} />)}
    {Array.from(cells, ([key, batch]) => <StaticParts key={'cell:' + key} parts={batch}
      adaptive={adaptive} onPick={onPick} onHover={onHover} />)}
  </>;
}

function resolveExpression(name: string | undefined, obj: SceneObject): string | null {
  if (!name) return null;
  if (name.startsWith('preset:')) return expressionDataURL(name.slice(7));
  if (name.startsWith('custom:')) return obj.expressions?.find((e) => e.id === name.slice(7))?.data ?? null;
  return null;
}

interface MatProps {
  emissive: string;
  emissiveIntensity: number;
  flatShading: boolean;
  roughness: number;
  metalness: number;
  transparent: boolean;
  opacity: number;
}

/** 一个材质：有绘画层时用画布纹理（底色已合成进纹理），否则用纯色 */
function SlotMaterial({
  obj,
  slot,
  color,
  layer,
  forceTexture,
  attach,
  mat,
}: {
  obj: SceneObject;
  slot: PaintSlot;
  color: string;
  layer: string | null;
  forceTexture: boolean;
  attach: string;
  mat: MatProps;
}) {
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const edit = useRef<ReturnType<typeof editableTexture>>();
  const sharedLayer = forceTexture ? null : layer;
  const baseColor = forceTexture ? null : color;

  // 在提交到场景后才获取纹理，取消的渲染不会增加引用数。
  useLayoutEffect(() => {
    const target = material.current;
    if (!target) return;
    if (forceTexture) {
      const handle = editableTexture(obj.id, slot);
      edit.current = handle;
      target.map = handle.texture;
      return () => {
        edit.current = undefined;
        handle.release();
      };
    }
    if (!sharedLayer || !baseColor) return;
    const handle = sharedTexture(slot, baseColor, sharedLayer);
    target.map = handle.texture;
    return handle.release;
  }, [obj.id, slot, forceTexture, sharedLayer, baseColor, mat.flatShading]);
  useLayoutEffect(() => {
    edit.current?.sync(color, layer);
  }, [color, layer, forceTexture, mat.flatShading, obj.id, slot]);

  return layer || forceTexture ? (
    <meshStandardMaterial ref={material} key={`tex-${mat.flatShading}`} attach={attach} color="#ffffff" {...mat} />
  ) : (
    <meshStandardMaterial key={`plain-${mat.flatShading}`} attach={attach} color={color} {...mat} />
  );
}

function PaintableMaterials({ obj, color, paintSlot }: { obj: SceneObject; color: string; paintSlot: PaintSlot | null }) {
  const expression = useStore(() => runtime.active ? runtime.overrides.get(obj.id)?.expression : undefined);
  const exprLayer = resolveExpression(expression, obj);
  const m = obj.material;
  const mat: MatProps = {
    emissive: m.glow ? color : '#000000', emissiveIntensity: m.glow || 1,
    flatShading: isLowPoly(obj.params), roughness: m.roughness, metalness: m.metalness,
    transparent: m.opacity < 1, opacity: m.opacity,
  };

  // 仅当前绘画目标需要分面，其他纯色零件继续使用单个材质。
  if (!paintSlot && !exprLayer && !Object.values(obj.faces ?? {}).some(Boolean)) {
    return <meshStandardMaterial key="solid" color={color} {...mat} />;
  }
  if (obj.kind === 'box') {
    return (
      <>
        {FACE_NAMES.map((face, i) => (
          <SlotMaterial
            key={face}
            obj={obj}
            slot={face}
            color={color}
            layer={face === 'front' && exprLayer ? exprLayer : (obj.faces?.[face] ?? null)}
            forceTexture={paintSlot === face}
            attach={`material-${i}`}
            mat={mat}
          />
        ))}
      </>
    );
  }
  const single = obj.kind !== 'cylinder' && obj.kind !== 'cone';
  const surface = (
    <SlotMaterial
      obj={obj}
      slot="surface"
      color={color}
      layer={obj.faces?.surface ?? null}
      forceTexture={paintSlot === 'surface'}
      attach={single ? 'material' : 'material-0'}
      mat={mat}
    />
  );
  // 球只有一个材质；圆柱/圆锥：0 侧面、1 顶面、2 底面（圆锥没有顶面，但材质位置保留）
  if (single) return surface;
  const cap = (slot: 'capTop' | 'capBottom', index: number) => (
    <SlotMaterial
      obj={obj}
      slot={slot}
      color={color}
      layer={obj.faces?.[slot] ?? null}
      forceTexture={paintSlot === slot}
      attach={`material-${index}`}
      mat={mat}
    />
  );
  return (
    <>
      {surface}
      {cap('capTop', 1)}
      {cap('capBottom', 2)}
    </>
  );
}

/** 当前绘画模式下，这个物体正在画的槽（不是绘画目标则为 null） */
function usePaintSlot(obj: SceneObject): PaintSlot | null {
  return useStore((s) => {
    if (s.mode !== 'paint' || s.selectedIds[0] !== obj.id || !isPaintable(obj.kind)) return null;
    return resolvePaintSlot(obj.kind, s.paintFace);
  });
}

/** 直接在 3D 表面上画画 */
function useSurfacePainting(obj: SceneObject, paintSlot: PaintSlot | null) {
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const painting = useRef(false);

  const slotOf = (e: ThreeEvent<PointerEvent>) => paintSlotForHit(obj.kind, e);

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (!paintSlot || e.button !== 0 || !e.uv) return;
    const slot = slotOf(e);
    if (!slot) return;
    e.stopPropagation();
    if (slot !== paintSlot) {
      // 点到另一个面：先切换到那个面
      store.set({ paintFace: slot });
      return;
    }
    const bridge = paintBridge.current;
    if (!bridge || bridge.objectId !== obj.id || bridge.slot !== slot) return;
    painting.current = true;
    if (controls) controls.enabled = false;
    const p = uvToCanvas(e.uv, bridge.width, bridge.height);
    bridge.begin(p.x, p.y);
    const up = () => {
      window.removeEventListener('pointerup', up);
      painting.current = false;
      if (controls) controls.enabled = true;
      paintBridge.current?.end();
    };
    window.addEventListener('pointerup', up);
  };

  const onPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!painting.current || !e.uv) return;
    e.stopPropagation();
    const bridge = paintBridge.current;
    if (!bridge || bridge.objectId !== obj.id) return;
    if (slotOf(e) !== bridge.slot) {
      bridge.lift();
      return;
    }
    const p = uvToCanvas(e.uv, bridge.width, bridge.height);
    bridge.move(p.x, p.y);
  };

  const onPointerLeave = () => {
    if (painting.current) paintBridge.current?.lift();
  };

  return paintSlot ? { onPointerDown, onPointerMove, onPointerLeave } : {};
}

function ObjectGeometry({
  obj,
  color,
  onPick,
  onHover,
}: {
  obj: SceneObject;
  color: string;
  onPick: PickHandler;
  onHover: (o: SceneObject | null) => void;
}) {
  const lastGood = useRef<ReturnType<typeof buildGeometry> | null>(null);
  const built = useMemo(() => {
    const b = buildGeometry(obj.params);
    // 公式暂时写错时，继续显示上一次正确的曲线
    if (b.error && lastGood.current) return lastGood.current;
    if (!b.error) lastGood.current = b;
    return b;
  }, [obj.params]);
  const pickGeometry = useMemo(() => {
    if (!built.linePoints) return null;
    const curve = new THREE.CatmullRomCurve3(built.linePoints.map((p) => new THREE.Vector3(...p)));
    return new THREE.TubeGeometry(curve, Math.min(600, built.linePoints.length), 0.12, 6, false);
  }, [built]);
  // geometry 作为属性传给 mesh，卸载或改参数时由创建者释放。
  useEffect(() => () => {
    built.geometry?.dispose();
    pickGeometry?.dispose();
  }, [built, pickGeometry]);
  const paintSlot = usePaintSlot(obj);
  const paintHandlers = useSurfacePainting(obj, paintSlot);

  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 5) return; // 是拖动视角，不是点击
      e.stopPropagation();
      onPick(obj, e);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(obj);
      if (paintSlot) document.body.style.cursor = 'crosshair';
    },
    onPointerOut: () => onHover(null),
  };

  const m = obj.material;
  if (built.linePoints) {
    return (
      // exportLine：导出模型时把细线换成管子
      <group userData={{ exportLine: { points: built.linePoints, color } }}>
        <Line points={built.linePoints} color={color} lineWidth={4} userData={{ noExport: true }} />
        {pickGeometry && (
          <mesh geometry={pickGeometry} {...handlers} userData={{ noExport: true }}>
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
      </group>
    );
  }
  if (!built.geometry) return null;
  return (
    <mesh geometry={built.geometry} castShadow receiveShadow {...handlers} {...paintHandlers}>
      {isPaintable(obj.kind) ? (
        <PaintableMaterials obj={obj} color={color} paintSlot={paintSlot} />
      ) : obj.params.kind === 'polyline' && obj.params.road ? (
        <RoadMaterials road={obj.params.road} spans={obj.params.points.length - (obj.params.closed ? 0 : 1)} color={color} />
      ) : (
        <meshStandardMaterial
          color={color}
          emissive={m.glow ? color : '#000000'}
          emissiveIntensity={m.glow || 1}
          roughness={m.roughness}
          metalness={m.metalness}
          transparent={m.opacity < 1}
          opacity={m.opacity}
          side={obj.kind === 'curve' ? THREE.DoubleSide : THREE.FrontSide}
        />
      )}
    </mesh>
  );
}

function RoadMaterials({ road, spans, color }: { road: NonNullable<PolylineParams['road']>; spans: number; color: string }) {
  const partial = road.from > 0 || road.to < spans;
  // Partial road surfaces overlap the main road at their junctions.
  const top = { polygonOffset: partial, polygonOffsetFactor: -1, polygonOffsetUnits: -3 };
  return (
    <>
      <meshStandardMaterial attach="material-0" color={color} roughness={0.92} {...top} />
      <meshStandardMaterial attach="material-1" color="#f8efd7" {...top} />
      <meshStandardMaterial attach="material-2" color="#647787" />
      <meshStandardMaterial attach="material-3" color="#438f98" {...top} />
    </>
  );
}

export const SceneObjectView = memo(function SceneObjectView({ obj, childrenMap, staticParts, onPick, onHover }: Props) {
  const ref = useRef<THREE.Group | null>(null);
  const color = useStore(() => runtime.active ? runtime.colorFor(obj.id) : undefined) ?? obj.color;
  const visible = useStore(() => runtime.active ? runtime.overrides.get(obj.id)?.visible : undefined) ?? obj.visible;

  useLayoutEffect(() => {
    const id = obj.id;
    return () => {
      if (objectRegistry.get(id) === ref.current) objectRegistry.delete(id);
    };
  }, [obj.id]);

  const kids = childrenMap?.get(obj.id) ?? [];
  return (
    <group
      ref={(g) => {
        if (g) {
          ref.current = g;
          g.userData.objectId = obj.id;
          objectRegistry.set(obj.id, g);
        }
      }}
      name={obj.name}
      position={obj.position}
      rotation={[obj.rotation[0] * DEG, obj.rotation[1] * DEG, obj.rotation[2] * DEG]}
      scale={obj.scale.map((v) => v || 1e-4) as [number, number, number]}
      visible={visible}
    >
      {obj.kind !== 'group' && <ObjectGeometry obj={obj} color={color} onPick={onPick} onHover={onHover} />}
      {kids.length > 0 && <SceneChildren parts={kids} childrenMap={childrenMap} staticParts={staticParts}
        onPick={onPick} onHover={onHover} />}
    </group>
  );
});
