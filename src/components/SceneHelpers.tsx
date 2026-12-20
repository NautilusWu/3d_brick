import { tr } from '../i18n/language';
import { useLanguage } from '../i18n/useLanguage';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { GizmoHelper, GizmoViewport, Line } from '@react-three/drei';
import { getState, useStore } from '../scene/store';
import { CAMERA_MAX_DISTANCE, CAMERA_MIN_DISTANCE } from '../scene/world';

/**
 * 编辑辅助：世界坐标轴、原点标记、刻度、角落方向指示器、键盘控制相机。
 * 这些都不在物体注册表里，所以不会被导出到模型文件。
 */

export const AXIS_COLORS = { x: '#e03131', y: '#2f9e44', z: '#1c7ed6' } as const;

/** 用画布画一个文字贴图（不需要加载字体文件） */
function makeLabel(text: string, color: string, bg = 'rgba(255,255,255,0.85)'): THREE.Sprite {
  const pad = 10;
  const font = 'bold 44px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = font;
  const w = Math.ceil(measure.measureText(text).width) + pad * 2;
  const h = 60;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 16);
  ctx.fill();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  const height = 0.32;
  sprite.scale.set((height * w) / h, height, 1);
  sprite.raycast = () => {};
  sprite.renderOrder = 10;
  return sprite;
}

const AXIS_LENGTH = 12;
const TICKS = [-10, -5, 5, 10];

/** 世界坐标轴：X 红、Y 绿、Z 蓝；正方向实线带箭头，负方向虚线 */
export function WorldAxes() {
  const language = useLanguage();
  const labels = useMemo(() => {
    const list: THREE.Sprite[] = [];
    const put = (s: THREE.Sprite, p: [number, number, number]) => {
      s.position.set(...p);
      list.push(s);
    };
    put(makeLabel('X', '#fff', AXIS_COLORS.x), [AXIS_LENGTH + 0.6, 0.25, 0]);
    put(makeLabel('Y', '#fff', AXIS_COLORS.y), [0, AXIS_LENGTH * 0.5 + 0.6, 0]);
    list[list.length - 1].userData.yAxis = true;
    put(makeLabel('Z', '#fff', AXIS_COLORS.z), [0, 0.25, AXIS_LENGTH + 0.6]);
    put(makeLabel(tr('原点 (0, 0, 0)'), '#2b3350'), [0, -0.3, 0]);
    list[list.length - 1].userData.yAxis = true; // 从上往下看时会垫在原点的物体下面，显得发白
    for (const t of TICKS) {
      put(makeLabel(String(t), AXIS_COLORS.x), [t, 0.22, 0]);
      put(makeLabel(String(t), AXIS_COLORS.z), [0, 0.22, t]);
    }
    for (const t of [5]) {
      put(makeLabel(String(t), AXIS_COLORS.y), [0.35, t, 0]);
      list[list.length - 1].userData.yAxis = true;
    }
    return list;
  }, [language]);

  // 从正上方往下看时，Y 轴和原点的文字会正好挡在原点附近的物体上：这时把它们藏起来
  const camDir = useMemo(() => new THREE.Vector3(), []);
  const yAxisRef = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    camera.getWorldDirection(camDir);
    const steep = camDir.y < -0.8;
    for (const l of labels) if (l.userData.yAxis) l.visible = !steep;
    if (yAxisRef.current) yAxisRef.current.visible = !steep;
  });
  useEffect(
    () => () =>
      labels.forEach((l) => {
        (l.material as THREE.SpriteMaterial).map?.dispose();
        l.material.dispose();
      }),
    [labels],
  );

  const y = 0.02; // 稍微高出地面，相机拉远时也不会和网格、地面闪烁
  const half = AXIS_LENGTH * 0.5;
  const arrow = (axis: 'x' | 'y' | 'z', pos: [number, number, number], rot: [number, number, number]) => (
    <mesh position={pos} rotation={rot} raycast={() => null}>
      <coneGeometry args={[0.12, 0.35, 12]} />
      <meshBasicMaterial color={AXIS_COLORS[axis]} />
    </mesh>
  );
  return (
    <group>
      <Line points={[[0, y, 0], [AXIS_LENGTH, y, 0]]} color={AXIS_COLORS.x} lineWidth={2.5} />
      <Line points={[[-AXIS_LENGTH, y, 0], [0, y, 0]]} color={AXIS_COLORS.x} lineWidth={1.5} dashed dashSize={0.3} gapSize={0.2} transparent opacity={0.6} />
      <group ref={yAxisRef}>
        <Line points={[[0, 0, 0], [0, half, 0]]} color={AXIS_COLORS.y} lineWidth={2.5} />
        {arrow('y', [0, half, 0], [0, 0, 0])}
      </group>
      <Line points={[[0, y, 0], [0, y, AXIS_LENGTH]]} color={AXIS_COLORS.z} lineWidth={2.5} />
      <Line points={[[0, y, -AXIS_LENGTH], [0, y, 0]]} color={AXIS_COLORS.z} lineWidth={1.5} dashed dashSize={0.3} gapSize={0.2} transparent opacity={0.6} />
      {arrow('x', [AXIS_LENGTH, y, 0], [0, 0, -Math.PI / 2])}
      {arrow('z', [0, y, AXIS_LENGTH], [Math.PI / 2, 0, 0])}
      {/* 刻度：每 5 格一个小圆点 */}
      {TICKS.flatMap((t) => [
        <mesh key={'x' + t} position={[t, y, 0]} raycast={() => null}>
          <sphereGeometry args={[0.06, 8, 6]} />
          <meshBasicMaterial color={AXIS_COLORS.x} />
        </mesh>,
        <mesh key={'z' + t} position={[0, y, t]} raycast={() => null}>
          <sphereGeometry args={[0.06, 8, 6]} />
          <meshBasicMaterial color={AXIS_COLORS.z} />
        </mesh>,
      ])}
      {/* 原点标记 */}
      <mesh position={[0, y, 0]} raycast={() => null}>
        <sphereGeometry args={[0.1, 16, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0.1, 0.15, 24]} />
        <meshBasicMaterial color="#2b3350" />
      </mesh>
      {labels.map((l, i) => (
        <primitive key={i} object={l} />
      ))}
    </group>
  );
}

