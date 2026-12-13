// Approximate composition dates for each book (negative = BC), index = canonical book order.
// Same tables as the "Scripture Web" animation (traditional dates revised 2026-12-12 so each
// falls within the traditional author's lifetime). Both views are approximate and debated.
export type Dating = 'trad' | 'crit';

export const DATES: Record<Dating, number[]> = {
  trad: [
    -1440, -1430, -1430, -1410, -1406, -1390, -1050, -1020, -1010, -970, -560, -560, -430, -430, -450, -430, -460, -1420, -1000, -950,
    -935, -960, -700, -580, -586, -570, -535, -750, -835, -760, -845, -760, -700, -650, -605, -630, -520, -518, -430,
    50, 58, 60, 90, 62, 57, 55, 56, 49, 61, 62, 61, 51, 51, 63, 67, 63, 61, 68, 45, 64, 67, 92, 92, 92, 68, 95,
  ],
  crit: [
    -500, -500, -500, -500, -620, -560, -560, -450, -560, -560, -560, -560, -350, -350, -400, -400, -350, -450, -400, -450,
    -250, -350, -540, -580, -580, -570, -165, -740, -400, -760, -550, -400, -700, -620, -600, -630, -520, -518, -460,
    85, 70, 85, 95, 90, 57, 54, 56, 53, 90, 55, 80, 50, 85, 105, 105, 105, 55, 85, 90, 85, 120, 100, 100, 100, 100, 95,
  ],
};

export const DATING_LABEL: Record<Dating, string> = { trad: 'Traditional', crit: 'Critical scholarship' };

export const fmtYear = (y: number) => (y < 0 ? `c. ${-y} BC` : `c. AD ${y}`);

/** Books sorted by date (ties keep canonical order). */
export const writtenOrder = (d: Dating) => [...Array(66).keys()].sort((a, b) => DATES[d][a] - DATES[d][b] || a - b);
