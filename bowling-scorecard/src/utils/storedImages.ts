import type {
  BeerFrameEntry,
  BowlingTeamSummary,
  StoredGamePayload,
  StoredImagePayload,
  StoredImageSummary,
  StoredImageTeamUpdate,
  StoredGameSummary,
  StoredImagesPage,
  TeamRosterStatusMap
} from '@/types/stored-image';
import type { Game } from '@/types/bowling';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isValidFrameArray = (value: unknown): value is Game['frames'] =>
  Array.isArray(value) && value.every((frame) => isRecord(frame));

const isValidTenthFrame = (value: unknown): value is Game['tenthFrame'] =>
  isRecord(value) && Array.isArray((value as { rolls?: unknown }).rolls);

const normalizeTeam = (value: unknown): BowlingTeamSummary | null => {
  if (!isRecord(value)) {
    return null;
  }
  const id = typeof value.id === 'string' ? value.id : null;
  const name = typeof value.name === 'string' ? value.name : null;
  return id && name ? { id, name } : null;
};

const normalizeStoredGame = (
  game: StoredGamePayload | Game | undefined,
  fallbackIndex = 0
): StoredGameSummary | null => {
  if (!game) {
    return null;
  }

  const frames = isValidFrameArray(game.frames) ? (game.frames as Game['frames']) : null;
  const tenthFrame = isValidTenthFrame(game.tenthFrame ?? null)
    ? (game.tenthFrame as Game['tenthFrame'])
    : null;

  if (!frames || !tenthFrame) {
    return null;
  }

  const playerName =
    typeof game.playerName === 'string' && game.playerName.trim().length > 0
      ? game.playerName
      : 'Unnamed player';
  const totalScore =
    typeof game.totalScore === 'number' && Number.isFinite(game.totalScore)
      ? game.totalScore
      : typeof tenthFrame.score === 'number' && Number.isFinite(tenthFrame.score)
        ? tenthFrame.score
        : 0;

  return {
    id: (game as StoredGamePayload)?.id,
    gameIndex:
      typeof (game as StoredGamePayload)?.gameIndex === 'number'
        ? (game as StoredGamePayload).gameIndex ?? fallbackIndex
        : fallbackIndex,
    isEstimate: Boolean((game as StoredGamePayload)?.isEstimate ?? true),
    frames,
    tenthFrame,
    totalScore,
    player: (game as StoredGamePayload)?.player ?? null,
    team: normalizeTeam((game as StoredGamePayload)?.team ?? null),
    teamId:
      typeof (game as StoredGamePayload)?.teamId === 'string'
        ? (game as StoredGamePayload).teamId ?? null
        : normalizeTeam((game as StoredGamePayload)?.team ?? null)?.id ?? null,
    playerName
  };
};

export const normalizeStoredImage = (
  image: StoredImagePayload | null | undefined
): StoredImageSummary | null => {
  if (!image?.id) {
    return null;
  }

  const createdAt =
    typeof image.createdAt === 'string'
      ? image.createdAt
      : image?.createdAt instanceof Date
        ? image.createdAt.toISOString()
        : new Date().toISOString();

  const normalizedGames = Array.isArray(image.games)
    ? image.games
        .map((game, index) =>
          normalizeStoredGame(game as StoredGamePayload | Game | undefined, index)
        )
        .filter((game): game is StoredGameSummary => Boolean(game))
    : [];

  return {
    id: image.id,
    previewUrl: image.previewUrl ?? `/api/stored-images/${image.id}/content`,
    team: normalizeTeam(image.team ?? null),
    opponentTeam: normalizeTeam(image.opponentTeam ?? null),
    isLeagueGame: Boolean(image.isLeagueGame),
    beerFrames: image.beerFrames,
    leagueResult: image.leagueResult ?? null,
    originalFileName: image.originalFileName ?? null,
    contentType: image.contentType ?? null,
    sizeBytes:
      typeof image.sizeBytes === 'number' && Number.isFinite(image.sizeBytes)
        ? image.sizeBytes
        : null,
    createdAt,
    games: normalizedGames,
    isProcessingEstimate: Boolean(image.isProcessingEstimate),
    canAssignTeams: image.canAssignTeams,
    estimateProgress: image.estimateProgress ?? null,
    lastEstimateError:
      typeof image.lastEstimateError === 'string' && image.lastEstimateError.length > 0
        ? image.lastEstimateError
        : null
  };
};

