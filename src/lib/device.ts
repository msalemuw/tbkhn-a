import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { lang } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

let lastReport = 0;

/** Saves the phone model, OS version, app version, language and time zone of the signed-in member (one private row, refreshed at most once an hour). */
export async function reportDevice(): Promise<void> {
  if (Date.now() - lastReport < 3_600_000) return;
  lastReport = Date.now();
  try {
    let locale = '';
    let tz = '';
    try {
      const o = Intl.DateTimeFormat().resolvedOptions();
      locale = o.locale ?? '';
      tz = o.timeZone ?? '';
    } catch {
      // Older engines: leave them empty.
    }
    const { error } = await supabase.rpc('report_device', {
      p_platform: Platform.OS,
      p_model: Device.modelName ?? '',
      p_os: Device.osVersion ?? '',
      p_app: Constants.expoConfig?.version ?? '',
      p_lang: lang,
      p_locale: locale,
      p_tz: tz,
    });
    if (error) lastReport = 0;
  } catch {
    lastReport = 0;
  }
}
