import { createContext, type ReactNode, useContext, useId } from 'react';

import { CircleAlert } from 'lucide-react';

import { cn } from '@/lib/cn';

interface FieldContextValue {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/**
 * Props a control spreads to be wired to its surrounding <Field>: id,
 * aria-describedby (hint + error), aria-invalid and aria-required. Controls
 * outside a Field get nothing; explicit props on the control win.
 */
export function useFieldControl(): {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  'aria-required'?: true;
} {
  const ctx = useContext(FieldContext);
  if (ctx === null) return {};
  return {
    id: ctx.id,
    ...(ctx.describedBy === undefined ? {} : { 'aria-describedby': ctx.describedBy }),
    ...(ctx.invalid ? { 'aria-invalid': true as const } : {}),
    ...(ctx.required ? { 'aria-required': true as const } : {}),
  };
}

/** Whether the surrounding Field (if any) is in its error state. */
export function useFieldInvalid(): boolean {
  return useContext(FieldContext)?.invalid ?? false;
}

export interface FieldProps {
  label: ReactNode;
  /** The control: Input, Textarea, PasswordInput, Select, … (wired automatically). */
  children: ReactNode;
  /** Help text under the control. Stays visible alongside an error. */
  hint?: ReactNode;
  /** Error message; sets aria-invalid on the control. Pass `errors.name?.message` from react-hook-form. */
  error?: string | undefined;
  /** Adds "(required)" to the label and aria-required to the control. */
  required?: boolean;
  /** Override the generated control id. */
  id?: string;
  className?: string;
}

/**
 * Label + control + hint + error, with ids and aria wired (always a real
 * <label for>; errors set aria-invalid and stay visible).
 *
 *   <Field label="Wallet name" error={errors.name?.message}>
 *     <Input {...register('name')} />
 *   </Field>
 */
export function Field({ label, children, hint, error, required = false, id, className }: FieldProps) {
  const generated = useId();
  const controlId = id ?? `field-${generated}`;
  const hintId = hint === undefined ? undefined : `${controlId}-hint`;
  const errorId = error === undefined || error === '' ? undefined : `${controlId}-error`;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const invalid = errorId !== undefined;

  return (
    <FieldContext.Provider value={{ id: controlId, describedBy, invalid, required }}>
      <div className={cn('flex flex-col gap-2', className)}>
        <label htmlFor={controlId} className="text-sm font-medium text-text-secondary">
          {label}
          {required && <span className="font-normal text-text-muted"> (required)</span>}
        </label>
        {children}
        {hint !== undefined && (
          <p id={hintId} className="m-0 text-xs text-text-muted">
            {hint}
          </p>
        )}
        {invalid && (
          <p id={errorId} className="m-0 flex items-start gap-1 text-xs text-down">
            <CircleAlert aria-hidden className="mt-px size-[14px]" />
            <span>{error}</span>
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}
