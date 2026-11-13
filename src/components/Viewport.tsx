import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, OrbitControls, TransformControls } from '@react-three/drei';
import type { SceneObject } from '../types/scene';
import { FACE_NAMES } from '../types/scene';
import { getState, select, store, updateObject, useStore } from '../scene/store';
import { fromObject3D } from '../scene/transforms';
import { clickObject, isClickable } from '../runtime/controller';
import { objectRegistry, SceneObjectView } from './SceneObjectView';

let lastTransformEnd = 0;

/** 选中物体的外框 */
function SelectionBoxes() {
  const selectedIds = useStore((s) => s.selectedIds);
  const mode = useStore((s) => s.mode);
  const helpers = useMemo(
    () =>
      selectedIds.map(() => {
        const h = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#ff4d8d'));
        h.raycast = () => {};
        (h.material as THREE.LineBasicMaterial).depthTest = false;
        h.renderOrder = 999;
        return h;
      }),
    [selectedIds],
  );
  useFrame(() => {
    selectedIds.forEach((id, i) => {
      const o = objectRegistry.get(id);
      const h = helpers[i];
      if (!o || !h) return;
      h.box.setFromObject(o);
      h.visible = !h.box.isEmpty() && mode !== 'play';
    });
  });
  return (
    <>
      {helpers.map((h, i) => (
        <primitive key={selectedIds[i]} object={h} />
      ))}
    </>
  );
}

/** 建造模式下的拖拽控制柄 */
function Gizmo() {
  const selectedIds = useStore((s) => s.selectedIds);
  const mode = useStore((s) => s.mode);
  const transformMode = useStore((s) => s.transformMode);
  const snap = useStore((s) => s.snap);
  const runState = useStore((s) => s.runState);
  const project = useStore((s) => s.project);
  const [target, setTarget] = useState<THREE.Object3D | null>(null);
  const id = selectedIds.length === 1 ? selectedIds[0] : null;

  useEffect(() => {
    setTarget(id ? (objectRegistry.get(id) ?? null) : null);
  }, [id, project]);

  if (!target || !id || mode !== 'build' || runState !== 'idle') return null;
  return (
    <TransformControls
      object={target}
      mode={transformMode}
      translationSnap={snap ? 0.25 : null}
      rotationSnap={snap ? THREE.MathUtils.degToRad(15) : null}
      scaleSnap={snap ? 0.1 : null}
      size={0.9}
      onMouseUp={() => {
        lastTransformEnd = performance.now();
        const t = fromObject3D(target);
        updateObject(id, t);
      }}
      onMouseDown={() => {
        lastTransformEnd = performance.now() + 100000;
      }}
    />
  );
}

const FACE_NORMALS: Record<string, [number, number, number]> = {
  right: [1, 0, 0],
  left: [-1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
};

/** 相机控制：“回到默认视角”按钮；绘画时自动转到正在画的那一面 */
function CameraRig() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null;
  const mode = useStore((s) => s.mode);
  const paintFace = useStore((s) => s.paintFace);
  const paintTarget = useStore((s) => (s.mode === 'paint' ? s.selectedIds[0] : undefined));
  const fly = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; t: number } | null>(null);

  useEffect(() => {
    const onReset = () => {
      fly.current = { pos: new THREE.Vector3(6, 5, 8), target: new THREE.Vector3(0, 1, 0), t: 0 };
    };
    window.addEventListener('shapecraft:reset-camera', onReset);
    return () => window.removeEventListener('shapecraft:reset-camera', onReset);
  }, []);

  // 离开绘画模式时回到默认视角
  const prevMode = useRef(mode);
  useEffect(() => {
    if (prevMode.current === 'paint' && mode !== 'paint') {
      fly.current = { pos: new THREE.Vector3(6, 5, 8), target: new THREE.Vector3(0, 1, 0), t: 0 };
    }
    prevMode.current = mode;
  }, [mode]);

  useEffect(() => {
    if (mode !== 'paint' || !paintTarget) return;
    const obj = objectRegistry.get(paintTarget);
    const data = getState().project.objects.find((o) => o.id === paintTarget);
    if (!obj || data?.kind !== 'box') return;
    obj.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    const cam = camera as THREE.PerspectiveCamera;
    const halfV = THREE.MathUtils.degToRad(cam.fov / 2);
    const halfH = Math.atan(Math.tan(halfV) * cam.aspect);
    const dist = (radius / Math.sin(Math.min(halfV, halfH))) * 1.15;
    const normal = new THREE.Vector3(...FACE_NORMALS[paintFace]).transformDirection(obj.matrixWorld);
    // 稍微斜一点看，更有立体感
    const side = new THREE.Vector3(0.35, 0.3, 0.35);
    const dir = normal.clone().multiplyScalar(1).add(side.multiplyScalar(Math.abs(normal.y) > 0.9 ? 0.6 : 1)).normalize();
    fly.current = { pos: center.clone().add(dir.multiplyScalar(Math.max(2.5, dist))), target: center, t: 0 };
  }, [mode, paintTarget, paintFace, camera]);

  useFrame((_, dt) => {
    const f = fly.current;
    if (!f || !controls) return;
    f.t += dt;
    const k = 1 - Math.pow(0.001, dt * 1.5);
    camera.position.lerp(f.pos, k);
    controls.target.lerp(f.target, k);
    controls.update();
    if (f.t > 1.2 || camera.position.distanceTo(f.pos) < 0.01) fly.current = null;
  });
  return null;
}