/** 视图角落的方向指示器：点一下某个轴，相机就转到那个方向 */
export function CornerGizmo() {
  return (
    <GizmoHelper alignment="bottom-right" margin={[64, 64]}>
      <GizmoViewport axisColors={[AXIS_COLORS.x, AXIS_COLORS.y, AXIS_COLORS.z]} labelColor="white" axisHeadScale={0.9} />
    </GizmoHelper>
  );
}

function typingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || !!el.closest?.('.blockly-host'));
}

/**
 * “键盘控制相机”模式：方向键绕着看、WASD 平移、PageUp/PageDown 拉近拉远，Shift 加速。
 * 只有在偏好里把键盘切换到“相机”时才生效，所以不会和“键盘移动物体”冲突。
 */
export function KeyboardCamera() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null;
  const keyTarget = useStore((s) => s.prefs.keyTarget);
  const mode = useStore((s) => s.mode);
  const pressed = useRef(new Set<string>());
  const active = keyTarget === 'camera' && mode !== 'play';

  useEffect(() => {
    if (!active) return;
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'PageUp', 'PageDown', 'Shift'];
    const down = (e: KeyboardEvent) => {
      const s = getState();
      if (typingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey || s.shapeDialog || s.showTemplates || s.showSaveTemplate || s.showOpen || s.showExamples) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (!keys.includes(k)) return;
      if (k !== 'Shift') e.preventDefault();
      pressed.current.add(k);
    };
    const up = (e: KeyboardEvent) => pressed.current.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const clear = () => pressed.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      clear();
    };
  }, [active]);

  const tmp = useMemo(() => ({ off: new THREE.Vector3(), sph: new THREE.Spherical(), fwd: new THREE.Vector3(), right: new THREE.Vector3() }), []);
  useFrame((_, dt) => {
    const p = pressed.current;
    if (!active || !controls || p.size === 0 || (p.size === 1 && p.has('Shift'))) return;
    const fast = p.has('Shift') ? 3 : 1;
    const { off, sph, fwd, right } = tmp;
    off.copy(camera.position).sub(controls.target);
    sph.setFromVector3(off);
    const rot = 1.6 * dt * fast;
    if (p.has('ArrowLeft')) sph.theta -= rot;
    if (p.has('ArrowRight')) sph.theta += rot;
    if (p.has('ArrowUp')) sph.phi = Math.max(0.1, sph.phi - rot);
    if (p.has('ArrowDown')) sph.phi = Math.min(Math.PI * 0.495, sph.phi + rot);
    if (p.has('PageUp')) sph.radius = Math.max(CAMERA_MIN_DISTANCE, sph.radius * (1 - dt * fast));
    if (p.has('PageDown')) sph.radius = Math.min(CAMERA_MAX_DISTANCE, sph.radius * (1 + dt * fast));
    off.setFromSpherical(sph);
    // 平移：沿相机水平方向
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    right.crossVectors(fwd, camera.up).normalize();
    const move = new THREE.Vector3();
    const speed = Math.max(2, sph.radius * 0.6) * dt * fast;
    if (p.has('w')) move.addScaledVector(fwd, speed);
    if (p.has('s')) move.addScaledVector(fwd, -speed);
    if (p.has('d')) move.addScaledVector(right, speed);
    if (p.has('a')) move.addScaledVector(right, -speed);
    controls.target.add(move);
    camera.position.copy(controls.target).add(off);
    controls.update();
  });
  return null;
}
