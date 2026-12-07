import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CollapseEvent } from '../model/types';
import { drawScene, pickTile, type CameraState, type RenderState } from './draw3d';

export interface StudioCanvasHandle {
  resetView: () => void;
  replayCollapse: () => void;
  getCanvas: () => HTMLCanvasElement | null;
}

interface Props {
  scene: Omit<RenderState, 'width' | 'height' | 'camera' | 'collapse'>;
  collapseEvent: CollapseEvent | null;
  collapseToken: number;
  onSelectTile: (id: string | null) => void;
}

const DEFAULT_CAMERA: CameraState = { yaw: -0.42, pitch: 0.16, zoom: 1 };

export const StudioCanvas = forwardRef<StudioCanvasHandle, Props>(function StudioCanvas(
  { scene, collapseEvent, collapseToken, onSelectTile },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 620, dpr: 1 });
  const [camera, setCamera] = useState<CameraState>(DEFAULT_CAMERA);
  const [autoRotate, setAutoRotate] = useState(false);
  const [fall, setFall] = useState(0);
  const fallRaf = useRef<number>(0);
  const drag = useRef<{ x: number; y: number; lx: number; ly: number; moved: boolean } | null>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      setSize({ w: Math.max(320, rect.width), h: Math.max(360, rect.height), dpr });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 倒塌动画
  const playFall = useCallback(() => {
    cancelAnimationFrame(fallRaf.current);
    if (!collapseEvent) {
      setFall(0);
      return;
    }
    const t0 = performance.now();
    const dur = 1900;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      setFall(t);
      if (t < 1) fallRaf.current = requestAnimationFrame(tick);
    };
    fallRaf.current = requestAnimationFrame(tick);
  }, [collapseEvent]);

  useEffect(() => {
    if (collapseEvent) playFall();
    else setFall(0);
    return () => cancelAnimationFrame(fallRaf.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapseToken]);

  // 自动旋转
  useEffect(() => {
    if (!autoRotate) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setCamera((c) => ({ ...c, yaw: c.yaw + dt * 0.18 }));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [autoRotate]);

  // 绘制
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = size;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(ctx, { ...scene, width: w, height: h, camera, collapse: collapseEvent ? {
      tileIds: collapseEvent.componentTileIds,
      kind: collapseEvent.kind,
      pivot: collapseEvent.pivot,
      progress: fall,
      com: collapseEvent.com,
    } : null });
  }, [scene, size, camera, fall, collapseEvent]);

  // 滚轮缩放（非被动监听）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setCamera((c) => ({ ...c, zoom: Math.max(0.55, Math.min(2.8, c.zoom * (e.deltaY < 0 ? 1.09 : 0.917))) }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  useImperativeHandle(ref, () => ({
    resetView: () => setCamera(DEFAULT_CAMERA),
    replayCollapse: () => playFall(),
    getCanvas: () => canvasRef.current,
  }), [playFall]);

  const localPoint = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  return (
    <div ref={wrapRef} className="studio-canvas-wrap">
      <canvas
        ref={canvasRef}
        className="studio-canvas"
        aria-label="准晶雕塑三维装配预览：拖拽旋转、滚轮缩放、点击选择砖片"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const p = localPoint(e);
          drag.current = { x: p.x, y: p.y, lx: p.x, ly: p.y, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const p = localPoint(e);
          const dx = p.x - d.lx;
          const dy = p.y - d.ly;
          if (Math.hypot(p.x - d.x, p.y - d.y) > 5) d.moved = true;
          d.lx = p.x;
          d.ly = p.y;
          setCamera((c) => ({
            ...c,
            yaw: c.yaw - dx * 0.008,
            pitch: Math.max(-0.28, Math.min(1.25, c.pitch - dy * 0.006)),
          }));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) {
            const p = localPoint(e);
            const id = pickTile({ ...scene, width: size.w, height: size.h, camera: cameraRef.current, collapse: null }, p.x, p.y);
            onSelectTile(id);
          }
        }}
        onPointerCancel={() => { drag.current = null; }}
      />
      <div className="canvas-hint">拖拽旋转 · 滚轮缩放 · 点击砖面查看安装角</div>
      <button
        type="button"
        className={`autorotate-btn ${autoRotate ? 'on' : ''}`}
        onClick={() => setAutoRotate((v) => !v)}
        aria-pressed={autoRotate}
      >
        {autoRotate ? '停止旋转' : '自动旋转'}
      </button>
      {collapseEvent && (
        <div className="collapse-badge" role="alert">
          <strong>失稳演示 · 第 {collapseEvent.stepIndex + 1} 步</strong>
          <span>{collapseEvent.reason}</span>
          <button type="button" onClick={() => playFall()}>重播倒塌动画</button>
        </div>
      )}
    </div>
  );
});
