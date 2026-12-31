import { useEffect, useState } from 'react';

/** Shows public/privacy.html (the single source of the policy) inside the app, so it works
 *  offline and in the desktop app. The website also serves it as its own page at /privacy.html. */
export const PRIVACY_URL = 'https://scripture-study-nine.vercel.app/privacy.html';

export function PrivacyPolicy({ onBack }: { onBack: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(new URL('privacy.html', document.baseURI))
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then((text) => {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        const article = doc.getElementById('policy');
        if (!article) throw new Error('missing');
        article.querySelectorAll('script, style, iframe, object').forEach((n) => n.remove());
        article.querySelectorAll('[style]').forEach((n) => n.removeAttribute('style'));
        if (live) setHtml(article.innerHTML);
      })
      .catch(() => live && setErr(true));
    return () => { live = false; };
  }, []);
  return (
    <div className="privacy-policy" style={{ lineHeight: 1.6 }}>
      <button className="btn small ghost" onClick={onBack}>← Back</button>
      {err && (
        <p className="err" role="alert">
          The privacy policy couldn’t be loaded. Read it at <a href={PRIVACY_URL} target="_blank" rel="noreferrer">{PRIVACY_URL.replace('https://', '')}</a>.
        </p>
      )}
      {!html && !err && <p className="muted"><span className="spinner" /> Loading…</p>}
      {html && <div dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
}
