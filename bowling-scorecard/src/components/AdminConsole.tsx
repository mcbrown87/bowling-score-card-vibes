'use client';

import * as Accordion from '@radix-ui/react-accordion';
import { CheckCircle2, ChevronDown, Plus, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SelectField, SelectOption } from './SelectField';
import { TenantInviteControls } from './TenantInviteControls';
import styles from './AdminConsole.module.css';

type TenantMember = {
  userId: string;
  email: string;
  name: string | null;
  role: 'OWNER' | 'MEMBER';
  lastActiveAt: string | null;
  lastLoginAt: string | null;
  isActiveTenant: boolean;
};

type TenantSummary = {
  id: string;
  name: string;
  createdAt: string;
  imageCount: number;
  playerCount: number;
  teamCount: number;
  members: TenantMember[];
};

type AdminUser = {
  id: string;
  email: string;
  name: string | null;
};

type AdminConsoleProps = {
  initialTenants: TenantSummary[];
  initialUsers: AdminUser[];
};

const cardStyle = {
  border: '1px solid #334155',
  borderRadius: '18px',
  padding: '20px',
  background: 'linear-gradient(180deg, #0b1738 0%, #08102a 100%)',
  boxShadow: '0 18px 36px rgba(2, 6, 23, 0.45)'
} as const;

const labelStyle = {
  display: 'grid',
  gap: '6px',
  fontWeight: 600,
  color: '#cbd5e1'
} as const;

const inputStyle = {
  borderRadius: '10px',
  width: '100%',
  minWidth: 0,
  border: '1px solid #475569',
  padding: '10px 12px',
  fontSize: '16px',
  background: '#0f172a',
  color: '#f8fafc'
} as const;

const buttonStyle = {
  alignItems: 'center',
  borderRadius: '8px',
  border: 'none',
  background: 'linear-gradient(135deg, #1d4ed8, #0ea5e9)',
  color: '#f8fafc',
  display: 'inline-flex',
  font: 'inherit',
  padding: '10px 16px',
  fontWeight: 700,
  justifyContent: 'center',
  lineHeight: 1.2,
  minHeight: '42px',
  cursor: 'pointer',
  boxShadow: '0 12px 24px rgba(14, 165, 233, 0.22)'
} as const;

const secondaryButtonStyle = {
  ...buttonStyle,
  textDecoration: 'none',
  background: '#164e63',
  boxShadow: 'none'
} as const;

const subtleButtonStyle = {
  ...buttonStyle,
  background: '#1e293b',
  boxShadow: 'none',
  border: '1px solid #475569'
} as const;

const disabledButtonStyle = {
  ...subtleButtonStyle,
  opacity: 0.52,
  cursor: 'not-allowed'
} as const;

const sortTenantsByImageCount = (tenants: TenantSummary[]) =>
  [...tenants].sort((first, second) => second.imageCount - first.imageCount);

