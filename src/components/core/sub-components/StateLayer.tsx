/**
 * Cloned from Shade-DS components/Core/sub-components/StateLayer.tsx, MIT, Shifat Masud
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion, type MotionValue } from 'framer-motion';
import { useHost, useHostEvents, useHostRect } from '../../../hooks/useHost';
import { shadeTokens } from '../../../theme';

// Calm hover (Shifat 2026-12-21 20:53 Dhaka): grow/shrink each moved one
// Shade-DS Theme.tsx Time token calmer — Subtle[2] 250ms grow,
// Subtle[1] 150ms shrink (was 150/100ms, felt too fast).
const STATE_GROW_TRANSITION = {
  duration: shadeTokens.Time.Subtle[2] / 1000,
  ease: [0.22, 1, 0.36, 1] as const,
};
const STATE_SHRINK_TRANSITION = {
  duration: shadeTokens.Time.Subtle[1] / 1000,
  ease: [0.4, 0, 1, 1] as const,
};
const FORCED_SPRING = { type: 'spring', stiffness: 600, damping: 34 } as const;

interface LayerInstance {
  id: number;
  isActive: boolean;
  frozenX?: number;
  frozenY?: number;
}

export interface StateLayerProps {
  color: string | MotionValue<string>;
  opacity?: number;
  transition?: any;
  forced?: boolean;
  parentRef?: React.RefObject<any>;
  mode?: 'parent' | 'sibling';
}

/**
 * ð® SMART STATE LAYER (Self-Aware Interactive Soul)
 */
export default function StateLayer({
  color,
  opacity = 0.1,
  transition,
  forced = false,
  parentRef,
  mode = 'parent'
}: StateLayerProps) {
  const reducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const target = useHost(containerRef, mode);
  const activeTarget = parentRef?.current || target;
  const rect = useHostRect(activeTarget);
  
  const [layers, setLayers] = useState<LayerInstance[]>([]);
  const [isActive, setIsActive] = useState(false);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const prevActive = useRef(isActive);

  const maxDiameter = rect ? Math.hypot(rect.width, rect.height) * 2 : 0;

  useHostEvents(activeTarget, {
    pointerenter: () => {
      if (activeTarget?.getAttribute('disabled') !== null) return;
      setIsActive(true);
    },
    pointerleave: () => setIsActive(false),
    pointermove: (e: PointerEvent) => {
      if (!activeTarget || activeTarget.getAttribute('disabled') !== null) return;
      const r = activeTarget.getBoundingClientRect();
      setMousePos({ x: e.clientX - r.left, y: e.clientY - r.top });
    },
    touchmove: (e: TouchEvent) => {
      if (!activeTarget || activeTarget.getAttribute('disabled') !== null) return;
      if (e.cancelable) e.preventDefault();
      const touch = e.touches[0];
      if (touch) {
        const r = activeTarget.getBoundingClientRect();
        const x = touch.clientX - r.left;
        const y = touch.clientY - r.top;
        const isInside = x >= 0 && x <= r.width && y >= 0 && y <= r.height;
        setIsActive(isInside);
        if (isInside) setMousePos({ x, y });
      }
    },
    pointerdown: (e: PointerEvent) => {
      if (!activeTarget || activeTarget.getAttribute('disabled') !== null) return;
      const r = activeTarget.getBoundingClientRect();
      setMousePos({ x: e.clientX - r.left, y: e.clientY - r.top });
    }
  });

  useEffect(() => {
    if (isActive && !prevActive.current) {
      setLayers(prev => [...prev, { id: Date.now() + Math.random(), isActive: true }]);
    } else if (!isActive && prevActive.current) {
      setLayers(prev => prev.map(l => l.isActive ? { ...l, isActive: false, frozenX: mousePos.x, frozenY: mousePos.y } : l));
    }
    prevActive.current = isActive;
  }, [isActive, mousePos.x, mousePos.y]);

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    borderRadius: 'inherit',
    pointerEvents: 'none',
    touchAction: 'none',
  };

  if (forced) {
    return (
      <div style={containerStyle}>
        <motion.div
          initial={reducedMotion ? false : { scale: 0.95 }}
          animate={{ scale: 1 }}
          transition={reducedMotion ? { duration: 0 } : (transition || FORCED_SPRING)}
          style={{ position: 'absolute', inset: 0, backgroundColor: color as any, opacity }}
        />
      </div>
    );
  }

  const getLayerTransition = (active: boolean) => {
    if (reducedMotion) return { duration: 0 };
    if (transition) return transition;
    return active ? STATE_GROW_TRANSITION : STATE_SHRINK_TRANSITION;
  };

  return (
    <div ref={containerRef} style={containerStyle}>
      <AnimatePresence>
        {layers.map(layer => {
          const currentX = layer.isActive ? mousePos.x : layer.frozenX;
          const currentY = layer.isActive ? mousePos.y : layer.frozenY;

          return (
            <motion.div
              key={layer.id}
              style={{
                position: 'absolute',
                left: currentX,
                top: currentY,
                backgroundColor: color as any,
                borderRadius: '50%',
                transform: 'translate(-50%, -50%)',
                opacity: opacity,
              }}
              initial={{ width: 0, height: 0 }}
              animate={{ width: layer.isActive ? maxDiameter : 0, height: layer.isActive ? maxDiameter : 0 }}
              exit={{ width: 0, height: 0, transition: reducedMotion ? { duration: 0 } : (transition || STATE_SHRINK_TRANSITION) }}
              transition={getLayerTransition(layer.isActive)}
              onAnimationComplete={() => { if (!layer.isActive) setLayers(prev => prev.filter(l => l.id !== layer.id)); }}
            />
          );
        })}
      </AnimatePresence>
    </div>
  );
}
