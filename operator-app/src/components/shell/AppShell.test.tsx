import { screen } from '@testing-library/react';
import { Users, Wallet } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { renderScreen } from '@/test/session-harness';

import { AppShell, type NavItem } from './AppShell';

const NAV: NavItem[] = [
  { to: '/wallets', label: 'Wallets', icon: Wallet },
  { to: '/clients', label: 'Clients', icon: Users },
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
      expect(link.className).toMatch(/aria-\[current=page\]:shadow-\[[^\]]*var\(--text\)\]/);
    }
    for (const link of screen.getAllByRole('link', { name: 'Clients' })) {
      expect(link).not.toHaveAttribute('aria-current');
    }
  });
});
