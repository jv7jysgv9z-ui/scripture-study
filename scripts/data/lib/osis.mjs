// Convert SWORD OSIS fragments (and plain commentary text) into a small, safe HTML subset:
// <p> <h4> <i> <b> <u> <sup> <br> <span class="sc|fn"> <a class="ref" data-k data-e>.
// Every other tag is dropped, so the output can be inserted with innerHTML.
import { BOOKS, refKey } from '../books-meta.mjs';

// Book abbreviations seen in osisRef attributes (OSIS ids plus Clarke/older SWORD forms)
// and in plain text (full names). Keys are lower-case without spaces or dots.
const ALIAS = new Map();
const add = (k, id) => ALIAS.set(k.toLowerCase().replace(/[\s.]/g, ''), id);
BOOKS.forEach((b) => { add(b.osis, b.id); add(b.name, b.id); add(b.abbr, b.id); add(b.step, b.id); });
const extra = {
  Ge: 0, Exo: 1, Ex: 1, Le: 2, Nu: 3, De: 4, Deu: 4, Jos: 5, Jdg: 6, Jud: 6, Ru: 7, Rut: 7,
  '1Sa': 8, '2Sa': 9, '1Ki': 10, '2Ki': 11, '1Ch': 12, '2Ch': 13, Ezr: 14, Ne: 15, Est: 16, Es: 16,
  Psa: 18, Psalm: 18, Pr: 19, Pro: 19, Ec: 20, Ecc: 20, Sol: 21, So: 21, Song: 21, SongofSongs: 21, Canticles: 21,
  Isa: 22, Is: 22, Jer: 23, Je: 23, La: 24, Lam: 24, Eze: 25, Ezk: 25, Da: 26, Dan: 26, Ho: 27, Hos: 27,
  Joe: 28, Jl: 28, Am: 29, Amo: 29, Ob: 30, Oba: 30, Jon: 31, Jnh: 31, Mic: 32, Mi: 32, Na: 33, Nah: 33,
  Hab: 34, Zep: 35, Hag: 36, Zac: 37, Zec: 37, Mal: 38,
  Mat: 39, Mt: 39, Mar: 40, Mr: 40, Mk: 40, Lu: 41, Luk: 41, Lk: 41, Joh: 42, Jn: 42, Ac: 43, Act: 43,
  Ro: 44, '1Co': 45, '2Co': 46, Ga: 47, Eph: 48, Php: 49, Phi: 49, Col: 50, '1Thes': 51, '1Th': 51,
  '2Thes': 52, '2Th': 52, '1Ti': 53, '2Ti': 54, Tit: 55, Plm: 56, Phm: 56, Phile: 56, He: 57, Jam: 58, Jas: 58,
  '1Pe': 59, '2Pe': 60, '1Jo': 61, '1Jn': 61, '2Jo': 62, '2Jn': 62, '3Jo': 63, '3Jn': 63, Jde: 64, Jude: 64,
  Re: 65, Rev: 65, Revelations: 65,
};
for (const [k, v] of Object.entries(extra)) add(k, v);
export const bookFromAlias = (s) => ALIAS.get(s.toLowerCase().replace(/[\s.]/g, ''));

/** "John.3.16", "Bible:Mar.4.1-Mar.4.9", "Ps.23" → [startKey, endKey|0] or null. */
export function parseOsisRef(ref) {
  const first = ref.trim().split(/\s+/)[0].replace(/^Bible:/, '');
  const [a, z] = first.split('-');
  const one = (s, fallbackBook) => {
    const m = /^([1-3]?[A-Za-z]+)(?:\.(\d+))?(?:\.(\d+))?/.exec(s);
    if (!m) return null;
    const b = bookFromAlias(m[1]) ?? fallbackBook;
    if (b == null || !m[2]) return null;
    return refKey(b, +m[2], +(m[3] || 1));
  };
  const s = one(a);
  if (s == null) return null;
  let e = null;
  if (z && /^\d+$/.test(z)) e = s - (s % 1000) + +z; // "John.3.16-18"
  else if (z) e = one(z, Math.floor(s / 1e6));
  return [s, e && e !== s ? e : 0];
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const PARA = '\u0001';

/** Wrap paragraph-split HTML (PARA separators) into <p>/<h4>, closing inline tags at breaks. */
function paragraphs(s) {
  return s
    .split(PARA)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p && !/^(<br>\s*)+$/.test(p) && p.replace(/<[^>]+>/g, '').trim())
    .map((p) => (p.startsWith('<h4>') ? p : `<p>${p.replace(/^(<br>\s*)+/, '')}</p>`))
    .join('');
}

