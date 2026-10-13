/**
 * Random access over a (potentially multi-gigabyte) file without loading it in memory.
 * Every read is explicit so callers – and tests – can reason about how much I/O a parse costs.
 */
export interface RandomAccessReader {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** Reads slices of a browser `Blob`/`File`; only the requested bytes are pulled from disk. */
export class BlobReader implements RandomAccessReader {
  constructor(private readonly blob: Blob) {}

  get size(): number {
    return this.blob.size;
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    const end = Math.min(offset + length, this.blob.size);
    return new Uint8Array(await this.blob.slice(offset, end).arrayBuffer());
  }
}

/** In-memory reader, used by tests and by code that already holds the bytes. */
export class BytesReader implements RandomAccessReader {
  constructor(private readonly bytes: Uint8Array) {}

  get size(): number {
    return this.bytes.byteLength;
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    return this.bytes.subarray(offset, Math.min(offset + length, this.bytes.byteLength));
  }
}

/** Decorator recording every read, handy to assert that a parser never scans a file. */
export class CountingReader implements RandomAccessReader {
  readonly reads: Array<{ offset: number; length: number }> = [];

  constructor(private readonly inner: RandomAccessReader) {}

  get size(): number {
    return this.inner.size;
  }

  get bytesRead(): number {
    return this.reads.reduce((sum, r) => sum + r.length, 0);
  }

  read(offset: number, length: number): Promise<Uint8Array> {
    this.reads.push({ offset, length });
    return this.inner.read(offset, length);
  }
}
