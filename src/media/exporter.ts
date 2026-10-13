import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSource, EncodedAudioPacketSource, EncodedPacket, EncodedPacketSink,
  Input, Mp4OutputFormat, Output, StreamTarget, VideoSampleSink, canEncodeVideo, type StreamTargetChunk,
} from 'mediabunny';
import { MoovTail } from '../core/export/moovTail';
import { injectSphericalMetadata } from '../core/export/sphericalMetadata';
import type { ViewState } from '../core/keyframes/keyframes';
import type { Mat3, Vec3 } from '../core/math/mat3';
import { listBoxes } from '../core/mp4/boxes';
import type { RigCalibration } from '../core/sphere/fisheye';
import { sceneUniforms, type OutputMode } from '../core/sphere/scene';
import { Renderer } from '../render/Renderer';

export interface ExportJob {
  file: File;
  mode: Extract<OutputMode, 'view' | 'equirectangular'>;
  width: number;
  height: number;
  /** Bits per second. */
  bitrate: number;
  start: number;
  end: number;
  includeAudio: boolean;
  rig: RigCalibration;
  /** Virtual camera at a given time (seconds) – from the keyframes. */
  viewAt: (time: number) => ViewState;
  /** Stabilization for a given frame index. */
  correctionAt: (frame: number) => Mat3;
  /** Rolling-shutter compensation for a given frame index. */
  spinAt?: (frame: number) => Vec3;
  fps: number;
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

export type ExportDestination =
  | { kind: 'file'; handle: FileSystemFileHandle }
  | { kind: 'download'; fileName: string };

export class ExportCancelled extends Error {
  override name = 'ExportCancelled';
}

/** Whether the browser can encode H.264 at that size (4K needs hardware support). */
export function canExport(width: number, height: number, bitrate: number): Promise<boolean> {
  return canEncodeVideo('avc', { width, height, bitrate });
}

/**
 * Decodes the source, re-projects every frame on the GPU and encodes the result to MP4 (H.264,
 * audio copied untouched). Writes straight to disk when a file handle is given, so even long
 * 4K exports don't have to fit in memory. Equirectangular exports get Spherical Video metadata
 * so that YouTube, VLC & co. play them as 360° videos.
 */
export async function runExport(job: ExportJob, destination: ExportDestination): Promise<void> {
  const input = new Input({ source: new BlobSource(job.file), formats: ALL_FORMATS });
  const canvas = new OffscreenCanvas(job.width, job.height);
  const renderer = new Renderer(canvas, { preserveDrawingBuffer: true });
  const tail = new MoovTail();
  const spherical = job.mode === 'equirectangular';
  let fileStream: FileSystemWritableFileStream | undefined;

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error('Pas de piste vidéo.');
    const audioTrack = job.includeAudio ? await input.getPrimaryAudioTrack() : null;

    let target: StreamTarget | BufferTarget;
    if (destination.kind === 'file') {
      const stream = await destination.handle.createWritable();
      fileStream = stream;
      target = new StreamTarget(new WritableStream<StreamTargetChunk>({
        write: (chunk) => {
          tail.record(chunk);
          return stream.write({ type: 'write', position: chunk.position, data: chunk.data });
        },
      }), { chunked: true });
    } else {
      target = new BufferTarget();
    }

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const videoSource = new CanvasSource(canvas, { codec: 'avc', bitrate: job.bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(videoSource, { frameRate: job.fps });

    let audioSource: EncodedAudioPacketSource | undefined;
    if (audioTrack?.codec) {
      audioSource = new EncodedAudioPacketSource(audioTrack.codec);
      output.addAudioTrack(audioSource);
    }
    await output.start();

    if (audioTrack && audioSource) {
      const decoderConfig = await audioTrack.getDecoderConfig();
      let first = true;
      for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
        if (packet.timestamp < job.start) continue;
        if (packet.timestamp >= job.end) break;
        const shifted = new EncodedPacket(packet.data, packet.type, packet.timestamp - job.start, packet.duration);
        await audioSource.add(shifted, first && decoderConfig ? { decoderConfig } : undefined);
        first = false;
      }
      audioSource.close();
    }

    const aspect = job.width / job.height;
    const total = Math.max(1, Math.round((job.end - job.start) * job.fps));
    let done = 0;
    for await (const sample of new VideoSampleSink(videoTrack).samples(job.start, job.end)) {
      try {
        if (job.signal?.aborted) throw new ExportCancelled();
        const frame = sample.toVideoFrame();
        renderer.setFrame(frame);
        frame.close();
        const time = sample.timestamp;
        const index = Math.round(time * job.fps);
        renderer.render(sceneUniforms({
          mode: job.mode,
          view: job.viewAt(time),
          correction: job.correctionAt(index),
          spin: job.spinAt?.(index),
          rig: job.rig,
          aspect,
        }));
        await videoSource.add(time - job.start, 1 / job.fps);
      } finally {
        sample.close();
      }
      job.onProgress?.(Math.min(1, ++done / total));
    }
    videoSource.close();

    tail.startCapture();
    await output.finalize();

    if (destination.kind === 'file') {
      if (spherical) {
        const moov = tail.findMoov();
        if (moov) await fileStream!.write({ type: 'write', position: moov.position, data: injectSphericalMetadata(moov.data) as Uint8Array<ArrayBuffer> });
      }
      await fileStream!.close();
      fileStream = undefined;
    } else {
      const bytes = new Uint8Array((target as BufferTarget).buffer!);
      download(new Blob(spherical ? withSphericalMetadata(bytes) : [bytes], { type: 'video/mp4' }), destination.fileName);
    }
  } finally {
    await fileStream?.abort().catch(() => undefined);
    renderer.dispose();
    input.dispose();
  }
}

/** Same patch as the streamed path, for an in-memory file whose last box is `moov`. */
function withSphericalMetadata(file: Uint8Array): BlobPart[] {
  const moov = listBoxes(file).at(-1);
  if (moov?.type !== 'moov') return [file as Uint8Array<ArrayBuffer>];
  return [file.subarray(0, moov.offset) as Uint8Array<ArrayBuffer>, injectSphericalMetadata(file.subarray(moov.offset)) as Uint8Array<ArrayBuffer>];
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
