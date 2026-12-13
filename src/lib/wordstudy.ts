// Word study data: per-Strong's occurrences, forms, renderings and related words.
// Built by scripts/data/build-wordstudy.mjs into public/data/wordstudy/.
import { getLexicon, loadJSON, type LexEntry } from './data';

export interface WordEntry {
  /** Flattened [verseKey, formIdx, glossIdx, ...] */
  occ: number[];
  /** [surface, transliteration, morph] */
  forms: [string, string, string][];
  glosses: string[];
  /** Strong's ids this word derives from / words derived from it (Strong's derivation notes). */
  from: string[];
  to: string[];
  /** Content words that share verses with this one more than chance: [id, verses]. */
  co: [string, number][];
}
export interface WordMeta {
  bookWords: number[];
  /** id -> [occurrences, "top|renderings"] */
  w: Record<string, [number, string]>;
}
export interface Occurrence {
  key: number;
  form: [string, string, string];
  gloss: string;
}
export interface WordStudy {
  id: string;
  lex: LexEntry | null;
  entry: WordEntry;
  occ: Occurrence[];
  meta: WordMeta;
}

export const getWordMeta = () => loadJSON<WordMeta>('wordstudy/meta.json');

const bucketOf = (id: string) => `wordstudy/${id[0]}${Math.floor(Number(id.slice(1)) / 100)}.json`;

export async function getWordStudy(rawId: string): Promise<WordStudy> {
  const id = normalizeStrongs(rawId);
  if (!id) throw new Error(`"${rawId}" is not a Strong's number`);
  const [bucket, lex, meta] = await Promise.all([
    loadJSON<Record<string, WordEntry>>(bucketOf(id)).catch(() => ({}) as Record<string, WordEntry>),
    getLexicon(),
    getWordMeta(),
  ]);
  const entry = bucket[id] ?? { occ: [], forms: [], glosses: [], from: [], to: [], co: [] };
  const occ: Occurrence[] = [];
  for (let i = 0; i < entry.occ.length; i += 3) occ.push({ key: entry.occ[i], form: entry.forms[entry.occ[i + 1]], gloss: entry.glosses[entry.occ[i + 2]] });
  return { id, lex: lex[id] ?? null, entry, occ, meta };
}

export function normalizeStrongs(s: string): string | null {
  const m = /^\s*([HG])0*(\d{1,4})[a-z]?\s*$/i.exec(s);
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : null;
}

// Keep in sync with renderingKey() in scripts/data/build-wordstudy.mjs.
const LEAD = /^(?:and|but|when|after|while|who|which|what|because|even|also|or|so|then|of|in|into|to|by|with|for|from|on|upon|at|as|like|the|a|an|i|you|he|she|it|we|they|my|your|his|her|its|our|their|this|that|these|those|is|are|was|were|be|will|shall|let|may|not|do|does|did|has|have|had|o)\s+/i;
/** The core English of a gloss: "[the] beginning of" -> "beginning", "he loved" -> "loved". */
export function renderingKey(g: string): string {
  let s = g.replace(/(\p{L})<([^>]*)>/gu, '$1$2').replace(/\[[^\]]*\]/g, ' ').replace(/<[^>]*>/g, ' ').replace(/[^\p{L}\p{N}'\- ]+/gu, ' ').replace(/(^|\s)'+|'+(\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  for (let t = s, i = 0; i < 4; i++) {
    t = t.replace(LEAD, '');
    if (t && t !== s) s = t;
    else break;
  }
  return s.replace(/\s+of$/i, '').trim();
}

