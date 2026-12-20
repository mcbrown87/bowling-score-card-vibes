import { execFileSync } from 'node:child_process';

import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';

export default async function globalSetup() {
  const services = await Promise.allSettled([
    new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bowling_scorecard_test')
      .withUsername('postgres')
      .withPassword('postgres')
      .start(),
    new RedisContainer('redis:7-alpine').start()
  ]);

  try {
    const [postgres, redis] = services.map((service) => {
      if (service.status === 'rejected') throw service.reason;
      return service.value;
    });

    process.env.DATABASE_URL = postgres.getConnectionUri();
    process.env.REDIS_URL = redis.getConnectionUrl();
    process.env.SCORE_ESTIMATE_QUEUE = `score-estimates-test-${process.pid}`;

    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit'
    });
    globalThis.__integrationContainers = { postgres, redis };
  } catch (error) {
    await Promise.allSettled(services.flatMap((service) => (
      service.status === 'fulfilled' ? [service.value.stop()] : []
    )));
    throw error;
  }
}
