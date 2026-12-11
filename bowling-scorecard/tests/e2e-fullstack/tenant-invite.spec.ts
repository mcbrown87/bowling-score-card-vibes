import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';

test('admin invite creates a read-only tenant member and can only be used once', async ({ page, browser }) => {
  const prisma = new PrismaClient();
  const id = randomUUID();
  const adminEmail = `invite-admin-${id}@example.test`;
  const memberEmail = `invite-member-${id}@example.test`;
  const password = 'fullstack-password-123';
  let tenantId: string | undefined;

  try {
    const registration = await page.request.post('/api/auth/signup', {
      data: { name: 'Invite Test Tenant', email: adminEmail, password }
    });
    expect(registration.ok()).toBe(true);
    const admin = await prisma.user.update({
      where: { email: adminEmail },
      data: { role: 'ADMIN' }
    });
    tenantId = admin.activeTenantId ?? undefined;
    expect(tenantId).toBeTruthy();

    await page.goto('/login');
    await page.getByLabel('Email').fill(adminEmail);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page).toHaveURL('/');
    await page.goto('/admin');
    const tenantPicker = page.getByRole('combobox', { name: 'Selected tenant' });
    const tenantOption = tenantPicker.getByRole('option', { name: /^Invite Test Tenant ·/ });
    await tenantPicker.selectOption({ label: await tenantOption.innerText() });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => navigator.clipboard.writeText('previous clipboard content'));
    await page.evaluate(() => {
      // Model native Copy on platforms that concatenate the URL and share text.
      navigator.share = ({ url, text }) =>
        navigator.clipboard.writeText([url, text].filter(Boolean).join(' '));
    });
    const inviteResponse = page.waitForResponse(
      (response) => response.url().endsWith('/api/admin/tenants/invites') && response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Generate invite link' }).click();
    const response = await inviteResponse;
    expect(response.status()).toBe(201);
    const { url: issuedUrl } = await response.json();
    await expect(page.getByRole('status').filter({ hasText: 'Invite link copied.' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(issuedUrl);
    const inviteUrl = await page.evaluate(() => navigator.clipboard.readText());

    const recipient = await browser.newContext({ baseURL: new URL(inviteUrl).origin });
    try {
      const signup = await recipient.newPage();
      await signup.goto(inviteUrl);
      await expect(signup.getByText('Join Invite Test Tenant with read-only access.')).toBeVisible();
      await signup.getByLabel('Name').fill('Invited Member');
      await signup.getByLabel('Email').fill(memberEmail);
      await signup.getByLabel('Password').fill(password);
      await signup.getByRole('button', { name: 'Sign Up' }).click();
      await expect(signup.getByText('Signed in as Invited Member')).toBeVisible();
      expect((await signup.request.post('/api/extract-scores')).status()).toBe(403);

      await signup.goto('/library');
      await expect(signup).toHaveURL(/\/library$/);
      const library = await signup.request.get('/api/stored-images');
      expect(library.ok()).toBe(true);
      expect(await library.json()).toMatchObject({ canEdit: false });
      const member = await prisma.user.findUniqueOrThrow({
        where: { email: memberEmail },
        include: { tenantMemberships: true }
      });
      expect(member).toMatchObject({
        role: 'USER',
        activeTenantId: tenantId,
        tenantMemberships: [expect.objectContaining({ tenantId, role: 'MEMBER' })]
      });

      await signup.getByRole('button', { name: 'Sign Out' }).click();
      await expect(signup).toHaveURL(/\/login/);
      await signup.goto(inviteUrl);
      await expect(signup.getByText('This invite is unavailable.', { exact: false })).toBeVisible();
    } finally {
      await recipient.close();
    }
  } finally {
    await prisma.user.deleteMany({ where: { email: { in: [adminEmail, memberEmail] } } });
    if (tenantId) {
      await prisma.tenant.delete({ where: { id: tenantId } });
    }
    await prisma.$disconnect();
  }
});