export function AdminConsole({
  initialTenants,
  initialUsers
}: AdminConsoleProps) {
  const [tenants, setTenants] = useState(initialTenants);
  const [users, setUsers] = useState(initialUsers);
  const [tenantId, setTenantId] = useState(() => sortTenantsByImageCount(initialTenants)[0]?.id ?? '');
  const [newTenantName, setNewTenantName] = useState('');
  const [selectedTenantName, setSelectedTenantName] = useState('');
  const [tenantUserEmail, setTenantUserEmail] = useState('');
  const [tenantRole, setTenantRole] = useState<TenantMember['role']>('MEMBER');
  const [savingTenant, setSavingTenant] = useState(false);
  const [creatingTenant, setCreatingTenant] = useState(false);
  const [renamingTenant, setRenamingTenant] = useState(false);
  const [mutatingMemberId, setMutatingMemberId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [activityDateFormat, setActivityDateFormat] = useState<Intl.DateTimeFormat>();

  useEffect(() => {
    setActivityDateFormat(new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    }));
  }, []);

  const sortedTenants = useMemo(
    () => sortTenantsByImageCount(tenants),
    [tenants]
  );
  const selectedTenant = sortedTenants.find((tenant) => tenant.id === tenantId) ?? sortedTenants[0] ?? null;
  const selectedTenantOwners = selectedTenant?.members.filter((member) => member.role === 'OWNER') ?? [];
  const selectedTenantMemberEmails = useMemo(
    () => new Set(selectedTenant?.members.map((member) => member.email) ?? []),
    [selectedTenant]
  );
  const availableTenantUsers = useMemo(
    () => users.filter((user) => !selectedTenantMemberEmails.has(user.email)),
    [selectedTenantMemberEmails, users]
  );
  const trimmedSelectedTenantName = selectedTenantName.trim();

  useEffect(() => {
    setSelectedTenantName(selectedTenant?.name ?? '');
  }, [selectedTenant?.id, selectedTenant?.name]);

  const refreshTenants = useCallback(async () => {
    const response = await fetch('/api/admin/tenants/memberships');
    const data = await response.json();

    if (!response.ok || !data?.success) {
      throw new Error(data?.error ?? 'Unable to refresh tenants');
    }

    setTenants(data.tenants);
    setUsers(data.users);
  }, []);

  const saveTenantMembership = async () => {
    const trimmedUserEmail = tenantUserEmail.trim();

    if (!trimmedUserEmail) {
      setMessage('Enter an existing user email before assigning tenancy.');
      return;
    }

    if (!tenantId) {
      setMessage('Select a tenant before assigning users.');
      return;
    }

    setSavingTenant(true);
    setMessage(null);

    try {
      const response = await fetch('/api/admin/tenants/memberships', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          userEmail: trimmedUserEmail,
          role: tenantRole
        })
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? 'Unable to save tenant membership');
      }

      setTenantUserEmail('');
      setTenants(data.tenants);
      setUsers(data.users);
      setMessage(`Added ${data.user.email} to ${data.tenant.name} as ${data.membership.role}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to save tenant membership');
    } finally {
      setSavingTenant(false);
    }
  };

  const updateTenantMemberRole = async (member: TenantMember, role: TenantMember['role']) => {
    if (!selectedTenant || member.role === role) {
      return;
    }

    setMutatingMemberId(member.userId);
    setMessage(null);

    try {
      const response = await fetch('/api/admin/tenants/memberships', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: selectedTenant.id,
          userId: member.userId,
          role
        })
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? 'Unable to update tenant member role');
      }

      setTenants(data.tenants);
      setUsers(data.users);
      setMessage(`Updated ${member.email} to ${role}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to update tenant member role');
    } finally {
      setMutatingMemberId(null);
    }
  };

  const setActiveTenantForMember = async (member: TenantMember) => {
    if (!selectedTenant || member.isActiveTenant) {
      return;
    }

    setMutatingMemberId(member.userId);
    setMessage(null);

    try {
      const response = await fetch('/api/admin/tenants/memberships', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: selectedTenant.id,
          userId: member.userId,
          setActiveTenant: true
        })
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? 'Unable to set active tenant');
      }

      setTenants(data.tenants);
      setUsers(data.users);
      setMessage(`Set ${selectedTenant.name} as active for ${member.email}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to set active tenant');
    } finally {
      setMutatingMemberId(null);
    }
  };

  const removeTenantMember = async (member: TenantMember) => {
    if (!selectedTenant) {
      return;
    }

    setMutatingMemberId(member.userId);
    setMessage(null);

    try {
      const response = await fetch('/api/admin/tenants/memberships', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: selectedTenant.id,
          userId: member.userId
        })
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? 'Unable to remove tenant member');
      }

      setTenants(data.tenants);
      setUsers(data.users);
      setMessage(`Removed ${member.email} from ${selectedTenant.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to remove tenant member');
    } finally {
      setMutatingMemberId(null);
    }
  };

  const createTenant = async () => {
    const trimmedTenantName = newTenantName.trim();

    if (!trimmedTenantName) {
      setMessage('Enter a tenant name before creating it.');
      return;
    }

    setCreatingTenant(true);
    setMessage(null);

    try {
      const response = await fetch('/api/admin/tenants/memberships', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantName: trimmedTenantName
        })
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? 'Unable to create tenant');
      }

      setNewTenantName('');
      setTenantId(data.tenant.id);
      setTenants(data.tenants);
      setUsers(data.users);
      setMessage(`Created tenant ${data.tenant.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to create tenant');
    } finally {
      setCreatingTenant(false);
    }
  };

  const renameSelectedTenant = async () => {
    if (!selectedTenant) {
      return;
    }

    if (!trimmedSelectedTenantName) {
      setMessage('Enter a tenant name before renaming it.');
      return;
    }

    if (trimmedSelectedTenantName === selectedTenant.name) {
      setMessage('Tenant name is already up to date.');
      return;
    }

    setRenamingTenant(true);
    setMessage(null);

    try {
      const response = await fetch('/api/admin/tenants/memberships', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: selectedTenant.id,
          tenantName: trimmedSelectedTenantName
        })
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? 'Unable to rename tenant');
      }

      setTenants(data.tenants);
      setUsers(data.users);
      setMessage(`Renamed tenant to ${data.tenant.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to rename tenant');
    } finally {
      setRenamingTenant(false);
    }
  };

  return (
    <div className={styles.console}>
      <section className={styles.selection} style={cardStyle}>
        <div className={styles.toolbar}>
          <h1>Tenants</h1>
          <button
            type="button"
            style={secondaryButtonStyle}
            onClick={() => {
              void refreshTenants().catch((error) => {
                setMessage(error instanceof Error ? error.message : 'Unable to refresh tenants');
              });
            }}
          >
            <RefreshCw size={16} aria-hidden />
            Refresh
          </button>
        </div>
        <label style={labelStyle}>
          Selected tenant
          <SelectField
            style={inputStyle}
            value={selectedTenant?.id ?? ''}
            onValueChange={(value) => {
              setTenantId(value);
              setTenantUserEmail('');
              setTenantRole('MEMBER');
              setMessage(null);
            }}
            disabled={tenants.length === 0}
            placeholder="No tenants yet"
          >
            {sortedTenants.map((tenant) => (
              <SelectOption key={tenant.id} value={tenant.id}>
                {tenant.name} · {tenant.imageCount} {tenant.imageCount === 1 ? 'image' : 'images'} ·{' '}
                {tenant.members.length} {tenant.members.length === 1 ? 'member' : 'members'}
              </SelectOption>
            ))}
          </SelectField>
        </label>
        <details>
          <summary>New tenant</summary>
          <div
            className={styles.createRow}
            style={{
              alignItems: 'end',
              border: '1px solid #334155',
              borderRadius: '12px',
              display: 'grid',
              gap: '12px',
              marginTop: '16px',
              padding: '14px',
              background: '#0f172a'
            }}
          >
            <label style={labelStyle}>
              New tenant
              <input
                value={newTenantName}
                onChange={(event) => setNewTenantName(event.target.value)}
                style={inputStyle}
              />
            </label>
            <button
              type="button"
              style={buttonStyle}
              onClick={createTenant}
              disabled={creatingTenant}
            >
              <Plus size={16} aria-hidden />
              {creatingTenant ? 'Creating...' : 'Create tenant'}
            </button>
          </div>
        </details>
      </section>

      {message && <p className={styles.feedback} role="status">{message}</p>}

      {selectedTenant && (
        <section key={selectedTenant.id} className={styles.tenant} style={cardStyle}>
          <header>
            <h2>{selectedTenant.name}</h2>
            <p className={styles.metadata}>
              {selectedTenant.imageCount} images · {selectedTenant.playerCount} players · {selectedTenant.teamCount} teams
            </p>
            <TenantInviteControls
              tenantId={selectedTenant.id}
              buttonStyle={secondaryButtonStyle}
              disabledButtonStyle={disabledButtonStyle}
            />
          </header>

          <details>
            <summary>Tenant actions</summary>
            <p className={styles.metadata}>
              Created {new Date(selectedTenant.createdAt).toLocaleDateString()} · {selectedTenantOwners.length}{' '}
              {selectedTenantOwners.length === 1 ? 'owner' : 'owners'}
            </p>
            <p className={styles.metadata}>Tenant ID {selectedTenant.id}</p>
            <div
              className={styles.renameRow}
              style={{
                alignItems: 'end',
                display: 'grid',
                gap: '8px',
                marginTop: '14px'
              }}
            >
              <label style={labelStyle}>
                Tenant name
                <input
                  value={selectedTenantName}
                  onChange={(event) => setSelectedTenantName(event.target.value)}
                  style={inputStyle}
                />
              </label>
              <button
                type="button"
                style={
                  renamingTenant ||
                  !trimmedSelectedTenantName ||
                  trimmedSelectedTenantName === selectedTenant.name
                    ? disabledButtonStyle
                    : subtleButtonStyle
                }
                onClick={renameSelectedTenant}
                disabled={
                  renamingTenant ||
                  !trimmedSelectedTenantName ||
                  trimmedSelectedTenantName === selectedTenant.name
                }
              >
                {renamingTenant ? 'Saving...' : 'Rename'}
              </button>
            </div>
          </details>

          <section className={styles.members} aria-label="Members">
            <h3>Members ({selectedTenant.members.length})</h3>
            {selectedTenantOwners.length === 0 && (
              <p className={styles.warning}>This tenant has no owner.</p>
            )}
            <Accordion.Root type="single" collapsible className={styles.accordion}>
              <Accordion.Item value="add-user" className={styles.accordionItem}>
                <Accordion.Header asChild>
                  <h4 className={styles.accordionHeading}>
                    <Accordion.Trigger className={styles.accordionTrigger}>
                      Add existing user
                      <ChevronDown size={16} aria-hidden />
                    </Accordion.Trigger>
                  </h4>
                </Accordion.Header>
                <Accordion.Content className={styles.accordionContent}>
                  <div
                    style={{
                      display: 'grid',
                      gap: '14px',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
                      marginTop: '12px'
                    }}
                  >
                    <label style={labelStyle}>
                      Add existing user by email
                      <input
                        list="tenant-user-options"
                        type="email"
                        aria-label="Add existing user by email"
                        value={tenantUserEmail}
                        onChange={(event) => setTenantUserEmail(event.target.value)}
                        style={inputStyle}
                      />
                      <datalist id="tenant-user-options">
                        {availableTenantUsers.map((user) => (
                          <option key={user.id} value={user.email}>
                            {user.name ? `${user.name} (${user.email})` : user.email}
                          </option>
                        ))}
                      </datalist>
                    </label>
                    <label style={labelStyle}>
                      Role
                      <SelectField
                        value={tenantRole}
                        onValueChange={(value) => setTenantRole(value as TenantMember['role'])}
                        style={inputStyle}
                      >
                        <SelectOption value="MEMBER">Read-only member</SelectOption>
                        <SelectOption value="OWNER">Owner</SelectOption>
                      </SelectField>
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '16px' }}>
                    <button
                      type="button"
                      style={buttonStyle}
                      onClick={saveTenantMembership}
                      disabled={savingTenant}
                    >
                      <UserPlus size={16} aria-hidden />
                      {savingTenant ? 'Saving...' : 'Add user'}
                    </button>
                    {availableTenantUsers.length === 0 && (
                      <span style={{ color: '#93c5fd', alignSelf: 'center' }}>
                        Every existing user already has access to this tenant.
                      </span>
                    )}
                  </div>
                  {availableTenantUsers.length > 0 && (
                    <div
                      style={{
                        display: 'flex',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginTop: '10px'
                      }}
                    >
                      {availableTenantUsers.slice(0, 6).map((user) => (
                        <button
                          key={user.id}
                          type="button"
                          style={subtleButtonStyle}
                          onClick={() => setTenantUserEmail(user.email)}
                        >
                          {user.name ?? user.email}
                        </button>
                      ))}
                    </div>
                  )}
                </Accordion.Content>
              </Accordion.Item>
              <Accordion.Item value="role-guide" className={styles.accordionItem}>
                <Accordion.Header asChild>
                  <h4 className={styles.accordionHeading}>
                    <Accordion.Trigger className={styles.accordionTrigger}>
                      Role guide
                      <ChevronDown size={16} aria-hidden />
                    </Accordion.Trigger>
                  </h4>
                </Accordion.Header>
                <Accordion.Content className={styles.accordionContent}>
                  <p className={styles.metadata}>
                    <strong>Owner</strong> can upload, edit scores, manage teams, delete images, and manage roster state.
                  </p>
                  <p className={styles.metadata}>
                    <strong>Read-only member</strong> can browse shared images, players, teams, and scores.
                  </p>
                </Accordion.Content>
              </Accordion.Item>
            </Accordion.Root>
            {selectedTenant.members.length === 0 ? (
              <p className={styles.metadata}>No users have access to this tenant.</p>
            ) : (
              <ul className={styles.memberList}>
                {selectedTenant.members.map((member) => {
                  const isMutating = mutatingMemberId === member.userId;
                  return (
                    <li key={member.userId} className={styles.member}>
                      <div>
                        <strong>{member.name ?? member.email}</strong>
                        {member.name && <p className={styles.metadata}>{member.email}</p>}
                        <p className={styles.metadata}>
                          {member.role === 'OWNER' ? 'Owner' : 'Read-only member'}
                          {member.isActiveTenant && <span className={styles.active}> · Active</span>}
                        </p>
                        {([
                          ['Last active', member.lastActiveAt],
                          ['Last signed in', member.lastLoginAt]
                        ] as const).map(([label, timestamp]) => (
                          <p key={label} className={styles.metadata}>
                            {label}: {timestamp ? (
                              <time dateTime={timestamp}>
                                {activityDateFormat?.format(new Date(timestamp))}
                              </time>
                            ) : 'No record'}
                          </p>
                        ))}
                      </div>
                      <details>
                        <summary aria-label={`Actions for ${member.email}`}>Member actions</summary>
                        <div className={styles.memberRow}>
                          <label style={labelStyle}>
                            Tenancy role
                            <SelectField
                              value={member.role}
                              onValueChange={(value) =>
                                void updateTenantMemberRole(member, value as TenantMember['role'])
                              }
                              disabled={isMutating}
                              style={inputStyle}
                              aria-label={`Tenancy role for ${member.email}`}
                            >
                              <SelectOption value="MEMBER">Read-only member</SelectOption>
                              <SelectOption value="OWNER">Owner</SelectOption>
                            </SelectField>
                          </label>
                          {!member.isActiveTenant && (
                            <button
                              type="button"
                              style={subtleButtonStyle}
                              onClick={() => void setActiveTenantForMember(member)}
                              disabled={isMutating}
                              aria-label={`Set ${selectedTenant.name} active for ${member.email}`}
                            >
                              <CheckCircle2 size={16} aria-hidden />
                              Set active
                            </button>
                          )}
                          <button
                            type="button"
                            style={subtleButtonStyle}
                            onClick={() => void removeTenantMember(member)}
                            disabled={isMutating}
                            aria-label={`Remove ${member.email} from ${selectedTenant.name}`}
                          >
                            <Trash2 size={16} aria-hidden />
                            Remove
                          </button>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </section>
      )}
    </div>
  );
}
