import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { TenantInviteControls } from './TenantInviteControls';

test('shares the generated invite URL through the native share API', async () => {
  const inviteUrl = 'https://bowling.example.test/signup?invite=sample';
  const share = jest.fn().mockResolvedValue(undefined);
  const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');
  const writeText = jest.fn().mockResolvedValue(undefined);
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const originalFetch = global.fetch;
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ url: inviteUrl, expiresAt: '2026-12-12T12:00:00Z' })
  });

  try {
    render(<TenantInviteControls tenantId="tenant-1" buttonStyle={{}} disabledButtonStyle={{}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate invite link' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({
      url: inviteUrl
    }));
    expect(writeText).toHaveBeenCalledWith(inviteUrl);
  } finally {
    global.fetch = originalFetch;
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
    if (originalShare) {
      Object.defineProperty(navigator, 'share', originalShare);
    } else {
      Reflect.deleteProperty(navigator, 'share');
    }
  }
});
