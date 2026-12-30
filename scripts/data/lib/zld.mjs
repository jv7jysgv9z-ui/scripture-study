// Read a SWORD zLD (compressed lexicon/dictionary) module: returns [[key, entryText], …] in index order.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
export function readZLD(base) {
  const idx = readFileSync(base + '.idx'), dat = readFileSync(base + '.dat');
  const zdx = readFileSync(base + '.zdx'), zdt = readFileSync(base + '.zdt');
  const blocks = new Map();
  const block = (n) => {
    if (!blocks.has(n)) {
      const off = zdx.readUInt32LE(n * 8), size = zdx.readUInt32LE(n * 8 + 4);
      blocks.set(n, inflateSync(zdt.subarray(off, off + size)));
    }
    return blocks.get(n);
  };
  const out = [];
  for (let i = 0; i + 8 <= idx.length; i += 8) {
    const off = idx.readUInt32LE(i), size = idx.readUInt32LE(i + 4);
    const rec = dat.subarray(off, off + size);
    let nl = rec.indexOf(10);
    const key = rec.subarray(0, nl).toString('utf8').replace(/\r$/, '');
    const bn = rec.readUInt32LE(nl + 1), en = rec.readUInt32LE(nl + 5);
    const b = block(bn);
    const eo = b.readUInt32LE(4 + en * 8), es = b.readUInt32LE(4 + en * 8 + 4);
    out.push([key, b.subarray(eo, eo + es).toString('utf8').replace(/\0+$/, '')]);
  }
  return out;
}
