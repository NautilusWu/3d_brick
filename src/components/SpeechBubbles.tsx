import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { useStore } from '../scene/store';
import { runtime } from '../runtime/controller';
import { objectRegistry } from '../scene/registry';

const box = new THREE.Box3();
const center = new THREE.Vector3();

/** 一个跟着角色头顶走的说话气泡 */
function Bubble({ id, text }: { id: string; text: string }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const target = objectRegistry.get(id);
    const g = ref.current;
    if (!target || !g) return;
    box.setFromObject(target);
    if (box.isEmpty()) return;
    box.getCenter(center);
    g.position.set(center.x, box.max.y + 0.15, center.z);
  });
  return (
    <group ref={ref}>
      <Html center={false} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
        <div className="speech-bubble">{text}</div>
      </Html>
    </group>
  );
}

export function SpeechBubbles() {
  useStore((s) => s.runtimeVersion);
  if (!runtime.active) return null;
  const items: { id: string; text: string }[] = [];
  runtime.overrides.forEach((o, id) => {
    if (o.say && o.visible !== false) items.push({ id, text: o.say });
  });
  return (
    <>
      {items.map((b) => (
        <Bubble key={b.id} id={b.id} text={b.text} />
      ))}
    </>
  );
}
