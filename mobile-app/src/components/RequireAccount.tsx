import React from 'react';
import { Empty } from './ui';
import { useApp } from '../context/AppContext';
import { useRootNavigation } from '../navigation/useRootNavigation';
export default function RequireAccount() {
  const { tr } = useApp();
  const nav = useRootNavigation();
  return (
    <Empty
      icon="person-circle-outline"
      title={tr('Sign in to continue', 'ಮುಂದುವರಿಯಲು ಲಾಗಿನ್ ಮಾಡಿ')}
      note={tr(
        'Your account keeps your reservations and profile together.',
        'ನಿಮ್ಮ ಬುಕ್ಕಿಂಗ್‌ಗಳು ಮತ್ತು ವಿವರಗಳನ್ನು ನಿಮ್ಮ ಖಾತೆ ಸುರಕ್ಷಿತವಾಗಿ ಇಡುತ್ತದೆ.',
      )}
      action={tr('Sign in / Register', 'ಲಾಗಿನ್ / ನೋಂದಣಿ')}
      onPress={() => nav.navigate('Welcome')}
    />
  );
}
