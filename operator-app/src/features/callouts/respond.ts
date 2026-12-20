import { useMutation, useQueryClient } from '@tanstack/react-query';

import { type Callout_Serialize, commands } from '@/bindings';
import { useToast } from '@/components/ui/Toast';
import { describeError } from '@/features/session/errors';
import { appErrorOf, queryKeys, unwrap } from '@/lib/ipc';

export interface CalloutAnswer {
  callout: Callout_Serialize;
  approved: boolean;
}

/** Display name of a callout's requester. */
export function calloutName(callout: Callout_Serialize): string {
  // One kind today (`SdkClientConnection`); new kinds will need a case here.
  return callout.info.name.trim() === '' ? 'Unnamed client' : callout.info.name;
}

/**
 * `calloutRespond`. The cache is updated by the `calloutRemoved{Answered}`
 * event the shell emits; an approval also adds an SDK client, so that list is
 * refetched.
 */
export function useCalloutRespond() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ callout, approved }: CalloutAnswer) => unwrap(commands.calloutRespond(callout.id, approved)),
    onSuccess: (_data, { callout, approved }) => {
      if (approved) void queryClient.invalidateQueries({ queryKey: queryKeys.sdkClients });
      toast({
        title: approved ? `Approved ${calloutName(callout)}` : `Denied ${calloutName(callout)}`,
        tone: 'info',
      });
    },
    onError: (error) => {
      const appError = appErrorOf(error);
      if (appError?.type === 'CalloutNotPending') {
        // Already gone (withdrawn, answered or dropped): make sure the list agrees.
        void queryClient.invalidateQueries({ queryKey: queryKeys.callouts });
        toast({ title: 'Request no longer pending', description: 'It was withdrawn or already answered.', tone: 'info' });
        return;
      }
      const copy = describeError(error);
      toast({ title: copy.title, description: copy.message, tone: 'negative' });
    },
  });
}
