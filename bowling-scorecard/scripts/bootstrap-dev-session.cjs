require('dotenv/config');
require('tsx/cjs');

const fs = require('node:fs/promises');
const path = require('node:path');
const process = require('node:process');
const { execFileSync } = require('node:child_process');

const { syncBeerFrames } = require('../src/server/services/beerFrames.ts');
const { lockLeagueGameSource } = require('../src/server/services/leagueGameResults.ts');

const { chromium } = require('playwright');
const { hash } = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

const appUrl = process.env.NEXTAUTH_URL || 'http://localhost:3000';
const repoRoot = path.resolve(__dirname, '../..');
const packageRoot = path.resolve(__dirname, '..');
const fixtureImagePath = path.resolve(packageRoot, 'TestImages/sample.jpg');
const browserProfileDir = path.resolve(packageRoot, 'output/playwright/bootstrap-profile');
const browserDownloadsDir = path.resolve(packageRoot, 'output/playwright/downloads');

const databaseUrl = normalizeServiceUrl(process.env.DATABASE_URL, {
  db: 'localhost'
});
const storageEndpoint = normalizeServiceUrl(process.env.STORAGE_ENDPOINT, {
  minio: 'localhost',
  rustfs: 'localhost'
});
const storageBucket = process.env.STORAGE_BUCKET;
const storageAccessKey = process.env.STORAGE_ACCESS_KEY;
const storageSecretKey = process.env.STORAGE_SECRET_KEY;
const storageRegion = process.env.STORAGE_REGION || 'us-east-1';
const storageUseSsl = process.env.STORAGE_USE_SSL !== 'false';
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: databaseUrl
    }
  }
});

const bootstrapUser = {
  email: process.env.BOOTSTRAP_USER_EMAIL || 'dev+bootstrap@example.com',
  password: process.env.BOOTSTRAP_USER_PASSWORD || 'devpassword123',
  name: process.env.BOOTSTRAP_USER_NAME || 'Bootstrap User'
};
const bootstrapExtraUserCount = parseNonNegativeInteger(process.env.BOOTSTRAP_EXTRA_USER_COUNT, 9);
const bootstrapExtraUserPassword = process.env.BOOTSTRAP_EXTRA_USER_PASSWORD || bootstrapUser.password;
const bootstrapExtraUserEmailPrefix =
  process.env.BOOTSTRAP_EXTRA_USER_EMAIL_PREFIX || 'dev+user';
const bootstrapExtraUserEmailDomain =
  process.env.BOOTSTRAP_EXTRA_USER_EMAIL_DOMAIN || 'example.com';

const sampleGames = [
  {
    gameIndex: 0,
    playerName: 'Player One',
    totalScore: 20,
    frames: Array.from({ length: 9 }, () => ({
      rolls: [{ pins: 1 }, { pins: 1 }],
      isStrike: false,
      isSpare: false,
      score: 2
    })),
    tenthFrame: {
      rolls: [{ pins: 1 }, { pins: 1 }, { pins: 0 }],
      isStrike: false,
      isSpare: false,
      score: 20
    }
  },
  {
    gameIndex: 1,
    playerName: 'Player Two',
    totalScore: 30,
    frames: Array.from({ length: 9 }, () => ({
      rolls: [{ pins: 2 }, { pins: 1 }],
      isStrike: false,
      isSpare: false,
      score: 3
    })),
    tenthFrame: {
      rolls: [{ pins: 2 }, { pins: 1 }, { pins: 0 }],
      isStrike: false,
      isSpare: false,
      score: 30
    }
  }
];

const randomGamePlayerName =
  getFlagValue('--random-player-name') ||
  process.env.BOOTSTRAP_RANDOM_PLAYER_NAME ||
  bootstrapUser.name;
const randomGamePlayerNames = (
  process.env.BOOTSTRAP_RANDOM_PLAYER_NAMES || 'M.C.B.,G.M.,K.K.,G.P.,A.R.,D.S.,L.T.,R.W.'
)
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean)
  .slice(0, 8);