function SceneContent() {
  const objects = useStore((s) => s.project.objects);
  const mode = useStore((s) => s.mode);
  const childrenMap = useMemo(() => {
    const m = new Map<string | null, SceneObject[]>();
    for (const o of objects) {
      const list = m.get(o.parentId) ?? [];
      list.push(o);
      m.set(o.parentId, list);
    }
    return m;
  }, [objects]);

  const onPick = useCallback((obj: SceneObject, e: ThreeEvent<MouseEvent>) => {
    const s = getState();
    const all = s.project.objects;
    if (s.mode === 'play') {
      clickObject(obj.id);
      return;
    }
    if (s.mode === 'paint') {
      if (obj.kind === 'box') {
        const mi = e.face?.materialIndex ?? 4;
        store.set({ selectedIds: [obj.id], paintFace: FACE_NAMES[mi] ?? 'front' });
      } else {
        select(obj.id);
      }
      return;
    }
    // 从根到自己的路径
    const path: SceneObject[] = [];
    let cur: SceneObject | undefined = obj;
    const byId = new Map(all.map((o) => [o.id, o]));
    let guard = 0;
    while (cur && guard++ < 100) {
      path.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    if (s.mode === 'code') {
      const root = path[0];
      store.set({ selectedIds: [root.id], codeTargetId: root.id });
      return;
    }
    const additive = e.nativeEvent.shiftKey || e.nativeEvent.metaKey || e.nativeEvent.ctrlKey;
    if (additive) {
      select(path[0].id, true);
      return;
    }
    // 第一次点选中整个角色，再点一次进入它的零件
    const idx = path.findIndex((p) => s.selectedIds.includes(p.id));
    const next = idx >= 0 && idx < path.length - 1 ? path[idx + 1] : idx >= 0 ? path[idx] : path[0];
    select(next.id);
  }, []);

  const onHover = useCallback((obj: SceneObject | null) => {
    const s = getState();
    let cursor = 'auto';
    if (obj) {
      if (s.mode === 'play') cursor = isClickable(obj.id) || s.runState === 'idle' ? 'pointer' : 'auto';
      else cursor = 'pointer';
    }
    document.body.style.cursor = cursor;
  }, []);

  useEffect(() => () => void (document.body.style.cursor = 'auto'), []);

  const roots = childrenMap.get(null) ?? [];
  return (
    <>
      {roots.map((o) => (
        <SceneObjectView key={o.id} obj={o} childrenMap={childrenMap} onPick={onPick} onHover={onHover} />
      ))}
      {mode !== 'play' && <SelectionBoxes />}
      <Gizmo />
    </>
  );
}

function Controls() {
  return <OrbitControls makeDefault target={[0, 1, 0]} maxPolarAngle={Math.PI * 0.495} minDistance={1.5} maxDistance={60} />;
}

export function Viewport() {
  const mode = useStore((s) => s.mode);
  return (
    <div className="viewport">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [6, 5, 8], fov: 45, near: 0.05, far: 500 }}
        onPointerMissed={(e) => {
          if (performance.now() - lastTransformEnd < 250) return;
          if ((e as MouseEvent).button !== 0) return;
          const s = getState();
          if (s.mode === 'build' && !(e.shiftKey || e.metaKey || e.ctrlKey)) select(null);
        }}
      >
        <color attach="background" args={['#e7f1ff']} />
        <fog attach="fog" args={['#e7f1ff', 30, 90]} />
        <hemisphereLight args={['#ffffff', '#b8c7e0', 1.1]} />
        <directionalLight
          position={[6, 12, 6]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-15}
          shadow-camera-right={15}
          shadow-camera-top={15}
          shadow-camera-bottom={-15}
          shadow-bias={-0.0004}
        />
        <directionalLight position={[-6, 4, -4]} intensity={0.4} />
        <mesh rotation-x={-Math.PI / 2} position-y={-0.001} receiveShadow raycast={() => null}>
          <planeGeometry args={[200, 200]} />
          <shadowMaterial opacity={0.15} />
        </mesh>
        <Grid
          infiniteGrid
          cellSize={0.5}
          sectionSize={2}
          cellColor="#b9c9e6"
          sectionColor="#7d97c8"
          cellThickness={0.7}
          sectionThickness={1.2}
          fadeDistance={45}
          fadeStrength={1.5}
        />
        {mode !== 'play' && <axesHelper args={[1.5]} position={[0, 0.002, 0]} />}
        <SceneContent />
        <Controls />
        <CameraRig />
      </Canvas>
      {mode === 'build' && <div className="viewport-hint">拖动空白处旋转 · 滚轮缩放 · 右键平移 · Shift+点击多选</div>}
    </div>
  );
}

export function resetCamera() {
  window.dispatchEvent(new Event('shapecraft:reset-camera'));
}

