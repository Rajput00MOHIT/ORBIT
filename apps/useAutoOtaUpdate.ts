import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Updates from 'expo-updates';

let checking = false;

/**
 * Automatically checks, downloads, and applies EAS Over-the-Air (OTA) updates
 * when the app launches or returns to the foreground.
 *
 * No-ops safely in development builds, web, or offline environments so app
 * startup is never blocked or crashed.
 */
export function useAutoOtaUpdate(): void {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;

    let active = true;

    async function checkAndApply() {
      if (checking) return;
      checking = true;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!active || !result.isAvailable) return;
        const fetched = await Updates.fetchUpdateAsync();
        if (!active || !fetched.isNew) return;
        await Updates.reloadAsync();
      } catch {
        // Offline or transient CDN error: continue smoothly with cached bundle.
      } finally {
        checking = false;
      }
    }

    void checkAndApply();

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        void checkAndApply();
      }
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
}
