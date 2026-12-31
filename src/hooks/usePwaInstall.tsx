import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

export type InstallPromptResult = 'accepted' | 'dismissed' | 'ios' | 'manual';

interface PwaInstallContextValue {
  isInstalled: boolean;
  canShowInstall: boolean;
  canPrompt: boolean;
  isIOS: boolean;
  promptInstall: () => Promise<InstallPromptResult>;
}

const PwaInstallContext = createContext<PwaInstallContextValue | null>(null);

// Module-level slot catches early beforeinstallprompt events fired before React mounts.
let earlyDeferredPrompt: BeforeInstallPromptEvent | null = null;
let earlyAppInstalled = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    earlyDeferredPrompt = event as BeforeInstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    earlyAppInstalled = true;
    earlyDeferredPrompt = null;
  });
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as NavigatorWithStandalone;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function checkIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIOSDevice = /iphone|ipad|ipod/i.test(ua);
  const isIPadOS =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  return isIOSDevice || isIPadOS;
}

function checkIsInsidePreviewFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export const IOS_INSTALL_TIP = 'Tap Share → Add to Home Screen.';
export const MANUAL_INSTALL_TIP =
  'Tap the browser menu (⋮) → Install app or Add to Home screen.';

export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const [isInsidePreviewFrame] = useState<boolean>(() => checkIsInsidePreviewFrame());
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => earlyAppInstalled || checkIsStandalone()
  );
  const [canPrompt, setCanPrompt] = useState<boolean>(() => earlyDeferredPrompt !== null);
  const [isIOS] = useState<boolean>(() => checkIsIOS());
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(earlyDeferredPrompt);

  useEffect(() => {
    if (earlyAppInstalled || checkIsStandalone()) {
      setIsInstalled(true);
      deferredPromptRef.current = null;
      setCanPrompt(false);
    } else if (earlyDeferredPrompt) {
      deferredPromptRef.current = earlyDeferredPrompt;
      setCanPrompt(true);
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      earlyDeferredPrompt = promptEvent;
      deferredPromptRef.current = promptEvent;
      if (!checkIsStandalone()) {
        setCanPrompt(true);
      }
    };

    const handleAppInstalled = () => {
      earlyAppInstalled = true;
      earlyDeferredPrompt = null;
      deferredPromptRef.current = null;
      setCanPrompt(false);
      setIsInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        deferredPromptRef.current = null;
        earlyDeferredPrompt = null;
        setCanPrompt(false);
        setIsInstalled(true);
      }
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleDisplayModeChange);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<InstallPromptResult> => {
    const promptEvent = deferredPromptRef.current;
    if (promptEvent) {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      // Each beforeinstallprompt event can only be triggered once.
      deferredPromptRef.current = null;
      earlyDeferredPrompt = null;
      setCanPrompt(false);
      if (outcome === 'accepted') {
        earlyAppInstalled = true;
        setIsInstalled(true);
      }
      return outcome;
    }

    if (isIOS) {
      return 'ios';
    }

    return 'manual';
  }, [isIOS]);

  const canShowInstall = !isInsidePreviewFrame && !isInstalled;

  const value = useMemo(
    () => ({
      isInstalled,
      canShowInstall,
      canPrompt,
      isIOS,
      promptInstall,
    }),
    [isInstalled, canShowInstall, canPrompt, isIOS, promptInstall]
  );

  return (
    <PwaInstallContext.Provider value={value}>{children}</PwaInstallContext.Provider>
  );
}

export function usePwaInstall(): PwaInstallContextValue {
  const ctx = useContext(PwaInstallContext);
  if (!ctx) {
    throw new Error('usePwaInstall must be used within a PwaInstallProvider');
  }
  return ctx;
}
