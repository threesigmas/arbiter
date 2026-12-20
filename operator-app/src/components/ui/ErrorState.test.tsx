import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ErrorState } from './ErrorState';

describe('ErrorState', () => {
  it('announces the error and retries', async () => {
    const onRetry = vi.fn();
    render(<ErrorState title="Could not load wallets." message="The daemon did not answer." onRetry={onRetry} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not load wallets.');
    expect(alert).toHaveTextContent('The daemon did not answer.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows no retry button without a handler', () => {
    render(<ErrorState title="Malformed grant." />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('blocks repeated retries while retrying', async () => {
    const onRetry = vi.fn();
    render(<ErrorState onRetry={onRetry} retrying retryLabel="Reconnect" />);
    const button = screen.getByRole('button', { name: 'Reconnect' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onRetry).not.toHaveBeenCalled();
  });
});
