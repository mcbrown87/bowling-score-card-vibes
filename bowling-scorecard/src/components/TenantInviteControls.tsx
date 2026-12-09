'use client';

import { useState, type CSSProperties } from 'react';

type Props = {
  tenantId: string;
  buttonStyle: CSSProperties;
  disabledButtonStyle: CSSProperties;
};

export function TenantInviteControls({ tenantId, buttonStyle, disabledButtonStyle }: Props) {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [manualLink, setManualLink] = useState('');

  async function generateInvite() {
    setPending(true);
    setStatus('');
    setManualLink('');
    try {
      const response = await fetch('/api/admin/tenants/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId })
      });
      const data = await response.json();
      if (!response.ok) {
        setStatus(data.error ?? 'Unable to generate an invite.');
        return;
      }

      const copy = navigator.clipboard?.writeText(data.url);
      const share = navigator.share?.({ url: data.url });
      const [copied, shared] = await Promise.allSettled([copy, share]);
      if (!copy || copied.status === 'rejected') {
        setManualLink(data.url);
        setStatus('Select and copy the link manually.');
      } else if (shared.status === 'rejected' && shared.reason?.name !== 'AbortError') {
        setStatus('Invite copied. Native sharing was unavailable.');
      } else {
        setStatus('Invite link copied.');
      }
    } catch {
      setStatus('Unable to generate an invite.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div style={{ marginTop: '14px' }}>
      <button
        type="button"
        disabled={pending}
        onClick={generateInvite}
        style={pending ? disabledButtonStyle : buttonStyle}
      >
        {pending ? 'Generating…' : 'Generate invite link'}
      </button>
      {manualLink && (
        <input
          aria-label="Invite link"
          value={manualLink}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
          style={{ width: '100%' }}
        />
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
