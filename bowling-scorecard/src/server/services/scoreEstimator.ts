import { syncBeerFrames } from '@/server/services/beerFrames';
import type { Prisma } from '@prisma/client';

import {
  BOWLING_EXTRACTION_PROMPT,
  LEAGUE_GAME_PLAYER_COUNT
} from '@/server/prompts/bowling';
import { prisma } from '@/server/db/client';
import { getProviderModel, getRuntimeSettings } from '@/server/config/appConfig';
import { runProvider } from '@/server/providers';
import type { ProviderName } from '@/server/providers/types';
import { getObject } from '@/server/storage/client';
import { normalizeImageDataUrl } from '@/server/utils/image';
import { logger } from '@/server/utils/logger';
import { readStorageBodyToBuffer } from '@/server/utils/storageBody';
import { estimateLeagueTeams } from '@/server/services/estimateLeagueTeams';
import { findOrCreatePlayerForName } from '@/server/services/players';
import {
  lockLeagueGameSource,
  syncLeagueGameResult
} from '@/server/services/leagueGameResults';

export const INCLUDE_LLM_RAW = process.env.INCLUDE_LLM_RAW === 'true';
export const PROMPT_VERSION = process.env.BOWLING_PROMPT_VERSION ?? 'bowling-v3-exhaustive';

export type ScoreEstimatorJobPayload = {
  storedImageId: string;
  llmRequestId: string;
};

