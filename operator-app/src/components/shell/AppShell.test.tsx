import { screen } from '@testing-library/react';
import { Users, Wallet } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { renderScreen } from '@/test/session-harness';

import { activeNavIndex, AppShell, type NavItem } from './AppShell';
import { ScreenBar } from './ScreenBar';

const NAV: NavItem[] = [
  { to: '/wallets', label: 'Wallets', icon: Wallet },
  { to: '/clients', label: 'Apps', icon: Users },
];

describe('AppShell navigation', () => {
  it('marks the active item with aria-current and neutral tokens only ("green is earned")', async () => {
    renderScreen(
      () => (
        <AppShell nav={NAV}>
          <p>content</p>
        </AppShell>
      ),
      { path: '/wallets' },
    );
    await screen.findByText('content');
    const active = screen.getAllByRole('link', { current: 'page' });
    // Sidebar and bottom bar.
    expect(active).toHaveLength(2);
    for (const link of active) {
      expect(link).toHaveTextContent('Wallets');
      expect(link.className).not.toMatch(/accent/);
      expect(link.className).toContain('aria-[current=page]:font-semibold');
    }
    // The gliding highlight: neutral surface with a --text bar, never colour alone, never green.
    const highlights = document.querySelectorAll('.app-nav-highlight');
    expect(highlights).toHaveLength(2);
    for (const highlight of highlights) {
      expect(highlight.className).not.toMatch(/accent/);
      expect(highlight.getAttribute('aria-hidden')).toBe('true');
    }
    expect(highlights[0]?.className).toMatch(/shadow-\[[^\]]*var\(--text\)\]/);
    for (const link of screen.getAllByRole('link', { name: 'Apps' })) {
      expect(link).not.toHaveAttribute('aria-current');
    }
  });

  it('puts the screen title bar in the shell, outside the scrolling content region', async () => {
    renderScreen(
      () => (
        <AppShell nav={NAV} statusBar={<span>status</span>}>
          <ScreenBar title="Wallets" action={<button type="button">New wallet</button>} />
          <p>content</p>
        </AppShell>
      ),
      { path: '/wallets' },
    );
    const heading = await screen.findByRole('heading', { level: 1, name: 'Wallets' });
    const main = screen.getByRole('main');
    expect(main).toHaveClass('sg-route');
    expect(main).not.toContainElement(heading);
    expect(main).toHaveTextContent('content');
    expect(screen.getByRole('button', { name: 'New wallet' })).not.toBeNull();
    expect(screen.getByRole('contentinfo', { name: 'Status' })).toHaveTextContent('status');
  });

  it('shows the pending count on a nav item to assistive technology', async () => {
    renderScreen(
      () => (
        <AppShell nav={[...NAV, { to: '/callouts', label: 'Requests', icon: Users, badge: 2 }]}>
          <p>content</p>
        </AppShell>
      ),
      { path: '/wallets' },
    );
    await screen.findByText('content');
    expect(screen.getAllByRole('link', { name: /^Requests,? ?,? 2 pending$/ })).toHaveLength(2);
  });
});

describe('activeNavIndex', () => {
  it('matches a section and anything inside it, honouring exact items', () => {
    expect(activeNavIndex(NAV, '/wallets')).toBe(0);
    expect(activeNavIndex(NAV, '/clients/7')).toBe(1);
    expect(activeNavIndex(NAV, '/clients/')).toBe(1);
    expect(activeNavIndex(NAV, '/connect')).toBe(-1);
    expect(activeNavIndex([{ to: '/', label: 'Home', icon: Users, exact: true }], '/wallets')).toBe(-1);
  });
});
