// Listen mode: reads a chapter aloud with the device's built-in voices (Web Speech API) and reports which
// verse is being read, so the text view can highlight it. Works offline with the system voices, costs nothing
// and needs no server. One reader for the whole app; the view that started it "owns" it.
import { useSyncExternalStore } from 'react';
import { BOOKS } from './data';
import { getChapter } from './translations';
import { loadSetting, saveSetting } from './store';

export type ListenStatus = 'idle' | 'loading' | 'playing' | 'paused';
export interface ListenState {
  status: ListenStatus;
  owner: string;
  tid: string;
  b: number;
  c: number;
  /** Verse being read (1-based); 0 while the chapter heading is read. */
  v: number;
  error: string;
}
export interface ListenPrefs {
  /** voiceURI of the chosen voice ('' = the device default English voice). */
  voice: string;
  rate: number;
  /** Carry on into the next chapter when one ends. */
  continuous: boolean;
}

const IDLE: ListenState = { status: 'idle', owner: '', tid: '', b: 0, c: 1, v: 0, error: '' };
let state: ListenState = IDLE;
let prefs: ListenPrefs = { voice: '', rate: 1, continuous: true, ...loadSetting<Partial<ListenPrefs>>('listen', {}) };
let verses: string[] = [];
let onAdvance: ((b: number, c: number) => void) | null = null;
// Bumped on every stop/jump so callbacks from cancelled utterances are ignored.
let gen = 0;
// Chrome drops the onend callback if the utterance object is garbage collected mid-speech; keep a reference.
let current: SpeechSynthesisUtterance | null = null;
const subs = new Set<() => void>();