const INLINE = { italic: 'i', bold: 'b', underline: 'u', super: 'sup', 'small-caps': 'span class="sc"' };

/** OSIS fragment → HTML. */
export function osisToHtml(osis) {
  let out = '';
  const stack = []; // open elements: { close: string, inline: bool }
  const openInline = () => stack.filter((x) => x.inline);
  const brk = () => {
    const open = openInline();
    out += open.map((x) => x.close).reverse().join('') + PARA + open.map((x) => x.open).join('');
  };
  const re = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m;
  let inTitle = false;
  while ((m = re.exec(osis))) {
    if (m[5] != null) { out += m[5]; continue; }
    const [, closing, tag, attrStr, selfClose] = m;
    const attr = {};
    for (const a of attrStr.matchAll(/([a-zA-Z:]+)="([^"]*)"/g)) attr[a[1]] = a[2];
    if (closing) {
      // pop to the matching tag
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          const [el] = stack.splice(i, 1);
          out += el.close;
          if (tag === 'title') { inTitle = false; out += PARA; }
          break;
        }
      }
      continue;
    }
    const push = (open, close, inline = true) => {
      if (selfClose) return;
      out += open;
      stack.push({ tag, open, close, inline });
    };
    switch (tag) {
      case 'hi': {
        const t = INLINE[attr.type];
        if (t) push(`<${t}>`, `</${t.split(' ')[0]}>`);
        else push('', '');
        break;
      }
      case 'reference': {
        const r = attr.osisRef && parseOsisRef(attr.osisRef);
        if (r) push(`<a class="ref" data-k="${r[0]}"${r[1] ? ` data-e="${r[1]}"` : ''}>`, '</a>');
        else push('', '');
        break;
      }
      case 'title':
        if (selfClose) break;
        if (attr.type === 'x-ms' || attr.type === 'main' || attr.type === 'x-IS') {
          // Book-level running titles (e.g. "Amos") add nothing in a per-book view.
          out += PARA; inTitle = true; push('<h4>', '</h4>', false);
        } else { out += PARA; inTitle = true; push('<h4>', '</h4>', false); }
        break;
      case 'note':
        push(' <span class="fn">[', ']</span>');
        break;
      case 'lb':
        out += '<br>';
        break;
      case 'l':
        if (selfClose) { if (attr.eID) out += '<br>'; } else push('', '<br>', false);
        break;
      case 'div': case 'lg': case 'row': case 'list': case 'item': case 'p': case 'table':
        if (attr.type === 'x-milestone' || attr.type === 'x-p' || attr.type === 'introduction' || attr.type === 'section' || attr.type === 'book' || !attr.type || tag !== 'div') {
          if (!inTitle) brk();
        }
        if (!selfClose) push('', '', false);
        break;
      case 'cell':
        out += ' ';
        if (!selfClose) push('', ' ', false);
        break;
      default:
        // chapter, verse, milestone, w, foreign, q, seg, …: keep the text, drop the tag
        if (!selfClose) push('', '', false);
    }
  }
  for (const el of stack.reverse()) out += el.close;
  return paragraphs(out);
}

// Plain-text reference linker, used for commentaries that arrive as plain text (Gill).
const NAMES = [...new Set([...BOOKS.map((b) => b.name), 'Psalm', 'Song of Songs', 'Canticles'])]
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/ /g, '\\s+'));
const REF_RE = new RegExp(`\\b(${NAMES.join('|')})\\s+(\\d{1,3}):(\\d{1,3})(?:\\s*-\\s*(\\d{1,3}))?`, 'g');

export function linkPlainRefs(escapedText) {
  return escapedText.replace(REF_RE, (all, name, c, v, v2) => {
    const b = bookFromAlias(name);
    if (b == null) return all;
    const s = refKey(b, +c, +v);
    const e = v2 && +v2 > +v ? refKey(b, +c, +v2) : 0;
    return `<a class="ref" data-k="${s}"${e ? ` data-e="${e}"` : ''}>${all}</a>`;
  });
}

/** Plain commentary text (paragraphs separated by blank lines) → HTML. */
export function plainToHtml(text, { lemma = false } = {}) {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      let h = linkPlainRefs(esc(p.replace(/\s+/g, ' ')));
      // Gill opens each comment with the words of the verse, ending in ",...." or similar.
      if (lemma) h = h.replace(/^([^<]{2,200}?(?:,|;|:|\.)?\.\.\.\.)/, '<b>$1</b>');
      return `<p>${h}</p>`;
    })
    .join('');
}

export { esc as escapeHtml };
