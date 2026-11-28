/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type {
  BowlingTeamSummary,
  StoredImageSummary,
  StoredImageTeamUpdate
} from '@/types/stored-image';
import type { Game } from '@/types/bowling';
import { Scorecard } from './Scorecard';
import { FrameCorrectionModal } from './FrameCorrectionModal';
import { PlayerNameModal } from './PlayerNameModal';
import { LeagueGameSwitch } from './LeagueGameSwitch';
import { useDesktopKeyboardMode } from '../utils/useDesktopKeyboardMode';
import { useDesktopScoreCorrection } from '../utils/useDesktopScoreCorrection';
import { createEmptyGame, getNextGameIndex } from '../utils/gameCreation';

interface StoredImagesPanelProps {
  images: StoredImageSummary[];
  isLoading: boolean;
  error: string | null;
  canEdit?: boolean;
  onRetry: () => void;
  onGenerateScores?: (imageId: string) => void;
  onClearScores?: (imageId: string) => void;
  onDeleteImage?: (imageId: string) => void;
  onUpdateImageTeam?: (
    imageId: string,
    assignment: StoredImageTeamUpdate
  ) => Promise<void> | void;
  generatingImageId?: string | null;
  clearingImageId?: string | null;
  deletingImageId?: string | null;
  teams?: BowlingTeamSummary[];
  onUpdateGame?: (imageId: string, gameIndex: number, updatedGame: Game) => Promise<void> | void;
  initialImageId?: string | null;
  initialGameIndex?: number | null;
  children?: ReactNode;
  totalImageCount?: number;
  imageIndexOffset?: number;
  pageSelectionKey?: string | number;
  initialActiveIndex?: number;
  onRequestPreviousImagePage?: () => void;
  onRequestNextImagePage?: () => void;
  showScoreEstimateStatus?: boolean;
}

const sectionStyles: CSSProperties = {
  width: '100%',
  marginTop: '8px'
};

const cardStyles: CSSProperties = {
  padding: '12px 12px 24px',
  borderRadius: '16px',
  background: 'linear-gradient(180deg, #0b1738 0%, #08102a 100%)',
  border: '1px solid #334155',
  boxShadow: '0 16px 30px rgba(2, 6, 23, 0.4)'
};

const thumbWrapperStyles: CSSProperties = {
  width: '100%',
  maxWidth: '720px',
  margin: '0 auto',
  position: 'relative',
  backgroundColor: '#1e293b',
  borderRadius: '12px',
  overflow: 'hidden',
  aspectRatio: '4 / 3',
  minHeight: '240px'
};

const thumbImageStyles: CSSProperties = {
  position: 'absolute' as const,
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  objectFit: 'contain' as const
};

const metaStyles: CSSProperties = {
  fontSize: '12px',
  color: '#cbd5e1',
  lineHeight: 1.4
};

const metaHintStyles: CSSProperties = {
  marginTop: '6px',
  fontSize: '10px',
  color: '#93c5fd',
  textAlign: 'center' as const
};

const imageMetaRowStyles: CSSProperties = {
  maxWidth: '720px',
  margin: '12px auto 0',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(220px, 280px)',
  gap: '12px',
  alignItems: 'end'
};

const imageFileMetaStyles: CSSProperties = {
  ...metaStyles,
  minWidth: 0
};

const leaguePointsStyles: CSSProperties = {
  maxWidth: '720px',
  margin: '12px auto 0',
  padding: '14px',
  border: '1px solid #334155',
  borderRadius: '12px',
  background: 'rgba(15, 23, 42, 0.72)',
  color: '#dbeafe'
};

const leaguePointsGridStyles: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: '12px',
  alignItems: 'center',
  textAlign: 'right'
};

const leaguePointsWinnerStyles: CSSProperties = { color: '#86efac', fontWeight: 800 };

const leaguePointLabel = (kind: 'PLAYER' | 'TEAM_TOTAL', rank: number | null) => {
  if (kind === 'TEAM_TOTAL') return 'Team total';
  return ['High game', '2nd game', '3rd game', '4th game'][(rank ?? 1) - 1] ?? 'Game';
};

function LeaguePoints({ image, inline = false }: { image: StoredImageSummary; inline?: boolean }) {
  const breakdown = image.leagueResult;
  if (!breakdown || !image.team || !image.opponentTeam) return null;

  return (
    <section
      style={{
        ...leaguePointsStyles,
        ...(inline ? { maxWidth: 'none', width: '100%', margin: 0, alignSelf: 'stretch' } : {})
      }}
      aria-label="League score breakdown"
    >
      <div style={{ ...leaguePointsGridStyles, paddingBottom: '9px', borderBottom: '1px solid #334155' }}>
        <strong><small style={{ color: '#94a3b8' }}>TEAM 1</small><br />{image.team.name}<br /><span style={{ color: '#93c5fd' }}>{breakdown.teamPoints} pts</span></strong>
        <strong><small style={{ color: '#94a3b8' }}>TEAM 2</small><br />{image.opponentTeam.name}<br /><span style={{ color: '#93c5fd' }}>{breakdown.opponentPoints} pts</span></strong>
      </div>
      <div role="table" aria-label={`${image.team.name} versus ${image.opponentTeam.name} point breakdown`}>
        {breakdown.points.map((point) => {
          const label = leaguePointLabel(point.kind, point.rank);
          return (
          <div role="row" key={point.pointIndex} style={{ ...leaguePointsGridStyles, paddingTop: '8px', fontSize: '13px' }}>
            <span role="cell" aria-label={`Team 1 ${label}`} style={point.teamPoints > point.opponentPoints ? leaguePointsWinnerStyles : undefined}>
              {point.kind === 'TEAM_TOTAL' && <small style={{ color: '#94a3b8', fontWeight: 600 }}>Team total · </small>}
              {point.teamPlayer && <small style={{ color: '#94a3b8', fontWeight: 600 }}>{point.teamPlayer.name} · </small>}
              {point.teamScore} <small>({point.teamPoints})</small>
            </span>
            <span role="cell" aria-label={`Team 2 ${label}`} style={point.opponentPoints > point.teamPoints ? leaguePointsWinnerStyles : undefined}>
              {point.kind === 'TEAM_TOTAL' && <small style={{ color: '#94a3b8', fontWeight: 600 }}>Team total · </small>}
              {point.opponentPlayer && <small style={{ color: '#94a3b8', fontWeight: 600 }}>{point.opponentPlayer.name} · </small>}
              {point.opponentScore} <small>({point.opponentPoints})</small>
            </span>
          </div>
          );
        })}
      </div>
    </section>
  );
}

