import { useEffect, useState } from 'react';
import { formatRef, getInterlinear, getLexicon, type IWord } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { useApp } from '../state';

export function StudyPanel() {
  const { pos, sel, openSearch, openWordStudy } = useApp();
  const [strongs, setStrongs] = useState<string | null>(null);
  const isOT = pos.b < 39;
  const { val: words, err } = useAsync(async () => {
    if (!sel) return null;
    const book = await getInterlinear(pos.b);
    const title = sel === 1 ? book[`${pos.c}.0`] : undefined;
    return { title: title ?? null, words: book[`${pos.c}.${sel}`] ?? [] };
  }, [pos.b, pos.c, sel]);
  const { val: lex } = useAsync(() => getLexicon(), []);
  useEffect(() => setStrongs(null), [pos.b, pos.c, sel]);
  const entry = strongs && lex ? lex[strongs.split('+')[0]] : null;

  const renderWords = (ws: IWord[]) => (
    <div className={`il ${isOT ? 'rtl' : ''}`}>
      {ws.map((w, i) => (
        <button key={i} className={`word ${strongs === w[2] ? 'on' : ''}`} onClick={() => setStrongs(w[2])} onDoubleClick={() => w[2] && openWordStudy(w[2].split('+')[0])} title={`${w[3]} · double-click for a word study`}>
          <span className={`orig ${isOT ? 'heb' : 'grk'}`}>{w[0]}</span>
          <span className="tr">{w[1]}</span>
          <span className="gl">{w[4]}</span>
          <span className="st">{w[2]}</span>
        </button>
      ))}
    </div>
  );

  return (
    <aside aria-label="Interlinear and word study" className="side" style={{ width: 'min(440px, 32vw)' }}>
      <header>
        <h2>Interlinear & word study</h2>
        {sel && <span className="tag">{formatRef(pos.b, pos.c, sel, true)}</span>}
      </header>
      <div className="content">
        {!sel ? (
          <p className="muted">Click a verse to see the {isOT ? 'Hebrew' : 'Greek'} words behind it, with Strong's numbers. Click any word for its definition, then open a full word study.</p>
        ) : err ? (
          <p className="err">{err}</p>
        ) : !words ? (
          <p className="muted"><span className="spinner" /> Loading…</p>
        ) : (
          <>
            {words.title && (
              <>
                <div className="muted small" style={{ marginBottom: 6 }}>Psalm title</div>
                {renderWords(words.title)}
                <div style={{ height: 12 }} />
              </>
            )}
            {words.words.length ? renderWords(words.words) : <p className="muted">No original-language data for this verse.</p>}
            {entry && strongs ? (
              <div className="lex">
                <div className="row">
                  <span className={`lemma ${isOT ? 'heb' : 'grk'}`}>{entry.lemma}</span>
                  <span className="grow" />
                  <span className="tag">{strongs}</span>
                </div>
                <div className="muted">{entry.translit}{entry.pron ? ` · ${entry.pron}` : ''}</div>
                <dl>
                  {entry.def && (<><dt>Definition</dt><dd>{entry.def}</dd></>)}
                  {entry.kjv && (<><dt>KJV renderings</dt><dd>{entry.kjv}</dd></>)}
                  {entry.deriv && (<><dt>Derivation</dt><dd>{entry.deriv}</dd></>)}
                </dl>
                <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                  <button className="btn primary" onClick={() => openWordStudy(strongs.split('+')[0])}>
                    Word study
                  </button>
                  <button className="btn" onClick={() => openSearch(strongs.split('+')[0])}>
                    Find every use of {strongs.split('+')[0]}
                  </button>
                </div>
              </div>
            ) : strongs ? (
              <div className="lex muted">No lexicon entry for {strongs}.</div>
            ) : null}
            <p className="muted small" style={{ marginTop: 16 }}>
              {isOT ? 'Hebrew' : 'Greek'} text and glosses from STEPBible.org (Tyndale House Cambridge, CC BY 4.0). Strong's dictionary via Open Scriptures.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
