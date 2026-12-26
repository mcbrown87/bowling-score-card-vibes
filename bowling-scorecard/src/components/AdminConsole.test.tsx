import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { AdminConsole } from './AdminConsole';

const baseProps = {
  initialUsers: [
    { id: 'user-1', email: 'owner@example.com', name: 'Owner User' },
    { id: 'user-2', email: 'member@example.com', name: 'Member User' },
    { id: 'user-3', email: 'new@example.com', name: 'New Member' }
  ]
};

const tenantOne = {
  id: 'tenant-1',
  name: 'League Night',
  createdAt: '2026-07-19T12:00:00.000Z',
  imageCount: 3,
  playerCount: 2,
  teamCount: 1,
  members: [
    {
      userId: 'user-1',
      email: 'owner@example.com',
      name: 'Owner User',
      role: 'OWNER' as const,
      lastActiveAt: '2026-07-19T13:00:00.000Z',
      lastLoginAt: '2026-07-19T12:00:00.000Z',
      isActiveTenant: true
    }
  ]
};

const tenantTwo = {
  id: 'tenant-2',
  name: 'Sunday Mixed',
  createdAt: '2026-07-19T13:00:00.000Z',
  imageCount: 0,
  playerCount: 0,
  teamCount: 0,
  members: [
    {
      userId: 'user-2',
      email: 'member@example.com',
      name: 'Member User',
      role: 'MEMBER' as const,
      lastActiveAt: null,
      lastLoginAt: null,
      isActiveTenant: false
    }
  ]
};

const renderAdminConsole = (initialTenants = [tenantOne, tenantTwo]) =>
  render(<AdminConsole {...baseProps} initialTenants={initialTenants} />);

function chooseOption(trigger: HTMLElement, name: string | RegExp) {
  if (trigger.getAttribute('aria-expanded') === 'false') fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name }));
}