const teamControlStyles: CSSProperties = {
  position: 'relative',
  minWidth: 0
};

const teamControlCompactStyles: CSSProperties = {
  ...teamControlStyles,
  display: 'flex',
  justifyContent: 'flex-end'
};

const teamLabelStyles: CSSProperties = {
  display: 'block',
  marginBottom: '6px',
  fontSize: '11px',
  fontWeight: 700,
  color: '#93c5fd',
  textTransform: 'uppercase',
  letterSpacing: 0
};

const teamInputRowStyles: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gap: '8px'
};

const teamInputStyles: CSSProperties = {
  width: '100%',
  minWidth: 0,
  borderRadius: '8px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  color: '#f8fafc',
  padding: '9px 10px',
  fontSize: '13px'
};

const teamClearButtonStyles: CSSProperties = {
  width: '38px',
  borderRadius: '8px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  color: '#cbd5e1',
  cursor: 'pointer'
};

const teamDropdownStyles: CSSProperties = {
  position: 'absolute',
  zIndex: 20,
  top: '100%',
  left: 0,
  right: 0,
  marginTop: '6px',
  padding: '6px',
  borderRadius: '8px',
  border: '1px solid #334155',
  backgroundColor: '#020617',
  boxShadow: '0 16px 32px rgba(2, 6, 23, 0.45)'
};

const teamOptionStyles: CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: '6px',
  border: 'none',
  backgroundColor: 'transparent',
  color: '#e2e8f0',
  textAlign: 'left',
  cursor: 'pointer',
  fontSize: '13px'
};

const teamErrorStyles: CSSProperties = {
  marginTop: '6px',
  color: '#fecaca',
  fontSize: '12px'
};

const teamPillButtonStyles: CSSProperties = {
  width: '100%',
  maxWidth: '158px',
  minHeight: '34px',
  padding: '7px 10px',
  borderRadius: '999px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  color: '#dbeafe',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 700,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
};

const teamCompactEditorStyles: CSSProperties = {
  position: 'absolute',
  zIndex: 25,
  top: 0,
  right: 0,
  width: 'min(292px, calc(100vw - 48px))',
  padding: '8px',
  borderRadius: '10px',
  border: '1px solid #334155',
  backgroundColor: '#020617',
  boxShadow: '0 18px 36px rgba(2, 6, 23, 0.55)'
};

const carouselControlsStyles: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginTop: '16px',
  gap: '16px',
  flexWrap: 'wrap'
};

const compactCarouselControlsStyles: CSSProperties = {
  ...carouselControlsStyles,
  marginTop: '10px',
  gap: '10px',
  flexWrap: 'nowrap'
};

const navButtonStyles: CSSProperties = {
  padding: '10px 16px',
  borderRadius: '999px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  color: '#e2e8f0',
  cursor: 'pointer',
  minWidth: '88px'
};

const navButtonDisabledStyles: CSSProperties = {
  ...navButtonStyles,
  opacity: 0.5,
  cursor: 'not-allowed'
};

const compactNavButtonStyles: CSSProperties = {
  ...navButtonStyles,
  width: '42px',
  minWidth: '42px',
  height: '42px',
  padding: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '18px'
};

const compactNavButtonDisabledStyles: CSSProperties = {
  ...compactNavButtonStyles,
  opacity: 0.45,
  cursor: 'not-allowed'
};

const gameNavButtonStyles: CSSProperties = {
  width: '44px',
  height: '44px',
  borderRadius: '999px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '20px',
  color: '#e2e8f0'
};

const gameNavButtonDisabledStyles: CSSProperties = {
  ...gameNavButtonStyles,
  opacity: 0.4,
  cursor: 'not-allowed'
};

const indicatorStyles: CSSProperties = {
  flex: '1 1 auto',
  textAlign: 'center' as const,
  fontSize: '14px',
  color: '#cbd5e1'
};

const compactIndicatorStyles: CSSProperties = {
  ...indicatorStyles,
  fontSize: '13px',
  fontWeight: 700,
  color: '#e2e8f0'
};

const errorBoxStyles: CSSProperties = {
  marginTop: '16px',
  padding: '12px 16px',
  borderRadius: '8px',
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#b91c1c',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '12px'
};

const buttonStyles: CSSProperties = {
  padding: '6px 12px',
  borderRadius: '6px',
  border: 'none',
  backgroundColor: '#1d4ed8',
  color: '#fff',
  cursor: 'pointer'
};

const primaryActionButtonStyles: CSSProperties = {
  padding: '10px 16px',
  borderRadius: '8px',
  border: 'none',
  backgroundColor: '#1d4ed8',
  color: '#fff',
  cursor: 'pointer',
  fontWeight: 600,
  minWidth: '180px'
};

const primaryActionButtonDisabledStyles: CSSProperties = {
  ...primaryActionButtonStyles,
  opacity: 0.5,
  cursor: 'not-allowed'
};

const emptyStateStyles: CSSProperties = {
  marginTop: '24px',
  padding: '32px',
  textAlign: 'center' as const,
  borderRadius: '12px',
  border: '1px dashed #475569',
  color: '#93c5fd'
};

const loadingTextStyles: CSSProperties = {
  marginTop: '24px',
  textAlign: 'center' as const,
  color: '#7dd3fc'
};

const scorecardSectionStyles: CSSProperties = {
  marginTop: '12px',
  borderRadius: '12px',
  border: '1px solid #334155',
  backgroundColor: '#0f172a',
  padding: '12px',
  overflowX: 'hidden'
};

const scorecardWrapperStyles: CSSProperties = {
  width: '100%',
  overflowX: 'auto',
  padding: '0 2px'
};

const scorecardInnerStyles: CSSProperties = {
  maxWidth: '960px',
  margin: '0 auto'
};

const correctionHighlightStyles: CSSProperties = {
  border: '1px solid #60a5fa',
  backgroundColor: '#0f224a',
  boxShadow: '0 8px 24px rgba(14, 116, 144, 0.15)'
};

const statusPillRowStyles: CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  marginTop: '10px'
};

const statusPillBaseStyles: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  padding: '8px 14px',
  borderRadius: '999px',
  fontWeight: 700,
  fontSize: '13px',
  border: '1px solid transparent'
};

