'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getEstimatePollDelay } from '@/utils/estimateTiming';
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
  loadStoredImages,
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

const LIBRARY_PAGE_SIZE = 50;

export function StoredImagesLibrary({
  initialImageId,
  initialGameIndex,
  initialPage = 1,
  showScoreEstimateStatus = false
}: StoredImagesLibraryProps) {
  const [images, setImages] = useState<StoredImageSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatingImageId, setGeneratingImageId] = useState<string | null>(null);
  const [clearingImageId, setClearingImageId] = useState<string | null>(null);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(() =>
    Number.isFinite(initialPage) && initialPage > 0 ? Math.floor(initialPage) : 1
  );
  const [totalImages, setTotalImages] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [canEdit, setCanEdit] = useState(true);
  const [activeImageIndexOnPage, setActiveImageIndexOnPage] = useState(0);
  const [teams, setTeams] = useState<BowlingTeamSummary[]>([]);
  const imageMutationVersionRef = useRef(0);
  const pendingPageTargetRef = useRef<'start' | 'end' | null>(null);

  const applyPageData = useCallback((data: StoredImagesPage) => {
    setImages(data.images);
    setCurrentPage(data.page);
    setTotalImages(data.totalImages);
    setTotalPages(data.totalPages);
    setCanEdit(data.canEdit);
    if (pendingPageTargetRef.current === 'end') {
      setActiveImageIndexOnPage(Math.max(0, data.images.length - 1));
    } else {
      setActiveImageIndexOnPage(0);
    }
    pendingPageTargetRef.current = null;
  }, []);

  const fetchImages = useCallback(async (page: number) => {
    const mutationVersionAtStart = imageMutationVersionRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const parsed = await loadStoredImages(page, LIBRARY_PAGE_SIZE);
      if (mutationVersionAtStart === imageMutationVersionRef.current) {
        applyPageData(parsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load your uploads');
    } finally {
      setIsLoading(false);
    }
  }, [applyPageData]);

  useEffect(() => {
    void fetchImages(currentPage);
  }, [currentPage, fetchImages]);

  useEffect(() => {
    let isMounted = true;

    loadBowlingTeams()
      .then((loadedTeams) => {
        if (isMounted) {
          setTeams(loadedTeams);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load teams');
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const pending = images.filter((image) => image.isProcessingEstimate);
    if (pending.length === 0) return;
    const progress = pending.map((image) => image.estimateProgress);

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const refreshPendingEstimates = async () => {
      const mutationVersion = imageMutationVersionRef.current;
      try {
        const latest = await loadStoredImages(currentPage, LIBRARY_PAGE_SIZE);
        if (!cancelled && mutationVersion === imageMutationVersionRef.current) {
          const imagesById = new Map(latest.images.map((image) => [image.id, image]));
          setImages((current) => current.map((image) =>
            image.isProcessingEstimate ? imagesById.get(image.id) ?? image : image
          ));
          return;
        }
      } catch (err) {
        console.warn('Failed to refresh score estimates', err);
      }
      if (!cancelled) timer = setTimeout(refreshPendingEstimates, getEstimatePollDelay(progress));
    };

    timer = setTimeout(refreshPendingEstimates, getEstimatePollDelay(progress));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [currentPage, images]);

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
          setImages((prev) => {
            const existingIndex = prev.findIndex((image) => image.id === normalized.id);
            if (existingIndex === -1) {
              return [normalized, ...prev];
            }
            const clone = [...prev];
            clone[existingIndex] = normalized;
            return clone;
          });
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to generate score estimate');
      } finally {
        setGeneratingImageId(null);
      }
    },
    []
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
      setImages((prev) =>
        prev.map((image) => (image.id === imageId ? { ...image, games: [] } : image))
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove score estimate');
    } finally {
      setClearingImageId(null);
    }
  }, []);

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
      setImages((prev) => prev.filter((image) => image.id !== imageId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete image');
    } finally {
      setDeletingImageId(null);
    }
  }, []);

  const handleUpdateImageTeam = useCallback(
    async (imageId: string, assignment: StoredImageTeamUpdate) => {
      imageMutationVersionRef.current += 1;
      try {
        const updatedImage = await saveStoredImageTeam(imageId, assignment);
        setImages((prev) =>
          prev.map((image) => (image.id === imageId ? updatedImage : image))
        );
        if (updatedImage.team || updatedImage.opponentTeam) {
          setTeams((prev) => {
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
    []
  );

  const handleUpdateGame = useCallback(
    async (imageId: string, gameIndex: number, updatedGame: Game) => {
      try {
        const normalized = await saveStoredGameCorrection(imageId, gameIndex, updatedGame);
        setImages((prev) =>
          prev.map((image) => {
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
    []
  );

  return (
    <StoredImagesPanel
      images={images}
      isLoading={isLoading}
      error={error}
      canEdit={canEdit}
      onRetry={() => {
        void fetchImages(currentPage);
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
      totalImageCount={totalImages}
      imageIndexOffset={(currentPage - 1) * LIBRARY_PAGE_SIZE}
      pageSelectionKey={currentPage}
      initialActiveIndex={activeImageIndexOnPage}
      showScoreEstimateStatus={showScoreEstimateStatus}
      onRequestPreviousImagePage={
        currentPage > 1 && !isLoading
          ? () => {
              pendingPageTargetRef.current = 'end';
              setCurrentPage((page) => Math.max(1, page - 1));
            }
          : undefined
      }
      onRequestNextImagePage={
        currentPage < totalPages && !isLoading
          ? () => {
              pendingPageTargetRef.current = 'start';
              setCurrentPage((page) => Math.min(totalPages, page + 1));
            }
          : undefined
      }
    />
  );
}