const effectiveRandomGamePlayerNames =
  randomGamePlayerNames.length > 0 ? randomGamePlayerNames : [randomGamePlayerName];
const randomTeamNames = (
  getFlagValue('--random-team-names') ||
  process.env.BOOTSTRAP_RANDOM_TEAM_NAMES ||
  'Pin Pushers,Brooklyn Rollers,Spare Change,Ten Pin Tacticians'
)
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean);
const defaultRandomImageCount = 60;
const defaultDisabledRosterPlayerCount = 1;

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function getFlagValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1) {
    return null;
  }
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    return null;
  }
  return value;
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

function parseNonNegativeInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

async function ensurePersonalTenantForUser(user) {
  const existingMembership = await prisma.tenantMembership.findFirst({
    where: { userId: user.id },
    select: { tenantId: true }
  });

  if (existingMembership) {
    await prisma.user.updateMany({
      where: {
        id: user.id,
        activeTenantId: null
      },
      data: {
        activeTenantId: existingMembership.tenantId
      }
    });
    return existingMembership.tenantId;
  }

  const tenant = await prisma.tenant.create({
    data: {
      name: user.name || user.email,
      memberships: {
        create: {
          userId: user.id,
          role: 'OWNER'
        }
      }
    },
    select: { id: true }
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { activeTenantId: tenant.id }
  });

  return tenant.id;
}

const useRandomGames = hasFlag('--random-games') || process.env.BOOTSTRAP_RANDOM_GAMES === 'true';
const bootstrapImageCount = parsePositiveInteger(
  getFlagValue('--image-count') ??
    process.env.BOOTSTRAP_IMAGE_COUNT ??
    (useRandomGames ? String(defaultRandomImageCount) : '1'),
  useRandomGames ? defaultRandomImageCount : 1
);
const disabledRosterPlayerCount = parsePositiveInteger(
  getFlagValue('--disabled-roster-player-count') ??
    process.env.BOOTSTRAP_DISABLED_ROSTER_PLAYER_COUNT ??
    String(defaultDisabledRosterPlayerCount),
  defaultDisabledRosterPlayerCount
);

function normalizeServiceUrl(rawUrl, hostMap) {
  if (!rawUrl) {
    return rawUrl;
  }

  try {
    const parsed = new URL(rawUrl);
    const replacementHost = hostMap[parsed.hostname];

    if (!replacementHost) {
      return rawUrl;
    }

    parsed.hostname = replacementHost;
    return parsed.toString();
  } catch (_error) {
    return rawUrl;
  }
}

function randomInt(min, max) {
  const clampedMin = Math.ceil(min);
  const clampedMax = Math.floor(max);
  return Math.floor(Math.random() * (clampedMax - clampedMin + 1)) + clampedMin;
}