const correctionStatusStyles: CSSProperties = {
  backgroundColor: '#0f224a',
  borderColor: '#60a5fa',
  color: '#dbeafe'
};

const estimateStatusStyles: CSSProperties = {
  backgroundColor: '#0f172a',
  borderColor: '#475569',
  color: '#cbd5e1'
};

const statusDotStyles: CSSProperties = {
  width: '10px',
  height: '10px',
  borderRadius: '50%',
  display: 'inline-block'
};

const noScoresStyles: CSSProperties = {
  marginTop: '24px',
  padding: '16px',
  borderRadius: '8px',
  border: '1px dashed #475569',
  backgroundColor: '#0f172a',
  color: '#cbd5e1',
  textAlign: 'center' as const
};

const processingBannerStyles: CSSProperties = {
  marginTop: '16px',
  padding: '10px 14px',
  borderRadius: '10px',
  backgroundColor: '#0f224a',
  color: '#e2e8f0',
  fontSize: '12px',
  textAlign: 'center' as const,
  border: '1px solid #60a5fa'
};

const estimateErrorStyles: CSSProperties = {
  marginTop: '16px',
  padding: '12px 14px',
  borderRadius: '10px',
  backgroundColor: '#fef2f2',
  color: '#991b1b',
  fontSize: '13px',
  border: '1px solid #fecaca'
};

const gameControlsStyles: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr auto',
  alignItems: 'center',
  gap: '16px',
  marginTop: '16px'
};

const gameActionsStyles: CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  gap: '12px',
  flexWrap: 'wrap',
  marginTop: '16px'
};

const closeButtonStyles: CSSProperties = {
  padding: '8px 14px',
  borderRadius: '8px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  color: '#e2e8f0',
  cursor: 'pointer'
};

const modalOverlayStyles: CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(15,23,42,0.55)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100
};

const modalCardStyles: CSSProperties = {
  background: 'linear-gradient(180deg, #0b1738 0%, #08102a 100%)',
  border: '1px solid #334155',
  borderRadius: '16px',
  padding: '24px',
  width: '90%',
  maxWidth: '420px',
  boxShadow: '0 20px 40px rgba(15, 23, 42, 0.25)'
};

const modalTitleStyles: CSSProperties = {
  marginTop: 0,
  marginBottom: '12px',
  fontSize: '18px',
  fontWeight: 700,
  color: '#f8fafc'
};

const compactLayoutQuery = '(max-width: 640px), (pointer: coarse)';

const useCompactLibraryLayout = () => {
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const mediaQuery = window.matchMedia(compactLayoutQuery);
    const handleChange = () => setIsCompact(mediaQuery.matches);

    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  return isCompact;
};

const formatFileSize = (size: number | null) => {
  if (!size || size <= 0) {
    return null;
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDate = (isoDate: string) => {
  try {
    return new Date(isoDate).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (error) {
    return isoDate;
  }
};

const normalizeLookupName = (name: string) => name.trim().replace(/\s+/gu, ' ').toLowerCase();

type TeamComboboxProps = {
  teams: BowlingTeamSummary[];
  value: BowlingTeamSummary | null;
  disabled: boolean;
  error: string | null;
  compact?: boolean;
  label?: string;
  inputId?: string;
  onSelectTeam: (teamId: string) => void;
  onCreateTeam: (teamName: string) => void;
  onClearTeam: () => void;
};

function TeamCombobox({
  teams,
  value,
  disabled,
  error,
  compact = false,
  label = 'Team',
  inputId = 'image-team-combobox',
  onSelectTeam,
  onCreateTeam,
  onClearTeam
}: TeamComboboxProps) {
  const [inputValue, setInputValue] = useState(value?.name ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const blurTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setInputValue(value?.name ?? '');
  }, [value?.id, value?.name]);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  const trimmedInput = inputValue.trim().replace(/\s+/gu, ' ');
  const inputLookup = normalizeLookupName(inputValue);
  const exactMatch = teams.find((team) => normalizeLookupName(team.name) === inputLookup);
  const visibleTeams = teams
    .filter((team) => !inputLookup || normalizeLookupName(team.name).includes(inputLookup))
    .slice(0, 6);
  const canCreate = trimmedInput.length > 0 && !exactMatch;

  const commitInput = () => {
    if (disabled) {
      return;
    }
    if (exactMatch) {
      onSelectTeam(exactMatch.id);
      setIsOpen(false);
      return;
    }
    if (canCreate) {
      onCreateTeam(trimmedInput);
      setIsOpen(false);
    }
  };

  if (compact && !isOpen) {
    return (
      <div style={teamControlCompactStyles}>
        <button
          type="button"
          style={{
            ...teamPillButtonStyles,
            opacity: disabled ? 0.6 : 1,
            cursor: disabled ? 'not-allowed' : 'pointer'
          }}
          disabled={disabled}
          onClick={() => setIsOpen(true)}
          aria-label={value ? `Team ${value.name}` : 'Add team'}
          title={value ? `Team: ${value.name}` : 'Add team'}
        >
          {value ? `Team: ${value.name}` : 'Add team'}
        </button>
        {error && <div style={teamErrorStyles}>{error}</div>}
      </div>
    );
  }

  return (
    <div style={compact ? teamControlCompactStyles : teamControlStyles}>
      <div style={compact ? teamCompactEditorStyles : undefined}>
        <label htmlFor={inputId} style={teamLabelStyles}>
          {label}
        </label>
        <div style={teamInputRowStyles}>
          <input
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls="image-team-options"
            aria-autocomplete="list"
            placeholder="No team"
            value={inputValue}
            disabled={disabled}
            onFocus={() => setIsOpen(true)}
            onBlur={() => {
              blurTimerRef.current = setTimeout(() => setIsOpen(false), 120);
            }}
            onChange={(event) => {
              setInputValue(event.target.value);
              setIsOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitInput();
              } else if (event.key === 'Escape') {
                setInputValue(value?.name ?? '');
                setIsOpen(false);
              }
            }}
            style={{
              ...teamInputStyles,
              opacity: disabled ? 0.6 : 1
            }}
          />
          {value && (
            <button
              type="button"
              aria-label="Clear team"
              title="Clear team"
              style={{
                ...teamClearButtonStyles,
                opacity: disabled ? 0.5 : 1,
                cursor: disabled ? 'not-allowed' : 'pointer'
              }}
              disabled={disabled}
              onClick={onClearTeam}
            >
              x
            </button>
          )}
        </div>
        {isOpen && !disabled && (
          <div
            id="image-team-options"
            role="listbox"
            style={{
              ...teamDropdownStyles,
              ...(compact ? { position: 'static', marginTop: '8px', boxShadow: 'none' } : {})
            }}
          >
            {visibleTeams.map((team) => (
              <button
                key={team.id}
                type="button"
                role="option"
                aria-selected={team.id === value?.id}
                style={teamOptionStyles}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onSelectTeam(team.id);
                  setIsOpen(false);
                }}
              >
                {team.name}
              </button>
            ))}
            {canCreate && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                style={{
                  ...teamOptionStyles,
                  color: '#93c5fd',
                  fontWeight: 700
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onCreateTeam(trimmedInput);
                  setIsOpen(false);
                }}
              >
                Create {trimmedInput}
              </button>
            )}
            {visibleTeams.length === 0 && !canCreate && (
              <div style={{ ...metaStyles, padding: '8px 10px' }}>No teams found</div>
            )}
          </div>
        )}
        {error && <div style={teamErrorStyles}>{error}</div>}
      </div>
    </div>
  );
}

