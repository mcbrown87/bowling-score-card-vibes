'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient, type QueryFilters } from '@tanstack/react-query';
import { getEstimatePollDelay } from '@/utils/estimateTiming';
import { bowlingTeamsKey, SCORECARD_PAGE_SIZE, storedImagesKey, storedImagesPageQuery } from '@/utils/scorecardQueries';
import { StoredImagesPanel } from './StoredImagesPanel';
import type {
  BowlingTeamSummary,
  StoredImageTeamUpdate,
  StoredImagePayload,
  StoredImageSummary,
  StoredImagesPage
} from '@/types/stored-image';
import type { Game } from '@/types/bowling';
import {
  loadBowlingTeams,
  normalizeStoredImage,
  saveStoredImageTeam,
  saveStoredGameCorrection
} from '@/utils/storedImages';
import { upsertStoredGameByIndex } from '@/utils/gameCreation';

type StoredImagesLibraryProps = {
  initialImageId?: string | null;
  initialGameIndex?: number | null;
  initialPage?: number;
  showScoreEstimateStatus?: boolean;
};

const EMPTY_IMAGES: StoredImageSummary[] = [];
const EMPTY_TEAMS: BowlingTeamSummary[] = [];

export function StoredImagesLibrary({
  initialImageId,
  initialGameIndex,
  initialPage = 1,
  showScoreEstimateStatus = false
}: StoredImagesLibraryProps) {
  const queryClient = useQueryClient();
  const [actionError, setError] = useState<string | null>(null);
  const [generatingImageId, setGeneratingImageId] = useState<string | null>(null);
  const [clearingImageId, setClearingImageId] = useState<string | null>(null);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);
  const [selection, setSelection] = useState({ page: initialPage, edge: 'start' });
  const currentPage = selection.page;
  const imagesQuery = useQuery({
    ...storedImagesPageQuery(currentPage),
    refetchInterval: ({ state }) => {
      const pending = state.data?.images.filter((image) => image.isProcessingEstimate);
      return pending?.length ? getEstimatePollDelay(pending.map((image) => image.estimateProgress)) : false;
    }
  });
  const teamsQuery = useQuery({ queryKey: bowlingTeamsKey, queryFn: loadBowlingTeams });
  const page = imagesQuery.data;
  const teams = teamsQuery.data ?? EMPTY_TEAMS;
  const waitingForSelectedImage = currentPage === initialPage && imagesQuery.isFetching && !!initialImageId &&
    !page?.images.some((image) => image.id === initialImageId);
  const isLoading = imagesQuery.isPending || waitingForSelectedImage;
  const images = waitingForSelectedImage ? EMPTY_IMAGES : page?.images ?? EMPTY_IMAGES;
  const canEdit = page?.canEdit ?? false;
  const totalPages = page?.totalPages ?? 1;
  const error = actionError ?? imagesQuery.error?.message ?? teamsQuery.error?.message ?? null;

  useEffect(() => {
    setSelection({ page: initialPage, edge: 'start' });
  }, [initialPage, initialImageId, initialGameIndex]);

  const updateCachedImages = useCallback(async (
    imageId: string,
    update: (images: StoredImageSummary[]) => StoredImageSummary[]
  ) => {
    const matchingPages: QueryFilters = {
      queryKey: storedImagesKey,
      predicate: ({ queryKey }) => queryClient.getQueryData<StoredImagesPage>(queryKey)
        ?.images.some((image) => image.id === imageId) ?? false
    };
    await queryClient.cancelQueries(matchingPages);
    queryClient.setQueriesData<StoredImagesPage>(matchingPages, (current) =>
      current && { ...current, images: update(current.images) }
    );
  }, [queryClient]);

  const handleGenerateScores = useCallback(
    async (imageId: string) => {
      setGeneratingImageId(imageId);
      try {
        const response = await fetch(`/api/stored-images/${imageId}/rescore`, {
          method: 'POST'
        });
        const data = await response.json();
        if (!response.ok || !data?.success) {
          throw new Error(
            typeof data?.error === 'string' ? data.error : 'Unable to generate score estimate'
          );
        }
        const normalized = normalizeStoredImage(data.storedImage as StoredImagePayload);
        if (normalized) {
          await updateCachedImages(imageId, (images) =>
            images.map((image) => image.id === normalized.id ? normalized : image)
          );
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to generate score estimate');
      } finally {
        setGeneratingImageId(null);
      }
    },
    [updateCachedImages]
  );

  const handleClearScores = useCallback(async (imageId: string) => {
    setClearingImageId(imageId);
    try {
      const response = await fetch(`/api/stored-images/${imageId}/scores`, {
        method: 'DELETE'
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(
          typeof data?.error === 'string' ? data.error : 'Unable to remove score estimate'
        );
      }
      await updateCachedImages(imageId, (images) =>
        images.map((image) => (image.id === imageId ? { ...image, games: [] } : image))
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove score estimate');
    } finally {
      setClearingImageId(null);
    }
  }, [updateCachedImages]);

  const handleDeleteImage = useCallback(async (imageId: string) => {
    setDeletingImageId(imageId);
    try {
      const response = await fetch(`/api/stored-images/${imageId}`, {
        method: 'DELETE'
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to delete image');
      }
      await updateCachedImages(imageId, (images) => images.filter((image) => image.id !== imageId));
      void queryClient.invalidateQueries({ queryKey: storedImagesKey });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete image');
    } finally {
      setDeletingImageId(null);
    }
  }, [queryClient, updateCachedImages]);

  const handleUpdateImageTeam = useCallback(
    async (imageId: string, assignment: StoredImageTeamUpdate) => {
      try {
        const updatedImage = await saveStoredImageTeam(imageId, assignment);
        await updateCachedImages(imageId, (images) =>
          images.map((image) => (image.id === imageId ? updatedImage : image))
        );
        if (updatedImage.team || updatedImage.opponentTeam) {
          queryClient.setQueryData<BowlingTeamSummary[]>(bowlingTeamsKey, (prev = []) => {
            const assignedTeams = [updatedImage.team, updatedImage.opponentTeam].filter(
              (team): team is BowlingTeamSummary => Boolean(team)
            );
            const next = [...prev];
            assignedTeams.forEach((assignedTeam) => {
              if (!next.some((team) => team.id === assignedTeam.id)) {
                next.push(assignedTeam);
              }
            });
            return [...next].sort((a, b) => a.name.localeCompare(b.name));
          });
        }
        setError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save team';
        setError(message);
        throw err;
      }
    },
    [queryClient, updateCachedImages]
  );

  const handleUpdateGame = useCallback(
    async (imageId: string, gameIndex: number, updatedGame: Game) => {
      try {
        const normalized = await saveStoredGameCorrection(imageId, gameIndex, updatedGame);
        await updateCachedImages(imageId, (images) =>
          images.map((image) => {
            if (image.id !== imageId) {
              return image;
            }
            if (normalized.storedImage) {
              return normalized.storedImage;
            }
            return { ...image, games: upsertStoredGameByIndex(image.games, normalized) };
          })
        );
        setError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save correction';
        setError(message);
        throw err;
      }
    },
    [updateCachedImages]
  );

  return (
    <StoredImagesPanel
      images={images}
      isLoading={isLoading}
      error={error}
      canEdit={canEdit}
      onRetry={() => {
        setError(null);
        void imagesQuery.refetch();
        if (teamsQuery.isError) void teamsQuery.refetch();
      }}
      onGenerateScores={canEdit ? handleGenerateScores : undefined}
      onClearScores={canEdit ? handleClearScores : undefined}
      onDeleteImage={canEdit ? handleDeleteImage : undefined}
      onUpdateImageTeam={canEdit ? handleUpdateImageTeam : undefined}
      generatingImageId={generatingImageId}
      clearingImageId={clearingImageId}
      deletingImageId={deletingImageId}
      teams={teams}
      onUpdateGame={canEdit ? handleUpdateGame : undefined}
      initialImageId={initialImageId ?? null}
      initialGameIndex={initialGameIndex ?? null}
      totalImageCount={page?.totalImages ?? 0}
      imageIndexOffset={(currentPage - 1) * SCORECARD_PAGE_SIZE}
      pageSelectionKey={currentPage}
      initialActiveIndex={selection.edge === 'end' ? Math.max(0, images.length - 1) : 0}
      showScoreEstimateStatus={showScoreEstimateStatus}
      onRequestPreviousImagePage={
        currentPage > 1 && !isLoading
          ? () => {
              setSelection({ page: currentPage - 1, edge: 'end' });
            }
          : undefined
      }
      onRequestNextImagePage={
        currentPage < totalPages && !isLoading
          ? () => {
              setSelection({ page: currentPage + 1, edge: 'start' });
            }
          : undefined
      }
    />
  );
}
