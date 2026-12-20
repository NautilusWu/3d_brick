import { tr } from '../i18n/language';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { Canvas, createPortal, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, OrbitControls, Stars, TransformControls } from '@react-three/drei';
import type { SceneObject, Vec3 } from '../types/scene';
import { isPaintable, resolvePaintSlot } from '../types/scene';
import { getState, select, store, updateObject, updateParams, useStore } from '../scene/store';
import { indexChildren } from '../scene/factory';
import { fromObject3D } from '../scene/transforms';
import { clickObject, isClickable, runtime } from '../runtime/controller';
import { getBackdrop } from '../scene/stage';
import { flushPendingWorkspace } from '../blocks/pendingWorkspace';
import { CAMERA_FAR, CAMERA_MAX_DISTANCE, CAMERA_MIN_DISTANCE, GROUND_RADIUS, SHADOW_MAX_HALF, SHADOW_MIN_HALF } from '../scene/world';
import { paintSlotForHit } from '../texture/paintBridge';
import { shadowResolution } from '../scene/instances';
import { applyTransform } from '../scene/registry';
import { objectRegistry, SceneChildren } from './SceneObjectView';
import { SpeechBubbles } from './SpeechBubbles';
import { CornerGizmo, KeyboardCamera, WorldAxes } from './SceneHelpers';
import { GRID_SIZES, groupSelected, selectionHasGroup, setPrefs, ungroupSelected } from '../scene/store';

let lastTransformEnd = 0;

