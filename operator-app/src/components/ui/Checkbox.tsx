import { Check, Minus } from 'lucide-react';
import { Checkbox as CheckboxPrimitive, Switch as SwitchPrimitive } from 'radix-ui';
import { type ComponentProps, type ReactNode, useId } from 'react';

import { cn } from '@/lib/cn';

import { useFieldControl } from './Field';

interface ToggleLabelProps {
  /** Visible label next to the control (clicking it toggles). */
  label?: ReactNode;
  /** Secondary line under the label. */
  description?: ReactNode;
}

function ToggleRow({
  id,
  label,
  description,
  disabled,
  children,
}: ToggleLabelProps & { id: string; disabled: boolean | undefined; children: ReactNode }) {
  if (label === undefined) return <>{children}</>;
  return (
    <div className={cn('flex min-h-touch items-start gap-3 py-2', disabled === true && 'opacity-45')}>
      <span className="flex h-[22px] items-center">{children}</span>
      <label htmlFor={id} className={cn('flex flex-col', disabled === true ? 'cursor-not-allowed' : 'cursor-pointer')}>
        <span className="text-base leading-snug text-text">{label}</span>
        {description !== undefined && <span className="text-sm text-text-muted">{description}</span>}
      </label>
    </div>
  );
}

export type CheckboxProps = Omit<ComponentProps<typeof CheckboxPrimitive.Root>, 'children'> & ToggleLabelProps;

/** Radix Checkbox. `checked="indeterminate"` shows a dash. Neutral when checked: green is for the primary action. */
export function Checkbox({ label, description, className, id, disabled, ...rest }: CheckboxProps) {
  const field = useFieldControl();
  const generated = useId();
  const controlId = id ?? field.id ?? generated;
  return (
    <ToggleRow id={controlId} label={label} description={description} disabled={disabled}>
      <CheckboxPrimitive.Root
        {...field}
        id={controlId}
        disabled={disabled}
        className={cn(
          'peer inline-flex size-[18px] flex-none items-center justify-center rounded-sm border border-border-control bg-bg text-bg',
          'sg-pressable enabled:hover:border-text-muted focus-visible:focus-ring',
          'data-[state=checked]:border-text data-[state=checked]:bg-text data-[state=indeterminate]:border-text data-[state=indeterminate]:bg-text',
          'aria-invalid:border-down disabled:cursor-not-allowed',
          label === undefined && disabled === true && 'opacity-45',
          className,
        )}
        {...rest}
      >
        <CheckboxPrimitive.Indicator className="group inline-flex">
          <Check aria-hidden className="size-[14px] group-data-[state=indeterminate]:hidden" strokeWidth={2.5} />
          <Minus aria-hidden className="hidden size-[14px] group-data-[state=indeterminate]:block" strokeWidth={2.5} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
    </ToggleRow>
  );
}

export type SwitchProps = Omit<ComponentProps<typeof SwitchPrimitive.Root>, 'children'> & ToggleLabelProps;

/** Radix Switch: an immediate on/off setting. The thumb position plus the label carry the state, not colour alone. */
export function Switch({ label, description, className, id, disabled, ...rest }: SwitchProps) {
  const field = useFieldControl();
  const generated = useId();
  const controlId = id ?? field.id ?? generated;
  return (
    <ToggleRow id={controlId} label={label} description={description} disabled={disabled}>
      <SwitchPrimitive.Root
        {...field}
        id={controlId}
        disabled={disabled}
        className={cn(
          'group inline-flex h-[22px] w-[38px] flex-none items-center rounded-full border border-border-control bg-bg p-px',
          'sg-pressable enabled:hover:border-text-muted focus-visible:focus-ring',
          'data-[state=checked]:border-text data-[state=checked]:bg-text disabled:cursor-not-allowed',
          label === undefined && disabled === true && 'opacity-45',
          className,
        )}
        {...rest}
      >
        <SwitchPrimitive.Thumb
          className={cn(
            'block size-[18px] rounded-full bg-text-muted transition-[translate,background-color] duration-base ease-spring',
            'data-[state=checked]:translate-x-4 data-[state=checked]:bg-bg',
          )}
        />
      </SwitchPrimitive.Root>
    </ToggleRow>
  );
}
