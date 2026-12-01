import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/shared/ui/toast';
import { errorMessage } from '../api/client';

/** A write for the hub screens: refreshes `prefix` queries, toasts success (optional) and errors (not plan limits). */
export function usePanelMutationLike(fn, prefix, success) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: prefix });
      if (success) toast(success, 'success', 2500);
    },
    onError: (err) => err?.status !== 402 && toast(errorMessage(err), 'danger', 6000),
  });
}
