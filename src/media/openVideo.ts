import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import { BlobReader } from '../core/io/reader';
import { OrientationTrack } from '../core/imu/orientationTrack';
import { readMadvMetadata, type MadvMetadata } from '../core/madv/madvMetadata';

export interface OpenedVideo {
  file: File;
  url: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  frameCount: number;
  hasAudio: boolean;
  metadata?: MadvMetadata;
  /** Undefined when the file carries no gyroscope data (not a Mi Sphere file). */
  orientation?: OrientationTrack;
}

/** Reads what the player needs: container info and the gyroscope track (a handful of reads). */
export async function openVideo(file: File): Promise<OpenedVideo> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('Ce fichier ne contient pas de piste vidéo.');
    const [duration, stats, audio, metadata] = await Promise.all([
      input.computeDuration(),
      video.computePacketStats(120),
      input.getPrimaryAudioTrack(),
      readMadvMetadata(new BlobReader(file)).catch(() => undefined),
    ]);
    const fps = stats.averagePacketRate > 0 ? stats.averagePacketRate : 30;
    const orientation = metadata && metadata.orientations.length > 0 ? new OrientationTrack(metadata.orientations, fps) : undefined;
    return {
      file,
      url: URL.createObjectURL(file),
      width: video.displayWidth,
      height: video.displayHeight,
      fps,
      duration,
      frameCount: Math.round(duration * fps),
      hasAudio: audio !== null,
      metadata,
      orientation,
    };
  } finally {
    input.dispose();
  }
}
