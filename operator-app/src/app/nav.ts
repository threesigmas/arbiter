import { Bell, LayoutGrid, Palette, Settings, ShieldCheck, Wallet } from 'lucide-react';

import type { NavItem } from '@/components/shell/AppShell';

/**
 * Primary navigation, in order (the order also sets which way a tab change
 * slides). `to` is type-checked against the route tree; the paths keep their
 * original names, only the labels are the operator's words. Phones show
 * these in a bottom bar. The design gallery is added in dev builds only.
 */
export function primaryNav(pendingRequests: number): readonly NavItem[] {
  return [
    { to: '/wallets', label: 'Wallets', icon: Wallet },
    { to: '/clients', label: 'Apps', icon: LayoutGrid },
    { to: '/grants', label: 'Rules', icon: ShieldCheck },
    { to: '/callouts', label: 'Requests', icon: Bell, badge: pendingRequests },
    { to: '/about', label: 'Settings', icon: Settings },
    ...(import.meta.env.DEV ? [{ to: '/dev/design', label: 'Design system', icon: Palette } as const] : []),
  ];
}

/** The primary navigation's paths, in order: sibling sections, so moving between them is a tab change. */
export const NAV_SECTIONS: readonly string[] = primaryNav(0).map((item) => item.to);
