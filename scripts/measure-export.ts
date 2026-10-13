/**
 * Measures the shake left in an exported equirectangular video (rotation between consecutive
 * frames, high-pass), independently of the app: frames are decoded by ffmpeg.
 *   npx tsx scripts/measure-export.ts <export-360.mp4> …
 */
import { execFileSync } from 'node:child_process';
import { DEG, type Vec3 } from '../src/core/math/mat3';
import { jitterAmount, panoramaFromRgba, panoramaResidual, type Panorama } from '../src/core/stabilize/refine';

const W = 512, H = 256;
for (const file of process.argv.slice(2)) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${W}:${H}`, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
  const frames: Panorama[] = [];
  for (let o = 0; o + W * H * 4 <= raw.length; o += W * H * 4) frames.push(panoramaFromRgba(raw.subarray(o, o + W * H * 4), W, H, false));
  const residuals: Vec3[] = frames.slice(1).map((f, i) => panoramaResidual(frames[i]!, f));
  console.log(`${file.split('/').pop()}: ${frames.length} images, tremblement ${(jitterAmount(residuals, 12) / DEG).toFixed(3)}°/image`);
}
