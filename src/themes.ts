export interface Theme {
  id: string;
  name: string;
  blurb: string;
  vars: Record<string, string>;
}
const t = (id: string, name: string, blurb: string, v: [string, string, string, string, string, string, string, string, string, string]): Theme => ({
  id, name, blurb,
  vars: {
    '--bg': v[0], '--surface': v[1], '--surface-2': v[2], '--border': v[3], '--text': v[4],
    '--muted': v[5], '--accent': v[6], '--accent-contrast': v[7], '--highlight': v[8], '--verse-num': v[9],
  },
});
//                                   bg         surface    surface-2  border     text       muted      accent     on-accent  highlight            verse-num
export const THEMES: Theme[] = [
  t('light', 'Daylight', 'Clean and bright', ['#f7f7f5', '#ffffff', '#efefec', '#dedcd6', '#1d1d1f', '#6b6a66', '#2f5fd0', '#ffffff', 'rgba(47,95,208,.10)', '#2f5fd0']),
  t('dark', 'Dusk', 'Easy on the eyes at night', ['#15171c', '#1c1f26', '#252932', '#2f3440', '#e6e8ee', '#9298a6', '#7aa2ff', '#0d1220', 'rgba(122,162,255,.14)', '#7aa2ff']),
  t('parchment', 'Parchment', 'Warm sepia, like an old study Bible', ['#f1e7d0', '#f8f0dc', '#eadcbc', '#d8c69f', '#3b2f1e', '#7a6648', '#9a4a1c', '#fff8ea', 'rgba(154,74,28,.12)', '#9a4a1c']),
  t('oled', 'Midnight', 'True black for OLED screens', ['#000000', '#0a0a0a', '#141414', '#222222', '#d9d9d9', '#808080', '#e0b04a', '#000000', 'rgba(224,176,74,.15)', '#e0b04a']),
  t('contrast', 'High Contrast', 'Maximum legibility', ['#000000', '#000000', '#111111', '#ffffff', '#ffffff', '#ffff00', '#00ffff', '#000000', 'rgba(255,255,0,.25)', '#ffff00']),
  t('nord', 'Glacier', 'Cool arctic slate', ['#2e3440', '#353c4a', '#3b4252', '#4c566a', '#eceff4', '#a3adbf', '#88c0d0', '#1f242d', 'rgba(136,192,208,.16)', '#88c0d0']),
  t('olive', 'Olive Grove', 'Earthy greens of Gethsemane', ['#1b1f17', '#22281d', '#2b3324', '#3a4430', '#e8e6d6', '#a3a68c', '#b5c867', '#161a10', 'rgba(181,200,103,.15)', '#b5c867']),
  t('royal', 'Royal', 'Deep purple and gold', ['#1a1325', '#22192f', '#2c213c', '#3c2e52', '#efe8f7', '#a898bd', '#e3b65b', '#1a1325', 'rgba(227,182,91,.15)', '#e3b65b']),
];
export const applyTheme = (id: string) => {
  const th = THEMES.find((x) => x.id === id) ?? THEMES[1];
  const root = document.documentElement;
  for (const [k, v] of Object.entries(th.vars)) root.style.setProperty(k, v);
  root.dataset.theme = th.id;
  // Phone browsers tint the status bar and window chrome with this color.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', th.vars['--surface']);
};
