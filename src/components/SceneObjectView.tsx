import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import type { PaintSlot, PolylineParams, SceneObject } from '../types/scene';
import { FACE_NAMES, isPaintable, resolvePaintSlot } from '../types/scene';
import { buildGeometry, isLowPoly } from '../geometry/buildGeometry';
import { getFaceEntry, syncFaceEntry } from '../texture/faceTextures';
import { expressionDataURL } from '../texture/stickers';
import { store, useStore } from '../scene/store';
import { paintBridge, uvToCanvas } from '../texture/paintBridge';
import { runtime } from '../runtime/controller';
import { DEG } from '../scene/transforms';

import { objectRegistry } from '../scene/registry';
export { objectRegistry };

export interface PickHandler {
  (obj: SceneObject, e: ThreeEvent<MouseEvent>): void;
}

interface Props {
  obj: SceneObject;
  childrenMap: Map<string | null, SceneObject[]>;
  onPick: PickHandler;
  onHover: (obj: SceneObject | null) => void;
}

function resolveExpression(name: string | undefined, obj: SceneObject): string | null {
  if (!name) return null;
  if (name.startsWith('preset:')) return expressionDataURL(name.slice(7));
  if (name.startsWith('custom:')) return obj.expressions?.find((e) => e.id === name.slice(7))?.data ?? null;
  return null;
}

interface MatProps {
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
  let texture: THREE.Texture | null = null;
  if (layer || forceTexture) {
    const entry = getFaceEntry(obj.id, slot);
    syncFaceEntry(entry, color, layer);
    texture = entry.texture;
  }
  return texture ? (
    <meshStandardMaterial key={`${slot}-tex-${mat.flatShading ? 'flat' : 'smooth'}`} attach={attach} map={texture} color="#ffffff" {...mat} />
  ) : (
    <meshStandardMaterial key={`${slot}-plain-${mat.flatShading ? 'flat' : 'smooth'}`} attach={attach} color={color} {...mat} />
  );
}

function PaintableMaterials({ obj, color, paintSlot }: { obj: SceneObject; color: string; paintSlot: PaintSlot | null }) {
  useStore((s) => s.runtimeVersion); // 表情变化时重绘
  const override = runtime.active ? runtime.overrides.get(obj.id) : undefined;
  const exprLayer = resolveExpression(override?.expression, obj);
  const m = obj.material;
  const mat: MatProps = { flatShading: isLowPoly(obj.params), roughness: m.roughness, metalness: m.metalness, transparent: m.opacity < 1, opacity: m.opacity };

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
  const surface = (
    <SlotMaterial
      obj={obj}
      slot="surface"
      color={color}
      layer={obj.faces?.surface ?? null}
      forceTexture={paintSlot === 'surface'}
      attach={obj.kind === 'sphere' ? 'material' : 'material-0'}
      mat={mat}
    />
  );
  // 球只有一个材质；圆柱/圆锥：0 侧面、1 顶面、2 底面（圆锥没有顶面，但材质位置保留）
  if (obj.kind === 'sphere') return surface;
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

/** 三角面的材质编号 → 绘画槽 */
export function slotFromMaterialIndex(kind: SceneObject['kind'], mi: number): PaintSlot | null {
  if (kind === 'box') return FACE_NAMES[mi] ?? null;
  if (kind === 'sphere') return 'surface';
  if (kind === 'cylinder' || kind === 'cone') return mi === 1 ? 'capTop' : mi === 2 ? 'capBottom' : 'surface';
  return null;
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

  const slotOf = (e: ThreeEvent<PointerEvent>): PaintSlot | null => {
    const mi = e.face?.materialIndex ?? 0;
    return slotFromMaterialIndex(obj.kind, mi);
  };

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

export const SceneObjectView = memo(function SceneObjectView({ obj, childrenMap, onPick, onHover }: Props) {
  const ref = useRef<THREE.Group | null>(null);
  const wasActive = useRef(false);
  useStore((s) => s.runtimeVersion);
  const override = runtime.active ? runtime.overrides.get(obj.id) : undefined;
  const color = (runtime.active && runtime.colorFor(obj.id)) || obj.color;
  const visible = override?.visible ?? obj.visible;

  // 运行时：每帧把执行器算出的位置/旋转/大小应用到物体上
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    if (runtime.active || wasActive.current) {
      const o = runtime.active ? runtime.overrides.get(obj.id) : undefined;
      const p = o?.position ?? obj.position;
      const r = o?.rotation ?? obj.rotation;
      const s = o?.scale ?? obj.scale;
      g.position.set(p[0], p[1], p[2]);
      g.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG);
      g.scale.set(s[0] || 1e-4, s[1] || 1e-4, s[2] || 1e-4);
      wasActive.current = runtime.active;
    }
  });

  useEffect(() => {
    const id = obj.id;
    return () => {
      if (objectRegistry.get(id) === ref.current) objectRegistry.delete(id);
    };
  }, [obj.id]);

  const kids = childrenMap.get(obj.id) ?? [];
  return (
    <group
      ref={(g) => {
        if (g) {
          ref.current = g;
          g.userData.objectId = obj.id;
          objectRegistry.set(obj.id, g);
        }
      }}
      position={obj.position}
      rotation={[obj.rotation[0] * DEG, obj.rotation[1] * DEG, obj.rotation[2] * DEG]}
      scale={obj.scale.map((v) => v || 1e-4) as [number, number, number]}
      visible={visible}
    >
      {obj.kind !== 'group' && <ObjectGeometry obj={obj} color={color} onPick={onPick} onHover={onHover} />}
      {kids.map((k) => (
        <SceneObjectView key={k.id} obj={k} childrenMap={childrenMap} onPick={onPick} onHover={onHover} />
      ))}
    </group>
  );
});
