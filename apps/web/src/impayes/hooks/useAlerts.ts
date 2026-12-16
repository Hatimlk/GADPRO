import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import type { Alerts } from '../types';

export function useAlerts(historique = false) {
  const [alerts, setAlerts] = useState<Alerts>({ rappels: [], contentieux: [] });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setAlerts(await api.getAlerts(historique));
    } catch (err) {
      console.error('Erreur chargement alertes:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [historique]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => refresh(true), 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return { ...alerts, loading, refresh };
}

