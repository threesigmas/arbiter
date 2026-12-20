import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Address } from './Address';

const ADDRESS = '0x52908400098527886E0F7030069857D2E4169EE7';

describe('Address', () => {
  let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

  /** userEvent.setup() installs its own clipboard stub, so ours goes in after it. */
  function setup() {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    return user;
  }

  beforeEach(() => {
    writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('truncates to 0x1234…abcd and keeps the full value for assistive tech', () => {
    render(<Address value={ADDRESS} />);
    expect(screen.getByText('0x5290…9EE7')).toBeInTheDocument();
    expect(screen.getByText(ADDRESS)).toHaveClass('sr-only');
  });

  it('shows the full value when asked', () => {
    render(<Address value={ADDRESS} full copy={false} />);
    expect(screen.getByText(ADDRESS)).not.toHaveClass('sr-only');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('copies the full address', async () => {
    const user = setup();
    render(<Address value={ADDRESS} />);
    await user.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(await screen.findAllByText('Copied')).not.toHaveLength(0);
  });

  it('reports a failed copy', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    const user = setup();
    render(<Address value={ADDRESS} />);
    await user.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(await screen.findAllByText('Copy failed')).not.toHaveLength(0);
  });

  it('respects the chars option', () => {
    render(<Address value={ADDRESS} chars={6} />);
    expect(screen.getByText('0x529084…169EE7')).toBeInTheDocument();
  });
});