/** Group glosses into renderings (case-insensitive), most frequent first. */
export function renderings(occ: Occurrence[]) {
  const m = new Map<string, { label: Map<string, number>; n: number; raw: Map<string, number> }>();
  for (const o of occ) {
    const r = renderingKey(o.gloss) || o.gloss || '—';
    const k = r.toLowerCase();
    let e = m.get(k);
    if (!e) m.set(k, (e = { label: new Map(), n: 0, raw: new Map() }));
    e.n++;
    e.label.set(r, (e.label.get(r) ?? 0) + 1);
    e.raw.set(o.gloss, (e.raw.get(o.gloss) ?? 0) + 1);
  }
  return [...m].map(([key, e]) => ({
    key,
    label: [...e.label].sort((a, b) => b[1] - a[1])[0][0],
    n: e.n,
    raw: [...e.raw].sort((a, b) => b[1] - a[1]),
  })).sort((a, b) => b.n - a.n);
}

// ---------------- Morphology ----------------
// Greek: Robinson codes as used by STEPBible TAGNT (e.g. V-AAI-3S, N-NSM, A-GPF).
const G_POS: Record<string, string> = {
  N: 'Noun', V: 'Verb', A: 'Adjective', T: 'Article', P: 'Personal pronoun', R: 'Relative pronoun', C: 'Reciprocal pronoun',
  D: 'Demonstrative pronoun', K: 'Correlative pronoun', I: 'Interrogative pronoun', X: 'Indefinite pronoun', Q: 'Correlative pronoun',
  F: 'Reflexive pronoun', S: 'Possessive pronoun', ADV: 'Adverb', CONJ: 'Conjunction', COND: 'Conditional', PRT: 'Particle',
  PREP: 'Preposition', INJ: 'Interjection', ARAM: 'Aramaic', HEB: 'Hebrew', 'N-PRI': 'Proper noun', 'A-NUI': 'Number', 'N-LI': 'Letter', 'N-OI': 'Noun',
};
const G_TENSE: Record<string, string> = { P: 'Present', I: 'Imperfect', F: 'Future', A: 'Aorist', R: 'Perfect', L: 'Pluperfect', X: 'No tense' };
const G_VOICE: Record<string, string> = { A: 'Active', M: 'Middle', P: 'Passive', E: 'Middle/Passive', D: 'Middle deponent', O: 'Passive deponent', N: 'Middle/Passive deponent', Q: 'Impersonal active', X: '' };
const G_MOOD: Record<string, string> = { I: 'Indicative', S: 'Subjunctive', O: 'Optative', M: 'Imperative', N: 'Infinitive', P: 'Participle', R: 'Participle (imperative sense)' };
const G_CASE: Record<string, string> = { N: 'Nominative', G: 'Genitive', D: 'Dative', A: 'Accusative', V: 'Vocative' };
const NUM: Record<string, string> = { S: 'singular', P: 'plural', s: 'singular', p: 'plural', d: 'dual' };
const GEN: Record<string, string> = { M: 'masculine', F: 'feminine', N: 'neuter', m: 'masculine', f: 'feminine', b: 'common', c: 'common' };

// Hebrew/Aramaic: OpenScriptures morphology codes as used by TAHOT (e.g. HVqp3ms, HNcfsa, ANcmsd).
const H_POS: Record<string, string> = { A: 'Adjective', C: 'Conjunction', D: 'Adverb', N: 'Noun', P: 'Pronoun', R: 'Preposition', S: 'Suffix', T: 'Particle', V: 'Verb' };
const H_STEM: Record<string, string> = {
  q: 'Qal', N: 'Niphal', p: 'Piel', P: 'Pual', h: 'Hiphil', H: 'Hophal', t: 'Hithpael', o: 'Polel', O: 'Polal', r: 'Hithpolel', m: 'Poel', M: 'Poal',
  k: 'Palel', K: 'Pulal', Q: 'Qal passive', l: 'Pilpel', L: 'Polpal', f: 'Hithpalpel', D: 'Nithpael', j: 'Pealal', i: 'Pilel', u: 'Hothpaal',
  c: 'Tiphil', v: 'Hishtaphel', w: 'Nithpalel', y: 'Nithpoel', z: 'Hithpoel',
};
const A_STEM: Record<string, string> = {
  q: 'Peal', Q: 'Peil', u: 'Hithpeel', p: 'Pael', P: 'Ithpaal', M: 'Hithpaal', a: 'Aphel', h: 'Haphel', s: 'Saphel', e: 'Shaphel', H: 'Hophal',
  i: 'Ithpeel', t: 'Hishtaphel', v: 'Ishtaphel', w: 'Hithaphel', o: 'Polel', z: 'Ithpoel', r: 'Hithpolel', f: 'Hithpalpel', b: 'Hephal',
  c: 'Tiphel', m: 'Poel', l: 'Palpel', L: 'Ithpalpel', O: 'Ithpolel', G: 'Ittaphal',
};
const H_CONJ: Record<string, string> = {
  p: 'Perfect', q: 'Sequential perfect', i: 'Imperfect', w: 'Sequential imperfect', h: 'Cohortative', j: 'Jussive', v: 'Imperative',
  r: 'Participle (active)', s: 'Participle (passive)', a: 'Infinitive absolute', c: 'Infinitive construct',
};
const H_STATE: Record<string, string> = { a: 'absolute', c: 'construct', d: 'determined' };

