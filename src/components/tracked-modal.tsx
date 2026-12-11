import { useEffect, useRef } from 'react';
import { Modal as RNModal, type ModalProps } from 'react-native';

import { track } from '@/lib/track';

/**
 * The app's pop-up sheet. Works like React Native's Modal and also records when the sheet opens and closes and how long it stayed open
 * ('screen_view' and 'screen_leave' with the sheet's name), so we know which sheets people use. Events from inside the sheet still
 * count against the screen underneath.
 */
export function Modal({ name, visible, ...rest }: ModalProps & { name: string }) {
  const since = useRef(0);
  useEffect(() => {
    if (visible) {
      since.current = Date.now();
      track('screen_view', { screen: `sheet:${name}`, type: 'sheet' });
      return () => track('screen_leave', { screen: `sheet:${name}`, type: 'sheet', ms: Date.now() - since.current });
    }
  }, [visible, name]);
  return <RNModal visible={visible} {...rest} />;
}
