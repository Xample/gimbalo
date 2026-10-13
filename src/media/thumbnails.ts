import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import type { ViewState } from '../core/keyframes/keyframes';
import type { Mat3 } from '../core/math/mat3';
import type { RigCalibration } from '../core/sphere/fisheye';
import { sceneUniforms } from '../core/sphere/scene';
import { Renderer } from '../render/Renderer';

export interface Thumbnail {
  time: number;
  url: string;
}

export interface ThumbnailJob {
  file: File;
  times: readonly number[];
  width: number;
  height: number;
  rig: RigCalibration;
  view: ViewState;
  correctionAt: (time: number) => Mat3;
  signal?: AbortSignal;
  onThumbnail: (thumbnail: Thumbnail) => void;
}

/** Renders small re-projected previews of the video for the timeline filmstrip. */
export async function generateThumbnails(job: ThumbnailJob): Promise<void> {
  const input = new Input({ source: new BlobSource(job.file), formats: ALL_FORMATS });
  const canvas = new OffscreenCanvas(job.width, job.height);
  const renderer = new Renderer(canvas, { preserveDrawingBuffer: true });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return;
    const sink = new VideoSampleSink(track);
    for (const time of job.times) {
      if (job.signal?.aborted) return;
      const sample = await sink.getSample(time);
      if (!sample) continue;
      try {
        const frame = sample.toVideoFrame();
        renderer.setFrame(frame);
        frame.close();
      } finally {
        sample.close();
      }
      renderer.render(sceneUniforms({ mode: 'view', view: job.view, correction: job.correctionAt(time), rig: job.rig, aspect: job.width / job.height }));
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
      if (job.signal?.aborted) return;
      job.onThumbnail({ time, url: URL.createObjectURL(blob) });
    }
  } finally {
    renderer.dispose();
    input.dispose();
  }
}
