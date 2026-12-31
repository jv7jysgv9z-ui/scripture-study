import { useEffect, useState } from 'react';
import { accountsAvailable, deleteAccount, sendCode, signOut, useAccount, verifyCode } from '../lib/sync/account';
import { forgetAccount, syncNow, useSyncStatus } from '../lib/sync/engine';
import { summarize, useUserData } from '../lib/userdata';

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;

/** Settings → Account: optional sign-in to sync the notebook across devices. */
export function AccountPanel({ onPrivacy }: { onPrivacy?: () => void } = {}) {
  const acct = useAccount();
  if (!accountsAvailable()) {
    return (
      <div style={{ lineHeight: 1.6 }}>
        <p>Signing in isn’t available in this copy of the app. Everything works without an account; your notebook stays on this device and you can move it with <strong>Notebook → Backup</strong>.</p>
      </div>
    );
  }
  if (acct.loading) return <p className="muted"><span className="spinner" /> Checking sign-in…</p>;
  return acct.user ? <SignedIn email={acct.user.email} uid={acct.user.id} onPrivacy={onPrivacy} /> : <SignIn onPrivacy={onPrivacy} />;
}

function SignIn({ onPrivacy }: { onPrivacy?: () => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null); setInfo(null);
    try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); }
    setBusy(false);
  };
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <div style={{ lineHeight: 1.6, maxWidth: 560 }}>
      <h3>Sync across your devices (optional)</h3>
      <p className="muted">
        Sign in to keep your highlights, notes, bookmarks and outlines the same on your computer, phone and tablet.
        You don’t need an account to use the app. There’s no password: we email you a code each time you sign in on a new device.
      </p>
      {!sent ? (
        <form className="row" style={{ flexWrap: 'wrap', gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (validEmail) void run(async () => { await sendCode(email); setSent(true); }); }}>
          <label className="grow" style={{ minWidth: 240 }}>
            <span className="sr-only">Email address</span>
            <input type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} style={{ width: '100%' }} aria-label="Email address" />
          </label>
          <button className="btn primary" type="submit" disabled={busy || !validEmail}>{busy ? 'Sending…' : 'Email me a code'}</button>
        </form>
      ) : (
        <>
          <p>We sent a sign-in code to <strong>{email.trim()}</strong>. It can take a minute to arrive; check spam too.</p>
          <form className="row" style={{ flexWrap: 'wrap', gap: 8 }} onSubmit={(e) => { e.preventDefault(); void run(() => verifyCode(email, code)); }}>
            <input
              autoFocus inputMode="numeric" autoComplete="one-time-code" placeholder="Code from the email" aria-label="Code from the email"
              value={code} onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))} style={{ width: 200, letterSpacing: 3 }}
            />
            <button className="btn primary" type="submit" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
          </form>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button className="btn small ghost" disabled={busy} onClick={() => run(async () => { await sendCode(email); setInfo('New code sent.'); })}>Send a new code</button>
            <button className="btn small ghost" disabled={busy} onClick={() => { setSent(false); setCode(''); setErr(null); }}>Use a different email</button>
          </div>
        </>
      )}
      {info && <p className="muted" role="status">{info}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <p className="muted small" style={{ marginTop: 16 }}>
        If this device already has notes or highlights, they are added to your account when you sign in, not replaced.
        We store only your email and the notebook items you sync, and you can delete them at any time here.{' '}
        {onPrivacy && <button className="linkish" onClick={onPrivacy}>Privacy policy</button>}
      </p>
    </div>
  );
}

function SignedIn({ email, uid, onPrivacy }: { email: string; uid: string; onPrivacy?: () => void }) {
  const st = useSyncStatus();
  const counts = summarize(useUserData());
  const [, tick] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const line =
    st.state === 'syncing' ? 'Syncing…'
      : st.state === 'offline' ? 'Offline. Changes are saved on this device and will sync when you’re back online.'
        : st.state === 'error' ? `Sync problem: ${st.error ?? 'unknown error'}. It will try again shortly.`
          : st.lastSynced ? `Up to date · last synced ${ago(st.lastSynced)}` : 'Waiting to sync…';

  return (
    <div style={{ lineHeight: 1.6, maxWidth: 560 }}>
      <h3>Signed in</h3>
      <p>Signed in as <strong>{email}</strong>.</p>
      <p className={st.state === 'error' ? 'err' : 'muted'} role="status">
        {st.state === 'syncing' && <span className="spinner" style={{ width: 10, height: 10, marginRight: 6, verticalAlign: -1 }} />}
        {line}
      </p>
      <p className="muted small">
        Syncing {n(counts.highlights, 'highlight')}, {n(counts.notes, 'note')}, {n(counts.bookmarks, 'bookmark')} and {n(counts.outlines, 'outline')}.
        Changes reach your other devices within a few seconds of being made, and whenever you open the app there.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" disabled={st.state === 'syncing'} onClick={() => void syncNow()}>Sync now</button>
        <button className="btn ghost" onClick={() => void signOut()}>Sign out</button>
      </div>
      <p className="muted small">Signing out keeps your notebook on this device; it just stops syncing.</p>

      <h3 style={{ marginTop: 24 }}>Delete account</h3>
      {!confirmDelete ? (
        <button className="btn small ghost" onClick={() => setConfirmDelete(true)}>Delete my account…</button>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>This deletes your account and every synced item from the server. Your notebook on this device stays.</span>
          <button className="btn small danger" disabled={busy} onClick={async () => {
            setBusy(true); setErr(null);
            try { await deleteAccount(); forgetAccount(uid); } catch (e) { setErr(String((e as Error).message ?? e)); }
            setBusy(false);
          }}>{busy ? 'Deleting…' : 'Yes, delete it'}</button>
          <button className="btn small ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {onPrivacy && <p className="muted small" style={{ marginTop: 16 }}><button className="linkish" onClick={onPrivacy}>Privacy policy</button></p>}
    </div>
  );
}