export async function loadStoredImages(page = 1, pageSize?: number, signal?: AbortSignal): Promise<StoredImagesPage> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  if (typeof pageSize === 'number' && Number.isFinite(pageSize) && pageSize > 0) {
    params.set('pageSize', String(Math.floor(pageSize)));
  }

  const response = await fetch(`/api/stored-images?${params.toString()}`, { signal });
  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Unable to load stored images');
  }

  const parsed = Array.isArray(data.images)
    ? ((data.images as StoredImagePayload[]) ?? [])
        .map((image) => normalizeStoredImage(image))
        .filter((image): image is StoredImageSummary => Boolean(image))
    : [];

  const parsedPage = Number.isFinite(data?.page) ? Number(data.page) : page;
  const parsedPageSize =
    Number.isFinite(data?.pageSize) && Number(data.pageSize) > 0
      ? Number(data.pageSize)
      : parsed.length;
  const totalImages =
    Number.isFinite(data?.totalImages) && Number(data.totalImages) >= 0
      ? Number(data.totalImages)
      : parsed.length;
  const totalPages =
    Number.isFinite(data?.totalPages) && Number(data.totalPages) > 0
      ? Number(data.totalPages)
      : 1;

  return {
    images: parsed,
    page: parsedPage,
    pageSize: parsedPageSize,
    totalImages,
    totalPages,
    canEdit: Boolean(data?.canEdit)
  };
}

export async function loadBowlingTeams(): Promise<BowlingTeamSummary[]> {
  const response = await fetch('/api/bowling-teams');
  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Unable to load teams');
  }

  return Array.isArray(data.teams)
    ? (data.teams as unknown[])
        .map((team) => normalizeTeam(team))
        .filter((team): team is BowlingTeamSummary => Boolean(team))
    : [];
}

export async function renameBowlingTeam(teamId: string, name: string): Promise<void> {
  const response = await fetch(`/api/bowling-teams/${encodeURIComponent(teamId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to rename team');
  }
}

export async function loadTeamRosterStatus(teamId: string): Promise<Record<string, boolean>> {
  const response = await fetch(`/api/bowling-teams/${teamId}/roster-status`);
  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : 'Unable to load team roster status'
    );
  }

  return Array.isArray(data.disabledPlayerIds)
    ? (data.disabledPlayerIds as unknown[]).reduce<Record<string, boolean>>((acc, playerId) => {
        if (typeof playerId === 'string') {
          acc[playerId] = true;
        }
        return acc;
      }, {})
    : {};
}

export async function saveTeamRosterPlayerStatus(
  teamId: string,
  playerId: string,
  isDisabled: boolean
): Promise<TeamRosterStatusMap[string]> {
  const response = await fetch(`/api/bowling-teams/${teamId}/roster-status/${playerId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ isDisabled })
  });

  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : 'Failed to save team roster status'
    );
  }

  return loadTeamRosterStatus(teamId);
}

export async function saveStoredImageTeam(
  storedImageId: string,
  assignment: StoredImageTeamUpdate
): Promise<StoredImageSummary> {
  const response = await fetch(`/api/stored-images/${storedImageId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(assignment)
  });

  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to save team');
  }

  const normalized = normalizeStoredImage(data.storedImage as StoredImagePayload);
  if (!normalized) {
    throw new Error('Received invalid stored image data from server');
  }

  return normalized;
}

export async function saveStoredGameCorrection(
  storedImageId: string,
  gameIndex: number,
  game: Game
): Promise<StoredGameSummary & { storedImage?: StoredImageSummary }> {
  const response = await fetch(`/api/stored-images/${storedImageId}/scores/${gameIndex}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      game
    })
  });

  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to save correction');
  }

  const normalized = normalizeStoredGame(
    {
      ...(data.game ?? {}),
      gameIndex,
      isEstimate: false
    } as StoredGamePayload,
    gameIndex
  );

  if (!normalized) {
    throw new Error('Received invalid correction data from server');
  }

  const storedImage = normalizeStoredImage(data.storedImage as StoredImagePayload);
  return storedImage ? Object.assign(normalized, { storedImage }) : normalized;
}

export async function recordBeerFramePurchase(
  imageId: string,
  frame: Omit<BeerFrameEntry, 'boughtAt'>
): Promise<string> {
  const response = await fetch(`/api/stored-images/${encodeURIComponent(imageId)}/beer-frames`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(frame)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.boughtAt !== 'string') {
    throw new Error(data?.error ?? 'Could not record the purchase.');
  }
  return data.boughtAt;
}
