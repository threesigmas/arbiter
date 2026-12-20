import { Bell, Check, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { useStateChanged } from '@/components/ui/StateSwap';
import { describeError } from '@/features/session/errors';
import { useCallouts } from '@/features/session/queries';
import { cn } from '@/lib/cn';
import { useListMotion } from '@/lib/listMotion';
import { useLoadingPhase } from '@/lib/motion';

import { CalloutDetails } from './CalloutDetails';
import { useCalloutRespond } from './respond';

/**
 * Pending SDK-client connection requests. Several can be listed, so no
 * button here is the accent: Approve is a plain secondary action (the modal,
 * which shows one request, has the green Approve).
 *
 * Each request is a glass pane. New requests rise in; answered or withdrawn
 * ones fade out and close their gap (the kit's list recipes).
 */
export function CalloutsPage() {
  const callouts = useCallouts();
  const respond = useCalloutRespond();
  const { loader, arrived } = useLoadingPhase(callouts.isPending);
  const list = loader || callouts.isError ? undefined : callouts.data;
  const entries = useListMotion(list, (c) => c.id);
  const mode = loader ? 'loading' : callouts.isError ? 'error' : entries.length === 0 ? 'empty' : 'list';
  const changed = useStateChanged(mode);
  const enter = changed ? (arrived ? 'sg-content-in' : 'sg-state-in') : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">Callouts</h1>
        <p className="m-0 text-sm text-text-secondary">SDK clients asking to connect. Requests arrive only while this app is open and connected.</p>
      </div>

      {mode === 'loading' || callouts.isPending ? (
        <div className="sg-loader-in flex justify-center py-7">
          <EchoLoader label="Loading requests" status="Loading requests" />
        </div>
      ) : callouts.isError ? (
        <Card padding="none" className={enter}>
          <ErrorState
            title="Couldn't load requests"
            message={describeError(callouts.error).message}
            onRetry={() => void callouts.refetch()}
            retrying={callouts.isFetching}
          />
        </Card>
      ) : mode === 'empty' ? (
        <Card padding="none" className={enter}>
          <EmptyState
            icon={<Bell aria-hidden />}
            title="No pending requests."
            description="When an SDK client connects for the first time, it appears here for approval."
          />
        </Card>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0" aria-label="Pending requests">
          {entries.map(({ item: callout, id, leaving, collapsed, className: motion, style }, index) => {
            const busy = respond.isPending && respond.variables.callout.id === callout.id;
            return (
              // Spacing inside the collapsing wrapper, so a leaving request's gap closes with it.
              <li key={id} className="sg-collapse" data-collapsed={collapsed ? '' : undefined} inert={leaving}>
                <div>
                <div className={index === entries.length - 1 ? undefined : 'pb-3'}>
                <Card style={style} className={cn('flex flex-col gap-4', motion)}>
                  <CalloutDetails callout={callout} headingLevel="h2" />
                  <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                    <Button
                      variant="destructive"
                      icon={<X aria-hidden />}
                      disabled={respond.isPending}
                      loading={busy && !respond.variables.approved}
                      onClick={() => {
                        respond.mutate({ callout, approved: false });
                      }}
                    >
                      Deny
                    </Button>
                    <Button
                      variant="secondary"
                      icon={<Check aria-hidden />}
                      disabled={respond.isPending}
                      loading={busy && respond.variables.approved}
                      onClick={() => {
                        respond.mutate({ callout, approved: true });
                      }}
                    >
                      Approve
                    </Button>
                  </div>
                </Card>
                </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
