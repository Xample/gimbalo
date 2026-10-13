/**
 * Cuts a short, light sample out of a Mi Sphere video while keeping its gyroscope track usable:
 * frames are cut exactly (re-encoded, so frame N of the clip is frame start+N of the source),
 * and the camera's `moov/udta/madv` box is rebuilt with only the matching `tlyd` samples
 * (ffmpeg drops that proprietary box otherwise).
 *
 *   npx tsx scripts/make-sample.ts <source.MP4> <startFrame> <endFrame> <out.MP4> [width] [crf]
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeFileReader } from './nodeReader';
import { BytesReader } from '../src/core/io/reader';
import { boxEnd, encodeBox, findBoxPath, listBoxes, payloadStart, readBoxHeader } from '../src/core/mp4/boxes';
import { appendToUdta } from '../src/core/mp4/edit';
import { readMadvMetadata } from '../src/core/madv/madvMetadata';

const [source, startArg, endArg, out, widthArg, crfArg] = process.argv.slice(2);
if (!source || !startArg || !endArg || !out) throw new Error('usage: make-sample.ts <source> <startFrame> <endFrame> <out> [width] [crf]');
const start = Number(startArg), end = Number(endArg), width = Number(widthArg ?? 1920), crf = crfArg ?? '24';

// 1. Exact frame cut, re-encoded. moov stays at the end (no faststart) so it can be extended.
const reader = await NodeFileReader.open(source);
const fps = 30;
const temp = join(mkdtempSync(join(tmpdir(), 'gimbalo-')), 'cut.mp4');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source,
  '-filter_complex', `[0:v]trim=start_frame=${start}:end_frame=${end},setpts=PTS-STARTPTS,scale=${width}:${width / 2}:flags=lanczos[v];[0:a]atrim=start=${start / fps}:end=${end / fps},asetpts=PTS-STARTPTS[a]`,
  '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', crf, '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', temp]);

// 2. Rebuild the madv box with the gyro samples of the kept frames (plus the two extra samples
//    the camera itself writes after the last frame).
const madv = (await findBoxPath(reader, ['moov', 'udta', 'madv']))!;
const children: Uint8Array[] = [];
for (let offset = payloadStart(madv); offset < boxEnd(madv);) {
  const child = await readBoxHeader(reader, offset, boxEnd(madv));
  if (child.type === 'tlyd') {
    const count = Math.min(end - start + 2, Math.floor((child.size - child.headerSize) / 36) - start);
    children.push(encodeBox('tlyd', await reader.read(payloadStart(child) + start * 36, count * 36)));
  } else {
    children.push(await reader.read(child.offset, child.size));
  }
  offset = boxEnd(child);
}
const madvBox = encodeBox('madv', concatAll(children));

// 3. Graft it into the clip's moov, which must be the last box of the file.
const clip = new Uint8Array(readFileSync(temp));
const moov = listBoxes(clip).at(-1)!;
if (moov.type !== 'moov') throw new Error('moov is not the last box');
writeFileSync(out, concatAll([clip.subarray(0, moov.offset), appendToUdta(clip.subarray(moov.offset), madvBox)]));

// 4. Check: same matrices as the source for the kept frames.
const original = (await readMadvMetadata(reader))!.orientations;
const sample = (await readMadvMetadata(new BytesReader(new Uint8Array(readFileSync(out)))))!;
const same = sample.orientations.slice(0, end - start).every((m, i) => m.every((v, j) => v === original[start + i]![j]));
const frames = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out]).toString().trim();
console.log(`${out}: ${frames} frames, ${sample.orientations.length} gyro samples, matrices identical to source frames ${start}–${end - 1}: ${same}, ${(readFileSync(out).byteLength / 1e6).toFixed(1)} MB`);
await reader.close();

function concatAll(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.byteLength; }
  return all;
}