export const processScoreEstimatorJob = async ({
  storedImageId,
  llmRequestId
}: ScoreEstimatorJobPayload) => {
  let requestStartedAt: Date | null = null;

  try {
    const storedImage = await prisma.storedImage.findUnique({
      where: { id: storedImageId },
      select: {
        id: true,
        userId: true,
        tenantId: true,
        bucket: true,
        objectKey: true,
        originalFileName: true,
        contentType: true,
        sizeBytes: true,
        createdAt: true,
        isLeagueGame: true
      }
    });

    if (!storedImage) {
      throw new Error('Stored image not found');
    }

    const llmRequest = await prisma.lLMRequest.findUnique({
      where: { id: llmRequestId },
      select: {
        id: true,
        storedImageId: true,
        provider: true,
        model: true,
        promptId: true,
        rawRequest: true,
        status: true
      }
    });

    if (!llmRequest || llmRequest.storedImageId !== storedImage.id) {
      throw new Error('LLM request not found for stored image');
    }

    const settings = await getRuntimeSettings();
    const usesRetiredProvider = llmRequest.provider === 'local';
    const provider = usesRetiredProvider
      ? 'openai'
      : (llmRequest.provider as ProviderName) ?? settings.activeProvider;
    const providerModel = usesRetiredProvider
      ? settings.openaiModel
      : llmRequest.model ?? (await getProviderModel(provider));
    const object = await getObject({ Key: storedImage.objectKey });

    if (!object.Body) {
      throw new Error('Storage returned an empty body');
    }

    const bodyBuffer = await readStorageBodyToBuffer(object.Body);
    const mediaType = storedImage.contentType ?? 'image/jpeg';
    const dataUrl = `data:${mediaType};base64,${bodyBuffer.toString('base64')}`;
    const normalizedImage = await normalizeImageDataUrl(dataUrl);

    const inferLeagueGame = llmRequest.status !== 'succeeded' &&
      llmRequest.rawRequest !== null &&
      typeof llmRequest.rawRequest === 'object' &&
      !Array.isArray(llmRequest.rawRequest) &&
      llmRequest.rawRequest.inferLeagueGame === true;
    const rawRequestData: Prisma.JsonObject = {
      inferLeagueGame,
      prompt: BOWLING_EXTRACTION_PROMPT,
      providerModel,
      existingStoredImage: storedImage.id,
      convertedImage: normalizedImage.converted
    };

    requestStartedAt = new Date();
    await prisma.lLMRequest.update({
      where: { id: llmRequestId },
      data: {
        status: 'pending',
        startedAt: requestStartedAt,
        rawRequest: rawRequestData
      }
    });

    const result = await runProvider(provider, {
      imageDataUrl: normalizedImage.dataUrl,
      prompt: BOWLING_EXTRACTION_PROMPT,
      model: providerModel
    });

    const completedAt = new Date();
    const durationMs = requestStartedAt ? completedAt.getTime() - requestStartedAt.getTime() : null;
    const rawTextForStorage = INCLUDE_LLM_RAW ? result.rawText : null;

    if (result.games.length === 0) {
      throw new Error('Provider returned no score games');
    }

    if (storedImage.isLeagueGame && result.games.length !== LEAGUE_GAME_PLAYER_COUNT) {
      throw new Error(
        `League extraction returned ${result.games.length} of ${LEAGUE_GAME_PLAYER_COUNT} expected player scores`
      );
    }

    await prisma.$transaction(async (tx) => {
      await lockLeagueGameSource(tx, storedImage.id);
      const card = await tx.storedImage.findUniqueOrThrow({
        where: { id: storedImage.id },
        select: { id: true, tenantId: true, isLeagueGame: true, teamId: true, opponentTeamId: true }
      });

      const players = [];
      for (const game of result.games) {
        players.push(await findOrCreatePlayerForName(
          tx,
          storedImage.tenantId,
          storedImage.userId,
          game.playerName
        ));
      }

      const isLeagueGame = card.isLeagueGame ||
        (inferLeagueGame && result.games.length === LEAGUE_GAME_PLAYER_COUNT);
      const teams = isLeagueGame
        ? await estimateLeagueTeams(tx, card, players.map((player) => player?.id ?? null))
        : { teamId: card.teamId, opponentTeamId: card.opponentTeamId };
      if (isLeagueGame !== card.isLeagueGame ||
          teams.teamId !== card.teamId || teams.opponentTeamId !== card.opponentTeamId) {
        await tx.storedImage.update({
          where: { id: card.id },
          data: { ...teams, isLeagueGame }
        });
      }

      await tx.bowlingScore.deleteMany({
        where: { storedImageId: storedImage.id, isEstimate: true }
      });

      for (const [index, game] of result.games.entries()) {
        const player = players[index];
        await tx.bowlingScore.create({
          data: {
            storedImageId: storedImage.id,
            llmRequestId,
            playerId: player?.id ?? null,
            teamId:
              isLeagueGame
                ? index < LEAGUE_GAME_PLAYER_COUNT / 2
                  ? teams.teamId
                  : teams.opponentTeamId
                : null,
            gameIndex: index,
            playerName: player?.name ?? game.playerName,
            totalScore: game.totalScore,
            frames: game.frames as unknown as Prisma.InputJsonValue,
            tenthFrame: game.tenthFrame as unknown as Prisma.InputJsonValue,
            provider,
            isEstimate: true,
            rawText: rawTextForStorage
          }
        });
      }

      await syncLeagueGameResult(tx, storedImage.id);
      await syncBeerFrames(tx, storedImage.id);

      await tx.lLMRequest.update({
        where: { id: llmRequestId },
        data: {
          completedAt,
          durationMs: durationMs ?? undefined,
          status: 'succeeded',
          provider,
          model: result.model ?? providerModel,
          rawResponse: result.games as unknown as Prisma.InputJsonValue,
          rawText: rawTextForStorage
        }
      });
    });

    logger.info('Regenerated bowling scores for stored image', {
      storedImageId: storedImage.id,
      provider,
      model: result.model ?? providerModel,
      usage: result.usage,
      gameCount: result.games.length
    });

    return {
      storedImageId: storedImage.id,
      games: result.games.length
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to generate score estimate';
    const completedAt = new Date();
    const durationMs = requestStartedAt ? completedAt.getTime() - requestStartedAt.getTime() : null;

    await prisma.lLMRequest.update({
      where: { id: llmRequestId },
      data: {
        completedAt,
        durationMs: durationMs ?? undefined,
        status: 'failed',
        errorMessage: message
      }
    });

    logger.error('Failed to regenerate bowling scores', error, {
      storedImageId,
      llmRequestId
    });

    throw error;
  }
};