export function StoredImagesPanel({
  images,
  isLoading,
  error,
  canEdit = true,
  onRetry,
  onGenerateScores,
  onClearScores,
  onDeleteImage,
  onUpdateImageTeam,
  generatingImageId,
  clearingImageId,
  deletingImageId,
  teams = [],
  onUpdateGame,
  initialImageId = null,
  initialGameIndex = null,
  children,
  totalImageCount,
  imageIndexOffset = 0,
  pageSelectionKey,
  initialActiveIndex,
  onRequestPreviousImagePage,
  onRequestNextImagePage,
  showScoreEstimateStatus = false
}: StoredImagesPanelProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [activeGameIndex, setActiveGameIndex] = useState(0);
  const [editingFrameIndex, setEditingFrameIndex] = useState<number | null>(null);
  const [isRenamingPlayer, setIsRenamingPlayer] = useState(false);
  const [pendingPlayerName, setPendingPlayerName] = useState('');
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);
  const [isSavingTeam, setIsSavingTeam] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [imageAspectRatios, setImageAspectRatios] = useState<Record<string, number>>({});
  const pressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const scorecardPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const preloadingImageIdsRef = useRef(new Set<string>());
  const initialSelectionAppliedRef = useRef(false);
  const skipNextGameResetRef = useRef(false);
  const pendingAddedGameIndexRef = useRef<number | null>(null);
  const hasImages = images.length > 0;
  const resetInitialSelectionRef = useRef({ imageId: initialImageId, gameIndex: initialGameIndex });
  const isDesktopKeyboardMode = useDesktopKeyboardMode();
  const isCompactLayout = useCompactLibraryLayout();

  useEffect(() => {
    if (
      resetInitialSelectionRef.current.imageId !== initialImageId ||
      resetInitialSelectionRef.current.gameIndex !== initialGameIndex
    ) {
      initialSelectionAppliedRef.current = false;
      resetInitialSelectionRef.current = { imageId: initialImageId, gameIndex: initialGameIndex };
    }
  }, [initialGameIndex, initialImageId]);

  const boundedImageIndex = useMemo(
    () => (hasImages ? Math.min(activeIndex, images.length - 1) : 0),
    [activeIndex, hasImages, images.length]
  );

  const activeImage = hasImages ? images[boundedImageIndex] : null;
  const previewAspectRatio = isCompactLayout ? 16 / 9 : 4 / 3;
  const activeImageAspectRatio = activeImage ? imageAspectRatios[activeImage.id] ?? null : null;
  const activeImageObjectFit =
    activeImageAspectRatio !== null && activeImageAspectRatio < previewAspectRatio
      ? 'cover'
      : 'contain';
  const activeImageFileSize = activeImage ? formatFileSize(activeImage.sizeBytes) : null;
  const gamesForImage = activeImage?.games ?? [];
  const hasScoreEstimates = gamesForImage.length > 0;
  const boundedGameIndex = hasScoreEstimates
    ? Math.min(activeGameIndex, gamesForImage.length - 1)
    : 0;
  const activeGame = hasScoreEstimates ? gamesForImage[boundedGameIndex] : null;
  const isProcessingActiveImage = Boolean(activeImage?.isProcessingEstimate);
  const estimateErrorMessage = activeImage?.lastEstimateError ?? null;
  const hasCorrections = showScoreEstimateStatus && activeGame?.isEstimate === false;

  useEffect(() => {
    const adjacentImages = [images[boundedImageIndex - 1], images[boundedImageIndex + 1]].filter(
      (image): image is StoredImageSummary =>
        Boolean(
          image &&
            !imageAspectRatios[image.id] &&
            !preloadingImageIdsRef.current.has(image.id)
        )
    );

    adjacentImages.forEach((image) => {
      preloadingImageIdsRef.current.add(image.id);
      const preview = new window.Image();
      preview.onload = () => {
        if (preview.naturalWidth > 0 && preview.naturalHeight > 0) {
          setImageAspectRatios((current) => ({
            ...current,
            [image.id]: preview.naturalWidth / preview.naturalHeight
          }));
        }
      };
      preview.src = image.previewUrl;
    });
  }, [boundedImageIndex, imageAspectRatios, images]);

  useEffect(() => {
    if (!initialSelectionAppliedRef.current && initialImageId) {
      return;
    }
    setActiveIndex(0);
  }, [images.length, initialImageId]);

  useEffect(() => {
    if (typeof initialActiveIndex !== 'number' || !Number.isFinite(initialActiveIndex)) {
      return;
    }
    const nextIndex = Math.max(0, Math.min(images.length - 1, Math.floor(initialActiveIndex)));
    setActiveIndex(nextIndex);
  }, [images.length, initialActiveIndex, pageSelectionKey]);

  useEffect(() => {
    if (skipNextGameResetRef.current) {
      skipNextGameResetRef.current = false;
      return;
    }
    setActiveGameIndex(0);
  }, [activeImage?.id]);

  useEffect(() => {
    if (initialSelectionAppliedRef.current) {
      return;
    }
    if (isLoading) {
      return;
    }
    if (!initialImageId) {
      initialSelectionAppliedRef.current = true;
      return;
    }
    if (!hasImages) {
      return;
    }
    const imageIndex = images.findIndex((image) => image.id === initialImageId);
    if (imageIndex === -1) {
      initialSelectionAppliedRef.current = true;
      return;
    }

    skipNextGameResetRef.current = true;
    setActiveIndex(imageIndex);

    const games = images[imageIndex]?.games ?? [];
    if (initialGameIndex !== null) {
      const gamePosition = games.findIndex((game) => game.gameIndex === initialGameIndex);
      if (gamePosition !== -1) {
        setActiveGameIndex(gamePosition);
      }
    }

    initialSelectionAppliedRef.current = true;
  }, [hasImages, images, initialGameIndex, initialImageId, isLoading]);

  useEffect(() => {
    setEditingFrameIndex(null);
    setIsRenamingPlayer(false);
    setPendingPlayerName('');
    setCorrectionError(null);
    setTeamError(null);
  }, [activeImage?.id, boundedGameIndex]);

  useEffect(() => {
    if (
      pendingAddedGameIndexRef.current !== null &&
      activeGame?.gameIndex === pendingAddedGameIndexRef.current
    ) {
      setPendingPlayerName(activeGame.playerName);
      setIsRenamingPlayer(true);
      pendingAddedGameIndexRef.current = null;
    }
  }, [activeGame]);

  useEffect(() => {
    setMetaModalOpen(false);
    setClearConfirmOpen(false);
  }, [activeImage?.id]);

  const handleUpdateTeam = useCallback(
    async (assignment: StoredImageTeamUpdate) => {
      if (!activeImage || !onUpdateImageTeam || isSavingTeam) {
        return;
      }

      setTeamError(null);
      try {
        setIsSavingTeam(true);
        await onUpdateImageTeam(activeImage.id, assignment);
      } catch (error) {
        setTeamError(error instanceof Error ? error.message : 'Failed to save team');
      } finally {
        setIsSavingTeam(false);
      }
    },
    [activeImage, isSavingTeam, onUpdateImageTeam]
  );

  const isGeneratingActiveImage =
    typeof generatingImageId === 'string' && activeImage?.id === generatingImageId;
  const isClearingActiveImage =
    typeof clearingImageId === 'string' && activeImage?.id === clearingImageId;
  const isDeletingActiveImage =
    typeof deletingImageId === 'string' && activeImage?.id === deletingImageId;

  const canGoPrev = boundedImageIndex > 0;
  const canGoNext = boundedImageIndex < images.length - 1;
  const canGoPrevAcrossPages = canGoPrev || Boolean(onRequestPreviousImagePage && imageIndexOffset > 0);
  const totalImagesForDisplay = totalImageCount ?? images.length;
  const canGoNextAcrossPages =
    canGoNext ||
    Boolean(
      onRequestNextImagePage && imageIndexOffset + boundedImageIndex + 1 < totalImagesForDisplay
    );
  const canGoPrevGame = boundedGameIndex > 0;
  const canGoNextGame = hasScoreEstimates && boundedGameIndex < gamesForImage.length - 1;
  const canEditScores =
    canEdit &&
    Boolean(onUpdateGame) &&
    hasScoreEstimates &&
    !isGeneratingActiveImage &&
    !isClearingActiveImage &&
    !isDeletingActiveImage;
  const canLongPressClear =
    canEdit &&
    Boolean(onClearScores) &&
    hasScoreEstimates &&
    !isGeneratingActiveImage &&
    !isClearingActiveImage &&
    !isSavingCorrection;
  const scorecardLocked = !canEditScores || editingFrameIndex !== null || isRenamingPlayer;
  const isDesktopInlineEditing = Boolean(activeGame) && isDesktopKeyboardMode;

  const handleCloseFrameModal = useCallback(() => {
    if (isSavingCorrection) {
      return;
    }
    setEditingFrameIndex(null);
    setCorrectionError(null);
  }, [isSavingCorrection]);

  const handlePlayerNameClick = useCallback(() => {
    if (!canEditScores || !activeGame || !activeImage) {
      return;
    }
    setPendingPlayerName(activeGame.playerName);
    setIsRenamingPlayer(true);
  }, [activeGame, activeImage, canEditScores]);

  const handleApplyPlayerName = useCallback(
    async (name: string) => {
      if (!onUpdateGame || !activeImage || !activeGame) {
        return;
      }
      setCorrectionError(null);
      const trimmedName = name.trim() || 'Player';
      const updatedGame: Game = { ...activeGame, playerName: trimmedName, isEstimate: false };
      try {
        setIsSavingCorrection(true);
        await onUpdateGame(activeImage.id, activeGame.gameIndex, updatedGame);
        setIsRenamingPlayer(false);
      } catch (error) {
        setCorrectionError(
          error instanceof Error ? error.message : 'Failed to save your correction'
        );
      } finally {
        setIsSavingCorrection(false);
      }
    },
    [activeGame, activeImage, onUpdateGame]
  );

  const handleClosePlayerNameModal = useCallback(() => {
    if (isSavingCorrection) {
      return;
    }
    setIsRenamingPlayer(false);
    setPendingPlayerName('');
  }, [isSavingCorrection]);

  const handleApplyFrameCorrection = useCallback(
    async (updatedGame: Game) => {
      if (!onUpdateGame || !activeImage || !activeGame) {
        return;
      }
      setCorrectionError(null);
      try {
        setIsSavingCorrection(true);
        const normalizedGame: Game = { ...updatedGame, isEstimate: false };
        await onUpdateGame(activeImage.id, activeGame.gameIndex, normalizedGame);
        setEditingFrameIndex(null);
      } catch (error) {
        setCorrectionError(
          error instanceof Error ? error.message : 'Failed to save your correction'
        );
      } finally {
        setIsSavingCorrection(false);
      }
    },
    [activeGame, activeImage, onUpdateGame]
  );

  const handleAddPlayerScore = useCallback(async () => {
    if (!onUpdateGame || !activeImage || !canEditScores || isSavingCorrection) {
      return;
    }

    const nextGameIndex = getNextGameIndex(gamesForImage);
    const blankGame = createEmptyGame();

    setCorrectionError(null);
    pendingAddedGameIndexRef.current = nextGameIndex;

    try {
      setIsSavingCorrection(true);
      await onUpdateGame(activeImage.id, nextGameIndex, blankGame);
      setActiveGameIndex(gamesForImage.length);
    } catch (error) {
      pendingAddedGameIndexRef.current = null;
      setCorrectionError(
        error instanceof Error ? error.message : 'Failed to save your correction'
      );
    } finally {
      setIsSavingCorrection(false);
    }
  }, [activeImage, canEditScores, gamesForImage, isSavingCorrection, onUpdateGame]);

  const desktopCorrection = useDesktopScoreCorrection({
    enabled: isDesktopInlineEditing,
    game: activeGame,
    gameKey: activeImage && activeGame ? `${activeImage.id}-${activeGame.gameIndex}` : null,
    canEdit: canEditScores && !isRenamingPlayer,
    isBlocked: editingFrameIndex !== null || metaModalOpen || clearConfirmOpen,
    onPersist: activeImage && activeGame && onUpdateGame
      ? async (updatedGame) => {
          setCorrectionError(null);
          await onUpdateGame(activeImage.id, activeGame.gameIndex, {
            ...updatedGame,
            isEstimate: false
          });
        }
      : undefined,
    onPersistError: (message) => {
      setCorrectionError(message);
    }
  });

  const handleFrameSelect = useCallback(
    (frameIndex: number) => {
      if (!canEditScores || isRenamingPlayer) {
        return;
      }
      if (isDesktopInlineEditing) {
        desktopCorrection.handleFrameSelect(frameIndex);
        return;
      }
      setEditingFrameIndex(frameIndex);
    },
    [canEditScores, desktopCorrection, isDesktopInlineEditing, isRenamingPlayer]
  );

  const handlePressStart = useCallback(() => {
    if (!activeImage) {
      return;
    }
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
    }
    pressTimerRef.current = setTimeout(() => {
      setMetaModalOpen(true);
    }, 600);
  }, [activeImage]);

  const handlePressEnd = useCallback(() => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  }, []);

  const handleScorecardPressStart = useCallback(() => {
    if (!canLongPressClear || !activeImage || isClearingActiveImage || clearConfirmOpen) {
      return;
    }
    if (scorecardPressTimerRef.current) {
      clearTimeout(scorecardPressTimerRef.current);
    }
    scorecardPressTimerRef.current = setTimeout(() => {
      setClearConfirmOpen(true);
      scorecardPressTimerRef.current = null;
    }, 800);
  }, [activeImage, canLongPressClear, clearConfirmOpen, isClearingActiveImage]);

  const handleScorecardPressEnd = useCallback(() => {
    if (scorecardPressTimerRef.current) {
      clearTimeout(scorecardPressTimerRef.current);
      scorecardPressTimerRef.current = null;
    }
  }, []);

  const handleConfirmClear = useCallback(() => {
    if (!onClearScores || !activeImage || isClearingActiveImage) {
      return;
    }
    onClearScores(activeImage.id);
    setClearConfirmOpen(false);
  }, [activeImage, isClearingActiveImage, onClearScores]);

  const handleCancelClear = useCallback(() => {
    if (isClearingActiveImage) {
      return;
    }
    setClearConfirmOpen(false);
  }, [isClearingActiveImage]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) {
        clearTimeout(pressTimerRef.current);
      }
      if (scorecardPressTimerRef.current) {
        clearTimeout(scorecardPressTimerRef.current);
      }
    };
  }, []);

  const handlePreviousImage = useCallback(() => {
    if (canGoPrev) {
      setActiveIndex((index) => Math.max(0, index - 1));
      return;
    }
    onRequestPreviousImagePage?.();
  }, [canGoPrev, onRequestPreviousImagePage]);

  const handleNextImage = useCallback(() => {
    if (canGoNext) {
      setActiveIndex((index) => Math.min(images.length - 1, index + 1));
      return;
    }
    onRequestNextImagePage?.();
  }, [canGoNext, images.length, onRequestNextImagePage]);

  return (
    <section
      style={{
        ...sectionStyles,
        ...(isCompactLayout ? { paddingBottom: '88px' } : {})
      }}
      aria-live="polite"
    >
      <div
        style={{
          ...cardStyles,
          ...(isCompactLayout
            ? {
                padding: '10px 10px 18px',
                borderRadius: '12px'
              }
            : {})
        }}
      >
        {error && (
          <div style={errorBoxStyles}>
            <span>{error}</span>
            <button type="button" style={buttonStyles} onClick={onRetry}>
              Try again
            </button>
          </div>
        )}

        {isLoading && !hasImages && <div style={loadingTextStyles}>Loading your uploads…</div>}

        {!isLoading && !hasImages && !error && (
          <div style={emptyStateStyles}>
            <strong>No uploads yet.</strong>
            <p style={{ margin: '8px 0 0' }}>Your processed images will appear here after you upload them.</p>
          </div>
        )}

        {hasImages && activeImage && (
          <>
            <div
              style={{
                ...thumbWrapperStyles,
                ...(isCompactLayout
                  ? {
                      aspectRatio: '16 / 9',
                      minHeight: 0,
                      borderRadius: '10px'
                    }
                  : {})
              }}
              onMouseDown={handlePressStart}
              onMouseUp={handlePressEnd}
              onMouseLeave={handlePressEnd}
              onTouchStart={handlePressStart}
              onTouchEnd={handlePressEnd}
              onTouchCancel={handlePressEnd}
            >
              <img
                src={activeImage.previewUrl}
                alt={
                  activeImage.originalFileName
                    ? `Uploaded scorecard ${activeImage.originalFileName}`
                    : 'Uploaded scorecard preview'
                }
                style={{ ...thumbImageStyles, objectFit: activeImageObjectFit }}
                onLoad={(event) => {
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  if (naturalWidth > 0 && naturalHeight > 0) {
                    setImageAspectRatios((current) => ({
                      ...current,
                      [activeImage.id]: naturalWidth / naturalHeight
                    }));
                  }
                }}
                loading="lazy"
              />
            </div>
            {isProcessingActiveImage && (
              <div style={processingBannerStyles}>
                We queued a fresh AI estimate for this scorecard. This view updates automatically
                when the results are ready.
              </div>
            )}
            {estimateErrorMessage && !isProcessingActiveImage && (
              <div style={estimateErrorStyles}>
                <strong style={{ display: 'block', marginBottom: '4px' }}>AI estimate failed.</strong>
                <span>{estimateErrorMessage}</span>
              </div>
            )}
            <div
              style={{
                ...imageMetaRowStyles,
                ...(isCompactLayout
                  ? {
                      marginTop: '8px',
                      gridTemplateColumns: activeImage.isLeagueGame ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) auto',
                      gap: '8px',
                      alignItems: 'center'
                    }
                  : activeImage.isLeagueGame
                    ? {
                        gridTemplateColumns: 'minmax(220px, 280px) minmax(0, 1fr)',
                        alignItems: 'start'
                      }
                    : {})
              }}
            >
              <div
                style={{
                  ...imageFileMetaStyles,
                  gridColumn: '1 / -1'
                }}
              >
                <div
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: '#e2e8f0',
                    fontWeight: 700
                  }}
                  title={activeImage.originalFileName ?? 'Uploaded scorecard'}
                >
                  {activeImage.originalFileName ?? 'Uploaded scorecard'}
                </div>
                <div>Uploaded {formatDate(activeImage.createdAt)}</div>
              </div>
              {canEdit && onUpdateImageTeam && (
                <div
                  style={{
                    display: 'grid',
                    gridColumn: '1 / -1',
                    gridTemplateColumns:
                      isCompactLayout
                        ? '72px repeat(2, minmax(0, 1fr))'
                        : 'minmax(220px, 260px) repeat(2, minmax(0, 1fr))',
                    gap: '8px',
                    alignItems: 'end',
                    alignContent: 'start'
                  }}
                >
                  <LeagueGameSwitch
                    checked={activeImage.isLeagueGame}
                    disabled={isSavingTeam || isDeletingActiveImage}
                    compact={isCompactLayout}
                    onChange={(isLeagueGame) => {
                      void handleUpdateTeam({ isLeagueGame });
                    }}
                  />
                  <TeamCombobox
                    teams={teams}
                    value={activeImage.team}
                    disabled={isSavingTeam || isDeletingActiveImage}
                    error={teamError}
                    compact={isCompactLayout}
                    label={activeImage.isLeagueGame ? 'Team 1' : 'Team'}
                    inputId="image-primary-team-combobox"
                    onSelectTeam={(teamId) => {
                      void handleUpdateTeam({ teamId });
                    }}
                    onCreateTeam={(teamName) => {
                      void handleUpdateTeam({ teamName });
                    }}
                    onClearTeam={() => {
                      void handleUpdateTeam({ teamId: null });
                    }}
                  />
                  {activeImage.isLeagueGame && (
                    <TeamCombobox
                      teams={teams.filter((team) => team.id !== activeImage.team?.id)}
                      value={activeImage.opponentTeam}
                      disabled={isSavingTeam || isDeletingActiveImage}
                      error={teamError}
                      compact={isCompactLayout}
                      label="Team 2"
                      inputId="image-opponent-team-combobox"
                      onSelectTeam={(opponentTeamId) => {
                        void handleUpdateTeam({ opponentTeamId });
                      }}
                      onCreateTeam={(opponentTeamName) => {
                        void handleUpdateTeam({ opponentTeamName });
                      }}
                      onClearTeam={() => {
                        void handleUpdateTeam({ opponentTeamId: null });
                      }}
                    />
                  )}
                  {activeImage.isLeagueGame && (!activeImage.team || !activeImage.opponentTeam) && (
                    <div
                      style={{
                        ...teamErrorStyles,
                        gridColumn: isCompactLayout ? '1 / -1' : '2 / -1'
                      }}
                    >
                      Select two teams to complete this league game.
                    </div>
                  )}
                </div>
              )}
              {activeImage.isLeagueGame && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <LeaguePoints image={activeImage} inline />
                </div>
              )}
            </div>
            {totalImagesForDisplay > 1 && (
              <div style={isCompactLayout ? compactCarouselControlsStyles : carouselControlsStyles}>
                <button
                  type="button"
                  style={
                    isCompactLayout
                      ? canGoPrevAcrossPages
                        ? compactNavButtonStyles
                        : compactNavButtonDisabledStyles
                      : canGoPrevAcrossPages
                        ? navButtonStyles
                        : navButtonDisabledStyles
                  }
                  onClick={handlePreviousImage}
                  disabled={!canGoPrevAcrossPages}
                  aria-label={isCompactLayout ? 'Show previous image' : undefined}
                >
                  {isCompactLayout ? '←' : '← Previous'}
                </button>
                <div style={isCompactLayout ? compactIndicatorStyles : indicatorStyles}>
                  {isCompactLayout
                    ? `${imageIndexOffset + boundedImageIndex + 1} / ${totalImagesForDisplay}`
                    : `Image ${imageIndexOffset + boundedImageIndex + 1} of ${totalImagesForDisplay}`}
                </div>
                <button
                  type="button"
                  style={
                    isCompactLayout
                      ? canGoNextAcrossPages
                        ? compactNavButtonStyles
                        : compactNavButtonDisabledStyles
                      : canGoNextAcrossPages
                        ? navButtonStyles
                        : navButtonDisabledStyles
                  }
                  onClick={handleNextImage}
                  disabled={!canGoNextAcrossPages}
                  aria-label={isCompactLayout ? 'Show next image' : undefined}
                >
                  {isCompactLayout ? '→' : 'Next →'}
                </button>
              </div>
            )}
            {hasScoreEstimates && activeGame ? (
              <div
                style={{
                  ...scorecardSectionStyles,
                  ...(hasCorrections ? correctionHighlightStyles : {})
                }}
              >
                <div style={scorecardWrapperStyles}>
                  <div
                    style={scorecardInnerStyles}
                    onMouseDown={handleScorecardPressStart}
                    onMouseUp={handleScorecardPressEnd}
                    onMouseLeave={handleScorecardPressEnd}
                    onTouchStart={handleScorecardPressStart}
                    onTouchEnd={handleScorecardPressEnd}
                    onTouchCancel={handleScorecardPressEnd}
                  >
                    <Scorecard
                      key={`${activeImage.id}-${boundedGameIndex}`}
                      game={desktopCorrection.displayGame ?? activeGame}
                      onFrameSelect={handleFrameSelect}
                      onPlayerNameClick={handlePlayerNameClick}
                      disableEditing={scorecardLocked}
                      compact
                      selectedFrameIndex={desktopCorrection.selectedFrameIndex}
                      activeRoll={desktopCorrection.activeRoll}
                      keyboardMode={desktopCorrection.isDesktopInlineEditing}
                      keyboardActive={desktopCorrection.isKeyboardActive}
                      onKeyboardFocus={desktopCorrection.handleScorecardFocus}
                      onKeyboardBlur={desktopCorrection.handleScorecardBlur}
                      onKeyboardKeyDown={desktopCorrection.handleScorecardKeyDown}
                    />
                  </div>
                </div>
                {showScoreEstimateStatus && (
                  <div style={statusPillRowStyles}>
                    <div
                      style={{
                        ...statusPillBaseStyles,
                        ...(hasCorrections ? correctionStatusStyles : estimateStatusStyles)
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          ...statusDotStyles,
                          backgroundColor: hasCorrections ? '#60a5fa' : '#93c5fd'
                        }}
                      />
                      {hasCorrections
                        ? 'Corrections saved for this game'
                        : 'AI estimate — tap a frame to correct'}
                    </div>
                  </div>
                )}
                {gamesForImage.length > 1 && (
                  <div style={gameControlsStyles}>
                    <button
                      type="button"
                      style={canGoPrevGame ? gameNavButtonStyles : gameNavButtonDisabledStyles}
                      onClick={() => setActiveGameIndex((index) => Math.max(0, index - 1))}
                      disabled={!canGoPrevGame}
                      aria-label="Show previous game"
                    >
                      ←
                    </button>
                    <div style={indicatorStyles}>
                      Game {boundedGameIndex + 1} of {gamesForImage.length}
                    </div>
                    <button
                      type="button"
                      style={canGoNextGame ? gameNavButtonStyles : gameNavButtonDisabledStyles}
                      onClick={() =>
                        setActiveGameIndex((index) => Math.min(gamesForImage.length - 1, index + 1))
                      }
                      disabled={!canGoNextGame}
                      aria-label="Show next game"
                    >
                      →
                    </button>
                  </div>
                )}
                {canEditScores && (
                  <div style={gameActionsStyles}>
                    <button
                      type="button"
                      style={
                        isSavingCorrection ? primaryActionButtonDisabledStyles : primaryActionButtonStyles
                      }
                      disabled={isSavingCorrection}
                      onClick={() => {
                        void handleAddPlayerScore();
                      }}
                    >
                      Add player score
                    </button>
                  </div>
                )}
                {canLongPressClear && (
                  <div
                    style={{
                      ...metaHintStyles,
                      marginTop: '12px',
                      textAlign: 'center' as const
                    }}
                  >
                    {isClearingActiveImage
                      ? 'Removing score estimate…'
                      : 'Long press any frame to remove this estimate (confirmation required)'}
                  </div>
                )}
                {correctionError && (
                  <div style={{ ...errorBoxStyles, marginTop: '12px' }}>
                    <span>{correctionError}</span>
                    <button
                      type="button"
                      style={{ ...buttonStyles, padding: '6px 10px' }}
                      onClick={() => setCorrectionError(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div style={noScoresStyles}>
                <p style={{ margin: '0 0 12px' }}>
                  {isProcessingActiveImage
                    ? 'We queued this image for an AI score estimate. Sit tight—we will refresh as soon as the job finishes.'
                    : estimateErrorMessage
                      ? 'We could not generate a score estimate for this upload. You can try again below.'
                      : 'No score estimate yet. Submit this image to generate scores.'}
                </p>
                {canEdit && onGenerateScores && (
                  <button
                    type="button"
                    style={
                      isGeneratingActiveImage || isProcessingActiveImage
                        ? primaryActionButtonDisabledStyles
                        : primaryActionButtonStyles
                    }
                    disabled={
                      isGeneratingActiveImage || isProcessingActiveImage || isSavingCorrection
                    }
                    onClick={() => {
                      if (
                        !isGeneratingActiveImage &&
                        !isProcessingActiveImage &&
                        !isSavingCorrection
                      ) {
                        onGenerateScores(activeImage.id);
                      }
                    }}
                  >
                    {isGeneratingActiveImage
                      ? 'Submitting…'
                      : isProcessingActiveImage
                        ? 'Processing…'
                        : 'Generate score estimate'}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {children}

      {editingFrameIndex !== null && activeGame && canEditScores && !isDesktopInlineEditing && (
        <FrameCorrectionModal
          game={activeGame}
          frameIndex={editingFrameIndex}
          onApply={handleApplyFrameCorrection}
          onClose={handleCloseFrameModal}
          isSaving={isSavingCorrection}
        />
      )}

      {isRenamingPlayer && activeGame && (
        <PlayerNameModal
          initialName={pendingPlayerName || activeGame.playerName}
          onSave={handleApplyPlayerName}
          onCancel={handleClosePlayerNameModal}
        />
      )}

      {metaModalOpen && activeImage && (
        <div style={modalOverlayStyles} role="dialog" aria-modal="true">
          <div style={modalCardStyles}>
            <h3 style={modalTitleStyles}>
              {activeImage.originalFileName ?? 'Image details'}
            </h3>
            <div style={{ ...metaStyles, marginBottom: '16px' }}>
              <div>Uploaded {formatDate(activeImage.createdAt)}</div>
              {activeImageFileSize && <div>{activeImageFileSize}</div>}
              {activeImage.contentType && <div>{activeImage.contentType}</div>}
            </div>
            {canEdit && onDeleteImage && (
              <div style={{ marginBottom: '12px' }}>
                <button
                  type="button"
                  style={
                    isDeletingActiveImage || isSavingCorrection
                      ? primaryActionButtonDisabledStyles
                      : primaryActionButtonStyles
                  }
                  disabled={isDeletingActiveImage || isSavingCorrection}
                  onClick={() => {
                    if (!isDeletingActiveImage && !isSavingCorrection) {
                      onDeleteImage(activeImage.id);
                      setMetaModalOpen(false);
                    }
                  }}
                >
                  {isDeletingActiveImage ? 'Deleting…' : 'Delete image'}
                </button>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" style={closeButtonStyles} onClick={() => setMetaModalOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {clearConfirmOpen && activeImage && (
        <div style={modalOverlayStyles} role="dialog" aria-modal="true">
          <div style={modalCardStyles}>
            <h3 style={modalTitleStyles}>Remove score estimate?</h3>
            <p style={{ ...metaStyles, marginBottom: '16px' }}>
              This deletes the current AI estimate for this scorecard. You can rescan the image
              whenever you need a new estimate.
            </p>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '12px',
                flexWrap: 'wrap'
              }}
            >
              <button
                type="button"
                style={closeButtonStyles}
                onClick={handleCancelClear}
                disabled={isClearingActiveImage}
              >
                Keep estimate
              </button>
              <button
                type="button"
                style={
                  isClearingActiveImage
                    ? primaryActionButtonDisabledStyles
                    : primaryActionButtonStyles
                }
                onClick={handleConfirmClear}
                disabled={isClearingActiveImage}
              >
                {isClearingActiveImage ? 'Removing…' : 'Remove estimate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
