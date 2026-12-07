import { useCallback, useEffect, useState } from 'react';

export interface OnlineStatusState {
  isOnline: boolean;
  apiAvailable: boolean;
  checkingApi: boolean;
  recheckApi: () => Promise<boolean>;
}

export function useOnlineStatus(): OnlineStatusState {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [apiAvailable, setApiAvailable] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [checkingApi, setCheckingApi] = useState<boolean>(false);

  const recheckApi = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setApiAvailable(false);
      return false;
    }

    setCheckingApi(true);
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch('/api/health', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (!res.ok) {
        setApiAvailable(false);
        return false;
      }
      const data = (await res.json()) as { ok?: boolean; aiAvailable?: boolean };
      const available = Boolean(data?.ok && data?.aiAvailable !== false);
      setApiAvailable(available);
      return available;
    } catch {
      setApiAvailable(false);
      return false;
    } finally {
      setCheckingApi(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void recheckApi();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setApiAvailable(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (typeof navigator === 'undefined' || navigator.onLine) {
      void recheckApi();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [recheckApi]);

  return {
    isOnline,
    apiAvailable,
    checkingApi,
    recheckApi,
  };
}
