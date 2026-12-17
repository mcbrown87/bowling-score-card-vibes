'use client';
/* eslint-disable @next/next/no-img-element */

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Camera, ImagePlus } from 'lucide-react';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Scorecard } from './Scorecard';
import { FrameCorrectionModal } from './FrameCorrectionModal';
import { PlayerNameModal } from './PlayerNameModal';
import { LeagueGameSwitch } from './LeagueGameSwitch';
import { Game } from '../types/bowling';
import { extractScoresFromImage } from '../utils/scoreExtractor';
import { initClientDiagnostics, logClientEvent } from '../utils/clientDiagnostics';
import { saveStoredGameCorrection } from '../utils/storedImages';
import { useDesktopKeyboardMode } from '../utils/useDesktopKeyboardMode';
import { useDesktopScoreCorrection } from '../utils/useDesktopScoreCorrection';
import { storedImagesKey } from '../utils/scorecardQueries';
import { createEmptyGame } from '../utils/gameCreation';

type ErrorDiagnostics = {
  endpoint?: string;
  status?: number;
  occurredAt: string;
};

const appContainerStyles: CSSProperties = {
  paddingTop: '32px',
  paddingBottom: '32px'
};

const heroHeadingStyles: CSSProperties = {
  fontSize: '28px',
  fontWeight: 800,
  color: '#f8fafc',
  margin: 0
};

const heroSubtextStyles: CSSProperties = {
  margin: '8px 0 0',
  color: '#93c5fd',
  lineHeight: 1.5,
  fontSize: '15px'
};

const uploadPanelStyles: CSSProperties = {
  width: '100%',
  maxWidth: '440px',
  margin: '0 auto',
  padding: '0 16px'
};

const uploadActionsStyles: CSSProperties = {
  display: 'grid',
  gap: '8px',
  marginTop: '20px'
};

const buttonStyles: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  minHeight: '48px',
  backgroundColor: '#1d4ed8',
  color: 'white',
  fontWeight: 'bold',
  padding: '12px 24px',
  borderRadius: '8px',
  border: 'none',
  boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
  cursor: 'pointer',
  fontSize: '16px',
  transition: 'background-color 0.2s'
};

const uploadContainerStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  marginTop: '24px'
};

const warningBoxStyles: CSSProperties = {
  marginTop: '16px',
  padding: '12px 16px',
  borderRadius: '8px',
  backgroundColor: '#fff7ed',
  border: '1px solid #fdba74',
  color: '#9a3412'
};

const warningTitleStyles: CSSProperties = {
  fontSize: '16px',
  fontWeight: 'bold',
  marginBottom: '8px'
};

const warningListStyles: CSSProperties = {
  margin: 0,
  paddingLeft: '18px'
};

const imageWrapperStyles: CSSProperties = {
  position: 'relative',
  display: 'inline-block',
  marginTop: '16px',
  border: '2px solid #334155',
  borderRadius: '8px',
  overflow: 'hidden'
};

const imageStyles: CSSProperties = {
  maxWidth: 'min(600px, 100%)',
  maxHeight: '400px',
  display: 'block'
};

const contentLayoutStyles: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '24px',
  justifyContent: 'center',
  alignItems: 'flex-start',
  width: '100%',
  marginTop: '24px'
};

const scorecardContainerStyles: CSSProperties = {
  flex: '1 1 480px',
  minWidth: '320px',
  maxWidth: '640px'
};

const previewPlaceholderStyles: CSSProperties = {
  width: '100%',
  height: '100%',
  minHeight: '220px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  padding: '16px',
  color: '#93c5fd',
  backgroundColor: '#0f172a',
  border: '1px dashed #475569',
  borderRadius: '12px'
};

type BowlingAppProps = {
  initialCanEditTenant?: boolean;
};

