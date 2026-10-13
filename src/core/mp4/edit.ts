import { boxEnd, decodeBoxHeader, encodeBox, listBoxes, payloadStart } from './boxes';

/**
 * Returns a copy of a complete `moov` box with `box` appended to its `udta` (created if missing).
 * Only sizes inside `moov` change, so this is safe when `moov` is the last box of the file.
 */
export function appendToUdta(moov: Uint8Array, box: Uint8Array): Uint8Array {
  const moovBox = decodeBoxHeader(moov, 0, 0, moov.byteLength);
  if (moovBox.type !== 'moov' || moovBox.headerSize !== 8) throw new Error('Expected a 32-bit moov box');
  const udta = listBoxes(moov, payloadStart(moovBox), boxEnd(moovBox)).find((b) => b.type === 'udta');
  const insertAt = udta ? boxEnd(udta) : boxEnd(moovBox);
  const added = udta ? box : encodeBox('udta', box);
  const out = new Uint8Array(moov.byteLength + added.byteLength);
  out.set(moov.subarray(0, insertAt));
  out.set(added, insertAt);
  out.set(moov.subarray(insertAt), insertAt + added.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, moovBox.size + added.byteLength);
  if (udta) view.setUint32(udta.offset, udta.size + added.byteLength);
  return out;
}
