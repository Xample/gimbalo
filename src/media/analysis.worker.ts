/// <reference lib="webworker" />
/**
 * Stability analysis, off the main thread. Each frame is decoded (WebCodecs), turned into a
 * small stabilized panorama on the GPU (the same WebGL2 shader as the viewer: fisheye → sphere,
 * gyro and rolling shutter), read back, and registered onto the previous one on the CPU.
 */
import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { OrientationTrack, type StabilizationSettings } from '../core/imu/orientationTrack';
import type { Mat3 } from '../core/math/mat3';
import { DEFAULT_VIEW } from '../core/keyframes/keyframes';
import type { RigCalibration } from '../core/sphere/fisheye';
import { sceneUniforms } from '../core/sphere/scene';
import { panoramaFromRgba, panoramaResidual, type Panorama } from '../core/stabilize/refine';
import { Renderer } from '../render/Renderer';

export interface AnalysisRequest {
  file: File;
  orientations: Mat3[];
  fps: number;
  frameCount: number;
  rig: RigCalibration;
  stabilization: StabilizationSettings;
}

export type AnalysisMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; residuals: number[]; millisecondsPerFrame: number }
  | { type: 'error'; message: string };

const WIDTH = 512, HEIGHT = 256;

self.onmessage = async (event: MessageEvent<AnalysisRequest>) => {
  const post = (message: AnalysisMessage) => self.postMessage(message);
  try {
    const { file, orientations, fps, frameCount, rig, stabilization } = event.data;
    const track = new OrientationTrack(orientations, fps);
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const renderer = new Renderer(canvas, { preserveDrawingBuffer: true });
    const gl = canvas.getContext('webgl2')!;
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error('No video track');

    const residuals = new Array<number>(Math.max(0, frameCount - 1) * 3).fill(0);
    let previous: { index: number; panorama: Panorama } | undefined;
    const started = performance.now();
    let done = 0;
    for await (const sample of new VideoSampleSink(videoTrack).samples()) {
      const index = Math.round(sample.timestamp * fps);
      try {
        const frame = sample.toVideoFrame();
        renderer.setFrame(frame);
        frame.close();
      } finally {
        sample.close();
      }
      renderer.render(sceneUniforms({
        mode: 'equirectangular', view: DEFAULT_VIEW, aspect: 2, rig,
        correction: track.correction(index, stabilization),
        spin: track.spin(index, stabilization),
      }));
      gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const panorama = panoramaFromRgba(pixels, WIDTH, HEIGHT, true);
      if (previous && index === previous.index + 1 && index - 1 < frameCount - 1) {
        const r = panoramaResidual(previous.panorama, panorama);
        residuals.splice((index - 1) * 3, 3, r[0], r[1], r[2]);
      }
      previous = { index, panorama };
      if (++done % 10 === 0) post({ type: 'progress', done, total: frameCount });
    }
    input.dispose();
    renderer.dispose();
    post({ type: 'done', residuals, millisecondsPerFrame: (performance.now() - started) / Math.max(1, done) });
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
