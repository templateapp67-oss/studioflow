import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { isCommercialOption, paidOptions, type CommercialOption } from './nexoraWhy';

export function usePublicCommercialCatalog() {
  const [catalog, setCatalog] = useState<CommercialOption[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('studioflow_public_commercial_catalog').abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error || !Array.isArray(data) || !data.every(isCommercialOption)) throw new Error('Catalogue unavailable');
        const monthly = paidOptions(data, 'monthly');
        const annual = paidOptions(data, 'annual');
        if (monthly.length !== 4 || annual.length !== 4 || !data.some((row) => row.plan === 'free' && row.period === 'legacy')) throw new Error('Catalogue incomplete');
        setCatalog(data);
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) setStatus('unavailable');
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  function retry() {
    setStatus('loading');
    setAttempt((value) => value + 1);
  }

  return { catalog, status, retry };
}
