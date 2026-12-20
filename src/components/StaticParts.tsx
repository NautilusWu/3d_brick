import { memo, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type { SceneObject } from '../types/scene';
import { createCell } from '../scene/instances';
import type { PickHandler } from './SceneObjectView';

interface Props {
  parts: SceneObject[];
  adaptive: boolean;
  onPick: PickHandler;
  onHover: (obj: SceneObject | null) => void;
}

export const StaticParts = memo(function StaticParts({ parts, adaptive, onPick, onHover }: Props) {
  const cell = useMemo(() => createCell(parts, adaptive), [parts, adaptive]);
  useLayoutEffect(() => {
    cell.register();
    return cell.dispose;
  }, [cell]);
  useFrame(({ camera, size }) => {
    if (camera instanceof THREE.PerspectiveCamera) cell.updateDetail(camera, size.height);
  });

  return <primitive
    object={cell.mesh}
    onClick={(e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 5 || e.instanceId == null) return;
      e.stopPropagation();
      onPick(parts[e.instanceId], e);
    }}
    onPointerOver={(e: ThreeEvent<PointerEvent>) => {
      if (e.instanceId == null) return;
      e.stopPropagation();
      onHover(parts[e.instanceId]);
    }}
    onPointerOut={() => onHover(null)}
  />;
}, (a, b) => a.adaptive === b.adaptive && a.onPick === b.onPick && a.onHover === b.onHover &&
  a.parts.length === b.parts.length && a.parts.every((part, i) => part === b.parts[i]));
