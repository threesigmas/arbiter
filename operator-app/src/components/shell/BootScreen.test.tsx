import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BootScreen, REVEAL_MS } from './BootScreen';

function mockReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: reduce && query.includes('reduce'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

/** Let the one-frame arming rAF run. */
async function nextFrame() {
  await act(async () => {
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
  });
}

function logo(): SVGSVGElement {
  const svg = screen.getByTestId('boot-logo').querySelector('svg');
  if (svg === null) throw new Error('no logo svg');
  return svg;
}

function fireProgressTransitionEnd(target: Element) {
  const event = new Event('transitionend', { bubbles: true });
  Object.defineProperty(event, 'propertyName', { value: '--sg-logo-progress' });
  fireEvent(target, event);
}

describe('BootScreen', () => {
  beforeEach(() => {
    mockReducedMotion(false);
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('shows the pulsing mark and the status line while booting', async () => {
    render(<BootScreen status="Connecting to the daemon…" ready={false} />);
    await nextFrame();
    expect(screen.getByRole('status')).toHaveTextContent('Connecting to the daemon…');
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
    expect(logo().style.getPropertyValue('--sg-logo-progress')).toBe('0');
    expect(screen.getByRole('img', { name: '3sigmas' })).toBeInTheDocument();
  });

  it('reveals the wordmark when ready and calls onRevealed once on transitionend', async () => {
    const onRevealed = vi.fn();
    const { rerender } = render(<BootScreen status="Connecting…" ready={false} onRevealed={onRevealed} />);
    await nextFrame();
    rerender(<BootScreen status="Connected" ready onRevealed={onRevealed} />);
    expect(logo().style.getPropertyValue('--sg-logo-progress')).toBe('1');
    expect(logo().style.getPropertyValue('--sg-logo-transition')).toBe(`${REVEAL_MS}ms`);
    expect(onRevealed).not.toHaveBeenCalled();

    fireProgressTransitionEnd(logo());
    fireProgressTransitionEnd(logo());
    expect(onRevealed).toHaveBeenCalledOnce();
  });

  it('ignores transitionend from other properties or children', async () => {
    const onRevealed = vi.fn();
    render(<BootScreen status="Connected" ready onRevealed={onRevealed} />);
    await nextFrame();
    const other = new Event('transitionend', { bubbles: true });
    Object.defineProperty(other, 'propertyName', { value: 'opacity' });
    fireEvent(logo(), other);
    const child = logo().querySelector('polyline');
    if (child === null) throw new Error('no child');
    fireProgressTransitionEnd(child);
    expect(onRevealed).not.toHaveBeenCalled();
  });

  it('still plays the reveal when ready from the first render', async () => {
    render(<BootScreen status="Connected" ready />);
    // First frame: progress 0, so there is something to transition from.
    expect(logo().style.getPropertyValue('--sg-logo-progress')).toBe('0');
    await nextFrame();
    expect(logo().style.getPropertyValue('--sg-logo-progress')).toBe('1');
  });

  it('resolves immediately under reduced motion', async () => {
    mockReducedMotion(true);
    const onRevealed = vi.fn();
    render(<BootScreen status="Connected" ready onRevealed={onRevealed} />);
    await nextFrame();
    expect(onRevealed).toHaveBeenCalledOnce();
  });

  it('falls back if transitionend never arrives', async () => {
    const onRevealed = vi.fn();
    render(<BootScreen status="Connected" ready onRevealed={onRevealed} />);
    await nextFrame();
    expect(onRevealed).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, REVEAL_MS + 500));
    });
    expect(onRevealed).toHaveBeenCalledOnce();
  }, 10_000);

  it('replaces the mark with a message and a retry action on error', async () => {
    const onRetry = vi.fn();
    render(
      <BootScreen
        status="Connecting…"
        ready={false}
        error={{ title: 'Could not reach the Arbiter daemon.', message: 'Check that it is running.', onRetry }}
      />,
    );
    await nextFrame();
    expect(screen.queryByTestId('boot-logo')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '3sigmas' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the Arbiter daemon.');
    expect(screen.getByRole('main')).not.toHaveAttribute('aria-busy', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('does not reveal while in error even if ready', async () => {
    const onRevealed = vi.fn();
    mockReducedMotion(true);
    render(<BootScreen status="x" ready error={{ title: 'Failed.' }} onRevealed={onRevealed} />);
    await nextFrame();
    expect(onRevealed).not.toHaveBeenCalled();
  });
});
