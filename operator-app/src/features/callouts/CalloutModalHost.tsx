import { Check, Info, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Callout_Serialize } from '@/bindings';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { StateSwap } from '@/components/ui/StateSwap';
import { useToast } from '@/components/ui/Toast';
import { subscribeCalloutRemovals } from '@/features/session/events';
import { useCallouts } from '@/features/session/queries';

import { CalloutDetails } from './CalloutDetails';
import { calloutName, useCalloutRespond } from './respond';

/** Requests put off with "Later" during this run of the app. */
const deferredIds = new Set<string>();

/**
 * Opens a dialog for each new request from an app asking to connect. "Later"
 * (or Esc) closes it and leaves the request pending in Requests (/callouts). Mounted once by the
 * session shell.
 */
export function CalloutModalHost() {
  const callouts = useCallouts().data;
  // Seeded from `deferredIds` so a request put off with "Later" stays put off
  // when the shell remounts (Settings renders its own shell).
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set(deferredIds));
  const respond = useCalloutRespond();
  const toast = useToast();

  const queue = (callouts ?? []).filter((c) => !dismissed.has(c.id));
  const current: Callout_Serialize | undefined = queue[0];
  // The last request shown stays rendered while the dialog plays its exit
  // animation (Radix unmounts it afterwards).
  const [shown, setShown] = useState(current);
  if (current !== undefined && current !== shown) setShown(current);

  // Say why a request disappeared.
  const currentRef = useRef(current);
  useEffect(() => {
    currentRef.current = current;
  });
  useEffect(
    () =>
      subscribeCalloutRemovals((removal) => {
        const name = removal.callout === undefined ? 'The app' : calloutName(removal.callout);
        switch (removal.reason) {
          case 'CancelledByClient':
            toast({ title: `${name} withdrew the request.`, tone: 'info' });
            break;
          case 'ConnectionLost':
            if (currentRef.current?.id === removal.id) {
              toast({
                title: 'Connection lost',
                description: 'Pending requests were dropped. The app has to ask again.',
                tone: 'warning',
              });
            }
            break;
          case 'Answered':
            break;
        }
      }),
    [toast],
  );

  const later = () => {
    if (current === undefined) return;
    const id = current.id;
    deferredIds.add(id);
    setDismissed((prev) => new Set(prev).add(id));
  };

  const busy = respond.isPending;

  return (
    <Dialog
      open={current !== undefined}
      onOpenChange={(open) => {
        if (!open && !busy) later();
      }}
    >
      {shown !== undefined && (
        <DialogContent
          title="An app wants to connect"
          {...(queue.length > 1 ? { description: `1 of ${String(queue.length)} pending requests` } : {})}
          dismissible={!busy}
          hideClose={busy}
          footer={
            <>
              <Button variant="ghost" onClick={later} disabled={busy}>
                Later
              </Button>
              <Button
                variant="destructive"
                icon={<X aria-hidden />}
                disabled={busy}
                loading={busy && !respond.variables.approved}
                onClick={() => {
                  respond.mutate({ callout: shown, approved: false });
                }}
              >
                Deny
              </Button>
              <Button
                variant="primary"
                icon={<Check aria-hidden />}
                disabled={busy}
                loading={busy && respond.variables.approved}
                onClick={() => {
                  respond.mutate({ callout: shown, approved: true });
                }}
              >
                Approve
              </Button>
            </>
          }
        >
          {/* The next queued request replaces this one in place (in-pane state change). */}
          <StateSwap stateKey={shown.id} className="flex flex-col gap-4">
            <CalloutDetails callout={shown} />
            <p className="m-0 flex items-start gap-2 text-sm text-text-secondary">
              <Info aria-hidden className="mt-px size-4 flex-none text-info" />
              Approving lets this app ask for signatures. It still needs a wallet and a spending rule before it can send anything.
            </p>
          </StateSwap>
        </DialogContent>
      )}
    </Dialog>
  );
}
