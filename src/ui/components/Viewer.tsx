import { useEffect, useRef, type ReactNode } from 'react';
import type { ViewState } from '../../core/keyframes/keyframes';
import { sceneUniforms, type OutputMode, type SceneInput } from '../../core/sphere/scene';
import { Renderer } from '../../render/Renderer';
import type { PlaybackClock } from '../clock';
import { trackDrag } from '../logic/pointer';
import { applyDrag, applyRollDrag, applyZoom } from '../logic/viewControls';

interface ViewerProps {
  video: HTMLVideoElement;
  fps: number;
  clock: PlaybackClock;
  mode: OutputMode;
  showGuides: boolean;
  /** Scene for the frame on screen; read on every render, so it can come from refs. */
  sceneAt: (time: number, aspect: number) => SceneInput;
  onViewChange: (update: (view: ViewState) => ViewState, group: string) => void;
  children?: ReactNode;
}

/**
 * The GPU viewport. New video frames arrive through requestVideoFrameCallback (exact media
 * time, hence exact gyroscope sample); everything else only marks the image dirty.
 */
export function Viewer({ video, fps, clock, mode, showGuides, sceneAt, onViewChange, children }: ViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dirty = useRef(true);
  const latest = useRef({ sceneAt, showGuides, onViewChange, mode });
  latest.current = { sceneAt, showGuides, onViewChange, mode };

  // Any re-render means something displayed may have changed (view, settings…): redraw.
  useEffect(() => {
    dirty.current = true;
  });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new Renderer(canvas);
    let raf = 0, vfc = 0;

    const upload = () => {
      if (video.readyState >= 2) {
        renderer.setFrame(video);
        dirty.current = true;
      }
    };
    const onVideoFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      renderer.setFrame(video);
      clock.set({ time: meta.mediaTime, frame: Math.round(meta.mediaTime * fps) });
      dirty.current = true;
      vfc = video.requestVideoFrameCallback(onVideoFrame);
    };
    vfc = video.requestVideoFrameCallback(onVideoFrame);
    video.addEventListener('seeked', upload);
    video.addEventListener('loadeddata', upload);
    upload();

    const resize = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      dirty.current = true;
    });
    resize.observe(canvas);

    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!dirty.current || !renderer.ready) return;
      dirty.current = false;
      const { sceneAt: scene, showGuides: guides } = latest.current;
      renderer.render(sceneUniforms(scene(clock.get().time, canvas.width / canvas.height)), guides);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      video.cancelVideoFrameCallback(vfc);
      video.removeEventListener('seeked', upload);
      video.removeEventListener('loadeddata', upload);
      resize.disconnect();
      renderer.dispose();
    };
  }, [video, fps, clock]);

  // Wheel must be non-passive to keep the page from scrolling.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (latest.current.mode === 'fisheye') return;
      latest.current.onViewChange((v) => applyZoom(v, e.deltaY), 'zoom');
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode === 'fisheye' || e.button !== 0) return;
    const canvas = e.currentTarget;
    let last = { x: e.clientX, y: e.clientY };
    canvas.classList.add('dragging');
    trackDrag(e, {
      onMove: (ev) => {
        const dx = ev.clientX - last.x, dy = ev.clientY - last.y;
        last = { x: ev.clientX, y: ev.clientY };
        const { clientWidth: w, clientHeight: h } = canvas;
        if (mode === 'equirectangular') onViewChange((v) => ({ ...v, yaw: v.yaw + (dx / w) * 360 }), 'drag');
        else if (ev.shiftKey) onViewChange((v) => applyRollDrag(v, dx, w), 'drag');
        else onViewChange((v) => applyDrag(v, dx, dy, w, h), 'drag');
      },
      onEnd: () => canvas.classList.remove('dragging'),
    });
  };

  return (
    <div className={`viewer mode-${mode}`}>
      <canvas ref={canvasRef} onPointerDown={onPointerDown} />
      {children}
    </div>
  );
}
