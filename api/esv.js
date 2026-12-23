// Vercel function used by the hosted web app: forwards ESV passage text and search
// requests to api.esv.org with the user's own key (the ESV API does not allow calls
// straight from a browser page). Nothing is stored. The desktop app calls the API directly.
const ALLOWED = new Set(['text', 'search']);

export async function GET(request) {
  const url = new URL(request.url);
  const endpoint = url.searchParams.get('endpoint');
  const auth = request.headers.get('authorization') ?? '';
  if (!ALLOWED.has(endpoint)) return json({ error: 'Bad endpoint' }, 400);
  if (!/^Token [0-9a-f]{20,64}$/i.test(auth)) return json({ error: 'Missing or malformed ESV API key' }, 401);
  const target = new URL(`https://api.esv.org/v3/passage/${endpoint}/`);
  for (const [k, v] of url.searchParams) if (k !== 'endpoint') target.searchParams.set(k, v);
  const res = await fetch(target, { headers: { Authorization: auth } });
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function json(body, status) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
