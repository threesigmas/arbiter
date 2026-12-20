import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';

import { Field } from './Field';
import { PasswordInput } from './PasswordInput';

describe('PasswordInput', () => {
  it('is a masked, autocomplete-off input wired to its Field', () => {
    render(
      <Field label="Passphrase" hint="At least 12 characters" error="Too short">
        <PasswordInput />
      </Field>,
    );
    const input = screen.getByLabelText('Passphrase');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('At least 12 characters Too short');
  });

  it('toggles visibility without touching the value', async () => {
    const ref = createRef<HTMLInputElement>();
    render(<PasswordInput ref={ref} aria-label="Passphrase" />);
    const input = screen.getByLabelText('Passphrase');
    await userEvent.type(input, 'correct horse');

    const toggle = screen.getByRole('button', { name: 'Show passphrase' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide passphrase' })).toHaveAttribute('aria-pressed', 'true');
    expect(ref.current?.value).toBe('correct horse');

    await userEvent.click(screen.getByRole('button', { name: 'Hide passphrase' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('never mirrors the secret into attributes', async () => {
    const { container } = render(<PasswordInput aria-label="Passphrase" />);
    await userEvent.type(screen.getByLabelText('Passphrase'), 'hunter2hunter2');
    // Uncontrolled: no value attribute is rendered, so the secret is not in the markup.
    expect(container.innerHTML).not.toContain('hunter2');
  });

  it('works with a plain onChange (react-hook-form register style)', async () => {
    const seen: string[] = [];
    render(
      <PasswordInput
        aria-label="Passphrase"
        name="passphrase"
        onChange={(e) => {
          seen.push(e.target.value);
        }}
      />,
    );
    await userEvent.type(screen.getByLabelText('Passphrase'), 'ab');
    expect(seen).toEqual(['a', 'ab']);
  });

  it('uses the given noun in the toggle label', () => {
    render(<PasswordInput aria-label="Share" noun="unseal share" />);
    expect(screen.getByRole('button', { name: 'Show unseal share' })).toBeInTheDocument();
  });
});