export interface Parsed {
  /** Part of speech, e.g. "Verb" */
  pos: string;
  /** Short grouping label, e.g. "Qal Perfect" or "Aorist Active Indicative" or "Accusative singular" */
  form: string;
  /** Full description */
  full: string;
}

export function parseMorph(code: string): Parsed {
  if (!code) return { pos: 'Unknown', form: '—', full: '' };
  if (/^[HA]/.test(code) && !code.includes('-')) return parseHebrew(code);
  return parseGreek(code);
}

function parseGreek(code: string): Parsed {
  const c = code.split('+')[0];
  const parts = c.split('-');
  const head = parts[0];
  if (head === 'V') {
    const tvm = parts[1] ?? '';
    const m = /^(\d?)([PIFARLX])([AMPEDONQX])([ISOMNPR])$/.exec(tvm);
    if (!m) return { pos: 'Verb', form: 'Verb', full: c };
    const [, second, t, v, md] = m;
    const tense = (second === '2' ? '2nd ' : '') + G_TENSE[t];
    const form = [tense, G_VOICE[v], G_MOOD[md]].filter(Boolean).join(' ');
    let rest = '';
    const p = parts[2];
    if (p && /^[123][SP]$/.test(p)) rest = `${p[0]}${['st', 'nd', 'rd'][+p[0] - 1]} person ${NUM[p[1]]}`;
    else if (p && /^[NGDAV][SP][MFN]$/.test(p)) rest = `${G_CASE[p[0]]} ${NUM[p[1]]} ${GEN[p[2]]}`;
    return { pos: 'Verb', form, full: [form, rest].filter(Boolean).join(', ') };
  }
  const posKey = G_POS[c] ? c : G_POS[`${head}-${parts[1]}`] ? `${head}-${parts[1]}` : head;
  const pos = G_POS[posKey] ?? head;
  const cng = parts.slice(1).find((p) => /^[123]?[NGDAV][SP][MFN]?$/.test(p));
  if (cng) {
    const x = cng.replace(/^[123]/, '');
    const form = `${G_CASE[x[0]]} ${NUM[x[1]]}`;
    return { pos, form, full: `${pos}, ${form}${x[2] ? ' ' + GEN[x[2]] : ''}` };
  }
  return { pos, form: pos, full: pos };
}

