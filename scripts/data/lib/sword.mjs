// Minimal reader for CrossWire SWORD compressed commentary modules (ModDrv zCom / zCom4,
// BlockType=BOOK, CompressType=ZIP, Versification=KJV).
//
// Files per testament (ot / nt):
//   .bzs  block index: [offset u32, compressedSize u32, uncompressedSize u32] per block
//   .bzv  verse index: [block u32, offsetInBlock u32, size u16 (zCom) | u32 (zCom4)] per entry
//   .bzz  zlib-compressed blocks
// The verse index follows SWORD's KJV ordering: 0 = module header, 1 = testament header,
// then for each book a book-intro entry, and for each chapter a chapter-intro entry followed
// by its verses. Verses that share one (block, offset, size) are "linked" to one comment.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

/**
 * @param {string} dir    module data directory (contains ot.bzs etc.)
 * @param {'zCom'|'zCom4'} drv
 * @param {number[][][]} kjv  KJV verse texts [book][chapter][verse] (only lengths are used)
 * @returns {Generator<{b:number,c:number,v:number,text:string,block:number,off:number,size:number}>}
 *          v = 0 is a chapter intro, c = 0 a book intro.
 */
export function* readZCom(dir, drv, kjv) {
  const entrySize = drv === 'zCom4' ? 12 : 10;
  for (const [t, books] of [['ot', [0, 39]], ['nt', [39, 66]]]) {
    const bzv = join(dir, `${t}.bzv`);
    if (!existsSync(bzv)) continue;
    const vIdx = readFileSync(bzv);
    const bIdx = existsSync(join(dir, `${t}.bzs`)) ? readFileSync(join(dir, `${t}.bzs`)) : Buffer.alloc(0);
    const data = bIdx.length ? readFileSync(join(dir, `${t}.bzz`)) : Buffer.alloc(0);
    const blocks = new Map();
    const block = (n) => {
      if (!blocks.has(n)) {
        const off = bIdx.readUInt32LE(n * 12), len = bIdx.readUInt32LE(n * 12 + 4);
        blocks.set(n, inflateSync(data.subarray(off, off + len)));
      }
      return blocks.get(n);
    };
    const entry = (i) => {
      const p = i * entrySize;
      if (p + entrySize > vIdx.length) return null;
      const bl = vIdx.readUInt32LE(p), off = vIdx.readUInt32LE(p + 4);
      const size = drv === 'zCom4' ? vIdx.readUInt32LE(p + 8) : vIdx.readUInt16LE(p + 8);
      return { block: bl, off, size };
    };
    let i = 2;
    for (let b = books[0]; b < books[1]; b++) {
      const chapters = kjv[b];
      const emit = (c, v, e) => {
        if (!e || !e.size) return null;
        const text = block(e.block).subarray(e.off, e.off + e.size).toString('utf8');
        return { b, c, v, text, ...e };
      };
      let r = emit(0, 0, entry(i++)); if (r) yield r;
      for (let c = 1; c <= chapters.length; c++) {
        r = emit(c, 0, entry(i++)); if (r) yield r;
        for (let v = 1; v <= chapters[c - 1].length; v++) {
          r = emit(c, v, entry(i++)); if (r) yield r;
        }
      }
    }
    if (i * entrySize !== vIdx.length) throw new Error(`${dir} ${t}: verse index has ${vIdx.length / entrySize} entries, expected ${i}`);
  }
}