function generateRandomGame(playerName, gameIndex, firstFramePins) {
  const frames = [];
  const rolls = [];

  for (let index = 0; index < 9; index += 1) {
    const firstRoll = index === 0 && firstFramePins !== undefined ? firstFramePins : randomInt(0, 10);

    if (firstRoll === 10) {
      frames.push({
        rolls: [{ pins: 10 }],
        isStrike: true,
        isSpare: false,
        score: 0
      });
      rolls.push(10);
      continue;
    }

    const secondRoll = randomInt(0, 10 - firstRoll);
    const isSpare = firstRoll + secondRoll === 10;
    frames.push({
      rolls: [{ pins: firstRoll }, { pins: secondRoll }],
      isStrike: false,
      isSpare,
      score: 0
    });
    rolls.push(firstRoll, secondRoll);
  }

  const tenthRolls = [];
  const tenthFirst = randomInt(0, 10);

  if (tenthFirst === 10) {
    const second = randomInt(0, 10);
    const third = second === 10 ? randomInt(0, 10) : randomInt(0, 10 - second);
    tenthRolls.push(10, second, third);
  } else {
    const second = randomInt(0, 10 - tenthFirst);
    tenthRolls.push(tenthFirst, second);
    if (tenthFirst + second === 10) {
      tenthRolls.push(randomInt(0, 10));
    }
  }

  rolls.push(...tenthRolls);

  const tenthFrame = {
    rolls: tenthRolls.map((pins) => ({ pins })),
    isStrike: tenthRolls[0] === 10,
    isSpare: tenthRolls[0] !== 10 && (tenthRolls[0] ?? 0) + (tenthRolls[1] ?? 0) === 10,
    score: 0
  };

  let rollIndex = 0;
  let runningTotal = 0;

  for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
    const frame = frames[frameIndex];
    let frameScore = 0;

    if (frame.isStrike) {
      frameScore = 10 + (rolls[rollIndex + 1] ?? 0) + (rolls[rollIndex + 2] ?? 0);
      rollIndex += 1;
    } else if (frame.isSpare) {
      frameScore = 10 + (rolls[rollIndex + 2] ?? 0);
      rollIndex += 2;
    } else {
      frameScore = (rolls[rollIndex] ?? 0) + (rolls[rollIndex + 1] ?? 0);
      rollIndex += 2;
    }

    runningTotal += frameScore;
    frame.score = runningTotal;
  }

  runningTotal += tenthRolls.reduce((sum, pins) => sum + pins, 0);
  tenthFrame.score = runningTotal;

  return {
    gameIndex,
    playerName,
    totalScore: runningTotal,
    frames,
    tenthFrame
  };
}

function buildGamesForImage(imageIndex, isLeagueGame) {
  if (!useRandomGames) {
    return sampleGames;
  }

  const playerCount = isLeagueGame ? 8 : 4;
  return effectiveRandomGamePlayerNames.slice(0, playerCount).map((playerName, playerIndex) => {
    const firstFramePins = imageIndex === 0 && playerIndex < 4
      ? playerIndex === 0 ? 9 : 10
      : undefined;
    return generateRandomGame(playerName, playerIndex, firstFramePins);
  });
}

function normalizePlayerName(name) {
  return name.trim().replace(/\s+/gu, ' ');
}

function normalizePlayerLookupName(name) {
  return normalizePlayerName(name).toLowerCase();
}

function normalizeTeamName(name) {
  return name.trim().replace(/\s+/gu, ' ');
}

function normalizeTeamLookupName(name) {
  return normalizeTeamName(name).toLowerCase();
}

function getStorageClient() {
  if (!storageEndpoint || !storageBucket || !storageAccessKey || !storageSecretKey) {
    throw new Error('Storage is not configured. Check STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY, and STORAGE_SECRET_KEY in bowling-scorecard/.env.');
  }

  return new S3Client({
    region: storageRegion,
    endpoint: storageEndpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: storageAccessKey,
      secretAccessKey: storageSecretKey
    },
    tls: storageUseSsl
  });
}

