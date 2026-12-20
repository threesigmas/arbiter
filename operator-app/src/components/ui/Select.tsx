import { Check, ChevronDown } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { useFieldControl } from './Field';
import { floatingSurface, useGlassDepth } from './glass';
import { controlClasses } from './Input';

export interface SelectOption<V extends string = string> {
  value: V;
  label: ReactNode;
  /** Secondary text under the label in the list (e.g. a chain id). */
  description?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string> {
  options: readonly SelectOption<V>[];
  value?: V;
  defaultValue?: V;
  onValueChange?: (value: V) => void;
  placeholder?: string;
  /** Form field name (renders a hidden native select for form submission). */
  name?: string;
  disabled?: boolean;
  required?: boolean;
  /** Render values in the data face. */
  data?: boolean;
  /** Accessible name when not inside a <Field>. */
  'aria-label'?: string;
  onBlur?: () => void;
  className?: string;
}

/**
 * Radix Select, restyled. With react-hook-form use a Controller:
 *
 *   <Controller name="chain" control={control} render={({ field }) => (
 *     <Select options={chains} value={field.value} onValueChange={field.onChange} onBlur={field.onBlur} />
 *   )} />
 */
export function Select<V extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder = 'Select…',
  name,
  disabled,
  required,
  data = false,
  onBlur,
  className,
  'aria-label': ariaLabel,
}: SelectProps<V>) {
  const field = useFieldControl();
  const depth = useGlassDepth();
  return (
    <SelectPrimitive.Root
      {...(value === undefined ? {} : { value })}
      {...(defaultValue === undefined ? {} : { defaultValue })}
      {...(onValueChange ? { onValueChange: (v: string) => { onValueChange(v as V); } } : {})}
      {...(name === undefined ? {} : { name })}
      {...(disabled === undefined ? {} : { disabled })}
      {...(required === undefined ? {} : { required })}
    >
      <SelectPrimitive.Trigger
        {...field}
        {...(ariaLabel === undefined ? {} : { 'aria-label': ariaLabel })}
        onBlur={onBlur}
        className={cn(
          controlClasses,
          'group inline-flex h-control items-center justify-between gap-2 px-3 text-left',
          'data-[placeholder]:text-text-muted',
          data && 'data',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown
            aria-hidden
            className="size-4 text-text-muted transition-transform duration-base ease-out group-data-[state=open]:rotate-180"
          />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className={cn(
            'z-50 max-h-[min(var(--radix-select-content-available-height),20rem)] min-w-[var(--radix-select-trigger-width)]',
            'overflow-hidden',
            floatingSurface(depth),
            // Grows from the trigger (dialog recipe), leaves with the exit recipe.
            'origin-(--radix-select-content-transform-origin) data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in',
          )}
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                {...(option.disabled === undefined ? {} : { disabled: option.disabled })}
                className={cn(
                  'relative flex min-h-touch cursor-default select-none items-center rounded-sm py-2 pl-3 pr-7 text-sm text-text outline-none',
                  'data-[highlighted]:bg-surface-hover data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45',
                  data && 'data',
                )}
              >
                <div className="flex flex-col">
                  <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                  {option.description !== undefined && (
                    <span className="text-xs text-text-muted">{option.description}</span>
                  )}
                </div>
                <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex">
                  <Check aria-hidden className="size-4 text-text" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
