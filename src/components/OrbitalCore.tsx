import { useEffect, useRef, useState } from 'react';
import { CybertronSceneEngine } from '../engine/cybertronScene';
import type { CoreState, CoreTelemetry, LinkStatus } from '../types/hud';

export interface OrbitalCoreHandle {
  ripple: () => void;
  pulse: () => void;
  transform: () => void;
  resetView: () => void;
}

interface OrbitalCoreProps {
  coreState: CoreState;
  linkStatus: LinkStatus;
  telemetry: CoreTelemetry | null;
  audioLevelRef: React.RefObject<number>;
  engineHandleRef: React.RefObject<OrbitalCoreHandle | null>;
  onServoTick?: () => void;
  onPulse?: () => void;
  onTransform?: () => void;
  onTransformComplete?: () => void;
  onTelemetry?: (telemetry: CoreTelemetry) => void;
}

export function OrbitalCore({
  coreState,
  linkStatus,
  telemetry,
  audioLevelRef,
  engineHandleRef,
  onServoTick,
  onPulse,
  onTransform,
  onTransformComplete,
  onTelemetry,
}: OrbitalCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<CybertronSceneEngine | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Direct DOM refs for 60fps 3D-tethered system status callout (zero React re-renders)
  const brPathRef = useRef<SVGPathElement | null>(null);
  const brDotRef = useRef<SVGCircleElement | null>(null);
  const brBoxRef = useRef<HTMLDivElement | null>(null);

  const callbacksRef = useRef({
    onServoTick,
    onPulse,
    onTransform,
    onTransformComplete,
    onTelemetry,
  });

  callbacksRef.current = {
    onServoTick,
    onPulse,
    onTransform,
    onTransformComplete,
    onTelemetry,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let engine: CybertronSceneEngine;
    try {
      engine = new CybertronSceneEngine(canvas, {
        onServoTick: () => callbacksRef.current.onServoTick?.(),
        onPulse: () => callbacksRef.current.onPulse?.(),
        onTransform: () => callbacksRef.current.onTransform?.(),
        onTransformComplete: () => callbacksRef.current.onTransformComplete?.(),
        onTelemetry: (t) => callbacksRef.current.onTelemetry?.(t),
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL initialization failed');
      return;
    }

    engineRef.current = engine;
    engineHandleRef.current = {
      ripple: () => engine.triggerRipple(),
      pulse: () => engine.triggerPulse(),
      transform: () => engine.triggerTransform(),
      resetView: () => engine.resetView(),
    };

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      engine.resize(rect.width, rect.height, dpr);
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      engine.setAudioLevel(audioLevelRef.current ?? 0);
      engine.update(dt);
      engine.render();

      // Sync 3D-projected system status leader line directly via DOM refs
      const { brX, brY } = engine.getProjectedAnchors();

      const brElbowX = brX + 38;
      const brElbowY = brY + 34;
      const brEndX = brElbowX + 24;

      if (brPathRef.current && brDotRef.current && brBoxRef.current) {
        brPathRef.current.setAttribute(
          'd',
          `M ${brX.toFixed(1)} ${brY.toFixed(1)} L ${brElbowX.toFixed(1)} ${brElbowY.toFixed(1)} L ${brEndX.toFixed(1)} ${brElbowY.toFixed(1)}`,
        );
        brDotRef.current.setAttribute('cx', brX.toFixed(1));
        brDotRef.current.setAttribute('cy', brY.toFixed(1));
        brBoxRef.current.style.transform = `translate3d(${(brEndX + 10).toFixed(1)}px, ${brElbowY.toFixed(1)}px, 0) translate(0%, -50%)`;
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      engineHandleRef.current = null;
      engineRef.current = null;
      engine.dispose();
    };
  }, [audioLevelRef, engineHandleRef]);

  useEffect(() => {
    engineRef.current?.setState(coreState);
  }, [coreState]);

  const dragStateRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    engineRef.current?.startDrag();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    engineRef.current?.setPointer(nx, ny);

    const drag = dragStateRef.current;
    if (!drag.active) return;
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5) {
      drag.moved = true;
    }
    engineRef.current?.dragBy(dx, dy);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasMoved = dragStateRef.current.moved;
    dragStateRef.current.active = false;
    engineRef.current?.endDrag();
    if (!wasMoved) {
      engineRef.current?.triggerPulse();
    }
  };

  const handlePointerLeave = () => {
    engineRef.current?.setPointer(0, 0);
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      engineRef.current?.endDrag();
    }
  };

  const handleDoubleClick = () => {
    engineRef.current?.triggerTransform();
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const delta = e.deltaY * -0.0012;
    engineRef.current?.adjustSpread(delta);
  };

  const azimuthDeg = (telemetry?.azimuthDeg ?? 180.0).toFixed(1);
  const statusLabel = telemetry?.statusLabel ?? 'WAITING_FOR_PROMPT';
  const linkLabel =
    linkStatus === 'connected'
      ? 'ONLINE'
      : linkStatus === 'connecting'
        ? 'SYNCING'
        : linkStatus === 'error'
          ? 'OFFLINE'
          : 'STANDBY';

  return (
    <>
      <canvas
        ref={canvasRef}
        className="orbital-canvas"
        aria-label="Orion Pax 3D PBR Cybertronian Alloy Core"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerLeave}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
      />

      {webglError && (
        <div className="webgl-fallback" role="alert">
          WEBGL_CORE_OFFLINE // {webglError}
        </div>
      )}

      {/* 3D-Anchored System Status Callout */}
      <div className="core-callouts-layer" aria-hidden="true">
        <svg className="core-callouts-svg">
          <path ref={brPathRef} className="callout-leader" />
          <circle ref={brDotRef} r="3" className="callout-node callout-node--red" />
        </svg>

        <div ref={brBoxRef} className="callout-plate callout-plate--left">
          <div className="callout-heading">SYS_STATE: {statusLabel}</div>
          <div className="callout-sub">AZIMUTH: {azimuthDeg}°</div>
          <div className="callout-sub">NEURAL_LINK: {linkLabel}</div>
        </div>
      </div>
    </>
  );
}