describe('AdminConsole tenancy management', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lists tenants by image count and populates the member list from the selected tenant', () => {
    renderAdminConsole([tenantTwo, tenantOne]);

    const picker = screen.getByRole('combobox', { name: 'Selected tenant' });
    fireEvent.click(picker);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'League Night · 3 images · 1 member',
      'Sunday Mixed · 0 images · 1 member'
    ]);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(picker).toHaveTextContent('League Night');
    expect(screen.getByText('Owner User')).toBeVisible();
    const localDateFormat = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    });
    const { lastActiveAt, lastLoginAt } = tenantOne.members[0];
    for (const timestamp of [lastActiveAt, lastLoginAt]) {
      expect(screen.getByText(localDateFormat.format(new Date(timestamp)))).toHaveAttribute(
        'datetime', timestamp
      );
    }
    expect(screen.queryByLabelText('Tenancy role for member@example.com')).not.toBeInTheDocument();

    chooseOption(screen.getByLabelText('Selected tenant'), /Sunday Mixed/);

    expect(screen.getByText('Member User')).toBeVisible();
    expect(screen.getByText('Last active: No record')).toBeVisible();
    expect(screen.getByText('Last signed in: No record')).toBeVisible();
    expect(screen.queryByLabelText('Tenancy role for owner@example.com')).not.toBeInTheDocument();
  });

  it('creates a tenant and selects it', async () => {
    const updatedTenants = [
      tenantOne,
      {
        id: 'tenant-3',
        name: 'Friday Doubles',
        createdAt: '2026-07-19T14:00:00.000Z',
        imageCount: 0,
        playerCount: 0,
        teamCount: 0,
        members: []
      }
    ];
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        tenant: updatedTenants[1],
        tenants: updatedTenants,
        users: baseProps.initialUsers
      })
    });

    renderAdminConsole([tenantOne]);

    fireEvent.click(screen.getByText('New tenant', { selector: 'summary' }));
    fireEvent.change(screen.getByLabelText('New tenant'), {
      target: { value: 'Friday Doubles' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Create tenant/ }));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantName: 'Friday Doubles' })
      })
    );
    expect(await screen.findByText('No users have access to this tenant.')).toBeVisible();
    expect(screen.getByLabelText('Selected tenant')).toHaveTextContent(updatedTenants[1].name);
  });

  it('adds an existing user to the selected tenant', async () => {
    const updatedTenant = {
      ...tenantOne,
      members: [
        ...tenantOne.members,
        {
          userId: 'user-3',
          email: 'new@example.com',
          name: 'New Member',
          role: 'MEMBER' as const,
          lastActiveAt: null,
          lastLoginAt: null,
          isActiveTenant: false
        }
      ]
    };
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        tenant: { id: 'tenant-1', name: 'League Night' },
        user: { id: 'user-3', email: 'new@example.com', name: 'New Member' },
        membership: { tenantId: 'tenant-1', userId: 'user-3', role: 'MEMBER' },
        tenants: [updatedTenant],
        users: baseProps.initialUsers
      })
    });

    renderAdminConsole([tenantOne]);

    fireEvent.click(screen.getByText('Add existing user', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'New Member' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'tenant-1',
          userEmail: 'new@example.com',
          role: 'MEMBER'
        })
      })
    );
    expect(await screen.findByText('new@example.com')).toBeVisible();
  });

  it('sets a selected member active tenant explicitly', async () => {
    const updatedTenant = {
      ...tenantTwo,
      members: [{ ...tenantTwo.members[0], isActiveTenant: true }]
    };
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        membership: { tenantId: 'tenant-2', userId: 'user-2', role: 'MEMBER' },
        tenants: [tenantOne, updatedTenant],
        users: baseProps.initialUsers
      })
    });

    renderAdminConsole();
    chooseOption(screen.getByLabelText('Selected tenant'), /Sunday Mixed/);
    fireEvent.click(screen.getByLabelText('Actions for member@example.com'));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Set Sunday Mixed active for member@example.com'
      })
    );

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'tenant-2',
          userId: 'user-2',
          setActiveTenant: true
        })
      })
    );
    expect(await screen.findByText('Set Sunday Mixed as active for member@example.com.')).toBeVisible();
  });

  it('renames the selected tenant', async () => {
    const updatedTenant = {
      ...tenantOne,
      name: 'Renamed League'
    };
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        tenant: { id: 'tenant-1', name: 'Renamed League' },
        tenants: [updatedTenant, tenantTwo],
        users: baseProps.initialUsers
      })
    });

    renderAdminConsole();

    fireEvent.click(screen.getByText('Tenant actions', { selector: 'summary' }));
    fireEvent.change(screen.getByLabelText('Tenant name'), {
      target: { value: 'Renamed League' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'tenant-1',
          tenantName: 'Renamed League'
        })
      })
    );
    expect(await screen.findByText('Renamed tenant to Renamed League.')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Selected tenant' })).toHaveTextContent(/Renamed League/);
  });

  it('shows the backend message when adding a user that does not exist', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      json: async () => ({
        success: false,
        error: 'User not found: missing@example.com'
      })
    });

    renderAdminConsole([tenantOne]);

    fireEvent.click(screen.getByText('Add existing user', { selector: 'summary' }));
    fireEvent.change(screen.getByLabelText('Add existing user by email'), {
      target: { value: 'missing@example.com' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'tenant-1',
          userEmail: 'missing@example.com',
          role: 'MEMBER'
        })
      })
    );
    expect(await screen.findByText('User not found: missing@example.com')).toBeVisible();
  });

  it('changes a member role inline', async () => {
    const updatedTenant = {
      ...tenantTwo,
      members: [{ ...tenantTwo.members[0], role: 'OWNER' as const }]
    };
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        membership: { tenantId: 'tenant-2', userId: 'user-2', role: 'OWNER' },
        tenants: [tenantOne, updatedTenant],
        users: baseProps.initialUsers
      })
    });

    renderAdminConsole();
    chooseOption(screen.getByLabelText('Selected tenant'), /Sunday Mixed/);

    fireEvent.click(screen.getByLabelText('Actions for member@example.com'));
    chooseOption(screen.getByLabelText('Tenancy role for member@example.com'), 'Owner');

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'tenant-2',
          userId: 'user-2',
          role: 'OWNER'
        })
      })
    );
    expect(await screen.findByText('Updated member@example.com to OWNER.')).toBeVisible();
  });

  it('removes a member from the selected tenant', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        membership: { tenantId: 'tenant-2', userId: 'user-2', role: 'MEMBER' },
        tenants: [tenantOne, { ...tenantTwo, members: [] }],
        users: baseProps.initialUsers
      })
    });

    renderAdminConsole();
    chooseOption(screen.getByLabelText('Selected tenant'), /Sunday Mixed/);

    fireEvent.click(screen.getByLabelText('Actions for member@example.com'));
    const memberPanel = screen.getByText('Member User').closest('li');
    expect(memberPanel).not.toBeNull();
    fireEvent.click(
      within(memberPanel as HTMLElement).getByRole('button', {
        name: 'Remove member@example.com from Sunday Mixed'
      })
    );

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/admin/tenants/memberships', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'tenant-2',
          userId: 'user-2'
        })
      })
    );
    expect(await screen.findByText('No users have access to this tenant.')).toBeVisible();
  });
});