async function waitForApp(timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${appUrl}/api/health`, {
        headers: { Accept: 'application/json' }
      });

      if (response.ok) {
        return;
      }
    } catch (_error) {
      // The app is still starting up.
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  throw new Error(`Timed out waiting for ${appUrl}/api/health`);
}

async function ensureAppIsRunning() {
  try {
    await waitForApp(3000);
    console.log(`App is already responding at ${appUrl}.`);
    return;
  } catch (_error) {
    console.log('Local app is not responding. Starting Docker services...');
  }

  execFileSync(
    'docker',
    [
      'compose',
      'up',
      '-d',
      '--build',
      'db',
      'redis',
      'rustfs',
      'storage-setup',
      'app-migrate',
      'app',
      'queue-worker',
      'ml-service'
    ],
    {
      cwd: repoRoot,
      stdio: 'inherit'
    }
  );

  console.log('Waiting for the local app to become healthy...');
  await waitForApp();
}

async function seedBootstrapData() {
  const passwordHash = await hash(bootstrapUser.password, 12);
  const extraUserPasswordHash =
    bootstrapExtraUserPassword === bootstrapUser.password
      ? passwordHash
      : await hash(bootstrapExtraUserPassword, 12);

  const user = await prisma.user.upsert({
    where: { email: bootstrapUser.email },
    update: {
      name: bootstrapUser.name,
      passwordHash,
      role: 'ADMIN'
    },
    create: {
      email: bootstrapUser.email,
      name: bootstrapUser.name,
      passwordHash,
      role: 'ADMIN'
    }
  });
  const tenantId = await ensurePersonalTenantForUser(user);
  const extraUsers = [];

  for (let index = 1; index <= bootstrapExtraUserCount; index += 1) {
    const sequence = String(index).padStart(2, '0');
    const extraUser = await prisma.user.upsert({
      where: { email: `${bootstrapExtraUserEmailPrefix}${sequence}@${bootstrapExtraUserEmailDomain}` },
      update: {
        name: `Bootstrap User ${sequence}`,
        passwordHash: extraUserPasswordHash,
        role: 'USER'
      },
      create: {
        email: `${bootstrapExtraUserEmailPrefix}${sequence}@${bootstrapExtraUserEmailDomain}`,
        name: `Bootstrap User ${sequence}`,
        passwordHash: extraUserPasswordHash,
        role: 'USER',
        lastActiveAt: index % 2 === 0 ? new Date(Date.UTC(2026, 0, 2, 12, index)) : null,
        lastLoginAt: index % 2 === 0 ? new Date(Date.UTC(2026, 0, 1, 12, index)) : null
      }
    });

    await ensurePersonalTenantForUser(extraUser);
    extraUsers.push(extraUser);
  }

  const fixtureBuffer = await fs.readFile(fixtureImagePath);
  const storageClient = getStorageClient();
  const bootstrapPrefix = 'fixtures/bootstrap/';
  const fixtureBaseName = path.basename(fixtureImagePath);

  await prisma.storedImage.deleteMany({
    where: {
      tenantId,
      objectKey: {
        startsWith: bootstrapPrefix
      }
    }
  });
  const existingBootstrapTeams = await prisma.bowlingTeam.findMany({
    where: {
      tenantId
    },
    select: {
      id: true
    }
  });
  if (existingBootstrapTeams.length > 0) {
    await prisma.teamRosterPlayerStatus.deleteMany({
      where: {
        teamId: {
          in: existingBootstrapTeams.map((team) => team.id)
        }
      }
    });
  }

  const teams =
    useRandomGames && randomTeamNames.length > 0
      ? await Promise.all(
          randomTeamNames.map((teamName) => {
            const name = normalizeTeamName(teamName);
            return prisma.bowlingTeam.upsert({
              where: {
                tenantId_normalizedName: {
                  tenantId,
                  normalizedName: normalizeTeamLookupName(name)
                }
              },
              update: {
                name
              },
              create: {
                userId: user.id,
                tenantId,
                name,
                normalizedName: normalizeTeamLookupName(name)
              }
            });
          })
        )
      : [];
  const playersByName = new Map();
  let seededGameCount = 0;
  const leagueFixtureStart = Date.UTC(2026, 6, 1);
  const leagueFixtureDate = (index) =>
    new Date(leagueFixtureStart + (Math.floor(index / 9) % 31) * 86_400_000);
  let seededLeagueImageCount = 0;
  let seededStandardImageCount = 0;

  for (let index = 0; index < bootstrapImageCount; index += 1) {
    const sequence = String(index + 1).padStart(3, '0');
    const objectKey = `${bootstrapPrefix}${sequence}-${fixtureBaseName}`;
    const originalFileName =
      bootstrapImageCount === 1 ? fixtureBaseName : `bootstrap-${sequence}-${fixtureBaseName}`;
    const team = teams.length > 0 ? teams[index % teams.length] : null;
    const isLeagueGame = teams.length > 1 && index % 3 === 0;
    const opponentTeam = isLeagueGame ? teams[(index + 1) % teams.length] : null;

    await storageClient.send(
      new PutObjectCommand({
        Bucket: storageBucket,
        Key: objectKey,
        Body: fixtureBuffer,
        ContentType: 'image/jpeg'
      })
    );

    const storedImage = await prisma.storedImage.create({
      data: {
        userId: user.id,
        tenantId,
        teamId: team?.id,
        opponentTeamId: opponentTeam?.id,
        isLeagueGame,
        bucket: storageBucket,
        objectKey,
        originalFileName,
        contentType: 'image/jpeg',
        sizeBytes: fixtureBuffer.byteLength,
        createdAt: useRandomGames
          ? new Date(leagueFixtureDate(index).getTime() + (720 + index % 9) * 60_000)
          : new Date(Date.now() - (bootstrapImageCount - index - 1) * 60_000)
      }
    });

    const gamesForImage = buildGamesForImage(index, isLeagueGame);
    seededGameCount += gamesForImage.length;
    if (isLeagueGame) {
      seededLeagueImageCount += 1;
    } else {
      seededStandardImageCount += 1;
    }

    for (const game of gamesForImage) {
      const normalizedName = normalizePlayerLookupName(game.playerName);
      if (playersByName.has(normalizedName)) {
        continue;
      }

      const player = await prisma.player.upsert({
        where: {
          tenantId_normalizedName: {
            tenantId,
            normalizedName
          }
        },
        update: {
          name: normalizePlayerName(game.playerName)
        },
        create: {
          userId: user.id,
          tenantId,
          name: normalizePlayerName(game.playerName),
          normalizedName
        }
      });
      playersByName.set(normalizedName, player);
    }

    await prisma.$transaction(async (tx) => {
      await lockLeagueGameSource(tx, storedImage.id);
      await tx.bowlingScore.createMany({
        data: gamesForImage.map((game, gameOffset) => ({
          storedImageId: storedImage.id,
          playerId: playersByName.get(normalizePlayerLookupName(game.playerName))?.id,
          teamId:
            isLeagueGame && opponentTeam
              ? gameOffset < 4
                ? team?.id
                : opponentTeam.id
              : team?.id,
          gameIndex: game.gameIndex,
          playerName: game.playerName,
          totalScore: game.totalScore,
          frames: game.frames,
          tenthFrame: game.tenthFrame,
          isEstimate: false,
          provider: 'bootstrap-script'
        }))
      });
      await syncBeerFrames(tx, storedImage.id);
    });
  }

  const seededRosterStatuses = [];
  if (useRandomGames && teams.length > 0 && playersByName.size > 0 && disabledRosterPlayerCount > 0) {
    const seededPlayers = Array.from(playersByName.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    for (const [teamIndex, team] of teams.entries()) {
      for (
        let offset = 0;
        offset < Math.min(disabledRosterPlayerCount, seededPlayers.length);
        offset += 1
      ) {
        const player = seededPlayers[(teamIndex + offset) % seededPlayers.length];
        const status = await prisma.teamRosterPlayerStatus.upsert({
          where: {
            teamId_playerId: {
              teamId: team.id,
              playerId: player.id
            }
          },
          update: {
            isDisabled: true
          },
          create: {
            teamId: team.id,
            playerId: player.id,
            isDisabled: true
          }
        });
        seededRosterStatuses.push({
          ...status,
          teamName: team.name,
          playerName: player.name
        });
      }
    }
  }

  if (seededLeagueImageCount > 0) {
    const range = {
      tenantId,
      startDate: leagueFixtureDate(0),
      endDate: leagueFixtureDate(30 * 9)
    };
    const created = await prisma.$transaction(async (tx) => {
      const overlap = await tx.leagueSession.findFirst({
        where: {
          tenantId,
          startDate: { lte: range.endDate },
          OR: [{ endDate: null }, { endDate: { gte: range.startDate } }]
        },
        select: { id: true }
      });
      if (overlap) return false;

      await tx.leagueSession.create({ data: range });
      return true;
    }, { isolationLevel: 'Serializable' });
    if (created) console.log('Seeded a league session covering the random league scorecards.');
    else console.log('Kept existing league sessions that overlap the random fixture date range.');
  }

  const rebuildOutput = execFileSync(
    path.resolve(packageRoot, 'node_modules/.bin/tsx'),
    [
      path.resolve(packageRoot, 'scripts/rebuild-league-game-results.ts'),
      '--tenant-id',
      tenantId,
      '--object-key-prefix',
      bootstrapPrefix
    ],
    {
      cwd: packageRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      encoding: 'utf8'
    }
  ).trim();

  console.log(`Seeded ${bootstrapImageCount} bootstrap image${bootstrapImageCount === 1 ? '' : 's'} for ${bootstrapUser.email}.`);
  console.log(rebuildOutput);
  console.log(
    `Seeded ${extraUsers.length} additional bootstrap user${extraUsers.length === 1 ? '' : 's'} (${extraUsers.map((extraUser) => extraUser.email).join(', ') || 'none'}).`
  );
  if (useRandomGames) {
    const leagueScoresPerImage = Math.min(8, effectiveRandomGamePlayerNames.length);
    const standardScoresPerImage = Math.min(4, effectiveRandomGamePlayerNames.length);
    console.log(
      `Random mode enabled: seeded ${seededGameCount} varied game${seededGameCount === 1 ? '' : 's'} across ${effectiveRandomGamePlayerNames.length} player${effectiveRandomGamePlayerNames.length === 1 ? '' : 's'} (${seededLeagueImageCount} league image${seededLeagueImageCount === 1 ? '' : 's'} with ${leagueScoresPerImage} scores; ${seededStandardImageCount} standard image${seededStandardImageCount === 1 ? '' : 's'} with ${standardScoresPerImage}).`
    );
    if (teams.length > 0) {
      console.log(
        `Team mode enabled: assigned bootstrap images across ${teams.length} team${teams.length === 1 ? '' : 's'} (${teams.map((team) => team.name).join(', ')}).`
      );
      if (seededRosterStatuses.length > 0) {
        console.log(
          `Roster status enabled: seeded ${seededRosterStatuses.length} disabled player status${seededRosterStatuses.length === 1 ? '' : 'es'} (${seededRosterStatuses.map((status) => `${status.playerName} on ${status.teamName}`).join(', ')}).`
        );
      }
    }
  }
}

async function openLoggedInBrowser() {
  await fs.mkdir(browserProfileDir, { recursive: true });
  await fs.mkdir(browserDownloadsDir, { recursive: true });

  const context = await chromium.launchPersistentContext(browserProfileDir, {
    acceptDownloads: true,
    downloadsPath: browserDownloadsDir,
    headless: hasFlag('--headless') || hasFlag('--ci'),
    viewport: { width: 1440, height: 960 }
  });

  await context.clearCookies();

  const page = context.pages()[0] || (await context.newPage());

  await page.goto(`${appUrl}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');

  if (new URL(page.url()).pathname === '/login') {
    await page.getByLabel('Email').fill(bootstrapUser.email);
    await page.getByLabel('Password').fill(bootstrapUser.password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  }

  await page.waitForURL((url) => url.pathname === '/', { timeout: 30000 });
  await page.waitForLoadState('networkidle');
  await page.getByText(`Signed in as ${bootstrapUser.name}`).waitFor({ timeout: 10000 });

  console.log(`Logged in as ${bootstrapUser.email}.`);
  console.log(
    `Fixture image and scores are available in the Library for user ${bootstrapUser.email} (${bootstrapImageCount} image${bootstrapImageCount === 1 ? '' : 's'}).`
  );

  if (hasFlag('--headless') || hasFlag('--ci')) {
    await context.storageState({
      path: path.resolve(packageRoot, 'output/playwright/bootstrap-storage-state.json')
    });
    await context.close();
    return;
  }

  console.log('The browser is ready for manual interaction. Close it when you are done.');

  await new Promise((resolve) => {
    const browser = context.browser();
    if (!browser) {
      resolve();
      return;
    }
    browser.once('disconnected', resolve);
  });
}

async function main() {
  try {
    await ensureAppIsRunning();
    await seedBootstrapData();
    await openLoggedInBrowser();
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
