import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import type { FaceName, SceneObject } from '../types/scene';
import { FACE_NAMES } from '../types/scene';
import { buildGeometry } from '../geometry/buildGeometry';
import { getFaceEntry, syncFaceEntry } from '../texture/faceTextures';
import { expressionDataURL } from '../texture/stickers';
import { useStore } from '../scene/store';
import { runtime } from '../runtime/controller';
import { DEG } from '../scene/transforms';

/** Object3D 注册表：id → three 对象（给变换控制柄和选框用） */
export const objectRegistry = new Map<string, THREE.Object3D>();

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

function BoxMaterials({ obj, color, paintFace }: { obj: SceneObject; color: string; paintFace: FaceName | null }) {
  useStore((s) => s.runtimeVersion); // 表情变化时重绘
  const override = runtime.active ? runtime.overrides.get(obj.id) : undefined;
  const exprLayer = resolveExpression(override?.expression, obj);
  const m = obj.material;
  return (
    <>
      {FACE_NAMES.map((face, i) => {
        const layer = face === 'front' && exprLayer ? exprLayer : (obj.faces?.[face] ?? null);
        let texture: THREE.Texture | null = null;
        if (layer || paintFace === face) {
          const entry = getFaceEntry(obj.id, face);
          syncFaceEntry(entry, color, layer);
          texture = entry.texture;
        }
        return texture ? (
          <meshStandardMaterial
            key={face + '-tex'}
            attach={`material-${i}`}
            map={texture}
            color="#ffffff"
            roughness={m.roughness}
            metalness={m.metalness}
            transparent={m.opacity < 1}
            opacity={m.opacity}
          />
        ) : (
          <meshStandardMaterial
            key={face + '-plain'}
            attach={`material-${i}`}
            color={color}
            roughness={m.roughness}
            metalness={m.metalness}
            transparent={m.opacity < 1}
            opacity={m.opacity}
          />
        );
      })}
    </>
  );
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
  const paintFace = useStore((s) =>
    s.mode === 'paint' && s.selectedIds[0] === obj.id && obj.kind === 'box' ? s.paintFace : null,
  );

  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 5) return; // 是拖动视角，不是点击
      e.stopPropagation();
      onPick(obj, e);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(obj);
    },
    onPointerOut: () => onHover(null),
  };

  const m = obj.material;
  if (built.linePoints) {
    return (
      <group>
        <Line points={built.linePoints} color={color} lineWidth={4} />
        {pickGeometry && (
          <mesh geometry={pickGeometry} {...handlers}>
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
      </group>
    );
  }
  if (!built.geometry) return null;
  return (
    <mesh geometry={built.geometry} castShadow receiveShadow {...handlers}>
      {obj.kind === 'box' ? (
        <BoxMaterials obj={obj} color={color} paintFace={paintFace} />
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