function parseHebrew(code: string): Parsed {
  const aram = code[0] === 'A';
  const s = code.slice(1).split('/').pop() ?? '';
  const p = s[0];
  const pos = (H_POS[p] ?? p) + (aram ? ' (Aramaic)' : '');
  if (p === 'V') {
    const stem = (aram ? A_STEM : H_STEM)[s[1]] ?? s[1];
    const conj = H_CONJ[s[2]] ?? s[2] ?? '';
    const form = `${stem} ${conj}`.trim();
    const rest = s.slice(3);
    let pgn = '';
    if (/^[123]/.test(rest)) pgn = `${rest[0]}${['st', 'nd', 'rd'][+rest[0] - 1]} person ${GEN[rest[1]] ?? ''} ${NUM[rest[2]] ?? ''}`;
    else if (rest) pgn = [GEN[rest[0]], NUM[rest[1]], H_STATE[rest[2]]].filter(Boolean).join(' ');
    return { pos, form, full: [form, pgn.replace(/\s+/g, ' ').trim()].filter(Boolean).join(', ') };
  }
  if (p === 'N' || p === 'A') {
    const kind = s[1] === 'p' ? 'Proper noun' : null;
    const gns = s.slice(2);
    const form = [NUM[gns[1]], H_STATE[gns[2]]].filter(Boolean).join(' ') || (kind ?? pos);
    return { pos: kind ? kind + (aram ? ' (Aramaic)' : '') : pos, form, full: [kind ?? pos, [GEN[gns[0]], NUM[gns[1]], H_STATE[gns[2]]].filter(Boolean).join(' ')].filter(Boolean).join(', ') };
  }
  return { pos, form: pos, full: pos };
}

// ---------------- Lexicon lookup (for search) ----------------
const fold = (s: string) => s.normalize('NFD').replace(/[̀-֑ͯ-ׇʼʽ'’.\-·]/g, '').toLowerCase();

export interface WordHit { id: string; lemma: string; translit: string; count: number; top: string; why: 'lemma' | 'rendering' | 'id' }

/** Find lexicon words by Greek/Hebrew lemma, transliteration, or English rendering. */
export async function findWords(q: string, limit = 8): Promise<WordHit[]> {
  const query = q.trim();
  if (!query || query.length < 2) return [];
  const [lex, meta] = await Promise.all([getLexicon(), getWordMeta()]);
  const id = normalizeStrongs(query);
  const mk = (i: string, why: WordHit['why']): WordHit => ({ id: i, lemma: lex[i]?.lemma ?? '', translit: lex[i]?.translit ?? '', count: meta.w[i]?.[0] ?? 0, top: meta.w[i]?.[1] ?? '', why });
  if (id) return lex[id] ? [mk(id, 'id')] : [];
  const fq = fold(query);
  const isOrig = /[Ͱ-Ͽἀ-῿֐-׿]/.test(query);
  const lemmaHits: WordHit[] = [];
  const glossHits: WordHit[] = [];
  const word = query.toLowerCase();
  // "love" also matches "loves", "loved", "loving"; a phrase must match a whole rendering.
  const hit = (g: string) => g === word || (!word.includes(' ') && g.split(' ').some((t) => t === word || (word.length >= 3 && t.startsWith(word) && t.length <= word.length + 3) || (word.length >= 4 && t.startsWith(word.slice(0, -1)) && t.length <= word.length + 2)));
  for (const [i, e] of Object.entries(lex)) {
    const c = meta.w[i]?.[0] ?? 0;
    if (!c) continue;
    const fl = fold(e.lemma), ft = fold(e.translit), fp = fold(e.pron);
    if (fl === fq || ft === fq || fp === fq || (fq.length >= 3 && (fl.startsWith(fq) || ft.startsWith(fq)))) lemmaHits.push(mk(i, 'lemma'));
    else if (!isOrig && meta.w[i][1].toLowerCase().split('|').some(hit)) glossHits.push(mk(i, 'rendering'));
  }
  const score = (h: WordHit) => (fold(h.lemma) === fq || fold(h.translit) === fq ? 1e6 : 0) + h.count;
  lemmaHits.sort((a, b) => score(b) - score(a));
  // Rank by how much of the word's use is this rendering: the first listed rendering counts most.
  const gscore = (h: WordHit) => {
    const idx = h.top.toLowerCase().split('|').findIndex(hit);
    return (4 - idx) * 1e5 + h.count;
  };
  glossHits.sort((a, b) => gscore(b) - gscore(a));
  return [...lemmaHits, ...glossHits].slice(0, limit);
}
