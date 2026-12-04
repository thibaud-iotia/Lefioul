import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { evaluateAlerts } from '../../domain/alerts';
import type { NewPriceAlert, PriceAlert } from '../../domain/user';
import { useCurrentUser } from '../auth/AuthProvider';
import { useStationViews } from '../stations/useStations';

const EMPTY: PriceAlert[] = [];

export function useAlerts() {
  const { alerts } = useServices();
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const key = queryKeys.alerts(user.id);

  const { data } = useQuery({ queryKey: key, queryFn: () => alerts.list(user.id), staleTime: Infinity });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key });

  const create = useMutation({
    mutationFn: (alert: NewPriceAlert) => alerts.create(user.id, alert),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<NewPriceAlert> }) => alerts.update(user.id, id, patch),
    onMutate: ({ id, patch }) => {
      queryClient.setQueryData<PriceAlert[]>(key, (prev) => prev?.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    },
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => alerts.remove(user.id, id),
    onMutate: (id) => {
      queryClient.setQueryData<PriceAlert[]>(key, (prev) => prev?.filter((a) => a.id !== id));
    },
    onSettled: invalidate,
  });

  return {
    alerts: data ?? EMPTY,
    createAlert: create.mutateAsync,
    updateAlert: update.mutate,
    removeAlert: remove.mutate,
  };
}

/** Alerts whose threshold is met by currently loaded prices (in-app notification). */
export function useTriggeredAlerts() {
  const { alerts } = useAlerts();
  const { stations } = useStationViews();
  return useMemo(() => evaluateAlerts(alerts, stations), [alerts, stations]);
}
