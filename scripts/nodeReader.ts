import { open, type FileHandle } from 'node:fs/promises';
import type { RandomAccessReader } from '../src/core/io/reader';

/** RandomAccessReader over a file on disk, for dev scripts and integration tests. */
export class NodeFileReader implements RandomAccessReader {
  private constructor(private readonly handle: FileHandle, readonly size: number) {}

  static async open(path: string): Promise<NodeFileReader> {
    const handle = await open(path, 'r');
    return new NodeFileReader(handle, (await handle.stat()).size);
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    const buffer = new Uint8Array(Math.max(0, Math.min(length, this.size - offset)));
    await this.handle.read(buffer, 0, buffer.byteLength, offset);
    return buffer;
  }

  close(): Promise<void> {
    return this.handle.close();
  }
}
