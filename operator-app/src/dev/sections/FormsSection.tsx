import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox, Switch } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Select, type SelectOption } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { parseUnits } from '@/lib/format';

import { Grid, Group, Section } from '../Specimen';

const CHAINS: readonly SelectOption[] = [
  { value: '1', label: 'Ethereum', description: 'Chain id 1' },
  { value: '8453', label: 'Base', description: 'Chain id 8453' },
  { value: '11155111', label: 'Sepolia', description: 'Chain id 11155111' },
  { value: '31337', label: 'Local (Anvil)', description: 'Chain id 31337', disabled: true },
];

const schema = z
  .object({
    name: z.string().trim().min(1, 'Give the wallet a name.').max(40, 'Keep it under 40 characters.'),
    chain: z.string().min(1, 'Choose a chain.'),
    limit: z.string().refine((v) => {
      try {
        return parseUnits(v, 18) > 0n;
      } catch {
        return false;
      }
    }, 'Enter an amount above 0 with at most 18 decimals.'),
    passphrase: z.string().min(12, 'Use at least 12 characters.'),
    confirm: z.string(),
    acknowledge: z.literal(true, { error: 'Confirm you have stored the passphrase.' }),
  })
  .refine((v) => v.passphrase === v.confirm, { path: ['confirm'], error: 'The passphrases do not match.' });

type FormValues = z.input<typeof schema>;

function ExampleForm() {
  const [submitted, setSubmitted] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', chain: '', limit: '', passphrase: '', confirm: '' },
  });

  return (
    <Card className="max-w-[560px]">
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          void handleSubmit(async (values) => {
            await new Promise((r) => setTimeout(r, 1200));
            // Clear secrets from the DOM straight after use.
            reset();
            setSubmitted(`Created "${values.name.trim()}" on chain ${values.chain}.`);
          })(e);
        }}
      >
        <Field label="Wallet name" error={errors.name?.message} required>
          <Input placeholder="Treasury hot wallet" {...register('name')} />
        </Field>
        <Field label="Chain" error={errors.chain?.message} required>
          <Controller
            name="chain"
            control={control}
            render={({ field }) => (
              <Select options={CHAINS} value={field.value} onValueChange={field.onChange} onBlur={field.onBlur} placeholder="Choose a chain" />
            )}
          />
        </Field>
        <Field label="Daily limit (ETH)" hint="Amounts are parsed as exact base units, never floats." error={errors.limit?.message} required>
          <Input numeric placeholder="0.00" {...register('limit')} />
        </Field>
        <Field label="Passphrase" hint="At least 12 characters. It never leaves this device unencrypted." error={errors.passphrase?.message} required>
          <PasswordInput {...register('passphrase')} />
        </Field>
        <Field label="Confirm passphrase" error={errors.confirm?.message} required>
          <PasswordInput {...register('confirm')} />
        </Field>
        <Controller
          name="acknowledge"
          control={control}
          render={({ field, fieldState }) => (
            <div className="flex flex-col gap-1">
              <Checkbox
                label="I have stored the passphrase somewhere safe"
                checked={field.value}
                onCheckedChange={(c) => {
                  field.onChange(c === true);
                }}
                onBlur={field.onBlur}
                aria-invalid={fieldState.error !== undefined}
              />
              {fieldState.error?.message !== undefined && <p className="m-0 text-xs text-down">{fieldState.error.message}</p>}
            </div>
          )}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              reset();
              setSubmitted(null);
            }}
          >
            Reset
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting}>
            Create wallet
          </Button>
        </div>
        {submitted !== null && <Notice tone="positive">{submitted}</Notice>}
      </form>
    </Card>
  );
}

export function FormsSection() {
  return (
    <Section
      id="s-forms"
      title="Forms"
      intro="Every control has a real <label>. Errors set aria-invalid, turn the border --down and keep the message visible with an icon. Field wires ids and aria-describedby for whatever control it wraps."
    >
      <Group title="Text inputs">
        <Grid min={280}>
          <Field label="Default">
            <Input placeholder="Placeholder" />
          </Field>
          <Field label="With hint" hint="Shown to operators only.">
            <Input defaultValue="Treasury" />
          </Field>
          <Field label="Numeric" hint="Data face, right-aligned.">
            <Input numeric defaultValue="1,250.000000" />
          </Field>
          <Field label="Address" hint="Data face, left-aligned.">
            <Input mono defaultValue="0x52908400098527886E0F7030069857D2E4169EE7" />
          </Field>
          <Field label="Error" error="Exceeds the daily limit of 5 ETH.">
            <Input numeric defaultValue="12.5" />
          </Field>
          <Field label="Disabled">
            <Input disabled defaultValue="Locked" />
          </Field>
          <Field label="Read-only">
            <Input readOnly defaultValue="Assigned by the server" />
          </Field>
          <Field label="Focus (forced)">
            <Input defaultValue="Focused" className="border-accent shadow-[0_0_0_3px_var(--accent-tint)]" />
          </Field>
        </Grid>
      </Group>

      <Group title="Passphrase, textarea, select">
        <Grid min={280}>
          <Field label="Passphrase" hint="Uncontrolled; toggle shows the text. Caps Lock is detected.">
            <PasswordInput />
          </Field>
          <Field label="Passphrase with error" error="Wrong passphrase.">
            <PasswordInput />
          </Field>
          <Field label="Passphrase disabled">
            <PasswordInput disabled />
          </Field>
          <Field label="Textarea" hint="Data face for pasted payloads.">
            <Textarea mono defaultValue={'0xa9059cbb\n00000000000000000000000052908400098527886e0f7030069857d2e4169ee7'} />
          </Field>
          <Field label="Select">
            <Select options={CHAINS} placeholder="Choose a chain" />
          </Field>
          <Field label="Select with value">
            <Select options={CHAINS} defaultValue="11155111" />
          </Field>
          <Field label="Select error" error="Choose a chain.">
            <Select options={CHAINS} placeholder="Choose a chain" />
          </Field>
          <Field label="Select disabled">
            <Select options={CHAINS} defaultValue="1" disabled />
          </Field>
        </Grid>
      </Group>

      <Group title="Checkbox and switch" note="Neutral when on: green stays reserved for the primary action. State is carried by the mark/thumb position and the label.">
        <Grid min={280}>
          <div className="flex flex-col">
            <Checkbox label="Unchecked" />
            <Checkbox label="Checked" defaultChecked />
            <Checkbox label="Indeterminate" checked="indeterminate" />
            <Checkbox label="Disabled" disabled />
            <Checkbox label="With description" description="Applies to every wallet of this client." defaultChecked />
          </div>
          <div className="flex flex-col">
            <Switch label="Off" />
            <Switch label="On" defaultChecked />
            <Switch label="Disabled" disabled />
            <Switch label="Disabled on" disabled defaultChecked />
            <Switch label="Require approval" description="Ask an operator before each signature." defaultChecked />
          </div>
        </Grid>
      </Group>

      <Group title="Working form" note="react-hook-form + zod (jitless) via Field. Submit empty to see errors; passphrases are cleared after submit.">
        <ExampleForm />
      </Group>
    </Section>
  );
}
