import path from 'node:path';

import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';

const uploadFixturePath = path.resolve(__dirname, '../../TestImages/blah.jpg');

const createStorageClient = () =>
  new S3Client({
    endpoint: process.env.STORAGE_ENDPOINT,
    region: process.env.STORAGE_REGION ?? 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.STORAGE_ACCESS_KEY as string,
      secretAccessKey: process.env.STORAGE_SECRET_KEY as string
    }
  });

test('authenticated upload persists through PostgreSQL, Redis, and RustFS with tenant isolation', async ({
  page
}) => {
  const prisma = new PrismaClient();
  const storage = createStorageClient();
  const firstEmail = `fullstack-owner-${Date.now()}@example.test`;
  const secondEmail = `fullstack-other-${Date.now()}@example.test`;
  const password = 'fullstack-password-123';

  try {
    await page.goto('/signup');
    await page.getByLabel('Name').fill('Full Stack Owner');
    await page.getByLabel('Email').fill(firstEmail);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign Up' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText('Signed in as Full Stack Owner')).toBeVisible();

    const extractionResponsePromise = page.waitForResponse(
      (response) => response.url().endsWith('/api/extract-scores') && response.request().method() === 'POST'
    );
    await page.getByLabel('Upload scorecard').setInputFiles(uploadFixturePath);
    const extractionResponse = await extractionResponsePromise;
    expect(extractionResponse.status()).toBe(202);
    const extraction = await extractionResponse.json();
    const imageId = extraction.storedImage.id as string;
    const objectKey = extraction.storedImage.objectKey as string;

    await expect
      .poll(async () => {
        const request = await prisma.lLMRequest.findFirst({ where: { storedImageId: imageId } });
        return request?.status;
      })
      .toBe('succeeded');
    await expect
      .poll(() => prisma.bowlingScore.count({ where: { storedImageId: imageId } }))
      .toBeGreaterThan(0);

    const storedImage = await prisma.storedImage.findUniqueOrThrow({ where: { id: imageId } });
    const firstUser = await prisma.user.findUniqueOrThrow({ where: { email: firstEmail } });
    expect(storedImage.tenantId).toBe(firstUser.activeTenantId);
    expect(storedImage.objectKey).toBe(objectKey);

    await expect(
      storage.send(
        new HeadObjectCommand({ Bucket: process.env.STORAGE_BUCKET, Key: objectKey })
      )
    ).resolves.toMatchObject({ ContentType: 'image/jpeg' });

    const contentResponse = await page.request.get(`/api/stored-images/${imageId}/content`);
    expect(contentResponse.status()).toBe(200);
    expect(contentResponse.headers()['content-type']).toContain('image/jpeg');
    expect((await contentResponse.body()).byteLength).toBeGreaterThan(0);

    await page.goto('/library');
    await expect(page.getByAltText('Uploaded scorecard blah.jpg')).toBeVisible();
    await page.getByText('Review or correct scores', { exact: true }).click();
    await expect(page.getByTestId('scorecard-root')).toBeVisible();

    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/signup');
    await page.getByLabel('Name').fill('Other Tenant');
    await page.getByLabel('Email').fill(secondEmail);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign Up' }).click();
    await expect(page).toHaveURL('/');

    const forbiddenContent = await page.request.get(`/api/stored-images/${imageId}/content`);
    expect(forbiddenContent.status()).toBe(404);
    const otherLibrary = await page.request.get('/api/stored-images');
    expect((await otherLibrary.json()).images).toEqual([]);

    await page.getByRole('button', { name: 'Sign Out' }).click();
    // Wait for the signout redirect to confirm the session cookie has been cleared.
    await expect(page).toHaveURL(/\/login/);
    // NextAuth v4 signOut() uses window.location.href (a full browser navigation),
    // so the SSR'd login page HTML arrives before React hydrates. page.goto() waits
    // for the 'load' event, guaranteeing the JS bundle has run and React has
    // attached LoginForm's onSubmit handler before we fill the credentials.
    await page.goto('/login');
    await page.getByLabel('Email').fill(firstEmail);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page).toHaveURL('/');

    const deleteResponse = await page.request.delete(`/api/stored-images/${imageId}`);
    expect(deleteResponse.status()).toBe(200);
    await expect(prisma.storedImage.findUnique({ where: { id: imageId } })).resolves.toBeNull();
    await expect(
      storage.send(new GetObjectCommand({ Bucket: process.env.STORAGE_BUCKET, Key: objectKey }))
    ).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } });
  } finally {
    storage.destroy();
    await prisma.$disconnect();
  }
});
