// Optional sign-in. The app works fully without it; signing in only adds sync of the
// notebook (and any other registered data) between a person's devices.
//
// The sync service is Supabase (hosted Postgres + Auth). Its URL and public key are
// baked in at build time from VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. When they
// are missing (a self-built copy, or before the service is set up) sign-in is hidden.
// The Supabase library is loaded only when someone signs in or already is signed in,
// so people who never sign in don't download it.
import { useSyncExternalStore } from 'react';
import type { SupabaseClient, Session } from '@supabase/supabase-js';
import { isDesktop } from '../offline';

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const KEY_ = ((import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined)?.trim() ?? '';
const AUTH_STORAGE_KEY = 'ss.auth';

/** True when this build has a sync service configured. */
export const accountsAvailable = () => !!(URL_ && KEY_);

export interface AccountState {
  /** Still finding out whether someone is signed in. */
  loading: boolean;
  user: { id: string; email: string } | null;
}
let account: AccountState = { loading: accountsAvailable(), user: null };
const listeners = new Set<() => void>();
function set(next: Partial<AccountState>) {
  account = { ...account, ...next };
  for (const l of listeners) l();
}
export const getAccount = () => account;
export const subscribeAccount = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useAccount() {
  return useSyncExternalStore(subscribeAccount, getAccount);
}

let clientPromise: Promise<SupabaseClient> | null = null;
export function client(): Promise<SupabaseClient> {
  if (!accountsAvailable()) return Promise.reject(new Error('Sign-in is not set up in this copy of the app.'));
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => {
    const c = createClient(URL_, KEY_, {
      auth: {
        storageKey: AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        // On the website, a sign-in link from the email lands back here and signs in.
        detectSessionInUrl: !isDesktop(),
      },
    });
    c.auth.onAuthStateChange((_e, session) => setFromSession(session));
    return c;
  });
  return clientPromise;
}

function setFromSession(session: Session | null) {
  const u = session?.user;
  const user = u ? { id: u.id, email: u.email ?? '' } : null;
  if (user?.id !== account.user?.id || user?.email !== account.user?.email || account.loading) set({ loading: false, user });
}

/** At startup: restore a saved sign-in without loading the library for people who never signed in. */
export async function initAccount() {
  if (!accountsAvailable()) return;
  const saved = (() => { try { return localStorage.getItem(AUTH_STORAGE_KEY); } catch { return null; } })();
  const fromLink = /[#&?](access_token|code|error_description)=/.test(location.hash + location.search);
  if (!saved && !fromLink) { set({ loading: false }); return; }
  try {
    const c = await client();
    const { data } = await c.auth.getSession();
    setFromSession(data.session);
    if (fromLink) history.replaceState(null, '', location.pathname);
  } catch {
    set({ loading: false });
  }
}

const friendly = (e: unknown) => {
  const m = String((e as { message?: string })?.message ?? e);
  if (/rate limit|too many|security purposes/i.test(m)) return 'Too many tries. Please wait a minute and try again.';
  if (/expired|invalid.*(otp|token)|token.*(invalid|expired)/i.test(m)) return 'That code is wrong or has expired. Check the newest email, or send a new code.';
  if (/failed to fetch|network/i.test(m)) return 'Can’t reach the sync service. Check your internet connection.';
  return m;
};

/** Step 1: email a one-time sign-in code (and link). Creates the account on first use. */
export async function sendCode(email: string) {
  const c = await client();
  const { error } = await c.auth.signInWithOtp({
    email: email.trim(),
    options: { shouldCreateUser: true, emailRedirectTo: isDesktop() ? undefined : location.origin + location.pathname },
  });
  if (error) throw new Error(friendly(error));
}

/** Step 2: check the code from the email. */
export async function verifyCode(email: string, code: string) {
  const c = await client();
  const { data, error } = await c.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s+/g, ''), type: 'email' });
  if (error) throw new Error(friendly(error));
  setFromSession(data.session);
}

export async function signOut() {
  const c = await client();
  await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
  setFromSession(null);
}

/** Delete the account and everything synced to it. Data on this device stays. */
export async function deleteAccount() {
  const c = await client();
  const { error } = await c.rpc('delete_my_account');
  if (error) throw new Error(friendly(error));
  await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
  setFromSession(null);
}
