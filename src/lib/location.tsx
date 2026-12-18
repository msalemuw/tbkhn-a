import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { distanceMeters, type LatLng } from '@/lib/format';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/track';

/** Where the member is: always the phone's live GPS. Every distance is computed from it. There is no hand-picked location. */
export type Place = LatLng & { label: string };

const KEY = 'tabkheen.place';

type Ctx = {
  place: Place | null;
  ready: boolean;
};

/** A moved phone shorter than this is GPS noise, not a new place. */
const FOLLOW_METERS = 300;

const PlaceContext = createContext<Ctx>({ place: null, ready: false });

let askedLogged = false;

/** Current GPS position, asking for permission once. Null when denied or unavailable. `prompt: false` only uses a permission already given, so background callers never open a system dialog. */
export async function getMyLocation({ prompt = true }: { prompt?: boolean } = {}): Promise<LatLng | null> {
  try {
    const { granted } = prompt ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
    // Asking again after a refusal does not open a new dialog, so only a first answer is logged: the answer is recorded once per app start.
    if (prompt && !askedLogged) {
      askedLogged = true;
      track('permission', { value: 'location', props: { result: granted ? 'granted' : 'denied' } });
    }
    if (!granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
    const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

let lastReport = 0;

/**
 * The member's current GPS position, also saved as their last known position (at most every 2 minutes) so other
 * members' feeds can show a live distance. Null when permission is denied or the position is unavailable.
 */
export async function reportMyPosition(opts: { prompt?: boolean } = {}): Promise<LatLng | null> {
  const pos = await getMyLocation(opts);
  if (pos && Date.now() - lastReport > 120_000) {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (id) {
      lastReport = Date.now();
      // report_position stamps "when" on every call, so a phone that has not moved still counts as live.
      const { error } = await supabase.rpc('report_position', { p_lat: pos.lat, p_lng: pos.lng });
      if (error) {
        // Older database without report_position: plain update (stamps only when the point changed).
        const { error: e2 } = await supabase.from('profiles').update({ last_lat: pos.lat, last_lng: pos.lng }).eq('id', id);
        if (e2) lastReport = 0;
      }
    }
  }
  return pos;
}

/** A short place name for a point ("Sheikh Zayed"), or null when the geocoder has none. */
export async function placeName(at: LatLng): Promise<string | null> {
  try {
    const [r] = await Location.reverseGeocodeAsync({ latitude: at.lat, longitude: at.lng });
    if (!r) return null;
    return r.district || r.subregion || r.city || r.street || r.name || null;
  } catch {
    return null;
  }
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [place, setPlaceState] = useState<Place | null>(null);
  const [ready, setReady] = useState(false);
  // Read by the GPS follower, which outlives renders.
  const placeRef = useRef<Place | null>(null);
  // The system permission dialog is asked once per launch, and only once sign-up is finished: on Android a dialog
  // over the sign-up form closes the keyboard, and asking again every time the app comes back loops the dialog.
  const { profile } = useSession();
  const signedUp = !!profile?.username;
  const mayAsk = useRef(false);
  const asked = useRef(false);

  const apply = useCallback((p: Place) => {
    placeRef.current = p;
    setPlaceState(p);
    AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => {});
  }, []);

  /** Moves the place to where the phone is now. */
  const followGps = useCallback(async () => {
    const prompt = mayAsk.current && !asked.current;
    if (prompt) asked.current = true;
    const gps = await getMyLocation({ prompt });
    const cur = placeRef.current;
    if (!gps) return;
    if (cur && distanceMeters(cur, gps) < FOLLOW_METERS) return;
    const label = (await placeName(gps)) ?? cur?.label ?? '';
    apply({ ...gps, label });
  }, [apply]);

  // Start from the saved place; with none saved, from the phone's GPS. Then keep following the phone.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(KEY);
        const last = saved ? (JSON.parse(saved) as Place) : null;
        // The last live place is shown until the GPS answers (a spot hand-picked in an older version is ignored).
        if (last && !(last as Place & { manual?: boolean }).manual && live) {
          placeRef.current = last;
          setPlaceState(last);
        }
      } catch {}
      if (live) setReady(true);
      await followGps();
    })().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') followGps().catch(() => {});
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [followGps]);

  // Sign-up just finished: now it is fine to ask.
  useEffect(() => {
    mayAsk.current = signedUp;
    if (signedUp) followGps().catch(() => {});
  }, [signedUp, followGps]);

  const value = useMemo(() => ({ place, ready }), [place, ready]);
  return <PlaceContext.Provider value={value}>{children}</PlaceContext.Provider>;
}

export function usePlace(): Ctx {
  return useContext(PlaceContext);
}

/** For distance labels: the screens render without distances until (or unless) a position is known. */
export function useMyLocation(): LatLng | null {
  const { place } = usePlace();
  return place ? { lat: place.lat, lng: place.lng } : null;
}
