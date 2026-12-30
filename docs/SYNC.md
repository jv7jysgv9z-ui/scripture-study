# Sign-in and sync

Signing in is optional. Without an account the app works exactly as before and keeps
everything on the device. With one, highlights, notes, bookmarks and outlines stay the
same on every device the person signs in on (website, phone, desktop app).

## How it works

- **Service:** [Supabase](https://supabase.com) (hosted Postgres with built-in sign-in).
  The app talks to it directly; there is no server code of ours to run or scale.
- **Sign-in:** email one-time code. No passwords to store or reset, and it works the same
  in the browser, the installed phone app and the Electron desktop app (no redirects).
  On the website, clicking the link in the email also signs in.
- **Data:** one row per item in `sync_records` (`kind`, `id`, JSON `data`, edit time,
  server sequence number). Row-level security means a signed-in person can read only
  their own rows; writes go through the `sync_push` function, which keeps whichever edit
  is newer. See `supabase/migrations/`.
- **Sync:** each device uploads only what changed since its last sync and downloads only
  rows newer than the last one it saw, so a sync costs the same whether someone has ten
  highlights or ten thousand. It runs a couple of seconds after a change, when the app
  is opened or comes back online, and every five minutes while it is open. Offline
  changes wait and go up later.
- **Conflicts:** per item, the most recent edit wins. Deleting an item on one device
  deletes it everywhere unless it was edited later somewhere else.
- **First sign-in on a device that already has notes:** they are added to the account,
  not replaced. If the same verse is highlighted differently in both, the account's
  colour is kept.
- **Code:** `src/lib/sync/account.ts` (sign-in), `src/lib/sync/engine.ts` (sync),
  `src/lib/sync/index.ts` (wires in the notebook), `src/components/AccountPanel.tsx`
  (Settings → Account). The Supabase library is loaded only for people who sign in.

### Syncing a new kind of data

Register it once at startup, for example reading-plan progress:

```ts
import { registerSyncKind } from './lib/sync';

registerSyncKind({
  kind: 'plan',                                   // never rename once shipped
  list: () => new Map(plans.map((p) => [p.id, { data: p, updated: p.updated }])),
  apply: (changes) => { /* data === null means deleted on another device */ },
  subscribe: (cb) => onPlansChanged(cb),
});
```

No database change is needed. Older versions of the app ignore kinds they don't know,
and fetch them once they are updated.

## Setting up the service (one time)

1. Create a project at [supabase.com](https://supabase.com/dashboard). Pick the region
   closest to most users.
2. **Database:** open *SQL Editor*, paste the contents of
   `supabase/migrations/20261230000000_sync.sql` and run it.
3. **Email sending:** Supabase's built-in email only sends 2 emails an hour, so connect
   an email service under *Authentication → Emails → SMTP Settings* (for example
   [Resend](https://resend.com/docs/send-with-supabase-smtp)). This needs a domain you
   can add DNS records to.
4. **Email template:** under *Authentication → Emails → Templates → Magic link*, make
   the email show the code, for example:

   ```html
   <h2>Your Scripture Study sign-in code</h2>
   <p>Enter this code in the app: <strong style="font-size:24px;letter-spacing:3px">{{ .Token }}</strong></p>
   <p>Or <a href="{{ .ConfirmationURL }}">sign in on the website</a>.</p>
   <p>If you didn't ask for this, you can ignore this email.</p>
   ```

   Use the same text for the *Confirm signup* template (first sign-in).
5. **URLs:** under *Authentication → URL Configuration*, set *Site URL* to the website
   (`https://scripture-study-nine.vercel.app`) and add it to *Redirect URLs*.
6. **Keys:** from *Project Settings → API*, copy the project URL and the `anon` /
   publishable key. Both are meant to be public.
   - **Vercel:** *Project → Settings → Environment Variables*: add `VITE_SUPABASE_URL`
     and `VITE_SUPABASE_ANON_KEY`, then redeploy.
   - **Desktop app builds:** GitHub *Settings → Secrets and variables → Actions →
     Variables*: add the same two names.
   - **Local development:** copy `.env.example` to `.env.local`.

The content security policy already allows `https://*.supabase.co` (`vercel.json`,
`electron/main.cjs`). If the project ever uses a custom domain, add it to both.

## Scale and limits

- Supabase Free: 50,000 monthly active users and 500 MB of database, but the project is
  paused after a week without activity. Pro ($25/month): 100,000 monthly active users,
  8 GB, never paused.
- A typical person's notebook is well under 100 KB, so 500 MB holds a few thousand
  heavy users and 8 GB tens of thousands.
- Built-in guards: 500 items per upload, 256 KB per item, 200,000 items per account,
  Supabase's per-IP limit on sign-in emails, and a 60-second wait between codes for the
  same address.
