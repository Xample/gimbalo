import { describe, expect, it } from 'vitest';
import { encodeBox, listBoxes } from '../mp4/boxes';
import { ascii, concat } from '../test-helpers';
import { hasSphericalMetadata, injectSphericalMetadata, sphericalXml } from './sphericalMetadata';
import { MoovTail } from './moovTail';

const hdlr = (type: string) => encodeBox('hdlr', concat(new Uint8Array(8), ascii(type), new Uint8Array(13)));
const trak = (type: string) => encodeBox('trak', concat(encodeBox('tkhd', new Uint8Array(84)), encodeBox('mdia', concat(encodeBox('mdhd', new Uint8Array(24)), hdlr(type)))));
const moov = () => encodeBox('moov', concat(encodeBox('mvhd', new Uint8Array(100)), trak('soun'), trak('vide')));

describe('injectSphericalMetadata', () => {
  it('appends the spherical box to the video track and fixes sizes', () => {
    const original = moov();
    const patched = injectSphericalMetadata(original);
    expect(hasSphericalMetadata(original)).toBe(false);
    expect(hasSphericalMetadata(patched)).toBe(true);
    const [top] = listBoxes(patched);
    expect(top!.size).toBe(patched.byteLength);
    const traks = listBoxes(patched, 8).filter((b) => b.type === 'trak');
    expect(listBoxes(patched, traks[0]!.offset + 8, traks[0]!.offset + traks[0]!.size).map((b) => b.type)).toEqual(['tkhd', 'mdia']);
    expect(listBoxes(patched, traks[1]!.offset + 8, traks[1]!.offset + traks[1]!.size).map((b) => b.type)).toEqual(['tkhd', 'mdia', 'uuid']);
    expect(new TextDecoder().decode(patched)).toContain('equirectangular');
  });

  it('refuses a moov without video', () => {
    expect(() => injectSphericalMetadata(encodeBox('moov', trak('soun')))).toThrow(/video/);
  });

  it('produces valid XML', () => {
    expect(sphericalXml()).toMatch(/^<\?xml.*<\/rdf:SphericalVideo>$/);
  });
});

describe('MoovTail', () => {
  it('finds the final moov among the writes made while finalizing', () => {
    const tail = new MoovTail();
    const header = concat(encodeBox('ftyp', new Uint8Array(4)), new Uint8Array([0, 0, 0, 0]), ascii('mdat'));
    tail.record({ position: 0, data: header });
    tail.record({ position: header.byteLength, data: new Uint8Array(5000) });
    tail.startCapture();
    const box = moov();
    const moovAt = header.byteLength + 5000;
    tail.record({ position: moovAt, data: box.subarray(0, 50) });
    tail.record({ position: moovAt + 50, data: box.subarray(50) });
    tail.record({ position: 12, data: new Uint8Array([0, 0, 0x13, 0x90]) }); // mdat size rewrite
    const found = tail.findMoov();
    expect(found?.position).toBe(moovAt);
    expect(found?.data).toEqual(box);
  });

  it('gives up when moov was not captured', () => {
    const tail = new MoovTail();
    tail.record({ position: 0, data: moov() });
    tail.startCapture();
    expect(tail.findMoov()).toBeUndefined();
  });
});
