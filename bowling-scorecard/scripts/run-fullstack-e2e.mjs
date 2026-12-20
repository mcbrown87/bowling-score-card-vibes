import { execFileSync, spawnSync } from 'node:child_process';

import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { GenericContainer, Wait } from 'testcontainers';

const storageAccessKey = 'rustfsadmin';
const storageSecretKey = 'rustfsadmin';
const storageBucket = 'bowling-scorecards-e2e';
const port = process.env.BOWLING_PLAYWRIGHT_PORT ?? '3100';

const containers = [];

try {
  const services = await Promise.allSettled([
    new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bowling_scorecard_e2e')
      .withUsername('postgres')
      .withPassword('postgres')
      .start(),
    new RedisContainer('redis:7-alpine').start(),
    new GenericContainer('rustfs/rustfs:1.0.4')
      .withEnvironment({
        RUSTFS_ACCESS_KEY: storageAccessKey,
        RUSTFS_SECRET_KEY: storageSecretKey
      })
      .withExposedPorts(9000)
      .withWaitStrategy(Wait.forListeningPorts())
      .start()
  ]);
  for (const service of services) {
    if (service.status === 'fulfilled') containers.push(service.value);
  }
  const [postgres, redis, storage] = services.map((service) => {
    if (service.status === 'rejected') throw service.reason;
    return service.value;
  });

  const storageEndpoint = `http://${storage.getHost()}:${storage.getMappedPort(9000)}`;
  const testEnvironment = {
    ...process.env,
    DATABASE_URL: postgres.getConnectionUri(),
    REDIS_URL: redis.getConnectionUrl(),
    SCORE_ESTIMATE_QUEUE: `score-estimates-e2e-${process.pid}`,
    STORAGE_ENDPOINT: storageEndpoint,
    STORAGE_BUCKET: storageBucket,
    STORAGE_ACCESS_KEY: storageAccessKey,
    STORAGE_SECRET_KEY: storageSecretKey,
    STORAGE_REGION: 'us-east-1',
    STORAGE_USE_SSL: 'false',
    DEFAULT_PROVIDER: 'stub',
    NEXTAUTH_SECRET: 'fullstack-e2e-secret-not-for-production',
    NEXTAUTH_URL: `http://127.0.0.1:${port}`,
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    PLAYWRIGHT_FULLSTACK: 'true'
  };

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: process.cwd(),
    env: testEnvironment,
    stdio: 'inherit'
  });
  execFileSync('node', ['scripts/ensure-storage-bucket.cjs'], {
    cwd: process.cwd(),
    env: testEnvironment,
    stdio: 'inherit'
  });

  const result = spawnSync(
    'npx',
    ['playwright', 'test', '--config', 'playwright.fullstack.config.ts'],
    {
      cwd: process.cwd(),
      env: testEnvironment,
      stdio: 'inherit'
    }
  );

  if (result.error) {
    throw result.error;
  }
  process.exitCode = result.status ?? 1;
} finally {
  await Promise.allSettled(containers.map((container) => container.stop()));
}
