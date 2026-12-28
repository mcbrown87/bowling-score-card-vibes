import { render, screen, within } from '@testing-library/react';

import { AppHeader } from './AppHeader';

jest.mock('next/navigation', () => ({
  usePathname: () => '/library'
}));

jest.mock('next-auth/react', () => ({
  signOut: jest.fn()
}));

describe('AppHeader', () => {
  it('shows Upload navigation when upload access is allowed', () => {
    render(<AppHeader userLabel="Signed in as Owner" canUpload />);

    expect(screen.getByRole('link', { name: 'Upload' })).toHaveAttribute('href', '/');
  });

  it('hides Upload navigation for read-only tenant access', () => {
    render(<AppHeader userLabel="Signed in as Member" canUpload={false} />);

    expect(screen.queryByRole('link', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Library' })).toBeVisible();
  });

  it('marks the active tab and exposes the account control', () => {
    render(<AppHeader userLabel="Signed in as Member" canUpload={false} />);

    const nav = within(screen.getByRole('navigation', { name: 'Primary navigation' }));

    expect(nav.getByRole('link', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
    expect(nav.getByRole('link', { name: 'League' })).toHaveAttribute('href', '/league');
    expect(nav.getAllByRole('link')).toHaveLength(4);
    expect(nav.getByRole('button', { name: 'Open account menu' })).toHaveAttribute('aria-expanded', 'false');
  });
});
