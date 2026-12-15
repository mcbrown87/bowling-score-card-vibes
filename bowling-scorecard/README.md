# Getting Started with Create React App

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Database & Prisma

The app now persists users in Postgres via Prisma. To work locally:

1. Copy `.env.example` to `.env` (or `.env.local`) and set `DATABASE_URL` if you are not using Docker.
2. Start the database with `docker compose up db` from the repo root (or `docker compose up` to run the full stack).
3. Apply migrations with `npx prisma migrate dev` inside `bowling-scorecard/`. Use `npx prisma migrate deploy` in CI/prod. When running `docker compose up` the `app-migrate` helper service automatically runs `prisma migrate deploy` before the Next.js dev server starts; re-run it manually with `docker compose run app-migrate` after schema changes.
4. Generate the Prisma client after schema changes via `npx prisma generate`.

Migrations live in `prisma/migrations/` and the primary schema is `prisma/schema.prisma`.

Persisted league results can be checked or rebuilt without changing score source data:

```bash
npm run league-results:audit
npm run league-results:rebuild
```

Both commands accept `--tenant-id`, `--image-id`, and `--object-key-prefix` filters. The audit is read-only and exits nonzero when a valid league image is missing a result or a stored header/point row is stale.

### Production Data Proxy

Keep `.env` pointed at local Docker services. When you intentionally need production data locally, start the Fly Managed Postgres proxy and use the explicit prod-data scripts:

```bash
flyctl mpg proxy zp2wjreg7gzodn4q --local-port 16380
npm run dev:prod-data
npm run prisma:studio:prod-data
```

The local machine also needs this host alias so Prisma sends the Fly pgbouncer hostname during TLS negotiation:

```bash
sudo sh -c 'printf "\n127.0.0.1 pgbouncer.zp2wjreg7gzodn4q.flympg.net # BowlingScoreCardVibes Fly MPG proxy\n" >> /etc/hosts'
```

Do not run migrations, bootstrap scripts, seed scripts, or destructive admin scripts with the prod-data environment.

## Object Storage (MinIO)

Uploaded scorecard photos now persist to an S3-compatible bucket and are linked to the user in the new `StoredImage` table (run `npx prisma migrate dev` after pulling these changes).

- `docker compose up minio minio-setup` starts a local MinIO server (9000) and seeds the default bucket; `docker compose up` also brings it online automatically.
- Configure credentials and endpoints in `.env` (`MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_REGION`, `STORAGE_USE_SSL`).
- The admin console is available at http://localhost:9001 when running locally.

## Authentication

We use NextAuth with the Prisma adapter to support credential-based signup and login.

- Set `NEXTAUTH_SECRET` (e.g., `openssl rand -base64 32`), `NEXTAUTH_URL`, and `AUTH_TRUST_HOST=true` in `.env`.
- Visit `/signup` to create an account; the form calls `POST /api/auth/signup` which hashes the password with bcrypt and stores it in Postgres.
- Use `/login` to sign in. Credentials are verified through NextAuth’s Credentials provider, and sessions are stored in the `sessions` table.
- Protected routes call `auth()` on the server; the homepage redirects anonymous visitors to the auth screens.
- Google sign-in is available; set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. If you already have a credentials-based account with the same email, Google will now link to it automatically.
- For a ready-to-use local session, run `npm run bootstrap:session`. The script will start the Docker stack if needed, upsert a deterministic test user, seed a sample scorecard into storage/Postgres, and open a browser already signed in. Override the default credentials with `BOOTSTRAP_USER_EMAIL`, `BOOTSTRAP_USER_PASSWORD`, and `BOOTSTRAP_USER_NAME` if needed.
- To seed varied player and team-history data for the Players and Teams pages, run `npm run bootstrap:session -- --random-games`. Random mode seeds 60 images by default, which crosses the 50-image pagination boundary used by the library and player/team browsers. Override the image count with `--image-count 75` or `BOOTSTRAP_IMAGE_COUNT`, player labels with `BOOTSTRAP_RANDOM_PLAYER_NAMES`, and team labels with `--random-team-names "Team A,Team B"` or `BOOTSTRAP_RANDOM_TEAM_NAMES`.
- To grant admin access to an existing user, run `npm run user:set-role -- your@email.com ADMIN`.

## Admin OCR Training

The app now includes an `/admin` portal for runtime OCR settings and local-model training orchestration.

