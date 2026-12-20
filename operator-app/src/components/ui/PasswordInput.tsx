import { Eye, EyeOff, TriangleAlert } from 'lucide-react';
import { type ComponentProps, type KeyboardEvent, useId, useState } from 'react';

import { cn } from '@/lib/cn';

import { useFieldControl } from './Field';
import { controlClasses } from './Input';

export interface PasswordInputProps extends Omit<ComponentProps<'input'>, 'type' | 'autoComplete' | 'value' | 'defaultValue'> {
  /** Name used in the show/hide button label ("Show passphrase"). Default "passphrase". */
  noun?: string;
  /** Warn when Caps Lock is on (keyboard events only, the value is never read). Default true. */
  capsLockWarning?: boolean;
}

/**
 * Passphrase input. Uncontrolled by design: it never mirrors the value into
 * React state (no `value`/`defaultValue` props), so the secret lives only in
 * the DOM node. Read it via a ref or react-hook-form `register()`, and clear
 * the form after use. `autoComplete="off"`, no spellcheck/autocorrect.
 *
 * The only state is whether the text is shown and whether Caps Lock is on.
 */
export function PasswordInput({
  noun = 'passphrase',
  capsLockWarning = true,
  className,
  disabled,
  onKeyDown,
  onKeyUp,
  onBlur,
  ...rest
}: PasswordInputProps) {
  const field = useFieldControl();
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const warningId = useId();

  const trackCaps = (event: KeyboardEvent<HTMLInputElement>) => {
    if (capsLockWarning) setCapsLock(event.getModifierState('CapsLock'));
  };

  const describedBy = [field['aria-describedby'], capsLock ? warningId : undefined].filter(Boolean).join(' ');

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <input
          {...field}
          {...(describedBy === '' ? {} : { 'aria-describedby': describedBy })}
          type={visible ? 'text' : 'password'}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          disabled={disabled}
          className={cn(controlClasses, 'data h-control pl-3 pr-touch', className)}
          onKeyDown={(e) => {
            trackCaps(e);
            onKeyDown?.(e);
          }}
          onKeyUp={(e) => {
            trackCaps(e);
            onKeyUp?.(e);
          }}
          onBlur={(e) => {
            setCapsLock(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={`${visible ? 'Hide' : 'Show'} ${noun}`}
          aria-pressed={visible}
          onClick={() => {
            setVisible((v) => !v);
          }}
          className={cn(
            'absolute inset-y-0 right-0 inline-flex w-touch items-center justify-center rounded-r-sm text-text-muted',
            'sg-pressable hover:text-text focus-visible:focus-ring disabled:cursor-not-allowed',
            '[&_svg.lucide]:size-[18px]',
          )}
        >
          {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </button>
      </div>
      {capsLock && (
        <p id={warningId} className="m-0 flex items-center gap-1 text-xs text-warning" role="status">
          <TriangleAlert aria-hidden className="size-[14px]" />
          Caps Lock is on
        </p>
      )}
    </div>
  );
}
