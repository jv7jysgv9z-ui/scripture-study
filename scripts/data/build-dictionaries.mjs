// Usage: node build-dictionaries.mjs <outDir> easton=<easton_ebd2.xml> smith=<smith_bibledict.xml> hitchcock=<hitchcock_bible_names.xml>
// Inputs are CCEL ThML editions (DC.Rights = Public Domain).
// Output: <outDir>/dictionaries/index.json and <outDir>/dictionaries/<id>.json.gz,
//   gzip of [[headword, html], …] sorted by headword. html uses the same safe subset as the
//   commentaries plus <a class="dict" data-t="term"> for "see also" links.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseOsisRef } from './lib/osis.mjs';

const [outDir, ...args] = process.argv.slice(2);
if (!outDir) throw new Error('usage: build-dictionaries.mjs <outDir> id=file …');
const src = Object.fromEntries(args.map((a) => a.split(/=(.*)/s).slice(0, 2)));

const META = {
  easton: { name: "Easton's Bible Dictionary", short: "Easton's", year: '1897', author: 'M. G. Easton' },
  smith: { name: "Smith's Bible Dictionary", short: "Smith's", year: '1863 (rev. 1884)', author: 'William Smith' },
  hitchcock: { name: "Hitchcock's Bible Names", short: 'Hitchcock', year: '1869', author: 'Roswell D. Hitchcock', blurb: 'Meanings of over 2,500 Bible names' },
};

const decodeTerm = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

function thmlToHtml(xml) {
  let out = '';
  const stack = [];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9.]*)((?:\s+[a-zA-Z:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[5] != null) { out += m[5]; continue; }
    const [, closing, tag, attrStr, self] = m;
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === tag) { out += stack.splice(i, 1)[0].close; break; }
      continue;
    }
    const attr = {};
    for (const a of attrStr.matchAll(/([a-zA-Z:]+)="([^"]*)"/g)) attr[a[1]] = a[2];
    const push = (open, close) => { if (self) return; out += open; stack.push({ tag, close }); };
    if (tag === 'scripRef') {
      const r = attr.osisRef && parseOsisRef(attr.osisRef);
      push(r ? `<a class="ref" data-k="${r[0]}"${r[1] ? ` data-e="${r[1]}"` : ''}>` : '', r ? '</a>' : '');
    } else if (tag === 'a') {
      const t = (attr.href || '').match(/[?&]term=([^&#]+)/);
      push(t ? `<a class="dict" data-t="${decodeURIComponent(t[1]).replace(/"/g, '')}">` : '', t ? '</a>' : '');
    } else if (tag === 'p' || tag === 'li') push('<p>', '</p>');
    else if (tag === 'i') push('<i>', '</i>');
    else if (tag === 'br') out += '<br>';
    else push('', '');
  }
  for (const el of stack.reverse()) out += el.close;
  out = out.replace(/\s+/g, ' ').replace(/<p>\s*<\/p>/g, '').trim();
  return out.startsWith('<p>') ? out : `<p>${out}</p>`;
}

function parse(file) {
  const xml = readFileSync(file, 'utf8');
  const rights = (xml.match(/<DC\.Rights>([^<]*)<\/DC\.Rights>/) || [])[1];
  if (rights !== 'Public Domain') throw new Error(`${file}: DC.Rights is "${rights}", refusing to bundle`);
  const map = new Map();
  for (const m of xml.matchAll(/<term[^>]*>([\s\S]*?)<\/term>\s*<def[^>]*>([\s\S]*?)<\/def>/g)) {
    const term = decodeTerm(m[1].replace(/<[^>]+>/g, ''));
    if (!term) continue;
    const html = thmlToHtml(m[2]);
    map.set(term, map.has(term) ? map.get(term) + html : html);
  }
  return [...map].sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }));
}

mkdirSync(join(outDir, 'dictionaries'), { recursive: true });
const index = [];
for (const id of ['easton', 'smith', 'hitchcock']) {
  if (!src[id]) continue;
  const rows = parse(src[id]);
  const json = JSON.stringify(rows);
  const z = gzipSync(json, { level: 9 });
  writeFileSync(join(outDir, 'dictionaries', `${id}.json.gz`), z);
  index.push({ id, ...META[id], license: 'Public Domain', source: 'Christian Classics Ethereal Library (CCEL) ThML edition', entries: rows.length, bytes: z.length });
  console.log(id, { entries: rows.length, rawMB: +(json.length / 1e6).toFixed(2), gzMB: +(z.length / 1e6).toFixed(2) });
}
writeFileSync(join(outDir, 'dictionaries', 'index.json'), JSON.stringify(index, null, 1));
