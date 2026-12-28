'use client';

import * as Dialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Home, Images, CircleUser, Shield, CalendarDays, Trophy, Users } from 'lucide-react';
import { SignOutButton } from './auth/SignOutButton';
import styles from './AppHeader.module.css';

type AppHeaderProps = {
  userLabel: string;
  isAdmin?: boolean;
  canUpload?: boolean;
};

const drawerOverlayStyles: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 40,
  background: 'rgba(2, 6, 23, 0.54)',
  alignItems: 'flex-end'
};

const drawerPanelStyles: CSSProperties = {
  width: '100%',
  padding: '10px 16px calc(18px + env(safe-area-inset-bottom))',
  borderTopLeftRadius: '24px',
  borderTopRightRadius: '24px',
  background: 'linear-gradient(180deg, #0b1738 0%, #08102a 100%)',
  borderTop: '1px solid rgba(125, 211, 252, 0.34)',
  boxShadow: '0 -24px 60px rgba(2, 6, 23, 0.6)'
};

const drawerHandleStyles: CSSProperties = {
  width: '42px',
  height: '5px',
  borderRadius: '999px',
  background: '#475569',
  margin: '0 auto 16px'
};

const drawerHeaderStyles: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: '12px',
  marginBottom: '14px'
};

const drawerTitleStyles: CSSProperties = {
  margin: 0,
  color: '#f8fafc',
  fontSize: '18px',
  lineHeight: 1.2
};

const drawerUserStyles: CSSProperties = {
  margin: '4px 0 0',
  color: '#93c5fd',
  fontSize: '13px'
};

const drawerCloseStyles: CSSProperties = {
  width: '40px',
  height: '40px',
  borderRadius: '999px',
  border: '1px solid #475569',
  background: '#0f172a',
  color: '#e2e8f0',
  cursor: 'pointer',
  fontSize: '22px',
  lineHeight: 1
};

const drawerListStyles: CSSProperties = {
  display: 'grid',
  gap: '8px',
  marginBottom: '16px'
};

const drawerLinkStyles: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  minHeight: '48px',
  padding: '10px 12px',
  borderRadius: '14px',
  textDecoration: 'none',
  color: '#e2e8f0',
  background: 'rgba(15, 23, 42, 0.72)',
  border: '1px solid #334155',
  fontWeight: 700
};

const drawerLinkActiveStyles: CSSProperties = {
  ...drawerLinkStyles,
  background: '#0f224a',
  border: '1px solid #60a5fa',
  color: '#f8fafc'
};

type NavItem = {
  href: string;
  label: string;
  Icon: LucideIcon;
  active: boolean;
};

export function AppHeader({ userLabel, isAdmin = false, canUpload = true }: AppHeaderProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen || typeof window.matchMedia !== 'function') return;
    const desktop = window.matchMedia('(min-width: 641px)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setDrawerOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [drawerOpen]);

  const isHome = pathname === '/';
  const isLibrary = pathname?.startsWith('/library');
  const isPlayers = pathname?.startsWith('/players');
  const isTeams = pathname?.startsWith('/teams');
  const isLeague = pathname?.startsWith('/league');
  const isAdminRoute = pathname?.startsWith('/admin');

  const primaryNavItems: NavItem[] = [
    ...(canUpload ? [{ href: '/', label: 'Upload', Icon: Home, active: isHome }] : []),
    { href: '/library', label: 'Library', Icon: Images, active: Boolean(isLibrary) },
    { href: '/players', label: 'Players', Icon: Users, active: Boolean(isPlayers) },
    { href: '/teams', label: 'Teams', Icon: Trophy, active: Boolean(isTeams) },
    { href: '/league', label: 'League', Icon: CalendarDays, active: Boolean(isLeague) }
  ];
  return (
    <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
      <header className={styles.header}>
        <div className={styles.topRow}>
          <span className={styles.title}>Bowling Scorecard</span>
          <div className={styles.desktopAccount}>
            <span>{userLabel}</span>
            <SignOutButton />
          </div>
        </div>
        <nav className={styles.nav} aria-label="Primary navigation">
          <div className={styles.navItems}>
            {primaryNavItems.map(({ href, label, Icon, active }) => (
              <Link
                key={href}
                href={href}
                className={styles.navItem}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className={styles.navIcon} size={20} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
            {isAdmin && (
              <Link
                href="/admin"
                className={`${styles.navItem} ${styles.desktopAdmin}`}
                aria-current={isAdminRoute ? 'page' : undefined}
              >
                Admin
              </Link>
            )}
            <Dialog.Trigger
              type="button"
              className={`${styles.navItem} ${styles.mobileAccount}`}
              aria-label="Open account menu"
              aria-current={isAdminRoute ? 'page' : undefined}
            >
              <CircleUser size={20} aria-hidden="true" />
              <span>Account</span>
            </Dialog.Trigger>
          </div>
        </nav>
      </header>

      <Dialog.Portal>
        <Dialog.Overlay style={drawerOverlayStyles} className={styles.drawerOverlay}>
          <Dialog.Content style={drawerPanelStyles} aria-label="Account menu" aria-labelledby={undefined}>
            <div style={drawerHandleStyles} aria-hidden="true" />
            <div style={drawerHeaderStyles}>
              <div>
                <Dialog.Title style={drawerTitleStyles}>Account</Dialog.Title>
                <Dialog.Description style={drawerUserStyles}>{userLabel}</Dialog.Description>
              </div>
              <Dialog.Close
                type="button"
                style={drawerCloseStyles}
                aria-label="Close account menu"
              >
                ×
              </Dialog.Close>
            </div>

            {isAdmin && (
              <div style={drawerListStyles}>
                <Link
                  href="/admin"
                  style={isAdminRoute ? drawerLinkActiveStyles : drawerLinkStyles}
                  aria-current={isAdminRoute ? 'page' : undefined}
                >
                  <Shield size={20} aria-hidden="true" />
                  <span>Admin</span>
                </Link>
              </div>
            )}

            <div
              style={{
                paddingTop: '14px',
                borderTop: '1px solid #334155',
                display: 'flex',
                justifyContent: 'center'
              }}
            >
              <SignOutButton />
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
