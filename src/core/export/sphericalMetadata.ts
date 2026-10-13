import { boxEnd, decodeBoxHeader, encodeBox, listBoxes, payloadStart, type BoxHeader } from '../mp4/boxes';

/**
 * Spherical Video V1 (github.com/google/spatial-media): a `uuid` box carrying an XMP-like XML
 * document, placed in the video `trak`. Recognized by YouTube, VLC, Facebook and most 360 players.
 */
export const SPHERICAL_UUID = new Uint8Array([0xff, 0xcc, 0x82, 0x63, 0xf8, 0x55, 0x4a, 0x93, 0x88, 0x14, 0x58, 0x7a, 0x02, 0x52, 0x1f, 0xdd]);

export function sphericalXml(software = 'Gimbalo'): string {
  return '<?xml version="1.0"?>'
    + '<rdf:SphericalVideo xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:GSpherical="http://ns.google.com/videos/1.0/spherical/">'
    + '<GSpherical:Spherical>true</GSpherical:Spherical>'
    + '<GSpherical:Stitched>true</GSpherical:Stitched>'
    + `<GSpherical:StitchingSoftware>${software}</GSpherical:StitchingSoftware>`
    + '<GSpherical:ProjectionType>equirectangular</GSpherical:ProjectionType>'
    + '</rdf:SphericalVideo>';
}

export function sphericalBox(software?: string): Uint8Array {
  const xml = new TextEncoder().encode(sphericalXml(software));
  const payload = new Uint8Array(SPHERICAL_UUID.byteLength + xml.byteLength);
  payload.set(SPHERICAL_UUID);
  payload.set(xml, SPHERICAL_UUID.byteLength);
  return encodeBox('uuid', payload);
}

/**
 * Returns a copy of a complete `moov` box with the spherical box appended to its video track.
 * Only box sizes inside `moov` change, so when `moov` is the last box of the file (as written
 * by a non fast-start muxer) the media offsets stay valid.
 */
export function injectSphericalMetadata(moov: Uint8Array, software?: string): Uint8Array {
  const moovBox = decodeBoxHeader(moov, 0, 0, moov.byteLength);
  if (moovBox.type !== 'moov') throw new Error(`Expected a moov box, got '${moovBox.type}'`);
  if (moovBox.headerSize !== 8) throw new Error('64-bit moov boxes are not supported');

  const trak = listBoxes(moov, payloadStart(moovBox), boxEnd(moovBox)).find((box) => box.type === 'trak' && handlerType(moov, box) === 'vide');
  if (!trak) throw new Error('No video track in moov');
  if (trak.headerSize !== 8) throw new Error('64-bit trak boxes are not supported');

  const extra = sphericalBox(software);
  const out = new Uint8Array(moov.byteLength + extra.byteLength);
  out.set(moov.subarray(0, boxEnd(trak)));
  out.set(extra, boxEnd(trak));
  out.set(moov.subarray(boxEnd(trak)), boxEnd(trak) + extra.byteLength);

  const view = new DataView(out.buffer);
  view.setUint32(0, moovBox.size + extra.byteLength);
  view.setUint32(trak.offset, trak.size + extra.byteLength);
  return out;
}

/** Handler type of a `trak` (`vide`, `soun`…), read from `mdia/hdlr`. */
export function handlerType(bytes: Uint8Array, trak: BoxHeader): string | undefined {
  const mdia = listBoxes(bytes, payloadStart(trak), boxEnd(trak)).find((b) => b.type === 'mdia');
  const hdlr = mdia && listBoxes(bytes, payloadStart(mdia), boxEnd(mdia)).find((b) => b.type === 'hdlr');
  if (!hdlr) return undefined;
  // full box: version(1) + flags(3) + pre_defined(4), then handler_type(4)
  const at = payloadStart(hdlr) + 8;
  return String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
}

/** Whether a moov already carries Spherical Video V1 metadata. */
export function hasSphericalMetadata(moov: Uint8Array): boolean {
  const moovBox = decodeBoxHeader(moov, 0, 0, moov.byteLength);
  for (const trak of listBoxes(moov, payloadStart(moovBox), boxEnd(moovBox)).filter((b) => b.type === 'trak')) {
    for (const child of listBoxes(moov, payloadStart(trak), boxEnd(trak))) {
      if (child.type === 'uuid' && SPHERICAL_UUID.every((byte, i) => moov[payloadStart(child) + i] === byte)) return true;
    }
  }
  return false;
}
