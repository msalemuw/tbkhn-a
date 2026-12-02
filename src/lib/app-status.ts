import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { supabase } from '@/lib/supabase';

/** What staff can switch from the admin website (Controls tab). */
export type AppStatus = {
  maintenance: boolean;
  maintenance_message: string | null;
  min_app_version: string;
  ordering_enabled: boolean;
  posting_enabled: boolean;
  /** Menu tab on/off; while off the tab shows `menu_message` instead of the dishes. */
  menu_enabled?: boolean;
  /** 'on' (dishes), 'off' (coming soon) or 'competition' (statistics and rankings). Older servers do not send it. */
  menu_mode?: 'on' | 'off' | 'competition';
  menu_message?: string | null;
  /** True when eaters pay tabkheen A (not the cook) and orders use a pickup code. */
  pay_through_app?: boolean;
};

/** True when `version` is older than `min` (1.0.9 < 1.0.10). An empty minimum allows every version. */
export function isOlderVersion(version: string, min: string): boolean {
  if (!min) return false;
  const a = version.split('.').map((n) => parseInt(n, 10) || 0);
  const b = min.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

export const installedVersion = Constants.expoConfig?.version ?? '0.0.0';

/** Reads the switches. A network or server problem returns null, so nobody is locked out by a failed check. */
export async function fetchAppStatus(): Promise<AppStatus | null> {
  try {
    const { data, error } = await supabase.rpc('app_status');
    if (error || !data) return null;
    return data as AppStatus;
  } catch {
    return null;
  }
}

/** The screen to show instead of the app, or null when the app can open. */
export function blockReason(status: AppStatus | null): { title: string; text: string } | null {
  if (!status) return null;
  if (status.maintenance) return { title: 'Back soon', text: status.maintenance_message || 'tabkheen A is being updated. Please try again in a little while.' };
  if (isOlderVersion(installedVersion, status.min_app_version)) {
    return { title: 'Please update', text: `This version of tabkheen A (${installedVersion}) is no longer supported. Update the app from the App Store or Google Play to continue.` };
  }
  return null;
}

export const MENU_CLOSED_FALLBACK = 'Today’s menu is coming soon. We are getting our cooks ready. Stay tuned!';

let cached: { at: number; status: Promise<AppStatus | null> } | null = null;

/** Shares one status read between all feed cards for 30 seconds. */
function recentStatus(): Promise<AppStatus | null> {
  if (!cached || Date.now() - cached.at > 30_000) cached = { at: Date.now(), status: fetchAppStatus() };
  return cached.status;
}

let lastMenuOff = true;

/** True while staff have the Menu switched off (also in competition mode): everything that only belongs to the menu stays hidden.
 *  Hidden until the first answer arrives so it never flashes; a failed check leaves the menu on, like the Menu tab. */
export function useMenuOff(): boolean {
  const [off, setOff] = useState(lastMenuOff);
  useEffect(() => {
    let live = true;
    recentStatus().then((s) => {
      lastMenuOff = !!s && s.menu_enabled === false;
      if (live) setOff(lastMenuOff);
    });
    return () => { live = false; };
  }, []);
  return off;
}

/** For screens that exist only for the menu and ordering (dish, orders, pickup spots): leaves to Home while the Menu is off or a competition is on. */
export function useLeaveWhenMenuOff(): boolean {
  const off = useMenuOff();
  useEffect(() => {
    if (off) router.replace('/home');
  }, [off]);
  return off;
}

/** True when new orders are paid to tabkheen A. A failed check shows the older person-to-person wording. */
export function usePayThroughApp(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    recentStatus().then((s) => live && setOn(!!s && s.pay_through_app === true));
    return () => { live = false; };
  }, []);
  return on;
}

/** The Menu tab's mode ('on', 'off' or 'competition'); refreshed every minute and when the app comes back to the front, so the tab changes without a restart. */
export function useMenuMode(): 'on' | 'off' | 'competition' {
  const [mode, setMode] = useState<'on' | 'off' | 'competition'>('on');
  useEffect(() => {
    let live = true;
    const read = () => fetchAppStatus().then((s) => live && s && setMode(s.menu_mode ?? (s.menu_enabled === false ? 'off' : 'on')));
    read();
    const id = setInterval(read, 60_000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && read());
    return () => { live = false; clearInterval(id); sub.remove(); };
  }, []);
  return mode;
}
