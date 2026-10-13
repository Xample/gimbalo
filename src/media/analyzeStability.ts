import type { StabilizationSettings } from '../core/imu/orientationTrack';
import type { RigCalibration } from '../core/sphere/fisheye';
import type { Vec3 } from '../core/math/mat3';
import type { AnalysisMessage, AnalysisRequest } from './analysis.worker';
import type { OpenedVideo } from './openVideo';

export interface StabilityAnalysis {
  /** Rotation left between frame i and i + 1 after the gyro (radians). */
  residuals: Vec3[];
  millisecondsPerFrame: number;
}

/** Runs the GPU stability analysis in a worker; resolves with the per-frame residual rotations. */
export function analyzeStability(video: OpenedVideo, rig: RigCalibration, stabilization: StabilizationSettings, onProgress: (share: number) => void, signal?: AbortSignal): Promise<StabilityAnalysis> {
  return new Promise((resolve, reject) => {
    if (!video.metadata || !video.orientation) return reject(new Error('No gyroscope data'));
    const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => worker.terminate();
    signal?.addEventListener('abort', () => { stop(); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    worker.onmessage = (event: MessageEvent<AnalysisMessage>) => {
      const message = event.data;
      if (message.type === 'progress') onProgress(message.done / message.total);
      else if (message.type === 'error') { stop(); reject(new Error(message.message)); }
      else {
        stop();
        const residuals: Vec3[] = [];
        for (let i = 0; i + 2 < message.residuals.length; i += 3) residuals.push([message.residuals[i]!, message.residuals[i + 1]!, message.residuals[i + 2]!]);
        resolve({ residuals, millisecondsPerFrame: message.millisecondsPerFrame });
      }
    };
    worker.onerror = (event) => { stop(); reject(new Error(event.message)); };
    const request: AnalysisRequest = {
      file: video.file, orientations: video.metadata.orientations, fps: video.fps, frameCount: video.frameCount, rig, stabilization,
    };
    worker.postMessage(request);
  });
}
