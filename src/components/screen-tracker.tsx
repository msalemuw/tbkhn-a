import { useGlobalSearchParams, useSegments } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { currentScreen, flushEvents, restoreEvents, setCurrentScreen, track } from '@/lib/track';

/** Draws nothing. Records which screen is open and for how long, when the app is opened, and where it was left (where people stop). */
export function ScreenTracker() {
  const segments = useSegments();
  const params = useGlobalSearchParams<{ id?: string }>();
  const name = '/' + segments.filter((s) => !s.startsWith('(')).join('/');
  const id = typeof params.id === 'string' ? params.id : undefined;
  const since = useRef(0);
  const idRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const prev = currentScreen();
    const now = Date.now();
    if (prev && prev !== name && since.current) track('screen_leave', { screen: prev, id: idRef.current, ms: now - since.current });
    if (prev !== name) track('screen_view', { screen: name, id });
    setCurrentScreen(name);
    idRef.current = id;
    since.current = now;
  }, [name, id]);

  useEffect(() => {
    // Events kept on the phone from an earlier run (no signal, app closed) go out now.
    void restoreEvents();
    track('app_open');
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background' || s === 'inactive') {
        if (since.current) track('screen_leave', { screen: currentScreen(), id: idRef.current, ms: Date.now() - since.current });
        track('app_background', { screen: currentScreen(), id: idRef.current });
        void flushEvents();
      } else if (s === 'active') {
        since.current = Date.now();
        track('app_open');
        void flushEvents();
      }
    });
    return () => sub.remove();
  }, []);

  return null;
}
