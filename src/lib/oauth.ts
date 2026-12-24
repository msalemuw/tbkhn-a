import { Platform } from 'react-native';

import { t } from '@/lib/i18n';
import { logFunnel } from '@/lib/funnel';
import { supabase } from '@/lib/supabase';

// Google and Apple sign-in (launch sign-in, section 13). Both hand Supabase an ID token. The native
// modules are loaded when used, so Expo Go and the web build still start without them.

export type OAuthMethod = 'google' | 'apple';
export type OAuthResult = { ok: true; userId: string } | { ok: false; cancelled?: boolean; message: string };

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

/** Phone code sign-in (WhatsApp) stays off until a real WhatsApp number is set up. */
export const PHONE_SIGNIN = process.env.EXPO_PUBLIC_PHONE_SIGNIN === '1';
/** Google needs its client ID from Google Cloud; until then the button stays hidden. */
export const GOOGLE_SIGNIN = Platform.OS !== 'web' && Boolean(GOOGLE_WEB_CLIENT_ID);
/** Apple sign-in is iOS only, and App Store rules require it next to Google. */
export const APPLE_SIGNIN = Platform.OS === 'ios';

const FAILED = t('We couldn’t sign you in. Check your connection and try again.');

// A sign-in that stops before the server is reached (the person cancelled, or Apple's or Google's own screen failed) used to leave no trace.
// Logged on the same step as the tap, with the same `result` prop as the server check below, so counts of taps with no result can be split.
function logStopped(method: OAuthMethod, started: number, result: 'cancelled' | 'error', stage: string, e?: unknown) {
  const code = (e as { code?: unknown } | undefined)?.code;
  // The words of the native error (cut short, no personal data) so a failure code can be told apart from a config problem.
  const raw = (e as { message?: unknown } | undefined)?.message;
  const detail = result === 'error' && typeof raw === 'string' ? raw.slice(0, 200) : undefined;
  logFunnel('signup_method_chosen', { method, result, stage, ...(detail ? { detail } : {}) }, { latencyMs: Date.now() - started, errorCode: result === 'error' ? String(code ?? 'unknown') : undefined });
}

async function finish(method: OAuthMethod, started: number, token: string, nonce?: string, fullName?: string): Promise<OAuthResult> {
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: method, token, nonce });
  logFunnel(
    'signup_method_chosen',
    { method, result: error ? 'error' : 'ok', stage: 'server' },
    { latencyMs: Date.now() - started, errorCode: error?.code, userRef: data.user?.id },
  );
  if (error || !data.user) return { ok: false, message: FAILED };
  // Apple only shares the name the first time; keep it so the profile step can prefill it.
  if (fullName) await supabase.auth.updateUser({ data: { full_name: fullName } });
  return { ok: true, userId: data.user.id };
}

export async function signInWithGoogle(): Promise<OAuthResult> {
  if (!GOOGLE_SIGNIN) return { ok: false, message: t('Google sign-in isn’t available yet.') };
  const started = Date.now();
  try {
    const { GoogleSignin } = await import('@react-native-google-signin/google-signin');
    GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await GoogleSignin.signIn();
    if (res.type !== 'success') {
      logStopped('google', started, 'cancelled', 'native');
      return { ok: false, cancelled: true, message: '' };
    }
    const token = res.data.idToken;
    if (!token) {
      logStopped('google', started, 'error', 'no_token');
      return { ok: false, message: FAILED };
    }
    return await finish('google', started, token);
  } catch (e) {
    logStopped('google', started, 'error', 'native', e);
    return { ok: false, message: FAILED };
  }
}

export async function signInWithApple(): Promise<OAuthResult> {
  if (!APPLE_SIGNIN) return { ok: false, message: t('Apple sign-in isn’t available on this device.') };
  const started = Date.now();
  try {
    const Apple = await import('expo-apple-authentication');
    const Crypto = await import('expo-crypto');
    // Apple gets the hash of a random value; Supabase checks the original against the token.
    const nonce = Crypto.randomUUID();
    const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
    const credential = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!credential.identityToken) {
      logStopped('apple', started, 'error', 'no_token');
      return { ok: false, message: FAILED };
    }
    const fullName = credential.fullName ? Apple.formatFullName(credential.fullName) : undefined;
    return await finish('apple', started, credential.identityToken, nonce, fullName || undefined);
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') {
      logStopped('apple', started, 'cancelled', 'native');
      return { ok: false, cancelled: true, message: '' };
    }
    logStopped('apple', started, 'error', 'native', e);
    return { ok: false, message: FAILED };
  }
}

/**
 * Email and password sign-in for the store reviewers' demo account only. It never creates an account: the demo user is
 * added by hand in Supabase, so nobody else can use it. Stores need a login that works without a personal Google or Apple account.
 */
export async function signInWithEmail(email: string, password: string): Promise<OAuthResult> {
  const started = Date.now();
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  logFunnel('signup_method_chosen', { method: 'review_password', result: error ? 'error' : 'ok' }, { latencyMs: Date.now() - started, errorCode: error?.code, userRef: data.user?.id });
  if (error || !data.user) return { ok: false, message: t('That email or password isn’t right.') };
  return { ok: true, userId: data.user.id };
}

/**
 * Where a member goes right after signing in: home once the sign-up is finished (a username from step 1 and an area
 * from step 2), otherwise back to the profile screen, which opens on the step they still need.
 */
export async function routeAfterSignIn(): Promise<'/home' | '/sign-up/profile'> {
  const { data } = await supabase.rpc('my_profile');
  const p = data as { username: string | null; area: string | null } | null;
  return p?.username && p?.area ? '/home' : '/sign-up/profile';
}
