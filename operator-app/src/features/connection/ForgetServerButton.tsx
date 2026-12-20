import { useNavigate } from '@tanstack/react-router';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';

import { Button, type ButtonProps } from '@/components/ui/Button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/Dialog';
import { Notice } from '@/components/ui/Notice';
import { describeError } from '@/features/session/errors';
import { useForgetServer } from '@/features/session/mutations';

/** "Forget server" (destructive) with a confirm dialog. The operator key stays. */
export function ForgetServerButton({ size = 'md' }: { size?: ButtonProps['size'] }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const forget = useForgetServer();
  const error = forget.error === null ? undefined : describeError(forget.error);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!forget.isPending) setOpen(next);
        if (!next) forget.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="destructive" size={size} icon={<Trash2 aria-hidden />}>
          Forget server
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Forget this server?"
        description="This removes the server address and certificate from this device. Your operator key stays."
        tone="destructive"
        size="sm"
        dismissible={!forget.isPending}
        hideClose={forget.isPending}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={forget.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              icon={<Trash2 aria-hidden />}
              loading={forget.isPending}
              onClick={() => {
                forget.mutate(undefined, {
                  onSuccess: () => {
                    setOpen(false);
                    void navigate({ to: '/onboarding/server', replace: true });
                  },
                });
              }}
            >
              Forget server
            </Button>
          </>
        }
      >
        {error !== undefined && (
          <Notice tone="negative" title={error.title}>
            {error.message}
          </Notice>
        )}
      </DialogContent>
    </Dialog>
  );
}
