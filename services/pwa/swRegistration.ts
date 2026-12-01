import { registerSW } from 'virtual:pwa-register';

export interface SwUpdateState {
  updateAvailable: boolean;
  offlineReady: boolean;
}

const listeners = new Set<(state: SwUpdateState) => void>();
const state: SwUpdateState = {
  updateAvailable: false,
  offlineReady: false
};

let updateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

const notify = () => {
  for (const listener of listeners) {
    listener({ ...state });
  }
};

export const subscribeSwUpdateState = (listener: (state: SwUpdateState) => void): (() => void) => {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
};

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
// A page that was only just opened has no unsaved user input yet, so a
// reload for a fresh build is safe. Later updates wait for the user.
const AUTO_RELOAD_WINDOW_MS = 60 * 1000;
const pageLoadedAt = Date.now();

export const registerPwaServiceWorker = (): void => {
  if (typeof window === 'undefined') return;

  const hadController = Boolean(navigator.serviceWorker?.controller);
  let reloading = false;

  const reloadOnce = () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  };

  // skipWaiting/clientsClaim in sw.ts make a new worker take over at once;
  // the already-loaded JS is still the old build, so swap it for the new one.
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (!hadController) return; // first install, nothing stale to replace
    if (Date.now() - pageLoadedAt < AUTO_RELOAD_WINDOW_MS) {
      reloadOnce();
    } else {
      state.updateAvailable = true;
      notify();
    }
  });

  updateFn = registerSW({
    immediate: true,
    onOfflineReady() {
      state.offlineReady = true;
      notify();
    },
    onNeedRefresh() {
      state.updateAvailable = true;
      notify();
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        if (navigator.onLine) void registration.update().catch(() => undefined);
      };
      setInterval(check, UPDATE_CHECK_INTERVAL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    }
  });
};

export const applySwUpdate = async (): Promise<void> => {
  state.updateAvailable = false;
  notify();
  if (updateFn) {
    try {
      await updateFn(true);
    } catch {
      // fall through to a plain reload
    }
  }
  window.location.reload();
};
