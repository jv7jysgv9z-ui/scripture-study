import { useEffect, useState } from 'react';

/** Shows public/privacy.html or public/terms.html (the single source of each) inside the app, so
 *  they work offline and in the desktop app. The website also serves them as their own pages. */
const SITE = 'https://scripture-study-nine.vercel.app/';
export const PRIVACY_URL = SITE + 'privacy.html';
const PAGES = { privacy: { file: 'privacy.html', name: 'privacy policy' }, terms: { file: 'terms.html', name: 'terms of use' } };

export function PrivacyPolicy({ onBack, page = 'privacy' }: { onBack: () => void; page?: keyof typeof PAGES }) {
  const { file, name } = PAGES[page];
  const url = SITE + file;
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(new URL(file, document.baseURI))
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
  }, [file]);
  return (
    <div className="privacy-policy" style={{ lineHeight: 1.6 }}>
      <button className="btn small ghost" onClick={onBack}>← Back</button>
      {err && (
        <p className="err" role="alert">
          The {name} couldn’t be loaded. Read it at <a href={url} target="_blank" rel="noreferrer">{url.replace('https://', '')}</a>.
        </p>
      )}
      {!html && !err && <p className="muted"><span className="spinner" /> Loading…</p>}
      {html && <div dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
}