/** 选中物体的外框 */
function SelectionBoxes() {
  const selectedIds = useStore((s) => s.selectedIds);
  // 拆开大组合可能一次选中上万件；用一个总包围框表示这次多选。
  const combined = selectedIds.length > 128;
  const objects = useStore(s => s.project.objects);
  const helpers = useMemo(
    () =>
      (combined ? [selectedIds[0]] : selectedIds).map(() => {
        const h = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#ff4d8d'));
        h.raycast = () => {};
        (h.material as THREE.LineBasicMaterial).depthTest = false;
        h.renderOrder = 999;
        return h;
      }),
    [selectedIds, combined],
  );
  useEffect(() => () => helpers.forEach((helper) => helper.dispose()), [helpers]);
  useLayoutEffect(() => {
    if (!combined) return;
    const h = helpers[0];
    h.box.makeEmpty();
    for (const id of selectedIds) {
      const target = objectRegistry.get(id);
      if (!target) continue;
      target.updateWorldMatrix(true, false);
      h.box.expandByObject(target);
    }
    h.visible = !h.box.isEmpty();
  }, [combined, helpers, selectedIds, objects]);
  useFrame(() => {
    if (combined) return;
    selectedIds.forEach((id, i) => {
      const o = objectRegistry.get(id);
      const h = helpers[i];
      if (!o || !h) return;
      h.box.setFromObject(o);
      h.visible = !h.box.isEmpty();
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
  const id = useStore((s) => s.mode === 'build' && s.runState === 'idle' && s.selectedIds.length === 1 ? s.selectedIds[0] : null);
  const transformMode = useStore((s) => s.transformMode);
  const snap = useStore((s) => s.snap);
  const gridSize = useStore((s) => s.prefs.gridSize);
  const space = useStore((s) => s.prefs.coordSpace);
  const objects = useStore((s) => s.project.objects);
  const [, refresh] = useState(0);
  const registered = id ? objectRegistry.get(id) : undefined;
  // 被选中的实例在本次提交后会有独立的编辑网格。
  const target = registered?.userData.instanceColor ? undefined : registered;
  const controls = useRef<React.ElementRef<typeof TransformControls> | null>(null);
  const bindControls = useCallback((next: React.ElementRef<typeof TransformControls> | null) => {
    // 该控件直接监听画布和 document。卸载时一并清理监听器和手柄网格。
    if (controls.current && controls.current !== next) controls.current.dispose();
    controls.current = next;
  }, []);

  // 新零件的 ref 已注册。在下一帧绘制前替换旧手柄，端点也使用同一个目标。
  useLayoutEffect(() => {
    if (id && registered !== objectRegistry.get(id)) refresh((n) => n + 1);
  }, [id, objects, registered]);

  if (!target || !id) return null;
  const obj = objects.find((o) => o.id === id);
  if (!obj) return null;
  return (
    <>
      <PointHandles obj={obj} parent={target} />
      <TransformControls
        ref={bindControls}
        object={target}
        mode={transformMode}
        space={transformMode === 'scale' ? 'local' : space}
        translationSnap={snap ? gridSize : null}
        rotationSnap={snap ? THREE.MathUtils.degToRad(15) : null}
        scaleSnap={snap ? 0.1 : null}
        size={0.9}
        onMouseUp={() => {
          lastTransformEnd = performance.now();
          updateObject(id, fromObject3D(target));
        }}
        onMouseDown={() => {
          lastTransformEnd = performance.now() + 100000;
        }}
      />
    </>
  );
}

/** 线段 / 折线的一个可拖动端点 */
function PointHandle({ objectId, index, point, onMove }: { objectId: string; index: number; point: Vec3; onMove: (i: number, p: Vec3) => void }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const drag = useRef<THREE.Plane | null>(null);
  const [hover, setHover] = useState(false);
  const hit = useMemo(() => new THREE.Vector3(), []);

  return (
    <mesh
      position={point}
      renderOrder={1000}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(true);
        document.body.style.cursor = 'grab';
      }}
      onPointerOut={() => {
        setHover(false);
        document.body.style.cursor = 'auto';
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        (e.target as unknown as Element).setPointerCapture(e.pointerId);
        if (controls) controls.enabled = false;
        lastTransformEnd = performance.now() + 100000;
        // 在“正对相机、穿过这个点”的平面上拖动
        const world = e.object.getWorldPosition(new THREE.Vector3());
        const normal = camera.getWorldDirection(new THREE.Vector3());
        drag.current = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, world);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        e.stopPropagation();
        if (!e.ray.intersectPlane(drag.current, hit)) return;
        const parent = objectRegistry.get(objectId);
        if (!parent) return;
        const local = parent.worldToLocal(hit.clone());
        const snap = getState().snap ? getState().prefs.gridSize : 0.001;
        const r = (v: number) => Math.round(v / snap) * snap;
        onMove(index, [r(local.x), r(local.y), r(local.z)]);
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        e.stopPropagation();
        (e.target as unknown as Element).releasePointerCapture(e.pointerId);
        drag.current = null;
        if (controls) controls.enabled = true;
        lastTransformEnd = performance.now();
      }}
      onClick={(e) => e.stopPropagation()}
      userData={{ noExport: true, noCollision: true }}
    >
      <sphereGeometry args={[hover ? 0.16 : 0.13, 16, 12]} />
      <meshBasicMaterial color={hover ? '#ff4d8d' : '#ffffff'} depthTest={false} transparent opacity={0.95} />
    </mesh>
  );
}

/** 建造模式下：选中线段 / 折线时，在每个点上显示可拖动的小球 */
function PointHandles({ obj, parent }: { obj: SceneObject; parent: THREE.Object3D }) {
  const p = obj.params;
  let points: Vec3[] = [];
  if (p.kind === 'line') points = [p.start, p.end];
  else if (p.kind === 'polyline') points = p.points;
  else return null;
  const onMove = (i: number, v: Vec3) => {
    if (p.kind === 'line') updateParams(obj.id, i === 0 ? { start: v } : { end: v }, { coalesce: `drag-pt-${obj.id}-${i}` });
    else if (p.kind === 'polyline') {
      const pts = [...p.points];
      pts[i] = v;
      updateParams(obj.id, { points: pts }, { coalesce: `drag-pt-${obj.id}-${i}` });
    }
  };
  return createPortal(
    <>
      {points.map((pt, i) => (
        <PointHandle key={i} objectId={obj.id} index={i} point={pt} onMove={onMove} />
      ))}
    </>,
    parent,
  );
}

const FACE_NORMALS: Record<string, [number, number, number]> = {
  right: [1, 0, 0],
  left: [-1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
  surface: [0, 0, 1],
  capTop: [0, 1, 0],
  capBottom: [0, -1, 0],
};

/** 相机控制：“回到默认视角”按钮；绘画时自动转到正在画的那一面 */
function overviewFit(distance: number, aspect: number) {
  return distance > CAMERA_MAX_DISTANCE ? THREE.MathUtils.clamp(0.87 / aspect, 1, 2.6) : 1;
}

function CameraRig() {
  const camera = useThree((s) => s.camera);
  const { width, height } = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null;
  const mode = useStore((s) => s.mode);
  const paintFace = useStore((s) => s.paintFace);
  const paintTarget = useStore((s) => (s.mode === 'paint' ? s.selectedIds[0] : undefined));
  const projectId = useStore((s) => s.project.meta.id);
  const stageCamera = useStore((s) => s.project.stage?.camera);
  const fly = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; t: number } | null>(null);
  const aspect = width / height;
  const overview = useCallback(() => {
    const pos = new THREE.Vector3(...(stageCamera?.position ?? [6, 5, 8]));
    const target = new THREE.Vector3(...(stageCamera?.target ?? [0, 1, 0]));
    const fit = overviewFit(pos.distanceTo(target), aspect);
    return { pos: pos.sub(target).multiplyScalar(fit).add(target), target, t: 0 };
  }, [aspect, stageCamera]);

  useEffect(() => {
    const onReset = () => {
      fly.current = overview();
    };
    window.addEventListener('shapecraft:reset-camera', onReset);
    return () => window.removeEventListener('shapecraft:reset-camera', onReset);
  }, [overview]);

  useEffect(() => {
    if (!controls) return;
    const start = overview();
    camera.position.copy(start.pos);
    controls.target.copy(start.target);
    controls.update();
    fly.current = null;
  }, [camera, controls, overview, projectId]);

  // 离开绘画模式时回到默认视角
  const prevMode = useRef(mode);
  useEffect(() => {
    if (prevMode.current === 'paint' && mode !== 'paint') {
      fly.current = overview();
    }
    prevMode.current = mode;
  }, [mode, overview]);

  useEffect(() => {
    if (mode !== 'paint' || !paintTarget) return;
    const obj = objectRegistry.get(paintTarget);
    const data = getState().project.objects.find((o) => o.id === paintTarget);
    if (!obj || !data || !isPaintable(data.kind)) return;
    obj.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    const cam = camera as THREE.PerspectiveCamera;
    const halfV = THREE.MathUtils.degToRad(cam.fov / 2);
    const halfH = Math.atan(Math.tan(halfV) * cam.aspect);
    const dist = (radius / Math.sin(Math.min(halfV, halfH))) * 1.15;
    const normal = new THREE.Vector3(...FACE_NORMALS[resolvePaintSlot(data.kind, paintFace)]).transformDirection(obj.matrixWorld);
    // 稍微斜一点看，更有立体感
    const side = new THREE.Vector3(0.35, 0.3, 0.35);
    const dir = normal.clone().multiplyScalar(1).add(side.multiplyScalar(Math.abs(normal.y) > 0.9 ? 0.6 : 1)).normalize();
    fly.current = { pos: center.clone().add(dir.multiplyScalar(Math.max(2.5, dist))), target: center, t: 0 };
  }, [mode, paintTarget, paintFace, camera]);

  useFrame((_, dt) => {
    if (controls && camera instanceof THREE.PerspectiveCamera) {
      // A distant overview needs enough depth precision to separate the roads and their markings.
      const near = Math.max(0.1, Math.min(4, camera.position.distanceTo(controls.target) / 160));
      if (Math.abs(camera.near - near) > 0.01) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
    }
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
  // 叶子不接收整张索引，追加零件时可以复用未修改的网格。
  const childrenMap = useMemo(() => indexChildren(objects), [objects]);

  const onPick = useCallback((obj: SceneObject, e: ThreeEvent<MouseEvent>) => {
    const s = getState();
    const all = s.project.objects;
    if (s.mode === 'play') {
      clickObject(obj.id);
      return;
    }
    if (s.mode === 'paint') {
      const slot = isPaintable(obj.kind) ? paintSlotForHit(obj.kind, e) : null;
      if (slot) store.set({ selectedIds: [obj.id], paintFace: slot });
      else select(obj.id);
      return;
    }
    if (s.mode === 'code') {
      flushPendingWorkspace();
      store.set({ selectedIds: [obj.id], codeTargetId: obj.id });
      return;
    }
    // 从根到自己的路径
    const path: SceneObject[] = [];
    let cur: SceneObject | undefined = obj;
    const byId = new Map(all.map((o) => [o.id, o]));
    let guard = 0;
    while (cur && guard++ < byId.size) {
      path.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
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

  // 一个更新循环只跟踪有运行时变换的角色。重置时控制器同步恢复原值。
  useFrame(() => {
    if (!runtime.active) return;
    for (const [id, transform] of runtime.overrides) {
      const target = objectRegistry.get(id);
      if (target) applyTransform(target, transform);
    }
  }, -1);
  return (
    <>
      <SceneChildren parts={childrenMap.get(null) ?? []} childrenMap={childrenMap} onPick={onPick} onHover={onHover} />
      <SpeechBubbles />
      {mode !== 'play' && <SelectionBoxes />}
      <Gizmo />
    </>
  );
}

const ORIGIN = new THREE.Vector3();

/** 舞台：天空、地面、网格、星星。试玩时程序可以换背景 */
function StudioLights() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    // 顶部柔光箱和两侧条形灯在金属表面形成清晰的长条反光。
    const studio = new THREE.Scene();
    studio.background = new THREE.Color('#6b7081');
    const plane = new THREE.PlaneGeometry();
    const materials: THREE.MeshBasicMaterial[] = [];
    const softbox = (x: number, y: number, z: number, w: number, h: number, brightness: number, color: string) => {
      const material = new THREE.MeshBasicMaterial({ color });
      materials.push(material);
      material.color.multiplyScalar(brightness);
      const panel = new THREE.Mesh(plane, material);
      panel.position.set(x, y, z);
      panel.scale.set(w, h, 1);
      panel.lookAt(ORIGIN);
      studio.add(panel);
    };
    softbox(-0.5, -0.2, 7, 5.6, 6, 0.97, '#fafaff');
    softbox(-5, 2, 5, 2.3, 10, 5, '#e4eeff');
    softbox(6, 1, 3, 1.4, 9, 4, '#ffe4d4');
    softbox(0, 6, 2, 9, 6, 5, '#fff5e6');
    softbox(0, 2, -6, 6, 3, 3, '#dceaff');
    softbox(-5, 0, -4, 1.5, 11, 8, '#afddff');
    softbox(5, 0, -4, 1.5, 11, 8, '#fff4db');
    const target = pmrem.fromScene(studio, 0.035);
    plane.dispose();
    materials.forEach(material => material.dispose());
    const previous = scene.environment;
    scene.environment = target.texture;
    pmrem.dispose();
    return () => {
      scene.environment = previous;
      target.dispose();
    };
  }, [gl, scene]);
  return <>
    <directionalLight color="#d1ebff" position={[-6,4,-7]} intensity={3.1}/>
    <directionalLight color="#ffebd1" position={[5,3,-6]} intensity={2.5}/>
  </>;
}

function Stage() {
  const mode = useStore((s) => s.mode);
  const id = useStore((s) => (runtime.active && runtime.backdrop) || s.project.stage?.backdrop);
  const prefGrid = useStore((s) => s.prefs.showGrid);
  const gridSize = useStore((s) => s.prefs.gridSize);
  const b = getBackdrop(id);
  // 自带地面或城区底图的舞台在试玩时隐藏网格。
  const showGrid = prefGrid && (mode !== 'play' || (!b.ground && !b.hidePlayGrid));
  const baseFade = gridSize >= 1 ? 80 : 45;
  const camera = useThree((s) => s.camera);
  const cameraViewHeight = useThree((s) => s.size.height);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3 } | null;
  const fogRef = useRef<THREE.Fog>(null);
  const gridRef = useRef<THREE.Mesh>(null);

  /**
   * 雾和网格的淡出距离跟着相机走：
   * 以前雾固定从 30 开始、90 全白，相机拉远或抬高后整个场景都被“雾”成天空色，看起来一片白。
   * 现在雾从“相机看着的那一点再往后一段”才开始，视野里的物体始终清楚，只有远处的地平线慢慢淡出。
   */
  useFrame(() => {
    const d = camera.position.distanceTo(controls?.target ?? ORIGIN);
    const fog = fogRef.current;
    if (fog) {
      // 拉得越远，清楚的范围越大：最远 200 格时，离观察点 150 格的东西也不会发白
      fog.near = d + Math.max(15, d * 0.75);
      fog.far = fog.near + Math.max(80, d * 2);
    }
    const grid = gridRef.current;
    if (!grid) return;
    const mat = grid.material as THREE.ShaderMaterial;
    if (mat?.uniforms?.fadeDistance) mat.uniforms.fadeDistance.value = Math.max(baseFade, d * 1.8);
    if (camera instanceof THREE.PerspectiveCamera) {
      // Fade out lines when a grid cell becomes too small to read at this zoom.
      const height = 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const pixelsPerCell = gridSize * cameraViewHeight / height;
      const strength = THREE.MathUtils.smoothstep(pixelsPerCell, 2, 5);
      grid.visible = strength > 0;
      mat.uniforms.cellThickness.value = 0.7 * strength;
      mat.uniforms.sectionThickness.value = 1.2 * strength;
    }
  });

  return (
    <>
      <color attach="background" args={[b.sky]} />
      <fog ref={fogRef} attach="fog" args={[b.sky, 30, 90]} />
      <hemisphereLight args={b.light} />
      {id === 'studio' && <StudioLights />}
      {b.ground ? (
        <mesh rotation-x={-Math.PI / 2} position-y={-0.004} receiveShadow raycast={() => null} userData={{ noExport: true }}>
          <circleGeometry args={[GROUND_RADIUS, 128]} />
          {/* 往后推一点深度，相机离得远时不会和网格“打架”（闪烁、缺一块） */}
          <meshStandardMaterial metalness={id === 'studio' ? 0.85 : 0} color={b.ground} roughness={1} polygonOffset polygonOffsetFactor={2} polygonOffsetUnits={2} />
        </mesh>
      ) : (
        <mesh rotation-x={-Math.PI / 2} position-y={-0.001} receiveShadow raycast={() => null}>
          <planeGeometry args={[GROUND_RADIUS * 2, GROUND_RADIUS * 2]} />
          <shadowMaterial opacity={0.15} depthWrite={false} />
        </mesh>
      )}
      {showGrid && (
        <Grid
          ref={gridRef}
          infiniteGrid
          cellSize={gridSize}
          sectionSize={gridSize * 4}
          cellColor={b.cell}
          sectionColor={b.section}
          cellThickness={0.7}
          sectionThickness={1.2}
          fadeDistance={baseFade}
          fadeStrength={1.5}
        />
      )}
      {b.stars && <FollowCamera><Stars radius={120} depth={40} count={2500} factor={4} fade speed={0.6} /></FollowCamera>}
    </>
  );
}

/** 星空跟着相机走：相机拉得再远，星星也一直在四周，不会“飞出星空” */
function FollowCamera({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));
  return <group ref={ref}>{children}</group>;
}

const SUN_DIR = new THREE.Vector3(6, 12, 6).normalize();

/**
 * 主光（太阳）和它的阴影跟着“相机看着的点”走：
 * 以前阴影只覆盖原点附近 ±15 格，在远处搭的东西没有影子。
 * 现在阴影范围以观察点为中心，相机越远覆盖得越大（15～120 格）。
 */
function SunLight() {
  const resolution = useStore(s => shadowResolution(s.project.objects.length));
  const ref = useRef<THREE.DirectionalLight>(null);
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3 } | null;
  const scene = useThree((s) => s.scene);
  const lastHalf = useRef(0);
  useEffect(() => {
    const light = ref.current;
    if (!light) return;
    lastHalf.current = 0;
    scene.add(light.target);
    return () => {
      scene.remove(light.target);
      light.shadow.dispose();
    };
  }, [scene, resolution]);
  useFrame(() => {
    const light = ref.current;
    if (!light) return;
    const target = controls?.target ?? ORIGIN;
    const d = camera.position.distanceTo(target);
    // 按 5 格取整，避免每帧都重算阴影相机
    const half = Math.min(SHADOW_MAX_HALF, Math.max(SHADOW_MIN_HALF, Math.ceil((d * 0.8) / 5) * 5));
    light.target.position.set(target.x, 0, target.z);
    light.position.copy(light.target.position).addScaledVector(SUN_DIR, half + 30);
    if (half !== lastHalf.current) {
      lastHalf.current = half;
      const cam = light.shadow.camera;
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.near = 1;
      cam.far = half * 2 + 60;
      cam.updateProjectionMatrix();
      // 范围大了，影子边缘容易出现条纹，偏移量跟着放大一点
      light.shadow.bias = -0.0004 * (half / SHADOW_MIN_HALF) ** 0.5;
    }
  });
  return <directionalLight ref={ref} intensity={1.6} key={resolution} castShadow shadow-mapSize={[resolution, resolution]} shadow-bias={-0.0004} />;
}

