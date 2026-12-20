import { Bell, Info, Palette, Plug, ShieldCheck, Wallet } from 'lucide-react';

import type { NavItem } from '@/components/shell/AppShell';

/**
 * Primary navigation, in order. `to` is type-checked against the
 * route tree. Phones show these in a bottom bar: five items. The design
 * gallery is added in dev builds only.
 */
export function primaryNav(pendingCallouts: number): readonly NavItem[] {
  return [
    { to: '/wallets', label: 'Wallets', icon: Wallet },
    { to: '/clients', label: 'Clients', icon: Plug },
    { to: '/grants', label: 'Grants', icon: ShieldCheck },
    { to: '/callouts', label: 'Callouts', icon: Bell, badge: pendingCallouts },
    { to: '/about', label: 'About', icon: Info },
    ...(import.meta.env.DEV ? [{ to: '/dev/design', label: 'Design system', icon: Palette } as const] : []),
  ];
}

/** The primary navigation's paths: sibling sections, so moving between them is a lateral screen change. */
export const NAV_SECTIONS: readonly string[] = primaryNav(0).map((item) => item.to);
