import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, sep } from 'node:path';

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  encoding: 'utf8'
}).trim();
const concurrency = Number(process.env.BOWLING_COMMIT_JOBS ?? 6);
if (!Number.isInteger(concurrency) || concurrency < 1) {
  throw new Error('BOWLING_COMMIT_JOBS must be a positive integer');
}

function listenOnLocalPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const temp = mkdtempSync(join(tmpdir(), 'bowling-pre-commit-'));
const snapshot = join(temp, 'staged');
const app = join(snapshot, 'bowling-scorecard');
const reportRoot = join(repoRoot, 'bowling-scorecard', 'output', 'playwright', 'pre-commit', basename(temp));
const reportFolders = [];
const portReservations = [];
const signalExitCodes = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
function recordSignal(signal) {
  process.exitCode = signalExitCodes[signal];
}
for (const signal of Object.keys(signalExitCodes)) process.on(signal, recordSignal);

try {
  console.log('pre-commit: preparing the staged snapshot');
  execFileSync('git', ['checkout-index', '--all', `--prefix=${snapshot}${sep}`], {
    cwd: repoRoot,
    stdio: 'inherit'
  });

  const gitVariables = execFileSync('git', ['rev-parse', '--local-env-vars'], {
    cwd: repoRoot,
    encoding: 'utf8'
  }).trim().split('\n');
  for (const variable of [...gitVariables, 'NODE_OPTIONS', 'VSCODE_INSPECTOR_OPTIONS']) {
    delete process.env[variable];
  }
  process.env.NEXT_TELEMETRY_DISABLED = '1';

  const workspaces = ['lint', 'browser', 'fullstack'].map((name) => {
    const workspace = join(temp, name);
    cpSync(app, workspace, { recursive: true, verbatimSymlinks: true });
    symlinkSync(join(app, 'node_modules'), join(workspace, 'node_modules'), 'dir');
    return workspace;
  });
  const [lint, browser, fullstack] = workspaces;
  reportFolders.push([join(app, 'coverage'), 'coverage']);
  reportFolders.push([join(browser, 'output', 'playwright'), 'browser']);
  reportFolders.push([join(fullstack, 'output', 'playwright'), 'fullstack']);

  execFileSync('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund'], {
    cwd: app,
    stdio: 'inherit'
  });

  const concurrently = createRequire(join(app, 'package.json'))('concurrently');

  portReservations.push(await listenOnLocalPort());
  portReservations.push(await listenOnLocalPort());
  const [browserPort, fullstackPort] = portReservations.map((server) => String(server.address().port));
  for (const server of portReservations) server.close();
  if (process.exitCode) throw new Error('pre-commit interrupted during setup');

  const { result } = concurrently([
    { name: 'lint', command: 'npm run lint', cwd: lint },
    { name: 'coverage', command: 'npm run test:coverage -- --testTimeout=15000', cwd: app },
    { name: 'integration', command: 'npm run test:integration -- --testTimeout=15000', cwd: app },
    {
      name: 'docker',
      command: 'docker build --progress=plain -f bowling-scorecard/Dockerfile --target runner .',
      cwd: snapshot
    },
    {
      name: 'browser',
      command: 'npm run test:e2e -- --workers=2',
      cwd: browser,
      env: {
        BOWLING_PLAYWRIGHT_PORT: browserPort,
        NEXTAUTH_URL: `http://127.0.0.1:${browserPort}`,
        NEXTAUTH_SECRET: 'browser-e2e-test-secret'
      }
    },
    {
      name: 'fullstack',
      command: 'npm run test:e2e:fullstack',
      cwd: fullstack,
      env: { BOWLING_PLAYWRIGHT_PORT: fullstackPort }
    }
  ], { maxProcesses: concurrency, timings: true });

  try {
    await result;
  } catch {
    process.exitCode ||= 1;
  }
} finally {
  for (const server of portReservations) {
    if (server.listening) server.close();
  }
  try {
    for (const [source, name] of reportFolders) {
      if (existsSync(source)) cpSync(source, join(reportRoot, name), { recursive: true });
    }
    if (existsSync(reportRoot)) console.log(`pre-commit: reports saved to ${reportRoot}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