function Controls() {
  const overview = useStore((s) => s.project.stage?.camera);
  const { width, height } = useThree((s) => s.size);
  const overviewDistance = overview ? new THREE.Vector3(...overview.position).distanceTo(new THREE.Vector3(...overview.target)) : 0;
  const distance = overviewDistance * overviewFit(overviewDistance, width / height);
  return <OrbitControls makeDefault target={[0, 1, 0]} maxPolarAngle={Math.PI * 0.495} minDistance={CAMERA_MIN_DISTANCE} maxDistance={Math.max(CAMERA_MAX_DISTANCE, distance * 1.4)} />;
}

/** 场景工具栏：坐标轴、网格、吸附、组合、键盘控制方式 */
function SceneToolbar() {
  const prefs = useStore((s) => s.prefs);
  const snap = useStore((s) => s.snap);
  const selected = useStore((s) => s.selectedIds);
  const hasGroup = useStore(selectionHasGroup);
  const btn = (on: boolean, label: string, title: string, onClick: () => void, disabled = false) => (
    <button type="button" className={'tb-btn' + (on ? ' on' : '')} title={title} aria-pressed={on} onClick={onClick} disabled={disabled}>
      {label}
    </button>
  );
  return (
    <div className="scene-toolbar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="tb-group">
        {btn(prefs.showAxes, tr('🧭 坐标轴'), tr('显示 / 隐藏世界坐标轴和原点'), () => setPrefs({ showAxes: !prefs.showAxes }))}
        {btn(prefs.showGrid, tr('▦ 网格'), tr('显示 / 隐藏地面网格'), () => setPrefs({ showGrid: !prefs.showGrid }))}
        <label className="tb-select" title={tr('网格间距（也是吸附的步长）')}>
          {tr('间距')}
          <select value={prefs.gridSize} onChange={(e) => setPrefs({ gridSize: Number(e.target.value) })}>
            {GRID_SIZES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        {btn(snap, tr('🧲 吸附'), tr('拖动控制柄时对齐网格'), () => store.set({ snap: !snap }))}
      </div>
      <div className="tb-group">
        {btn(false, tr('🧩 组合'), tr('把选中的多个物体组合起来（Ctrl+G）'), groupSelected, selected.length < 2)}
        {btn(false, tr('✂️ 拆开'), tr('取消组合'), ungroupSelected, !hasGroup)}
      </div>
      <div className="tb-group">
        <span className="tb-label">{tr('⌨️ 键盘')}</span>
        {btn(prefs.keyTarget === 'object', tr('移动物体'), tr('方向键 / WASD 移动选中的物体'), () => setPrefs({ keyTarget: 'object' }))}
        {btn(prefs.keyTarget === 'camera', tr('转动相机'), tr('方向键转动相机，WASD 平移，PageUp/PageDown 拉近拉远'), () => setPrefs({ keyTarget: 'camera' }))}
        {prefs.keyTarget === 'object' && (
          <label className="tb-select" title={tr('W / S（↑ / ↓）在哪个平面里移动')}>
            {tr('平面')}
            <select value={prefs.movePlane} onChange={(e) => setPrefs({ movePlane: e.target.value as 'xz' | 'xy' })}>
              <option value="xz">{tr('水平 X-Z')}</option>
              <option value="xy">{tr('竖直 X-Y')}</option>
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

export function Viewport() {
  const mode = useStore((s) => s.mode);
  const showAxes = useStore((s) => s.prefs.showAxes);
  return (
    <div className="viewport">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [6, 5, 8], fov: 45, near: 0.1, far: CAMERA_FAR }}
        onPointerMissed={(e) => {
          if (performance.now() - lastTransformEnd < 250) return;
          if ((e as MouseEvent).button !== 0) return;
          const s = getState();
          if (s.mode === 'build' && !(e.shiftKey || e.metaKey || e.ctrlKey)) select(null);
        }}
      >
        <Stage />
        <SunLight />
        <directionalLight position={[-6, 4, -4]} intensity={0.4} />
        {mode !== 'play' && showAxes && <WorldAxes />}
        <SceneContent />
        <Controls />
        <CameraRig />
        <KeyboardCamera />
        {mode !== 'play' && <CornerGizmo />}
      </Canvas>
      {mode === 'build' && <SceneToolbar />}
      {mode === 'build' && <div className="viewport-hint">{tr('拖动空白处旋转 · 滚轮缩放 · 右键平移 · Shift+点击多选')}</div>}
    </div>
  );
}

export function resetCamera() {
  window.dispatchEvent(new Event('shapecraft:reset-camera'));
}