function BowlingApp({ initialCanEditTenant = true }: BowlingAppProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [games, setGames] = useState<Game[]>([]);
  const [currentGameIndex, setCurrentGameIndex] = useState(0);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);
  const [editingFrameIndex, setEditingFrameIndex] = useState<number | null>(null);
  const [isRenamingPlayer, setIsRenamingPlayer] = useState(false);
  const [pendingPlayerName, setPendingPlayerName] = useState('');
  const [isMobile, setIsMobile] = useState(false);
  const [previewPlaceholder, setPreviewPlaceholder] = useState<string | null>(null);
  const [errorDiagnostics, setErrorDiagnostics] = useState<ErrorDiagnostics | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeStoredImageId, setActiveStoredImageId] = useState<string | null>(null);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const canEditTenant = initialCanEditTenant;
  const [isLeagueGameUpload, setIsLeagueGameUpload] = useState(false);
  const isDesktopKeyboardMode = useDesktopKeyboardMode();

  const tagGamesAsEstimates = useCallback((items: Game[]) => {
    return items.map((game) => ({
      ...game,
      isEstimate: game.isEstimate ?? true
    }));
  }, []);

  const reportExtractionFailure = useCallback(
    (
      message: string,
      details?: {
        endpoint?: string;
        status?: number;
        context?: Record<string, unknown>;
        stack?: string;
      }
    ) => {
      setExtractionError(message);
      setErrorDiagnostics({
        endpoint: details?.endpoint,
        status: details?.status,
        occurredAt: new Date().toISOString()
      });
      void logClientEvent({
        level: 'error',
        message,
        stack: details?.stack,
        context: {
          ...details?.context,
          endpoint: details?.endpoint,
          status: details?.status
        }
      });
    },
    []
  );

  const persistStoredImageCorrection = useCallback(
    async (imageId: string, gameIndex: number, updatedGame: Game) => {
      await saveStoredGameCorrection(imageId, gameIndex, updatedGame);
    },
    []
  );

  const isHeicFile = (file: File) => {
    const mime = file.type?.toLowerCase() ?? '';
    const name = file.name?.toLowerCase() ?? '';
    return (
      mime === 'image/heic' ||
      mime === 'image/heif' ||
      mime === 'image/heic-sequence' ||
      mime === 'image/heif-sequence' ||
      name.endsWith('.heic') ||
      name.endsWith('.heif') ||
      name.endsWith('.heifs')
    );
  };

  const isHeicDataUrl = (dataUrl: string) => {
    const lowercase = dataUrl.slice(0, 40).toLowerCase();
    return lowercase.startsWith('data:image/heic') || lowercase.startsWith('data:image/heif');
  };

  useEffect(() => {
    const handleResize = () => {
      if (typeof window === 'undefined') {
        return;
      }
      setIsMobile(window.innerWidth <= 640);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const teardown = initClientDiagnostics();
    return () => {
      teardown?.();
    };
  }, []);

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = event.target;
    if (uploadControlsLocked) {
      inputEl.value = '';
      return;
    }

    const file = inputEl.files?.[0];
    if (file) {
      const shouldDelayPreview = isHeicFile(file);
      const reader = new FileReader();
      setGames([]);
      setUploadedImage(null);
      setPreviewPlaceholder(null);
      setActiveStoredImageId(null);
      setCorrectionError(null);
      setIsProcessing(true);
      setExtractionError(null);
      setErrorDiagnostics(null);
      reader.onerror = () => {
        setIsProcessing(false);
        reportExtractionFailure('Could not read the selected photo.');
      };
      reader.onload = async (e) => {
        const imageData = e.target?.result as string;
        const treatAsHeic = shouldDelayPreview || isHeicDataUrl(imageData);
        if (treatAsHeic) {
          setPreviewPlaceholder('Preview will appear after we convert your HEIC photo...');
          setUploadedImage(null);
        } else {
          setUploadedImage(imageData);
          setPreviewPlaceholder(null);
        }
        
        try {
          const result = await extractScoresFromImage(imageData, {
            fileName: file.name,
            isLeagueGame: isLeagueGameUpload
          });
          
          if (result.success && result.games && result.games.length > 0) {
            setGames(tagGamesAsEstimates(result.games));
            setCurrentGameIndex(0);
            setErrorDiagnostics(null);
            setActiveStoredImageId(result.storedImage?.id ?? null);
            if (result.normalizedImageDataUrl) {
              setUploadedImage(result.normalizedImageDataUrl);
              setPreviewPlaceholder(null);
            } else if (treatAsHeic) {
              setPreviewPlaceholder('Preview unavailable for this format, please review the extracted frames below.');
            }
          } else if (result.success && result.queued && result.storedImage) {
            await queryClient.cancelQueries({ queryKey: storedImagesKey });
            await queryClient.invalidateQueries({ queryKey: storedImagesKey, refetchType: 'none' });
            router.push(`/library?imageId=${encodeURIComponent(result.storedImage.id)}`);
          } else {
            const message = result.error || 'Failed to extract scores';
            reportExtractionFailure(message, {
              endpoint: result.endpoint,
              status: result.status,
              context: { source: 'handleImageUpload' }
            });
          }
        } catch (error) {
          const message = `Processing failed: ${error instanceof Error ? error.message : 'Unknown error'}`;
          reportExtractionFailure(message, {
            context: { source: 'handleImageUpload' },
            stack: error instanceof Error ? error.stack : undefined
          });
        } finally {
          setIsProcessing(false);
        }
      };
      reader.readAsDataURL(file);
      inputEl.value = '';
    }
  };

  useEffect(() => {
    if (games.length === 0) {
      setCurrentGameIndex(0);
    } else if (currentGameIndex >= games.length) {
      setCurrentGameIndex(games.length - 1);
    }
  }, [games.length, currentGameIndex]);

  const activeGame = useMemo(() => {
    if (games.length === 0) {
      return null;
    }
    return games[Math.max(0, Math.min(currentGameIndex, games.length - 1))];
  }, [games, currentGameIndex]);

  const displayedGame = activeGame;
  const isDesktopInlineEditing = Boolean(displayedGame) && isDesktopKeyboardMode;

  const hasMultipleGames = games.length > 1;

  const responsiveLayoutStyles = useMemo<CSSProperties>(
    () => ({
      ...contentLayoutStyles,
      flexDirection: isMobile ? ('column' as const) : ('row' as const),
      gap: isMobile ? '16px' : contentLayoutStyles.gap
    }),
    [isMobile]
  );

  const responsiveScorecardStyles = useMemo(
    () => ({
      ...scorecardContainerStyles,
      flex: isMobile ? '1 1 100%' : scorecardContainerStyles.flex,
      minWidth: isMobile ? '100%' : scorecardContainerStyles.minWidth,
      maxWidth: isMobile ? '100%' : scorecardContainerStyles.maxWidth,
      maxHeight: isMobile ? '52vh' : undefined,
      overflowY: isMobile ? ('auto' as const) : ('visible' as const),
      overflowX: isMobile ? ('auto' as const) : ('visible' as const),
      WebkitOverflowScrolling: isMobile ? ('touch' as const) : undefined
    }),
    [isMobile]
  );

  const responsiveImageWrapperStyles = useMemo(
    () => ({
      ...imageWrapperStyles,
      width: isMobile ? '100%' : undefined,
      maxHeight: isMobile ? '35vh' : undefined,
      overflow: 'hidden'
    }),
    [isMobile]
  );

  const responsiveImageStyles = useMemo(
    () =>
      isMobile
        ? {
            ...imageStyles,
            width: '100%',
            height: '100%',
            maxHeight: '35vh',
            objectFit: 'contain' as const
          }
        : imageStyles,
    [isMobile]
  );

  const handleFrameSelect = (frameIndex: number) => {
    if (!activeGame || isProcessing || isRenamingPlayer) {
      return;
    }
    if (isDesktopInlineEditing) {
      desktopCorrection.handleFrameSelect(frameIndex);
      return;
    }
    setEditingFrameIndex(frameIndex);
  };

  const handleCloseFrameModal = () => {
    setEditingFrameIndex(null);
  };

  const handleApplyFrameCorrection = useCallback(
    (updatedGame: Game) => {
      setCorrectionError(null);
      const correctedGame: Game = {
        ...updatedGame,
        isEstimate: false
      };
      setGames((prev) =>
        prev.map((g, idx) => (idx === currentGameIndex ? correctedGame : g))
      );
      setEditingFrameIndex(null);
      if (activeStoredImageId) {
        void persistStoredImageCorrection(activeStoredImageId, currentGameIndex, correctedGame).catch(
          (error) => {
            setCorrectionError(
              error instanceof Error ? error.message : 'Failed to save your correction'
            );
          }
        );
      }
    },
    [activeStoredImageId, currentGameIndex, persistStoredImageCorrection]
  );

  const handlePlayerNameClick = () => {
    if (!activeGame || isProcessing || editingFrameIndex !== null) {
      return;
    }
    setPendingPlayerName(activeGame.playerName);
    setIsRenamingPlayer(true);
  };

  const handleApplyPlayerName = (name: string) => {
    setGames((prev) =>
      prev.map((g, idx) => (idx === currentGameIndex ? { ...g, playerName: name } : g))
    );
    setIsRenamingPlayer(false);
    setPendingPlayerName('');
    if (activeStoredImageId && activeGame) {
      void persistStoredImageCorrection(activeStoredImageId, currentGameIndex, {
        ...activeGame,
        playerName: name,
        isEstimate: false
      }).catch((error) => {
        setCorrectionError(
          error instanceof Error ? error.message : 'Failed to save your correction'
        );
      });
    }
  };

  const controlsLocked = isProcessing || editingFrameIndex !== null || isRenamingPlayer;
  const uploadControlsLocked = controlsLocked || !canEditTenant;
  const handleAddPlayerScore = useCallback(() => {
    if (controlsLocked) {
      return;
    }

    const blankGame = createEmptyGame();
    const nextIndex = games.length;
    setCorrectionError(null);
    setGames((prev) => [...prev, blankGame]);
    setCurrentGameIndex(nextIndex);
    setPendingPlayerName(blankGame.playerName);
    setIsRenamingPlayer(true);

    if (activeStoredImageId) {
      void persistStoredImageCorrection(activeStoredImageId, nextIndex, blankGame).catch((error) => {
        setCorrectionError(
          error instanceof Error ? error.message : 'Failed to save your correction'
        );
      });
    }
  }, [activeStoredImageId, controlsLocked, games.length, persistStoredImageCorrection]);

  const desktopCorrection = useDesktopScoreCorrection({
    enabled: isDesktopInlineEditing,
    game: displayedGame,
    gameKey: displayedGame ? `${activeStoredImageId ?? 'local'}-${currentGameIndex}` : null,
    canEdit: !isProcessing && !isRenamingPlayer,
    isBlocked: editingFrameIndex !== null,
    onOptimisticChange: (updatedGame) => {
      setCorrectionError(null);
      setGames((prev) => prev.map((g, idx) => (idx === currentGameIndex ? updatedGame : g)));
    },
    onPersist: activeStoredImageId
      ? (updatedGame) => persistStoredImageCorrection(activeStoredImageId, currentGameIndex, updatedGame)
      : undefined,
    onPersistError: (message) => setCorrectionError(message)
  });

  const paginationControls = (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '8px',
        marginTop: '16px',
        flexWrap: 'wrap'
      }}
    >
      <button
        type="button"
        onClick={() => {
          if (controlsLocked) {
            return;
          }
          setCurrentGameIndex((prev) => Math.max(prev - 1, 0));
        }}
        disabled={currentGameIndex === 0 || controlsLocked}
        style={{
          padding: '8px 12px',
          borderRadius: '6px',
          border: '1px solid #475569',
          backgroundColor:
            currentGameIndex === 0 || controlsLocked ? '#334155' : '#1d4ed8',
          color: currentGameIndex === 0 || controlsLocked ? '#94a3b8' : '#ffffff',
          cursor: currentGameIndex === 0 || controlsLocked ? 'not-allowed' : 'pointer',
          fontWeight: 600
        }}
      >
        Previous
      </button>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {games.map((g, index) => {
          const isActive = index === currentGameIndex;
          return (
            <button
              type="button"
              key={`${g.playerName}-${index}`}
              onClick={() => {
                if (controlsLocked) {
                  return;
                }
                setCurrentGameIndex(index);
              }}
              disabled={controlsLocked}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: isActive ? '2px solid #60a5fa' : '1px solid #475569',
                backgroundColor: isActive ? '#0f224a' : '#0f172a',
                color: '#e2e8f0',
                fontWeight: isActive ? 700 : 500,
                cursor: controlsLocked ? 'not-allowed' : 'pointer',
                opacity: controlsLocked ? 0.6 : 1
              }}
            >
              {g.playerName || `Player ${index + 1}`}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => {
          if (controlsLocked) {
            return;
          }
          setCurrentGameIndex((prev) => Math.min(prev + 1, games.length - 1));
        }}
        disabled={currentGameIndex >= games.length - 1 || controlsLocked}
        style={{
          padding: '8px 12px',
          borderRadius: '6px',
          border: '1px solid #475569',
          backgroundColor:
            currentGameIndex >= games.length - 1 || controlsLocked ? '#334155' : '#1d4ed8',
          color:
            currentGameIndex >= games.length - 1 || controlsLocked ? '#94a3b8' : '#ffffff',
          cursor:
            currentGameIndex >= games.length - 1 || controlsLocked ? 'not-allowed' : 'pointer',
          fontWeight: 600
        }}
      >
        Next
      </button>
      <button
        type="button"
        onClick={handleAddPlayerScore}
        disabled={controlsLocked}
        style={{
          padding: '8px 12px',
          borderRadius: '6px',
          border: '1px solid #475569',
          backgroundColor: controlsLocked ? '#334155' : '#0f172a',
          color: controlsLocked ? '#94a3b8' : '#e2e8f0',
          cursor: controlsLocked ? 'not-allowed' : 'pointer',
          fontWeight: 600
        }}
      >
        Add player score
      </button>
    </div>
  );

  return (
    <div style={appContainerStyles}>
      <section id="upload" style={uploadPanelStyles} aria-labelledby="upload-title">
        <h1 id="upload-title" style={heroHeadingStyles}>Upload a scorecard</h1>
        {canEditTenant && (
          <>
            <p style={heroSubtextStyles}>Take a photo or choose one.</p>
            <div style={uploadActionsStyles}>
              <LeagueGameSwitch
                fullWidth
                checked={isLeagueGameUpload}
                onChange={setIsLeagueGameUpload}
                disabled={uploadControlsLocked}
              />
              <button
                type="button"
                style={{ ...buttonStyles, opacity: uploadControlsLocked ? 0.55 : 1 }}
                onClick={() => cameraInputRef.current?.click()}
                disabled={uploadControlsLocked}
              >
                <Camera size={18} aria-hidden="true" />
                Take photo
              </button>
              <button
                type="button"
                style={{
                  ...buttonStyles,
                  backgroundColor: 'transparent',
                  boxShadow: 'none',
                  color: '#bfdbfe',
                  opacity: uploadControlsLocked ? 0.55 : 1
                }}
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadControlsLocked}
              >
                <ImagePlus size={18} aria-hidden="true" />
                {uploadedImage || previewPlaceholder ? 'Choose another photo' : 'Choose photo'}
              </button>
            </div>
          </>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageUpload}
          hidden
          disabled={uploadControlsLocked}
          aria-label="Upload scorecard"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={handleImageUpload}
          disabled={uploadControlsLocked}
        />
        <div role="status">
          {isProcessing && <p style={heroSubtextStyles}>Uploading scorecard…</p>}
        </div>
      </section>

      {!canEditTenant && (
        <div style={{ ...warningBoxStyles, margin: '16px auto 0', maxWidth: '760px' }}>
          <div style={warningTitleStyles}>Read-only tenant access</div>
          <p style={{ margin: 0 }}>
            You can browse this tenant&apos;s scorecards, players, and teams, but only tenant owners
            can upload new scorecard images.
          </p>
        </div>
      )}

      {(displayedGame || uploadedImage || previewPlaceholder) && (
        <div style={uploadContainerStyles}>
          <div style={responsiveLayoutStyles}>
            <div style={responsiveImageWrapperStyles}>
              {uploadedImage ? (
                <img src={uploadedImage} alt="Uploaded scorecard" style={responsiveImageStyles} />
              ) : (
                <div style={previewPlaceholderStyles}>
                  {previewPlaceholder ?? 'Upload an image to see a preview once processing finishes.'}
                </div>
              )}
            </div>
            {displayedGame && (
              <div style={responsiveScorecardStyles}>
                <Scorecard
                  game={desktopCorrection.displayGame ?? displayedGame}
                  onFrameSelect={handleFrameSelect}
                  onPlayerNameClick={handlePlayerNameClick}
                  disableEditing={controlsLocked}
                  compact={isMobile}
                  selectedFrameIndex={desktopCorrection.selectedFrameIndex}
                  activeRoll={desktopCorrection.activeRoll}
                  keyboardMode={desktopCorrection.isDesktopInlineEditing}
                  keyboardActive={desktopCorrection.isKeyboardActive}
                  onKeyboardFocus={desktopCorrection.handleScorecardFocus}
                  onKeyboardBlur={desktopCorrection.handleScorecardBlur}
                  onKeyboardKeyDown={desktopCorrection.handleScorecardKeyDown}
                />
              </div>
            )}
          </div>
          {displayedGame && paginationControls}
        </div>
      )}

      {editingFrameIndex !== null && activeGame && !isDesktopInlineEditing && (
        <FrameCorrectionModal
          game={activeGame}
          frameIndex={editingFrameIndex}
          onApply={handleApplyFrameCorrection}
          onClose={handleCloseFrameModal}
        />
      )}

      {isRenamingPlayer && activeGame && (
        <PlayerNameModal
          initialName={pendingPlayerName || activeGame.playerName}
          onSave={handleApplyPlayerName}
          onCancel={() => {
            setIsRenamingPlayer(false);
            setPendingPlayerName('');
          }}
        />
      )}

      {extractionError && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px',
            backgroundColor: '#fee2e2',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            color: '#b91c1c',
            maxWidth: '640px',
            marginLeft: 'auto',
            marginRight: 'auto'
          }}
        >
          <p style={{ fontSize: '16px', fontWeight: 'bold' }}>Error:</p>
          <p style={{ fontSize: '14px' }}>{extractionError}</p>
          {errorDiagnostics && (
            <div style={{ marginTop: '8px', fontSize: '12px', color: '#7f1d1d' }}>
              {errorDiagnostics.endpoint && (
                <p style={{ margin: 0 }}>
                  Endpoint:{' '}
                  <code style={{ fontSize: '11px' }}>{errorDiagnostics.endpoint}</code>
                </p>
              )}
              {typeof errorDiagnostics.status === 'number' && (
                <p style={{ margin: 0 }}>Status code: {errorDiagnostics.status}</p>
              )}
              <p style={{ margin: 0 }}>
                Recorded at:{' '}
                {new Date(errorDiagnostics.occurredAt).toLocaleString(undefined, {
                  hour12: false
                })}
              </p>
            </div>
          )}
        </div>
      )}

      {correctionError && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            color: '#b91c1c',
            maxWidth: '640px',
            marginLeft: 'auto',
            marginRight: 'auto'
          }}
        >
          <p style={{ margin: 0, fontSize: '14px' }}>{correctionError}</p>
        </div>
      )}
    </div>
  );
}

export default BowlingApp;
