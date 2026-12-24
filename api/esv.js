// Vercel function used by the hosted web app: forwards ESV passage text and search
// requests to api.esv.org with the user's own key (the ESV API does not allow calls
// straight from a browser page). Nothing is stored. The desktop app calls the API directly.
//
// Guards, so the function can't be used as a free relay by other sites or scripts and
// run up the hosting account's function usage:
//  - only requests from this site's own pages are accepted (Sec-Fetch-Site / Origin / Referer)
//  - each visitor (IP) gets at most RATE_MAX calls per RATE_WINDOW_MS on a warm instance
//  - only the ESV parameters the app uses are forwarded, with a short query
//  - the call to api.esv.org gives up after UPSTREAM_TIMEOUT_MS
const ALLOWED = new Set(['text', 'search']);
const PARAMS = new Set([
  'q', 'page', 'page-size',
  'include-passage-references', 'include-verse-numbers', 'include-first-verse-numbers',
  'include-footnotes', 'include-headings', 'include-short-copyright', 'include-copyright',
  'indent-paragraphs', 'indent-poetry',
]);
const MAX_Q = 200;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 120;
const UPSTREAM_TIMEOUT_MS = 8_000;

const hits = new Map(); // ip -> { start, count }

export async function GET(request) {
  const url = new URL(request.url);
  if (!sameSite(request, url)) return json({ error: 'This endpoint only serves the Scripture Study web app' }, 403);

  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return json({ error: 'Too many ESV requests. Wait a minute and try again.' }, 429, { 'retry-after': '60' });

  const endpoint = url.searchParams.get('endpoint');
  const auth = request.headers.get('authorization') ?? '';
  if (!ALLOWED.has(endpoint)) return json({ error: 'Bad endpoint' }, 400);
  if (!/^Token [0-9a-f]{20,64}$/i.test(auth)) return json({ error: 'Missing or malformed ESV API key' }, 401);

  const target = new URL(`https://api.esv.org/v3/passage/${endpoint}/`);
  for (const [k, v] of url.searchParams) {
    if (!PARAMS.has(k)) continue;
    if (v.length > MAX_Q) return json({ error: 'Query too long' }, 400);
    target.searchParams.set(k, v);
  }
  if (!target.searchParams.get('q')) return json({ error: 'Missing q' }, 400);

  let res;
  try {
    res = await fetch(target, { headers: { Authorization: auth }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch {
    return json({ error: 'The ESV API did not answer in time' }, 504);
  }
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** True when the request comes from a page on this same site. */
function sameSite(request, url) {
  const h = request.headers;
  const fetchSite = h.get('sec-fetch-site');
  // Modern browsers always send this; "none" would be someone typing the URL in the address bar.
  if (fetchSite) return fetchSite === 'same-origin';
  // Older browsers: fall back to Origin, then Referer. A request with neither is a script, not the app.
  const from = h.get('origin') || h.get('referer');
  if (!from) return false;
  try {
    return new URL(from).host === url.host;
  } catch {
    return false;
  }
}

/** Fixed-window counter per IP. Kept in memory, so it covers one warm instance; that is enough
 *  to stop one client hammering the function in a loop. */
function limited(ip) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > RATE_WINDOW_MS) hits.delete(k);
  const e = hits.get(ip);
  if (!e || now - e.start > RATE_WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  return ++e.count > RATE_MAX;
}

function json(body, status, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}