- Admin access is role-based through the `User.role` column.
- Runtime provider selection is stored in the database instead of only in `.env`.
- Local OCR training/inference is hosted by the `ml-service` container on port `8000`.
- The first implementation is infrastructure-oriented: it supports job orchestration, model artifact registration, activation, and a placeholder local inference/training service boundary that can be replaced with a full Donut pipeline.

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in the browser.

The page will reload if you make edits.\
You will also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can’t go back!**

If you aren’t satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you’re on your own.

You don’t have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn’t feel obligated to use this feature. However we understand that this tool wouldn’t be useful if you couldn’t customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

## Read-only MCP

Set `MCP_ORIGIN` to the public HTTPS origin of this app, matching `NEXTAUTH_URL`.
Set `MCP_CLIENT_ID` to your chosen public client ID and `MCP_REDIRECT_URI` to the
exact callback URL shown by the ChatGPT connection setup. Apply the Prisma
migration and restart the app. The MCP endpoint is disabled until configured.

In ChatGPT, configure a private Streamable HTTP connection to `<origin>/mcp`.
Choose OAuth with a predefined client, enter the configured client ID, select
token endpoint authentication `none`, and request the `bowling:read offline_access` scopes.
Discovery supplies the authorize and token URLs. Sign in to Bowling Scorecard
and approve the workspace displayed on the consent page.

Tools list your scorecards, teams, and players and retrieve scorecard details
with frame scores and saved league results. Each connection covers your own
records in the approved workspace. For access to a different workspace,
activate that workspace in the app and authorize a new connection. Access tokens
last one hour. When you approve read access with renewal, rotating refresh tokens
can renew access for up to 30 days after the initial token exchange. To revoke
all connections for your account, visit
`/api/mcp-oauth/connections` while signed in.

### MCP score frames and player history

In `get_scorecard`, a complete game has frames 1–9 in `games[].frames`
and frame 10 in `games[].tenthFrame`. Each frame contains ordered `rolls`
with `pins` and an optional `isSplit`, strike and spare flags, and a
cumulative `score` when present. A completed open tenth has two rolls.
A completed spare or strike tenth has three. All bonus rolls belong to frame
10. Older or incomplete records may have missing frame data.

Call `get_player_scores` with a `playerId` from `list_players`. The optional
`startDate` and `endDate` are RFC 3339 timestamps with explicit offsets and
filter the scorecard upload timestamp, using an inclusive start and exclusive
end. Set `leagueOnly` to true for league games. False or omission returns both
types. Set `includeFrames` to true for the same frame fields as `get_scorecard`.
Each item includes the score ID, scorecard ID, upload timestamp (`createdAt`),
total score, league and estimate flags, and the stored team when available.
Session ID, game number, and lineup position are null.

Pages contain 20 items by default and support `pageSize` from 1 to 50. Pass
`nextCursor` as `cursor` with the same filters until it is null. Rows are
ordered by upload timestamp, scorecard ID, and game row index, ascending.

For frame-level strike rates, use the first delivery of each of the ten frames.
The app's rack-based strike percentage also includes tenth-frame bonus
deliveries thrown at fresh racks. See the [MCP testing notes](docs/mcp-testing.md).

`get_player_stats` takes the same player ID, date bounds, and league filter
and summarizes every matching page. Score averages and highs/lows use games
with a stored total. Frame and rack metrics use games with ten readable,
complete frames. Compare `gameCount`, `scoredGameCount`, and `frameGameCount`
to see the coverage. `rackStats` uses the UI's bowling calculations.
`frameStrikes` and each entry in `frames` count strikes on the opening
delivery only. Per-frame points include earned bonuses.

### MCP team rosters and attendance

Call `list_team_players` with a `teamId` from `list_teams`. The tool returns
players linked by saved scorecards or explicit roster status records. Each item
includes `teamId`, `playerId`, `playerName`, and `membershipStatus`. An associated
player is active by default unless disabled for that team. The status applies
only to that team. Pass `nextCursor` as `after` with the same team and filter
until it is null.

For a current regular-roster attendance leaderboard, use
`membershipStatus: "active"` and exclude substitutes identified by the requester
or a separate roster source by passing their IDs in `excludePlayerIds`. Omit
the status filter to include disabled players when
requested, or use `membershipStatus: "disabled"` to review them separately.
The app currently returns `isSubstitute: null` for unknown designation. If
substitute status is unknown, identify the result as attendance for the active
roster and disclose that substitute eligibility could not be verified.

For historical attendance, use dated roster records from an authoritative
source when available to determine eligibility for each session. The app
currently returns `membershipHistoryAvailable: false`. Use current membership
for questions about the current roster and report historical eligibility as
unknown when dated records are unavailable.