function set(p: Partial<ListenState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

export function useListen(): ListenState {
  return useSyncExternalStore(subscribe, () => state, () => IDLE);
}
export function useListenPrefs(): ListenPrefs {
  return useSyncExternalStore(subscribe, () => prefs, () => prefs);
}
export function setListenPrefs(p: Partial<ListenPrefs>) {
  prefs = { ...prefs, ...p };
  saveSetting('listen', prefs);
  subs.forEach((f) => f());
  // A new voice or speed takes effect straight away: start the current verse again with it.
  if (('voice' in p || 'rate' in p) && state.status === 'playing') speakFrom(state.v);
}

// ---- voices ----
let voiceList: SpeechSynthesisVoice[] = [];
function refreshVoices() {
  voiceList = speechSupported() ? speechSynthesis.getVoices() : [];
  subs.forEach((f) => f());
}
if (speechSupported()) {
  refreshVoices();
  speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
}
/** All voices, English ones first. */
export function useVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(subscribe, () => voiceList, () => voiceList);
}
export function sortVoices(list: SpeechSynthesisVoice[]) {
  const en = (v: SpeechSynthesisVoice) => (v.lang.toLowerCase().startsWith('en') ? 0 : 1);
  return [...list].sort((a, b) => en(a) - en(b) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
}
function pickVoice(): SpeechSynthesisVoice | undefined {
  if (prefs.voice) {
    const v = voiceList.find((x) => x.voiceURI === prefs.voice);
    if (v) return v;
  }
  // Prefer the user's own English locale, then any local English voice, then any English voice.
  const nav = (navigator.language || 'en-US').toLowerCase();
  const en = voiceList.filter((v) => v.lang.toLowerCase().startsWith('en'));
  return (
    en.find((v) => v.lang.toLowerCase() === nav && v.default) ??
    en.find((v) => v.lang.toLowerCase() === nav && v.localService) ??
    en.find((v) => v.lang.toLowerCase() === nav) ??
    en.find((v) => v.localService) ??
    en[0]
  );
}

// ---- text ----
/** Strip marks a voice would read out literally (pilcrows, brackets, footnote symbols). */
export function speakable(t: string): string {
  return t
    .replace(/[¶†‡*§]/g, ' ')
    .replace(/[[\]{}⸂⸃⌜⌝]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
/**
 * Long utterances can be cut off silently in Chrome (about 15 seconds), so a verse is read in pieces
 * of up to ~200 characters, broken at sentence and clause punctuation.
 */
export function chunks(t: string, max = 200): string[] {
  const out: string[] = [];
  let rest = t;
  while (rest.length > max) {
    const slice = rest.slice(0, max);
    let cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '), slice.lastIndexOf('; '), slice.lastIndexOf(': '));
    if (cut < max / 3) cut = Math.max(slice.lastIndexOf(', '), cut);
    if (cut < max / 3) cut = slice.lastIndexOf(' ');
    if (cut <= 0) cut = max - 1;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}
const heading = (b: number, c: number) => {
  const book = BOOKS[b];
  if (book.chapters === 1) return `${book.name}.`;
  return book.name === 'Psalms' ? `Psalm ${c}.` : `${book.name}, chapter ${c}.`;
};

// ---- playback ----
function say(parts: string[], g: number, done: () => void) {
  if (g !== gen) return;
  if (!parts.length) { done(); return; }
  const u = new SpeechSynthesisUtterance(parts[0]);
  const voice = pickVoice();
  if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-US';
  u.rate = prefs.rate;
  u.onend = () => { if (g === gen) say(parts.slice(1), g, done); };
  u.onerror = (e) => {
    if (g !== gen) return;
    // 'interrupted'/'canceled' come from our own cancel(); anything else is a real failure.
    if (e.error === 'interrupted' || e.error === 'canceled') return;
    if (e.error === 'not-allowed') set({ status: 'paused', error: 'Press play to start reading.' });
    else set({ status: 'idle', error: `The voice stopped (${e.error}).` });
  };
  current = u;
  speechSynthesis.speak(u);
}

/** Read from verse v (0 = the chapter heading first) to the end of the chapter, then carry on. */
function speakFrom(v: number) {
  const g = ++gen;
  speechSynthesis.cancel();
  set({ status: 'playing', v, error: '' });
  if (v === 0) {
    say([heading(state.b, state.c)], g, () => speakFrom(1));
    return;
  }
  if (v > verses.length) { chapterEnded(g); return; }
  const text = speakable(verses[v - 1] ?? '');
  // Verses missing from a translation's base text are skipped.
  say(text ? chunks(text) : [], g, () => {
    if (g !== gen) return;
    if (v < verses.length) speakFrom(v + 1);
    else chapterEnded(g);
  });
}

async function chapterEnded(g: number) {
  if (g !== gen) return;
  const { b, c, tid } = state;
  const last = b === 65 && c === BOOKS[65].chapters;
  if (!prefs.continuous || last) { stopListening(); return; }
  const nb = c < BOOKS[b].chapters ? b : b + 1;
  const nc = c < BOOKS[b].chapters ? c + 1 : 1;
  if (!(await load(tid, nb, nc, g, true))) return;
  speakFrom(0);
}

/**
 * Fetch a chapter's text. The state's passage only changes once the text is in. When `advance` is set the
 * view is moved there in the same tick, so a view never sees its passage differ from the reader's and stops it.
 */
async function load(tid: string, b: number, c: number, g: number, advance = false): Promise<boolean> {
  set({ status: 'loading', error: '' });
  try {
    const vs = await getChapter(tid, b, c);
    if (g !== gen) return false;
    verses = vs;
    if (advance) onAdvance?.(b, c);
    set({ tid, b, c, v: 0 });
    return true;
  } catch (e) {
    if (g === gen) set({ status: 'idle', error: `Couldn't load ${heading(b, c).replace(/\.$/, '')}: ${(e as Error).message ?? e}` });
    return false;
  }
}

/**
 * Start reading. `from` is the verse to start at (omit to start with the chapter heading).
 * `advance` is called when reading moves on to the next chapter, so the view can follow.
 */
export async function startListening(opts: { owner: string; tid: string; b: number; c: number; from?: number; advance: (b: number, c: number) => void }) {
  if (!speechSupported()) { set({ ...IDLE, error: 'This browser has no built-in voices.' }); return; }
  const g = ++gen;
  speechSynthesis.cancel();
  onAdvance = opts.advance;
  set({ owner: opts.owner });
  if (!(await load(opts.tid, opts.b, opts.c, g))) return;
  speakFrom(opts.from && opts.from <= verses.length ? opts.from : 0);
}
export function pauseListening() {
  if (state.status !== 'playing' && state.status !== 'loading') return;
  // speechSynthesis.pause() is unreliable (Android cancels instead, Chrome can stall), so pausing stops
  // speech and resuming reads the current verse again from its start.
  gen++;
  speechSynthesis.cancel();
  set({ status: 'paused' });
}
export function resumeListening() {
  if (state.status === 'paused') speakFrom(state.v);
}
/** Jump to a verse of the chapter being read (0 = heading). */
export function jumpTo(v: number) {
  if (state.status === 'idle') return;
  speakFrom(Math.max(0, Math.min(v, verses.length)));
}
export function stopListening() {
  gen++;
  if (speechSupported()) speechSynthesis.cancel();
  current = null;
  onAdvance = null;
  set({ ...IDLE });
}
export const listenVerseCount = () => verses.length;
export const getListenState = () => state;

// Don't keep talking after the page goes away (closing a tab can leave speech running in some browsers).
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (state.status !== 'idle') stopListening(); });
