// Usage: node build-lexicon.mjs <strongs-hebrew-dictionary.js> <strongs-greek-dictionary.js> <outFile>
// Parses the openscriptures JS files as JSON (no eval): takes the object literal between
// the first "{" after the "var x =" assignment and the last "}" before the trailing ";".
import { readFileSync, writeFileSync } from 'node:fs';

// Optional 4th arg: JSON of STEPBible-only tags {"H9003":{"lemma","def"}} from build-interlinear.mjs;
// added only for ids not already in Strong's.
const [heb, grk, outFile, extraFile] = process.argv.slice(2);
if (!heb || !grk || !outFile) throw new Error('usage: build-lexicon.mjs <heb.js> <grk.js> <out>');

function load(path) {
  const src = readFileSync(path, 'utf8');
  const m = /\bvar\s+\w+\s*=\s*/.exec(src);
  if (!m) throw new Error(`no assignment in ${path}`);
  const start = src.indexOf('{', m.index + m[0].length - 1);
  const end = src.lastIndexOf('};');
  if (start < 0 || end < start) throw new Error(`cannot find object in ${path}`);
  return JSON.parse(src.slice(start, end + 1));
}
const tidy = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
const out = {};
for (const [path, prefix] of [[heb, 'H'], [grk, 'G']]) {
  const d = load(path);
  const keys = Object.keys(d).filter((k) => k.startsWith(prefix)).sort((a, b) => +a.slice(1) - +b.slice(1));
  for (const k of keys) {
    const e = d[k];
    const id = prefix + Number(k.slice(1));
    out[id] = {
      lemma: tidy(e.lemma),
      translit: tidy(e.xlit ?? e.translit),
      pron: tidy(e.pron),
      def: tidy(e.strongs_def),
      kjv: tidy(e.kjv_def),
      deriv: tidy(e.derivation),
    };
  }
  console.log(prefix, keys.length);
}
if (extraFile) {
  const extra = JSON.parse(readFileSync(extraFile, 'utf8'));
  let n = 0;
  for (const id of Object.keys(extra).sort((a, b) => a[0].localeCompare(b[0]) || +a.slice(1) - +b.slice(1))) {
    if (out[id]) continue;
    out[id] = { lemma: tidy(extra[id].lemma), translit: '', pron: '', def: tidy(extra[id].def), kjv: '', deriv: 'STEPBible extended tag (not in Strong\'s)' };
    n++;
  }
  console.log('STEPBible extra tags added', n);
}
writeFileSync(outFile, JSON.stringify(out));
