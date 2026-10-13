import { decodeBoxHeader } from '../mp4/boxes';

export interface PositionedWrite {
  position: number;
  data: Uint8Array;
}

/**
 * Watches the writes of a muxer that puts `moov` at the end of the file, so that the final
 * `moov` can be rewritten in place (e.g. to add spherical metadata) without re-reading the file.
 * Only writes made after {@link startCapture} are kept: in practice the few hundred KB written
 * while finalizing.
 */
export class MoovTail {
  private captured: PositionedWrite[] = [];
  private capturing = false;
  private end = 0;

  get fileSize(): number {
    return this.end;
  }

  startCapture(): void {
    this.capturing = true;
  }

  record(write: PositionedWrite): void {
    this.end = Math.max(this.end, write.position + write.data.byteLength);
    if (this.capturing) this.captured.push({ position: write.position, data: write.data.slice() });
  }

  /** The final `moov` box and its position, if it was entirely written during the capture. */
  findMoov(): PositionedWrite | undefined {
    const tail = this.contiguousTail();
    if (!tail) return undefined;
    for (let offset = 0; offset + 8 <= tail.data.byteLength; offset++) {
      if (tail.data[offset + 4] !== 0x6d || tail.data[offset + 5] !== 0x6f || tail.data[offset + 6] !== 0x6f || tail.data[offset + 7] !== 0x76) continue;
      const box = decodeBoxHeader(tail.data, offset, tail.position + offset, tail.data.byteLength - offset);
      if (tail.position + offset + box.size === this.end) {
        return { position: tail.position + offset, data: tail.data.subarray(offset) };
      }
    }
    return undefined;
  }

  /** Bytes of the captured writes that end exactly at the end of the file, merged. */
  private contiguousTail(): PositionedWrite | undefined {
    const ending = this.captured.filter((w) => w.position + w.data.byteLength === this.end);
    if (ending.length === 0) return undefined;
    let start = Math.min(...ending.map((w) => w.position));
    // extend backwards while earlier captured writes touch the current start
    for (let grown = true; grown;) {
      grown = false;
      for (const w of this.captured) {
        if (w.position < start && w.position + w.data.byteLength >= start) {
          start = w.position;
          grown = true;
        }
      }
    }
    const data = new Uint8Array(this.end - start);
    for (const w of this.captured) {
      if (w.position >= start) data.set(w.data, w.position - start);
      else if (w.position + w.data.byteLength > start) data.set(w.data.subarray(start - w.position), 0);
    }
    return { position: start, data };
  }
}
