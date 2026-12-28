'use client';

import { SelectField, SelectOption } from './SelectField';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { bowlingTeamsKey, SCORECARD_PAGE_SIZE, storedImagesKey, storedImagesPageQuery } from '@/utils/scorecardQueries';
import { useRouter } from 'next/navigation';
import type {
  BeerFrameEntry,
  StoredGameSummary,
  StoredImagesPage,
  StoredImageSummary
} from '@/types/stored-image';
import {
  buildFrameTrendSeries,
  buildPlayerFrameHeatmap
} from '@/utils/playerFrameHeatmap';
import { aggregateBowlingStats } from '@/utils/playerBowlingStats';
import {
  loadTeamRosterStatus,
  recordBeerFramePurchase,
  renameBowlingTeam,
  saveTeamRosterPlayerStatus
} from '@/utils/storedImages';
import { useDesktopKeyboardMode } from '@/utils/useDesktopKeyboardMode';
import { Scorecard } from './Scorecard';
import { LeagueGameFilter, type LeagueSessionFilter } from './LeagueGameFilter';

type PlayerGameEntry = {
  key: string;
  game: StoredGameSummary;
  games: StoredGameSummary[];
  image: StoredImageSummary;
  score: number;
};

type PlayerGroup = {
  playerKey: string;
  playerName: string;
  games: PlayerGameEntry[];
  beerFramesOwed: number;
};

type TeamRosterEntry = {
  playerKey: string;
  playerId: string | null;
  playerName: string;
  games: number;
  best: number;
  average: number;
  lastPlayed: string;
  isDisabled: boolean;
};

type TeamLineupEntry = {
  key: string;
  playerName: string;
  score: number;
  gameIndex: number;
};

type GamesBrowserMode = 'players' | 'teams';

type GamesBrowserCopy = {
  title: string;
  description: string;
  summaryLabel: string;
  itemSingular: string;
  itemPlural: string;
  listTitle: string;
  loadingText: string;
  emptyTitle: string;
  emptyDescription: string;
  mobileChooseLabel: string;
  selectPrompt: string;
};

const gamesBrowserCopy: Record<GamesBrowserMode, GamesBrowserCopy> = {
  players: {
    title: 'Games by player',
    description:
      'Browse every stored game grouped by bowler. Pick a player to review their scorecards side by side.',
    summaryLabel: 'players',
    itemSingular: 'game',
    itemPlural: 'games',
    listTitle: 'Players',
    loadingText: 'Loading player games…',
    emptyTitle: 'No games saved yet',
    emptyDescription: 'Upload a scorecard to start tracking games per player.',
    mobileChooseLabel: 'Choose player',
    selectPrompt: 'Select a player to see their games.'
  },
  teams: {
    title: 'Games by team',
    description:
      'Browse every stored game grouped by team. Pick a team to review its scorecards side by side.',
    summaryLabel: 'teams',
    itemSingular: 'scorecard',
    itemPlural: 'scorecards',
    listTitle: 'Teams',
    loadingText: 'Loading team games…',
    emptyTitle: 'No team games saved yet',
    emptyDescription: 'Assign a team to a scorecard in the library to start tracking team history.',
    mobileChooseLabel: 'Choose team',
    selectPrompt: 'Select a team to see its games.'
  }
};

const gameLimitOptions = [
  { label: 'All games', value: 0 },
  { label: 'Last game', value: 1 },
  { label: 'Last 5 games', value: 5 },
  { label: 'Last 10 games', value: 10 },
  { label: 'Last 25 games', value: 25 }
];

const EMPTY_IMAGES: StoredImageSummary[] = [];
const EMPTY_ROSTER: Record<string, boolean> = {};

function subscribeToResize(callback: () => void) {
  window.addEventListener('resize', callback);
  return () => window.removeEventListener('resize', callback);
}

const getStackedLayout = () => window.innerWidth < 900;
const getServerLayout = () => false;
const rollingAverageOptions = [3, 6, 9];
type RollingAverageDisplayMode = 'averageAndStdDev' | 'averageOnly' | 'hidden';
type FrameTrendDisplayMode = 'rawAndAverage' | 'averageOnly' | 'rawOnly' | 'hidden';
type TimelineMetricKey =
  | 'score'
  | 'strikePercentage'
  | 'spareConversionPercentage'
  | 'splitConversionPercentage'
  | 'splitCount'
  | 'firstBallAverage'
  | 'openFrames'
  | 'beerFrames'
  | 'longestStrikeRun';

type TimelineMetricDefinition = {
  label: string;
  shortLabel: string;
  ariaLabel: string;
  domain?: [number, number];
  formatRaw: (value: number) => string;
  formatAverage: (value: number) => string;
  formatStdDev: (value: number) => string;
  formatTick: (value: number) => string;
};

const oneDecimal = (value: number) => value.toFixed(1);
const percentageMetric = (label: string, shortLabel: string): TimelineMetricDefinition => ({
  label,
  shortLabel,
  ariaLabel: `${label} over time`,
  domain: [0, 100],
  formatRaw: (value) => `${oneDecimal(value)}%`,
  formatAverage: (value) => `${oneDecimal(value)}%`,
  formatStdDev: (value) => `${oneDecimal(value)} pp`,
  formatTick: (value) => `${Math.round(value)}%`
});

const timelineMetrics: Record<TimelineMetricKey, TimelineMetricDefinition> = {
  score: {
    label: 'Score',
    shortLabel: 'Score',
    ariaLabel: 'Bowling scores over time',
    formatRaw: (value) => String(Math.trunc(value)),
    formatAverage: (value) => String(Math.trunc(value)),
    formatStdDev: (value) => String(Math.round(value)),
    formatTick: (value) => String(Math.round(value))
  },
  strikePercentage: percentageMetric('Strike percentage', 'Strike %'),
  spareConversionPercentage: percentageMetric('Spare conversion', 'Spare conversion'),
  splitConversionPercentage: percentageMetric('Split conversion', 'Split conversion'),
  splitCount: {
    label: 'Number of splits',
    shortLabel: 'Splits',
    ariaLabel: 'Number of splits over time',
    domain: [0, 10],
    formatRaw: (value) => String(Math.round(value)),
    formatAverage: oneDecimal,
    formatStdDev: oneDecimal,
    formatTick: (value) => String(Math.round(value))
  },
  firstBallAverage: {
    label: 'First-ball average',
    shortLabel: 'First-ball avg',
    ariaLabel: 'First-ball average over time',
    domain: [0, 10],
    formatRaw: oneDecimal,
    formatAverage: oneDecimal,
    formatStdDev: oneDecimal,
    formatTick: oneDecimal
  },
  openFrames: {
    label: 'Open frames',
    shortLabel: 'Open frames',
    ariaLabel: 'Open frames over time',
    domain: [0, 10],
    formatRaw: (value) => String(Math.round(value)),
    formatAverage: oneDecimal,
    formatStdDev: oneDecimal,
    formatTick: (value) => String(Math.round(value))
  },
  beerFrames: {
    label: 'Beer frames',
    shortLabel: 'Beer frames',
    ariaLabel: 'Beer frames over time',
    domain: [0, 10],
    formatRaw: (value) => String(Math.round(value)),
    formatAverage: oneDecimal,
    formatStdDev: oneDecimal,
    formatTick: (value) => String(Math.round(value))
  },
  longestStrikeRun: {
    label: 'Longest strike run',
    shortLabel: 'Longest run',
    ariaLabel: 'Longest strike run over time',
    domain: [0, 12],
    formatRaw: (value) => String(Math.round(value)),
    formatAverage: oneDecimal,
    formatStdDev: oneDecimal,
    formatTick: (value) => String(Math.round(value))
  }
};

const teamTimelineMetrics: Record<TimelineMetricKey, TimelineMetricDefinition> = {
  ...timelineMetrics,
  splitCount: {
    ...timelineMetrics.splitCount,
    label: 'Splits per player',
    shortLabel: 'Splits per player',
    ariaLabel: 'Splits per player over time'
  },
  openFrames: {
    ...timelineMetrics.openFrames,
    label: 'Open frames per player',
    shortLabel: 'Open frames per player',
    ariaLabel: 'Open frames per player over time'
  },
  longestStrikeRun: {
    ...timelineMetrics.longestStrikeRun,
    label: 'Longest player strike run',
    shortLabel: 'Longest player run',
    ariaLabel: 'Longest player strike run over time'
  }
};

const nextRollingAverageDisplayMode = (
  current: RollingAverageDisplayMode
): RollingAverageDisplayMode => {
  if (current === 'averageAndStdDev') {
    return 'averageOnly';
  }
  if (current === 'averageOnly') {
    return 'hidden';
  }
  return 'averageAndStdDev';
};

const getRollingAverageDisplayLabel = (mode: RollingAverageDisplayMode) => {
  if (mode === 'averageAndStdDev') {
    return 'Show rolling average only';
  }
  if (mode === 'averageOnly') {
    return 'Hide rolling average';
  }
  return 'Show rolling average and standard deviation';
};

const sortPlayerGamesByCreatedAt = (games: PlayerGameEntry[]) =>
  games
    .slice()
    .sort(
      (a, b) => new Date(b.image.createdAt).getTime() - new Date(a.image.createdAt).getTime()
    );

const getNewestPlayerGame = (games: PlayerGameEntry[]) =>
  sortPlayerGamesByCreatedAt(games)[0] ?? null;

const getGameScore = (game: StoredGameSummary) => {
  const totalScore =
    typeof game.totalScore === 'number' && Number.isFinite(game.totalScore)
      ? game.totalScore
      : 0;
  const finalFrameScore =
    typeof game.tenthFrame.score === 'number' && Number.isFinite(game.tenthFrame.score)
      ? game.tenthFrame.score
      : 0;
  return Math.max(totalScore, finalFrameScore);
};

const getImageGameTeamId = (image: StoredImageSummary, game: StoredGameSummary) => {
  const assignedTeamId = game.team?.id ?? game.teamId;
  if (assignedTeamId) {
    return assignedTeamId;
  }

  if (image.isLeagueGame && image.opponentTeam && game.gameIndex >= 4) {
    return image.opponentTeam.id;
  }

  return image.team?.id ?? null;
};

const getImageTeamGames = (image: StoredImageSummary, teamId: string | null) =>
  image.games.filter((game) => getImageGameTeamId(image, game) === teamId);

const getImageTeamScore = (games: StoredGameSummary[]) =>
  games.reduce((sum, game) => sum + getGameScore(game), 0);

const normalizePlayerLookupName = (name: string) => name.trim().replace(/\s+/gu, ' ').toLowerCase();

const getGamePlayerName = (game: StoredGameSummary) =>
  game.player?.name || game.playerName || 'Unnamed player';

const getGamePlayerKey = (game: StoredGameSummary) => {
  const playerName = getGamePlayerName(game);
  return game.player?.id ?? `name:${normalizePlayerLookupName(playerName)}`;
};

const getBeerFrames = ({ game, image }: PlayerGameEntry, mode: GamesBrowserMode) => {
  const teamId = getImageGameTeamId(image, game);
  const beerFrames = image.beerFrames;
  if (!beerFrames?.eligibleTeamIds.includes(teamId)) return null;

  return beerFrames.frames.filter((frame) =>
    frame.teamId === teamId && (mode === 'teams' || frame.gameIndex === game.gameIndex)
  ).length;
};

const getUnpaidBeerFrames = ({ game, image }: PlayerGameEntry) =>
  image.beerFrames?.frames.filter((frame) => frame.gameIndex === game.gameIndex && frame.boughtAt === null) ?? [];

const formatBeerFramesOwed = (count: number) => `${count} beer frame${count === 1 ? '' : 's'} owed`;

const pageStyles: CSSProperties = {
  width: '100%',
  minWidth: 0,
  marginTop: '12px',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px'
};

const headerStyles: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '12px'
};

const titleStyles: CSSProperties = {
  margin: 0,
  fontSize: '24px',
  fontWeight: 800,
  color: '#f8fafc'
};

const summaryPillStyles: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 12px',
  borderRadius: '999px',
  backgroundColor: '#0f224a',
  color: '#dbeafe',
  fontWeight: 700,
  fontSize: '13px'
};

const layoutStyles: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(240px, 320px) 1fr',
  gap: '16px',
  alignItems: 'start',
  minWidth: 0
};

const panelStyles: CSSProperties = {
  background: 'linear-gradient(180deg, #0b1738 0%, #08102a 100%)',
  borderRadius: '14px',
  border: '1px solid #334155',
  boxShadow: '0 12px 30px rgba(2, 6, 23, 0.4)',
  padding: '16px',
  minWidth: 0,
  maxWidth: '100%'
};

const sectionTitleStyles: CSSProperties = {
  margin: '0 0 12px',
  fontSize: '16px',
  fontWeight: 800,
  color: '#f8fafc'
};

const playerListStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px'
};

const playerButtonStyles: CSSProperties = {
  width: '100%',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '12px',
  borderRadius: '10px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  color: '#e2e8f0',
  cursor: 'pointer'
};

const playerButtonActiveStyles: CSSProperties = {
  ...playerButtonStyles,
  border: '2px solid #60a5fa',
  backgroundColor: '#0f224a',
  boxShadow: '0 10px 18px rgba(14, 116, 144, 0.2)'
};

const playerMetaStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  alignItems: 'flex-start'
};

const badgeStyles: CSSProperties = {
  padding: '4px 8px',
  borderRadius: '999px',
  backgroundColor: '#1e293b',
  color: '#e2e8f0',
  fontSize: '12px',
  fontWeight: 700
};

const statLabelStyles: CSSProperties = {
  display: 'block',
  color: '#93c5fd',
  fontSize: '12px',
  fontWeight: 700,
  marginBottom: '4px'
};

const dataTableStyles: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  color: '#e2e8f0',
  fontSize: '13px'
};

const scrollableTableStyles: CSSProperties = {
  maxWidth: '100%',
  overflowX: 'auto',
  WebkitOverflowScrolling: 'touch'
};

const dataTableHeaderStyles: CSSProperties = {
  color: '#93c5fd',
  fontSize: '11px',
  textTransform: 'uppercase',
  letterSpacing: 0,
  textAlign: 'left',
  padding: '8px',
  borderBottom: '1px solid #334155'
};

const dataTableCellStyles: CSSProperties = {
  padding: '8px',
  borderBottom: '1px solid #1e293b',
  verticalAlign: 'middle'
};

const dataTableNumberCellStyles: CSSProperties = {
  ...dataTableCellStyles,
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums'
};

const subsectionStyles: CSSProperties = {
  marginTop: '14px'
};

const selectedGameMetaStyles: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '8px',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginTop: '8px'
};

const hintTextStyles: CSSProperties = {
  fontSize: '12px',
  color: '#93c5fd'
};

const errorBoxStyles: CSSProperties = {
  padding: '12px',
  borderRadius: '10px',
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#b91c1c',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '12px'
};

const actionButtonStyles: CSSProperties = {
  padding: '8px 12px',
  borderRadius: '8px',
  border: 'none',
  backgroundColor: '#1d4ed8',
  color: '#ffffff',
  cursor: 'pointer',
  fontWeight: 700
};

const emptyStateStyles: CSSProperties = {
  padding: '24px',
  borderRadius: '12px',
  border: '1px dashed #475569',
  textAlign: 'center' as const,
  color: '#93c5fd'
};

const chartCardStyles: CSSProperties = {
  borderRadius: '12px',
  border: '1px solid #334155',
  backgroundColor: '#0f172a',
  padding: '16px',
  boxShadow: 'inset 0 1px 0 rgba(148, 163, 184, 0.2)'
};

const chartLegendStyles: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  flexWrap: 'wrap',
  fontSize: '12px',
  color: '#cbd5e1',
  marginBottom: '10px'
};

const scoreLegendSwatchStyles: CSSProperties = {
  width: '28px',
  height: '0',
  borderTop: '3px solid #2563eb'
};

const trendLegendSwatchStyles: CSSProperties = {
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  width: '34px',
  height: '14px'
};

const trendLegendBandStyles: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  top: '3px',
  height: '8px',
  borderRadius: '999px',
  backgroundColor: 'rgba(34, 211, 238, 0.18)'
};

const trendLegendLineStyles: CSSProperties = {
  position: 'relative',
  width: '34px',
  height: 0,
  borderTop: '3px dashed #22d3ee'
};

const lineLegendItemStyles: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: '#cbd5e1'
};

const lineLegendToggleStyles: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: 0,
  border: 'none',
  background: 'transparent',
  cursor: 'pointer'
};

const lineLegendTextButtonStyles: CSSProperties = {
  padding: 0,
  border: 'none',
  background: 'transparent',
  color: '#cbd5e1',
  font: 'inherit',
  cursor: 'pointer'
};

const chartHintStyles: CSSProperties = {
  fontSize: '12px',
  color: '#93c5fd',
  marginTop: '6px'
};

const heatmapLegendStyles: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  flexWrap: 'wrap',
  marginTop: '10px'
};

const heatmapScaleStyles: CSSProperties = {
  width: '160px',
  height: '10px',
  borderRadius: '999px',
  background:
    'linear-gradient(90deg, rgba(248, 113, 113, 0.12) 0%, rgba(220, 38, 38, 0.78) 100%)',
  border: '1px solid rgba(248, 113, 113, 0.28)'
};

const dropdownStyles: CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '10px',
  border: '1px solid #475569',
  backgroundColor: '#0f172a',
  fontSize: '14px',
  fontWeight: 600,
  color: '#e2e8f0'
};

const compactDropdownStyles: CSSProperties = {
  ...dropdownStyles,
  width: 'auto',
  minWidth: '150px'
};

const rosterHeaderStyles: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '10px',
  flexWrap: 'wrap'
};

const rosterToggleLabelStyles: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  color: '#dbeafe',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer'
};

const mobileRosterListStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px'
};

const mobileRosterCardStyles: CSSProperties = {
  border: '1px solid #334155',
  borderRadius: '10px',
  backgroundColor: '#0f172a',
  padding: '10px',
  display: 'flex',
  flexDirection: 'column',
  gap: '8px'
};

const mobileRosterCardHeaderStyles: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px'
};

const mobileRosterStatsStyles: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: '8px'
};

const mobileRosterStatStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: 0
};

const rosterRowActionStyles: CSSProperties = {
  border: '1px solid #475569',
  borderRadius: '8px',
  backgroundColor: '#0f172a',
  color: '#dbeafe',
  fontSize: '12px',
  fontWeight: 700,
  padding: '4px 8px',
  cursor: 'pointer',
  whiteSpace: 'nowrap'
};

const inactiveRosterRowStyles: CSSProperties = {
  opacity: 0.54,
  backgroundColor: 'rgba(15, 23, 42, 0.42)'
};

const inactiveBadgeStyles: CSSProperties = {
  ...badgeStyles,
  border: '1px solid #475569',
  color: '#cbd5e1'
};

type ScoreTimelinePoint = {
  index: number;
  key: string;
  value: number | null;
  createdAt: string;
  label: string;
  isEstimate: boolean;
};

type ScoreTimelineProps = {
  data: ScoreTimelinePoint[];
  metric: TimelineMetricDefinition;
  rollingAverageWindow: number;
  showRawLine: boolean;
  rollingAverageDisplayMode: RollingAverageDisplayMode;
  xAxisLabel?: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
};

const ScoreTimeline = ({
  data,
  metric,
  rollingAverageWindow,
  showRawLine,
  rollingAverageDisplayMode,
  xAxisLabel = 'Games',
  selectedKey,
  onSelect
}: ScoreTimelineProps) => {
  const width = 900;
  const height = 260;
  const padding = 42;
  const showRollingAverageLine = rollingAverageDisplayMode !== 'hidden';
  const showRollingStdDevBand = rollingAverageDisplayMode === 'averageAndStdDev';
  const dataWithAverages = data.map((item, idx) => {
    const windowStart = Math.max(0, idx - rollingAverageWindow + 1);
    const windowValues = data
      .slice(windowStart, idx + 1)
      .map((entry) => entry.value)
      .filter((value): value is number => value !== null);
    const rollingAverage = windowValues.length
      ? windowValues.reduce((sum, value) => sum + value, 0) / windowValues.length
      : null;
    const rollingStdDev = rollingAverage === null
      ? null
      : Math.sqrt(
        windowValues.reduce(
          (sum, value) => sum + Math.pow(value - rollingAverage, 2),
        0
        ) / windowValues.length
      );
    const [domainMin, domainMax] = metric.domain ?? [-Infinity, Infinity];

    return {
      ...item,
      rollingAverage,
      rollingStdDev,
      rollingStdDevUpper:
        rollingAverage === null || rollingStdDev === null
          ? null
          : Math.min(domainMax, rollingAverage + rollingStdDev),
      rollingStdDevLower:
        rollingAverage === null || rollingStdDev === null
          ? null
          : Math.max(domainMin, rollingAverage - rollingStdDev)
    };
  });
  const plottedValues = dataWithAverages.flatMap((item) => [
    item.value,
    item.rollingAverage,
    item.rollingStdDevUpper,
    item.rollingStdDevLower
  ]).filter((value): value is number => value !== null);
  const minScore = metric.domain?.[0] ?? Math.min(...plottedValues, 0);
  const maxScore = metric.domain?.[1] ?? Math.max(...plottedValues, 0);
  const range = Math.max(maxScore - minScore, metric.domain ? 1 : 30);
  const xStep = data.length > 1 ? (width - padding * 2) / (data.length - 1) : 0;
  const toY = (value: number) =>
    padding + (1 - (value - minScore) / range) * (height - padding * 2);

  const points = dataWithAverages.map((item, idx) => {
    const x = padding + xStep * idx;
    const y = item.value === null ? null : toY(item.value);
    const averageY = item.rollingAverage === null ? null : toY(item.rollingAverage);
    const stdDevUpperY = item.rollingStdDevUpper === null ? null : toY(item.rollingStdDevUpper);
    const stdDevLowerY = item.rollingStdDevLower === null ? null : toY(item.rollingStdDevLower);
    return { ...item, x, y, averageY, stdDevUpperY, stdDevLowerY };
  });

  const contiguousSegments = <T,>(items: T[], isAvailable: (item: T) => boolean) =>
    items.reduce<T[][]>((segments, item) => {
      if (!isAvailable(item)) {
        segments.push([]);
      } else {
        const current = segments[segments.length - 1] ?? [];
        current.push(item);
        if (segments.length === 0) {
          segments.push(current);
        }
      }
      return segments;
    }, []).filter((segment) => segment.length > 0);
  const rawSegments = contiguousSegments(points, (point) => point.y !== null);
  const averageSegments = contiguousSegments(points, (point) => point.averageY !== null);
  const yTicks = [minScore, Math.round(minScore + range / 2), maxScore].filter(
    (value, idx, arr) => arr.indexOf(value) === idx
  );

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={metric.ariaLabel}
      style={{ width: '100%', height: 'auto' }}
    >
      <defs>
        <linearGradient id="score-area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#2563eb" stopOpacity="0.16" />
          <stop offset="80%" stopColor="#2563eb" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={width} height={height} fill="#08102a" rx={12} />

      {yTicks.map((tick) => {
        const y =
          padding + (1 - (tick - minScore) / range) * (height - padding * 2);
        return (
          <g key={`grid-${tick}`}>
            <line
              x1={padding}
              x2={width - padding}
              y1={y}
              y2={y}
              stroke="#334155"
              strokeDasharray="4 4"
            />
            <text
              x={padding - 8}
              y={y + 4}
              textAnchor="end"
              fontSize="11"
              fill="#93c5fd"
            >
              {metric.formatTick(tick)}
            </text>
          </g>
        );
      })}

      {points.length > 1 && (
        <>
          {showRawLine && rawSegments.map((segment, index) => (
            <polyline key={`area-${index}`} fill="url(#score-area)" stroke="none" points={`${segment
              .map((pt) => `${pt.x},${pt.y}`)
              .join(' ')} ${segment[segment.length - 1].x},${height - padding} ${segment[0].x},${height - padding}`} />
          ))}
          {showRawLine && rawSegments.map((segment, index) => (
            <polyline key={`raw-${index}`} data-testid="score-line" fill="none" stroke="#2563eb" strokeWidth={3}
              strokeLinejoin="round" strokeLinecap="round" points={segment.map((pt) => `${pt.x},${pt.y}`).join(' ')} />
          ))}
          {showRollingStdDevBand && averageSegments.map((segment, index) => (
            <polygon key={`band-${index}`} data-testid="rolling-stddev-band" fill="rgba(34, 211, 238, 0.18)"
              stroke="rgba(34, 211, 238, 0.3)" strokeWidth={1} points={[
                ...segment.map((pt) => `${pt.x},${pt.stdDevUpperY}`),
                ...segment.slice().reverse().map((pt) => `${pt.x},${pt.stdDevLowerY}`)
              ].join(' ')} />
          ))}
          {showRollingAverageLine && averageSegments.map((segment, index) => (
            <polyline key={`average-${index}`} data-testid="rolling-average-line" fill="none" stroke="#22d3ee"
              strokeWidth={4} strokeDasharray="10 8" strokeLinejoin="round" strokeLinecap="round"
              points={segment.map((pt) => `${pt.x},${pt.averageY}`).join(' ')} />
          ))}
        </>
      )}

      {showRawLine &&
        points.map((pt) => {
          if (pt.y === null) {
            if (points.length > 1 && selectedKey !== pt.key) {
              return null;
            }
            return (
              <text
                key={pt.key}
                x={pt.x}
                y={height - padding - 8}
                textAnchor="middle"
                fontSize="10"
                fill="#94a3b8"
                onClick={() => onSelect(pt.key)}
                style={{ cursor: 'pointer' }}
              >
                N/A<title>{pt.label} • {metric.shortLabel} N/A</title>
              </text>
            );
          }
          const isSelected = selectedKey === pt.key;
          const color = isSelected ? '#f8fafc' : pt.isEstimate ? '#fb923c' : '#60a5fa';
          return (
            <g
              key={pt.key}
              onClick={() => onSelect(pt.key)}
              style={{ cursor: 'pointer' }}
            >
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 7 : 6}
                fill={color}
                stroke="#ffffff"
                strokeWidth={2}
              />
              <title>
                {pt.label} • {metric.shortLabel} {metric.formatRaw(pt.value as number)}
                {showRollingAverageLine
                  ? ` • ${rollingAverageWindow}-game avg ${
                      pt.rollingAverage === null ? 'N/A' : metric.formatAverage(pt.rollingAverage)
                    } • std dev ${
                      pt.rollingStdDev === null ? 'N/A' : metric.formatStdDev(pt.rollingStdDev)
                    }`
                  : ''}
              </title>
            </g>
          );
        })}

      {points.map((pt) => (
        <text
          key={`label-${pt.key}`}
          x={pt.x}
          y={height - padding + 16}
          fontSize="10"
          fill="#93c5fd"
          textAnchor="middle"
        >
          {pt.index + 1}
        </text>
      ))}

      <text
        x={padding}
        y={height - padding + 30}
        fontSize="11"
        fill="#93c5fd"
      >
        {xAxisLabel} (oldest to newest)
      </text>
    </svg>
  );
};

function TeamNameEditor({ team, onEdit }: { team: PlayerGroup; onEdit: () => void }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setDraft(null);
    triggerRef.current?.focus();
  };
  const rename = useMutation({
    mutationFn: (name: string) => renameBowlingTeam(team.playerKey, name),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: storedImagesKey }),
        queryClient.invalidateQueries({ queryKey: bowlingTeamsKey })
      ]);
      close();
    }
  });

  const name = draft?.trim().replace(/\s+/gu, ' ');
  return (
    <div style={{ marginBottom: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <strong style={{ overflowWrap: 'anywhere' }}>{team.playerName}</strong>
        <button
          ref={triggerRef}
          type="button"
          style={actionButtonStyles}
          aria-expanded={draft !== null}
          aria-controls={draft !== null ? 'team-name-editor' : undefined}
          onClick={() => {
            if (draft !== null) {
              if (!rename.isPending) close();
              return;
            }
            onEdit();
            rename.reset();
            setDraft(team.playerName);
          }}
        >
          Rename team
        </button>
      </div>
      {draft !== null && (
        <form
          id="team-name-editor"
          style={{ display: 'grid', gap: '8px', marginTop: '8px', maxWidth: '360px' }}
          onSubmit={(event) => {
            event.preventDefault();
            if (name && name !== team.playerName && !rename.isPending) rename.mutate(name);
          }}
        >
          <label htmlFor="team-name" style={hintTextStyles}>Team name</label>
          <input
            id="team-name"
            style={{ ...dropdownStyles, fontSize: '16px' }}
            value={draft}
            autoFocus
            required
            disabled={rename.isPending}
            onChange={(event) => {
              rename.reset();
              setDraft(event.target.value);
            }}
          />
          {rename.error && <div role="alert" style={errorBoxStyles}>{rename.error.message}</div>}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              style={actionButtonStyles}
              disabled={!name || name === team.playerName || rename.isPending}
              type="submit"
            >
              {rename.isPending ? 'Saving…' : 'Save name'}
            </button>
            <button style={actionButtonStyles} type="button" disabled={rename.isPending} onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

type PlayerGamesBrowserProps = {
  leagueSessions?: LeagueSessionFilter[];
  mode?: GamesBrowserMode;
  showScoreEstimateStatus?: boolean;
};

export function PlayerGamesBrowser({
  mode = 'players',
  leagueSessions = [],
  showScoreEstimateStatus = false
}: PlayerGamesBrowserProps) {
  const queryClient = useQueryClient();
  const firstPageQuery = useQuery(storedImagesPageQuery(1));
  const firstPage = firstPageQuery.data;
  const remainingPages = useQueries({
    queries: Array.from({ length: Math.max(0, (firstPage?.totalPages ?? 1) - 1) }, (_, index) =>
      storedImagesPageQuery(index + 2)
    ),
    combine: (results) => ({
      images: results.flatMap((result) => result.data?.images ?? []),
      isPending: results.some((result) => result.isPending),
      isFetching: results.some((result) => result.isFetching),
      error: results.find((result) => result.error)?.error
    })
  });
  const allImages = useMemo(
    () => firstPage ? [...firstPage.images, ...remainingPages.images] : EMPTY_IMAGES,
    [firstPage, remainingPages.images]
  );
  const [leagueSessionId, setLeagueSessionId] = useState<string | null>(null);
  const selectedSession = leagueSessions.find(({ id }) => id === leagueSessionId);
  const images = useMemo(() => {
    if (!selectedSession) return allImages;
    return allImages.filter((image) => {
      const timestamp = Date.parse(image.createdAt);
      return image.isLeagueGame && timestamp >= selectedSession.startsAt
        && (selectedSession.endsBefore === null || timestamp < selectedSession.endsBefore);
    });
  }, [allImages, selectedSession]);
  const isLoading = firstPageQuery.isPending || remainingPages.isPending;
  const isRefreshing = firstPageQuery.isFetching || remainingPages.isFetching;
  const canEditTenant = firstPage?.canEdit ?? false;
  const [actionError, setError] = useState<string | null>(null);
  const purchase = useMutation({
    mutationFn: ({ imageId, frame }: { imageId: string; frame: BeerFrameEntry }) => {
      const { boughtAt: _boughtAt, ...identity } = frame;
      return recordBeerFramePurchase(imageId, identity);
    },
    onSuccess: async (boughtAt, { imageId, frame }) => {
      await queryClient.cancelQueries({ queryKey: storedImagesKey });
      queryClient.setQueriesData<StoredImagesPage>({ queryKey: storedImagesKey }, (page) =>
        page && {
          ...page,
          images: page.images.map((image) => {
            if (image.id !== imageId || !image.beerFrames) return image;
            return {
              ...image,
              beerFrames: {
                ...image.beerFrames,
                frames: image.beerFrames.frames.map((saved) =>
                  saved.gameIndex === frame.gameIndex && saved.frameNumber === frame.frameNumber &&
                  saved.teamId === frame.teamId && saved.playerId === frame.playerId &&
                  saved.playerName === frame.playerName
                    ? { ...saved, boughtAt }
                    : saved
                )
              }
            };
          })
        }
      );
    }
  });
  const [chosenPlayerKey, setSelectedPlayerKey] = useState<string | null>(null);
  const [chosenGameKey, setSelectedGameKey] = useState<string | null>(null);
  const [gameLimit, setGameLimit] = useState(0);
  const [rollingAverageWindow, setRollingAverageWindow] = useState(rollingAverageOptions[0]);
  const [timelineMetricKey, setTimelineMetricKey] = useState<TimelineMetricKey>('score');
  const [showScoreLine, setShowScoreLine] = useState(true);
  const [rollingAverageDisplayMode, setRollingAverageDisplayMode] =
    useState<RollingAverageDisplayMode>('averageAndStdDev');
  const isStackedLayout = useSyncExternalStore(subscribeToResize, getStackedLayout, getServerLayout);
  const [showAllRosterPlayers, setShowAllRosterPlayers] = useState(false);
  const rosterLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  const isHoverCapable = useDesktopKeyboardMode();
  const copy = gamesBrowserCopy[mode];

  const fetchImages = () => {
    setError(null);
    void queryClient.invalidateQueries({ queryKey: storedImagesKey });
  };

  useEffect(
    () => () => {
      if (rosterLongPressTimerRef.current) {
        clearTimeout(rosterLongPressTimerRef.current);
      }
    },
    []
  );

  const players = useMemo<PlayerGroup[]>(() => {
    const map = new Map<string, PlayerGroup>();
    images.forEach((image) => {
      if (mode === 'teams') {
        if (!image.team || image.games.length === 0) {
          return;
        }

        const imageTeams = [
          image.team,
          ...(image.isLeagueGame && image.opponentTeam ? [image.opponentTeam] : [])
        ];

        imageTeams.forEach((team) => {
          const teamGames = getImageTeamGames(image, team.id);
          if (teamGames.length === 0) {
            return;
          }

          const entry = map.get(team.id) ?? {
            playerKey: team.id,
            playerName: team.name,
            games: [],
            beerFramesOwed: 0
          };
          entry.games.push({
            key: `${image.id}-${team.id}`,
            game: teamGames[0],
            games: teamGames,
            image,
            score: getImageTeamScore(teamGames)
          });
          map.set(team.id, entry);
        });
        return;
      }

      image.games.forEach((game) => {
        const playerName = getGamePlayerName(game);
        const playerKey = getGamePlayerKey(game);
        const key = `${image.id}-${game.gameIndex}`;
        const entry = map.get(playerKey) ?? { playerKey, playerName, games: [], beerFramesOwed: 0 };
        const playerGame = { key, game, games: [game], image, score: getGameScore(game) };
        entry.games.push(playerGame);
        entry.beerFramesOwed += getUnpaidBeerFrames(playerGame).length;
        map.set(playerKey, entry);
      });
    });

    return Array.from(map.values()).sort((a, b) => {
      if (b.games.length !== a.games.length) {
        return b.games.length - a.games.length;
      }
      return a.playerName.localeCompare(b.playerName);
    });
  }, [images, mode]);

  const selectedPlayerGroup = players.find((player) => player.playerKey === chosenPlayerKey)
    ?? players[0] ?? null;
  const unpaidGames = useMemo(() => mode === 'players' && selectedPlayerGroup?.beerFramesOwed
    ? sortPlayerGamesByCreatedAt(selectedPlayerGroup.games).flatMap((entry) => {
        const frames = getUnpaidBeerFrames(entry);
        return frames.length ? [{ entry, frames }] : [];
      })
    : [], [mode, selectedPlayerGroup]);
  const selectedPlayerKey = selectedPlayerGroup?.playerKey ?? null;
  const selectedGameKey = selectedPlayerGroup?.games.some((entry) => entry.key === chosenGameKey)
    ? chosenGameKey : getNewestPlayerGame(selectedPlayerGroup?.games ?? [])?.key ?? null;
  const rosterKey = ['team-roster', selectedPlayerKey] as const;
  const rosterQuery = useQuery({
    queryKey: rosterKey,
    queryFn: () => loadTeamRosterStatus(selectedPlayerKey!),
    enabled: mode === 'teams' && selectedPlayerKey !== null
  });
  const teamRosterStatus = rosterQuery.data ?? EMPTY_ROSTER;
  const error = actionError ?? firstPageQuery.error?.message ?? remainingPages.error?.message
    ?? rosterQuery.error?.message ?? null;

  const toggleTeamRosterPlayer = useCallback(
    (player: Pick<TeamRosterEntry, 'playerId' | 'playerName' | 'isDisabled'>) => {
      if (mode !== 'teams' || !selectedPlayerGroup) {
        return;
      }

      if (!canEditTenant) {
        return;
      }

      if (!player.playerId) {
        setError('This roster player needs a saved player profile before status can be changed.');
        return;
      }
      const playerId = player.playerId;

      const nextDisabled = !player.isDisabled;
      const confirmed = window.confirm(
        `${nextDisabled ? 'Disable' : 'Enable'} ${player.playerName} on the ${selectedPlayerGroup.playerName} roster?`
      );
      if (!confirmed) {
        return;
      }

      const key = ['team-roster', selectedPlayerGroup.playerKey] as const;
      void (async () => {
        await queryClient.cancelQueries({ queryKey: key });
        const previous = queryClient.getQueryData<Record<string, boolean>>(key) ?? EMPTY_ROSTER;
        const next = { ...previous };
        if (nextDisabled) {
          next[playerId] = true;
        } else {
          delete next[playerId];
        }
        queryClient.setQueryData(key, next);
        try {
          const status = await saveTeamRosterPlayerStatus(selectedPlayerGroup.playerKey, playerId, nextDisabled);
          queryClient.setQueryData(key, status);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to save team roster status');
          queryClient.setQueryData(key, previous);
          void queryClient.invalidateQueries({ queryKey: key });
        }
      })();
    },
    [canEditTenant, mode, queryClient, selectedPlayerGroup]
  );

  const clearRosterLongPressTimer = useCallback(() => {
    if (rosterLongPressTimerRef.current) {
      clearTimeout(rosterLongPressTimerRef.current);
      rosterLongPressTimerRef.current = null;
    }
  }, []);

  const visiblePlayerGames = useMemo(() => {
    if (!selectedPlayerGroup) {
      return [];
    }

    const sortedGames = sortPlayerGamesByCreatedAt(selectedPlayerGroup.games);
    return gameLimit > 0 ? sortedGames.slice(0, gameLimit) : sortedGames;
  }, [gameLimit, selectedPlayerGroup]);

  useEffect(() => {
    if (selectedPlayerGroup && visiblePlayerGames.length > 0) {
      if (!selectedGameKey || !visiblePlayerGames.some((entry) => entry.key === selectedGameKey)) {
        setSelectedGameKey(visiblePlayerGames[0].key);
      }
    }
  }, [selectedGameKey, selectedPlayerGroup, visiblePlayerGames]);

  const selectedGame = useMemo(() => {
    if (!selectedPlayerGroup) {
      return null;
    }
    return (
      visiblePlayerGames.find((entry) => entry.key === selectedGameKey) ??
      visiblePlayerGames[0] ??
      null
    );
  }, [selectedGameKey, selectedPlayerGroup, visiblePlayerGames]);

  const playerStats = useMemo(() => {
    if (!selectedPlayerGroup) {
      return null;
    }
    const totals = visiblePlayerGames.map((entry) => entry.score);
    const best = totals.length ? Math.max(...totals) : 0;
    const average = totals.length
      ? totals.reduce((sum, value) => sum + value, 0) / totals.length
      : 0;
    const lastPlayed = visiblePlayerGames
      .map((entry) => entry.image.createdAt)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];
    return {
      count: visiblePlayerGames.length,
      totalCount: selectedPlayerGroup.games.length,
      best,
      average: Math.trunc(average),
      lastPlayed
    };
  }, [selectedPlayerGroup, visiblePlayerGames]);

  const splitStats = useMemo(() => {
    if (!selectedPlayerGroup) {
      return null;
    }
    const totals = aggregateBowlingStats(
      visiblePlayerGames.flatMap((entry) => entry.games)
    );
    return {
      leaves: totals.splitLeaves,
      conversions: totals.splitConversions,
      percentage: totals.splitConversionPercentage
    };
  }, [selectedPlayerGroup, visiblePlayerGames]);

  const beerFrameStats = useMemo(() => {
    const countsByGame = new Map<string, number>();
    let total: number | null = null;

    for (const entry of visiblePlayerGames) {
      const count = getBeerFrames(entry, mode);
      if (count !== null) {
        countsByGame.set(entry.key, count);
        total = (total ?? 0) + count;
      }
    }

    return { countsByGame, total };
  }, [mode, visiblePlayerGames]);

  const selectedTeamInsights = useMemo(() => {
    if (mode !== 'teams' || !selectedPlayerGroup) {
      return null;
    }

    const rosterMap = new Map<
      string,
      {
        playerKey: string;
        playerName: string;
        scores: number[];
        lastPlayed: string;
      }
    >();
    const selectedTeamRosterStatus = teamRosterStatus;

    visiblePlayerGames.forEach((entry) => {
      entry.games.forEach((game) => {
        const playerKey = getGamePlayerKey(game);
        const playerName = getGamePlayerName(game);
        const score = getGameScore(game);
        const existing =
          rosterMap.get(playerKey) ?? {
            playerKey,
            playerName,
            scores: [],
            lastPlayed: entry.image.createdAt
          };
        existing.scores.push(score);
        if (new Date(entry.image.createdAt).getTime() > new Date(existing.lastPlayed).getTime()) {
          existing.lastPlayed = entry.image.createdAt;
        }
        rosterMap.set(playerKey, existing);

      });
    });

    const roster: TeamRosterEntry[] = Array.from(rosterMap.values())
      .map((entry) => {
        const best = entry.scores.length ? Math.max(...entry.scores) : 0;
        const average = entry.scores.length
          ? entry.scores.reduce((sum, score) => sum + score, 0) / entry.scores.length
          : 0;
        return {
          playerKey: entry.playerKey,
          playerId: entry.playerKey.startsWith('name:') ? null : entry.playerKey,
          playerName: entry.playerName,
          games: entry.scores.length,
          best,
          average: Math.round(average),
          lastPlayed: entry.lastPlayed,
          isDisabled: Boolean(selectedTeamRosterStatus[entry.playerKey])
        };
      })
      .sort((a, b) => {
        if (a.isDisabled !== b.isDisabled) {
          return a.isDisabled ? 1 : -1;
        }
        if (b.games !== a.games) {
          return b.games - a.games;
        }
        const lastPlayedDelta = new Date(b.lastPlayed).getTime() - new Date(a.lastPlayed).getTime();
        if (lastPlayedDelta !== 0) {
          return lastPlayedDelta;
        }
        return a.playerName.localeCompare(b.playerName);
      });

    return {
      roster
    };
  }, [mode, selectedPlayerGroup, teamRosterStatus, visiblePlayerGames]);

  const selectedTeamLineup = useMemo<TeamLineupEntry[]>(() => {
    if (mode !== 'teams' || !selectedGame) {
      return [];
    }

    return selectedGame.games
      .map((game) => ({
        key: `${selectedGame.image.id}-${game.gameIndex}`,
        playerName: getGamePlayerName(game),
        score: getGameScore(game),
        gameIndex: game.gameIndex
      }))
      .sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return a.gameIndex - b.gameIndex;
      });
  }, [mode, selectedGame]);

  const visibleTeamRoster = useMemo(() => {
    if (!selectedTeamInsights) {
      return [];
    }
    return showAllRosterPlayers
      ? selectedTeamInsights.roster
      : selectedTeamInsights.roster.filter((player) => !player.isDisabled);
  }, [selectedTeamInsights, showAllRosterPlayers]);

  const disabledTeamRosterCount = selectedTeamInsights
    ? selectedTeamInsights.roster.filter((player) => player.isDisabled).length
    : 0;

  const totalGamesCount = useMemo(
    () =>
      mode === 'teams'
        ? players.reduce((count, player) => count + player.games.length, 0)
        : images.reduce((count, image) => count + image.games.length, 0),
    [images, mode, players]
  );

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (err) {
      return iso;
    }
  };

  const formatShortDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
      });
    } catch (err) {
      return iso;
    }
  };

  const timelineData = useMemo(() => {
    if (!selectedPlayerGroup) {
      return [];
    }

    return visiblePlayerGames
      .slice()
      .sort(
        (a, b) =>
          new Date(a.image.createdAt).getTime() - new Date(b.image.createdAt).getTime()
      )
      .map((entry, index) => {
        const stats = aggregateBowlingStats(entry.games);
        const metricValues: Record<TimelineMetricKey, number | null> = {
          score: entry.score,
          strikePercentage: stats.strikePercentage,
          spareConversionPercentage: stats.spareConversionPercentage,
          splitConversionPercentage: stats.splitConversionPercentage,
          splitCount: mode === 'teams' ? stats.splitLeavesPerPlayer : stats.splitLeaves,
          firstBallAverage: stats.firstBallAverage,
          openFrames: mode === 'teams' ? stats.openFramesPerPlayer : stats.openFrames,
          beerFrames: beerFrameStats.countsByGame.get(entry.key) ?? null,
          longestStrikeRun: stats.longestStrikeRun
        };
        return {
          index,
          key: entry.key,
          value: metricValues[timelineMetricKey],
          createdAt: entry.image.createdAt,
          label:
            entry.image.originalFileName ??
            `Game ${index + 1} on ${formatShortDate(entry.image.createdAt)}`,
          isEstimate: showScoreEstimateStatus && Boolean(entry.game.isEstimate)
        };
      });
  }, [beerFrameStats, mode, selectedPlayerGroup, showScoreEstimateStatus, timelineMetricKey, visiblePlayerGames]);

  const activeTimelineMetrics = mode === 'teams' ? teamTimelineMetrics : timelineMetrics;
  const timelineMetric = activeTimelineMetrics[timelineMetricKey];

  const frameTrendSeries = useMemo(() => {
    if (!selectedPlayerGroup || mode === 'teams') {
      return null;
    }

    const sortedGames = visiblePlayerGames
      .slice()
      .sort(
        (a, b) =>
          new Date(a.image.createdAt).getTime() - new Date(b.image.createdAt).getTime()
      )
      .map((entry) => entry.game);

    return buildFrameTrendSeries(sortedGames);
  }, [mode, selectedPlayerGroup, visiblePlayerGames]);

  const selectedTrendIndex = useMemo(() => {
    if (!selectedGame) {
      return null;
    }

    const matchIndex = timelineData.findIndex((entry) => entry.key === selectedGame.key);
    return matchIndex >= 0 ? matchIndex : null;
  }, [selectedGame, timelineData]);

  const frameHeatmap = useMemo(() => {
    if (!selectedPlayerGroup || mode === 'teams') {
      return null;
    }

    return buildPlayerFrameHeatmap(visiblePlayerGames.map((entry) => entry.game));
  }, [mode, selectedPlayerGroup, visiblePlayerGames]);

  const frameTrendDisplayMode = useMemo<FrameTrendDisplayMode>(() => {
    const showRollingAverage = rollingAverageDisplayMode !== 'hidden';
    if (showScoreLine && showRollingAverage) {
      return 'rawAndAverage';
    }
    if (showScoreLine) {
      return 'rawOnly';
    }
    if (showRollingAverage) {
      return 'averageOnly';
    }
    return 'hidden';
  }, [rollingAverageDisplayMode, showScoreLine]);

  const handleOpenInLibrary = useCallback(() => {
    if (!selectedGame) {
      return;
    }
    const params = new URLSearchParams();
    params.set('imageId', selectedGame.image.id);
    if (mode === 'players') {
      params.set('gameIndex', String(selectedGame.game.gameIndex));
    }
    const imageIndex = allImages.findIndex((image) => image.id === selectedGame.image.id);
    if (imageIndex >= 0) {
      params.set('page', String(Math.floor(imageIndex / SCORECARD_PAGE_SIZE) + 1));
    }
    router.push(`/library?${params.toString()}`);
  }, [allImages, mode, router, selectedGame]);

  const stackedLayout = isStackedLayout
    ? {
        ...layoutStyles,
        gridTemplateColumns: '1fr'
      }
    : layoutStyles;

  const mobileGroupSelect = isStackedLayout ? (
    <div style={{ marginBottom: '12px' }}>
      <label htmlFor="player-select" style={{ ...hintTextStyles, display: 'block', marginBottom: '6px' }}>
        {copy.mobileChooseLabel}
      </label>
      <SelectField
        id="player-select"
        style={dropdownStyles}
        value={selectedPlayerKey ?? ''}
        onValueChange={(next) => {
          const target = players.find((p) => p.playerKey === next);
          setSelectedPlayerKey(next);
          setSelectedGameKey(target ? getNewestPlayerGame(target.games)?.key ?? null : null);
        }}
      >
        {players.map((player) => (
          <SelectOption key={player.playerKey} value={player.playerKey}>
            {player.playerName} ({player.games.length})
            {mode === 'players' && player.beerFramesOwed > 0 && ` · ${formatBeerFramesOwed(player.beerFramesOwed)}`}
          </SelectOption>
        ))}
      </SelectField>
    </div>
  ) : null;

  const gameFilter = (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
      <label htmlFor="game-limit-select" style={hintTextStyles}>
        {mode === 'teams' ? 'Scorecards shown' : 'Games shown'}
      </label>
      {leagueSessions.length > 0 ? (
        <LeagueGameFilter
          id="game-limit-select"
          style={compactDropdownStyles}
          limits={gameLimitOptions}
          gameLimit={gameLimit}
          sessions={leagueSessions}
          selected={selectedSession}
          onLimitChange={(limit) => {
            setLeagueSessionId(null);
            setGameLimit(limit);
          }}
          onSessionChange={(id) => {
            setLeagueSessionId(id);
            setGameLimit(0);
          }}
        />
      ) : (
        <SelectField
          id="game-limit-select"
          style={compactDropdownStyles}
          value={String(gameLimit)}
          onValueChange={(value) => setGameLimit(Number(value))}
        >
          {gameLimitOptions.map((option) => (
            <SelectOption key={option.value} value={String(option.value)}>{option.label}</SelectOption>
          ))}
        </SelectField>
      )}
    </div>
  );

  return (
    <section style={pageStyles}>
      <div style={headerStyles}>
        <div>
          <h2 style={titleStyles}>{copy.title}</h2>
          <p style={{ margin: '4px 0 0', color: '#93c5fd' }}>
            {copy.description}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {!isLoading && (
            <span style={summaryPillStyles}>
              {players.length} {copy.summaryLabel} · {totalGamesCount}{' '}
              {totalGamesCount === 1 ? copy.itemSingular : copy.itemPlural}
            </span>
          )}
          <button
            type="button"
            onClick={fetchImages}
            style={actionButtonStyles}
            disabled={isRefreshing}
            aria-busy={isRefreshing}
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div style={errorBoxStyles} role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              fetchImages();
              if (rosterQuery.isError) void rosterQuery.refetch();
            }}
            style={actionButtonStyles}
          >
            Try again
          </button>
        </div>
      )}

      {isLoading && players.length === 0 && (
        <p style={{ color: '#7dd3fc', margin: '4px 0 0' }}>{copy.loadingText}</p>
      )}

      {!isLoading && !error && players.length === 0 && (
        <div style={emptyStateStyles}>
          {selectedSession && gameFilter}
          <p style={{ margin: 0, fontWeight: 700, color: '#f8fafc' }}>
            {selectedSession ? 'No games in this league session' : copy.emptyTitle}
          </p>
          <p style={{ margin: '6px 0 0' }}>
            {selectedSession ? 'Choose another session or view all games.' : copy.emptyDescription}
          </p>
        </div>
      )}

      {!isLoading && players.length > 0 && (
        <div style={stackedLayout}>
          {!isStackedLayout && (
            <div style={panelStyles}>
              <h3 style={sectionTitleStyles}>{copy.listTitle}</h3>
              <div style={playerListStyles}>
                {players.map((player) => {
                  const isActive = player.playerKey === selectedPlayerKey;
                  const scores = player.games.map((entry) => entry.score);
                  const bestScore = scores.length ? Math.max(...scores) : 0;
                  return (
                    <button
                      type="button"
                      key={player.playerKey}
                      onClick={() => {
                        setSelectedPlayerKey(player.playerKey);
                        setSelectedGameKey(player.games[0]?.key ?? null);
                      }}
                      style={isActive ? playerButtonActiveStyles : playerButtonStyles}
                    >
                      <div style={playerMetaStyles}>
                        <span style={{ fontWeight: 800, color: '#f8fafc' }}>{player.playerName}</span>
                        <span style={{ color: '#cbd5e1', fontSize: '13px' }}>
                          {player.games.length}{' '}
                          {player.games.length === 1 ? copy.itemSingular : copy.itemPlural}
                          {mode === 'players' && ` · ${formatBeerFramesOwed(player.beerFramesOwed)}`}
                        </span>
                      </div>
                      <span style={badgeStyles}>Best: {bestScore}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={panelStyles}>
            <h3 style={sectionTitleStyles}>Games</h3>
            {mobileGroupSelect}
            {selectedPlayerGroup && playerStats ? (
              <>
                {mode === 'teams' && canEditTenant && (
                  <TeamNameEditor
                    key={selectedPlayerGroup.playerKey}
                    team={selectedPlayerGroup}
                    onEdit={() => setSelectedPlayerKey(selectedPlayerGroup.playerKey)}
                  />
                )}
                {gameFilter}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                  <span style={badgeStyles}>
                    Showing: {playerStats.count}
                    {playerStats.totalCount !== playerStats.count ? ` of ${playerStats.totalCount}` : ''}
                  </span>
                  <span style={badgeStyles}>Best: {playerStats.best}</span>
                  <span style={badgeStyles}>Average: {playerStats.average}</span>
                  <span style={badgeStyles}>
                    Last played: {playerStats.lastPlayed ? formatDate(playerStats.lastPlayed) : '—'}
                  </span>
                  {splitStats && (
                    <span style={badgeStyles}>
                      Splits: {splitStats.conversions}/{splitStats.leaves} ({splitStats.percentage === null
                        ? 'N/A'
                        : `${splitStats.percentage.toFixed(1)}%`})
                    </span>
                  )}
                  {mode === 'players' && (
                    <span style={badgeStyles}>Beer frames: {beerFrameStats.total ?? 'N/A'}</span>
                  )}
                </div>

                {selectedTeamInsights && (
                  <>
                    <div style={subsectionStyles}>
                      <div style={rosterHeaderStyles}>
                        <h4 style={sectionTitleStyles}>Team roster</h4>
                        <label style={rosterToggleLabelStyles}>
                          <input
                            type="checkbox"
                            checked={showAllRosterPlayers}
                            onChange={(event) => setShowAllRosterPlayers(event.target.checked)}
                          />
                          Show all
                          {disabledTeamRosterCount > 0 ? ` (${disabledTeamRosterCount} disabled)` : ''}
                        </label>
                      </div>
                      {selectedTeamInsights.roster.length > 0 ? (
                        isStackedLayout ? (
                          <div style={mobileRosterListStyles} aria-label="Team roster">
                            {visibleTeamRoster.map((player) => (
                              <div
                                key={player.playerKey}
                                style={{
                                  ...mobileRosterCardStyles,
                                  ...(player.isDisabled ? inactiveRosterRowStyles : {})
                                }}
                              >
                                <div style={mobileRosterCardHeaderStyles}>
                                  <span style={{ fontWeight: 800, color: '#f8fafc' }}>
                                    {player.playerName}
                                  </span>
                                  {canEditTenant && (
                                    <button
                                      type="button"
                                      style={rosterRowActionStyles}
                                      onClick={() => toggleTeamRosterPlayer(player)}
                                    >
                                      {player.isDisabled ? 'Enable' : 'Disable'}
                                    </button>
                                  )}
                                </div>
                                <div style={mobileRosterStatsStyles}>
                                  <span style={mobileRosterStatStyles}>
                                    <span style={statLabelStyles}>Games</span>
                                    <span style={{ color: '#f8fafc', fontWeight: 800 }}>
                                      {player.games}
                                    </span>
                                  </span>
                                  <span style={mobileRosterStatStyles}>
                                    <span style={statLabelStyles}>Average</span>
                                    <span style={{ color: '#f8fafc', fontWeight: 800 }}>
                                      {player.average}
                                    </span>
                                  </span>
                                  <span style={mobileRosterStatStyles}>
                                    <span style={statLabelStyles}>Best</span>
                                    <span style={{ color: '#f8fafc', fontWeight: 800 }}>
                                      {player.best}
                                    </span>
                                  </span>
                                  <span style={mobileRosterStatStyles}>
                                    <span style={statLabelStyles}>Last played</span>
                                    <span style={{ color: '#f8fafc', fontWeight: 800 }}>
                                      {formatShortDate(player.lastPlayed)}
                                    </span>
                                  </span>
                                </div>
                                {player.isDisabled && <span style={inactiveBadgeStyles}>Disabled</span>}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div style={scrollableTableStyles}>
                            <table style={dataTableStyles} aria-label="Team roster">
                              <thead>
                                <tr>
                                  <th scope="col" style={dataTableHeaderStyles}>
                                    Player
                                  </th>
                                  <th scope="col" style={{ ...dataTableHeaderStyles, textAlign: 'right' }}>
                                    Games
                                  </th>
                                  <th scope="col" style={{ ...dataTableHeaderStyles, textAlign: 'right' }}>
                                    Average
                                  </th>
                                  <th scope="col" style={{ ...dataTableHeaderStyles, textAlign: 'right' }}>
                                    Best
                                  </th>
                                  <th scope="col" style={dataTableHeaderStyles}>
                                    Last played
                                  </th>
                                  {canEditTenant && (
                                    <th scope="col" style={dataTableHeaderStyles}>
                                      Status
                                    </th>
                                  )}
                                </tr>
                              </thead>
                              <tbody>
                                {visibleTeamRoster.map((player) => (
                                  <tr
                                    key={player.playerKey}
                                    style={player.isDisabled ? inactiveRosterRowStyles : undefined}
                                    tabIndex={0}
                                    onContextMenu={(event) => {
                                      if (!canEditTenant) {
                                        return;
                                      }
                                      event.preventDefault();
                                      toggleTeamRosterPlayer(player);
                                    }}
                                    onKeyDown={(event) => {
                                      if (!canEditTenant) {
                                        return;
                                      }
                                      if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        toggleTeamRosterPlayer(player);
                                      }
                                    }}
                                    onTouchStart={() => {
                                      if (!canEditTenant) {
                                        return;
                                      }
                                      clearRosterLongPressTimer();
                                      rosterLongPressTimerRef.current = setTimeout(() => {
                                        rosterLongPressTimerRef.current = null;
                                        toggleTeamRosterPlayer(player);
                                      }, 650);
                                    }}
                                    onTouchEnd={clearRosterLongPressTimer}
                                    onTouchCancel={clearRosterLongPressTimer}
                                  >
                                    <td style={{ ...dataTableCellStyles, fontWeight: 800 }}>
                                      {player.playerName}
                                    </td>
                                    <td style={dataTableNumberCellStyles}>{player.games}</td>
                                    <td style={dataTableNumberCellStyles}>{player.average}</td>
                                    <td style={dataTableNumberCellStyles}>{player.best}</td>
                                    <td style={dataTableCellStyles}>{formatShortDate(player.lastPlayed)}</td>
                                    {canEditTenant && (
                                      <td style={dataTableCellStyles}>
                                        <button
                                          type="button"
                                          style={rosterRowActionStyles}
                                          onClick={() => toggleTeamRosterPlayer(player)}
                                        >
                                          {player.isDisabled ? 'Enable' : 'Disable'}
                                        </button>
                                        {player.isDisabled && (
                                          <span style={{ ...inactiveBadgeStyles, marginLeft: '8px' }}>
                                            Disabled
                                          </span>
                                        )}
                                      </td>
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )
                      ) : (
                        <p style={hintTextStyles}>No players found for this team yet.</p>
                      )}
                      {selectedTeamInsights.roster.length > 0 && visibleTeamRoster.length === 0 && (
                        <p style={hintTextStyles}>All roster players are disabled.</p>
                      )}
                    </div>

                  </>
                )}

                <div style={chartCardStyles}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
                    <label htmlFor="timeline-metric-select" style={{ ...hintTextStyles, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      Timeline metric
                      <SelectField
                        id="timeline-metric-select"
                        style={compactDropdownStyles}
                        value={timelineMetricKey}
                        onValueChange={(value) => setTimelineMetricKey(value as TimelineMetricKey)}
                      >
                        {Object.entries(activeTimelineMetrics)
                          .map(([key, definition]) => <SelectOption key={key} value={key}>{definition.label}</SelectOption>)}
                      </SelectField>
                    </label>
                  </div>
                  {timelineMetricKey === 'beerFrames' && (
                    <p style={hintTextStyles}>
                      {mode === 'teams'
                        ? 'A beer frame counts when at least three players bowl for the team and exactly one misses a first-ball strike.'
                        : 'A beer frame counts when the team has at least three players and this player is the only one who misses a first-ball strike.'}
                    </p>
                  )}
                  <div style={chartLegendStyles}>
                    <span style={lineLegendItemStyles}>
                      <button
                        type="button"
                        style={{
                          ...lineLegendToggleStyles,
                          opacity: showScoreLine ? 1 : 0.48
                        }}
                        onClick={() => setShowScoreLine((isVisible) => !isVisible)}
                        aria-pressed={showScoreLine}
                        aria-label={`${showScoreLine ? 'Hide' : 'Show'} ${timelineMetric.label.toLowerCase()} line`}
                      >
                        <span style={scoreLegendSwatchStyles} />
                      </button>
                      <span>{timelineMetric.label}</span>
                    </span>
                    <span style={lineLegendItemStyles}>
                      <button
                        type="button"
                        style={{
                          ...lineLegendToggleStyles,
                          opacity: rollingAverageDisplayMode === 'hidden' ? 0.48 : 1
                        }}
                        onClick={() =>
                          setRollingAverageDisplayMode((current) =>
                            nextRollingAverageDisplayMode(current)
                          )
                        }
                        aria-pressed={rollingAverageDisplayMode !== 'hidden'}
                        aria-label={getRollingAverageDisplayLabel(rollingAverageDisplayMode)}
                      >
                        <span style={trendLegendSwatchStyles}>
                          {rollingAverageDisplayMode === 'averageAndStdDev' && (
                            <span style={trendLegendBandStyles} />
                          )}
                          <span style={trendLegendLineStyles} />
                        </span>
                      </button>
                      <button
                        type="button"
                        style={lineLegendTextButtonStyles}
                        onClick={() => {
                          setRollingAverageWindow((current) => {
                            const currentIndex = rollingAverageOptions.indexOf(current);
                            const nextIndex = (currentIndex + 1) % rollingAverageOptions.length;
                            return rollingAverageOptions[nextIndex];
                          });
                        }}
                        aria-label={`Change rolling average window. Current window is ${rollingAverageWindow} games.`}
                      >
                        {rollingAverageWindow}-game{timelineMetricKey === 'score'
                          ? ''
                          : ` ${timelineMetric.label.toLowerCase()}`} average
                      </button>
                    </span>
                  </div>
                  {timelineData.length > 0 ? (
                    <ScoreTimeline
                      data={timelineData}
                      metric={timelineMetric}
                      rollingAverageWindow={rollingAverageWindow}
                      showRawLine={showScoreLine}
                      rollingAverageDisplayMode={rollingAverageDisplayMode}
                      xAxisLabel={mode === 'teams' ? 'Scorecards' : 'Games'}
                      onSelect={(key) => setSelectedGameKey(key)}
                      selectedKey={selectedGame?.key ?? null}
                    />
                  ) : (
                    <p style={hintTextStyles}>No chartable games yet.</p>
                  )}
                  <p style={chartHintStyles}>
                    Click a point to open the {mode === 'teams' ? 'team scorecard image' : 'scorecard'}. Time runs left to right.
                  </p>
                </div>

                {selectedGame ? (
                  <div style={{ marginTop: '14px' }}>
                    <div style={selectedGameMetaStyles}>
                      <div style={{ fontWeight: 700, color: '#f8fafc' }}>
                        Viewing {selectedPlayerGroup.playerName} — score {selectedGame.score}
                      </div>
                      <div style={hintTextStyles}>
                        Source: {selectedGame.image.originalFileName ?? 'Uploaded image'} ·{' '}
                        {formatDate(selectedGame.image.createdAt)}
                      </div>
                    </div>
                    {mode === 'players' ? (
                      <>
                        <div
                          style={{ marginTop: '8px', cursor: 'pointer' }}
                          role="button"
                          tabIndex={0}
                          onClick={handleOpenInLibrary}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              handleOpenInLibrary();
                            }
                          }}
                          aria-label="Open this game in the library view"
                        >
                          <Scorecard
                            game={selectedGame.game}
                            frameHeatmap={frameHeatmap ?? undefined}
                            frameTrendSeries={frameTrendSeries ?? undefined}
                            showFrameTrendPreview={
                              isHoverCapable && frameTrendDisplayMode !== 'hidden'
                            }
                            frameTrendWindow={rollingAverageWindow}
                            frameTrendDisplayMode={frameTrendDisplayMode}
                            selectedTrendIndex={selectedTrendIndex}
                            disableEditing
                            compact
                          />
                        </div>
                        <div style={heatmapLegendStyles}>
                          <span style={hintTextStyles}>Frame heatmap</span>
                          <div style={heatmapScaleStyles} aria-hidden="true" />
                          <span style={hintTextStyles}>Lower average gain</span>
                          <span style={hintTextStyles}>Higher average gain</span>
                        </div>
                        <p style={{ ...hintTextStyles, marginTop: '6px' }}>
                          Click the scorecard to jump to the library with this game selected. Darker red
                          frames mark where this player averages more points.
                        </p>
                        {purchase.error && (
                          <p role="alert" style={errorBoxStyles}>{purchase.error.message}</p>
                        )}
                        {unpaidGames.length > 0 && (
                          <section aria-labelledby="beer-frames-owed" style={{ ...chartCardStyles, marginTop: '14px' }}>
                            <h4 id="beer-frames-owed" style={sectionTitleStyles}>Beer frames owed</h4>
                            <ul style={{ display: 'grid', gap: '12px', listStyle: 'none', margin: 0, padding: 0 }}>
                              {unpaidGames.map(({ entry, frames }) => (
                                <li key={entry.key} style={{ display: 'grid', gap: '4px', overflowWrap: 'anywhere' }}>
                                  <div>
                                    <strong>{formatShortDate(entry.image.createdAt)}</strong>
                                    {' · '}{entry.image.originalFileName ?? 'Scorecard'}{' · '}{entry.score} pins
                                  </div>
                                  {frames.map((frame) => (
                                    <label key={frame.frameNumber} style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '32px' }}>
                                      <input
                                        type="checkbox"
                                        checked={purchase.isPending && purchase.variables?.imageId === entry.image.id &&
                                          purchase.variables.frame.gameIndex === frame.gameIndex &&
                                          purchase.variables.frame.frameNumber === frame.frameNumber}
                                        disabled={!canEditTenant || purchase.isPending}
                                        onChange={() => purchase.mutate({ imageId: entry.image.id, frame })}
                                      />
                                      Beers bought for frame {frame.frameNumber}
                                    </label>
                                  ))}
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                      </>
                    ) : (
                      <div style={{ marginTop: '10px' }}>
                        <button
                          type="button"
                          onClick={handleOpenInLibrary}
                          style={actionButtonStyles}
                        >
                          Open team scorecard image
                        </button>
                        <p style={{ ...hintTextStyles, marginTop: '8px' }}>
                          Team scores are tracked as image totals. Frame-by-frame views are hidden for teams.
                        </p>
                        {selectedTeamLineup.length > 0 && (
                          <div style={subsectionStyles}>
                            <h4 style={sectionTitleStyles}>Selected lineup</h4>
                            <div style={scrollableTableStyles}>
                              <table style={dataTableStyles} aria-label="Selected lineup">
                                <thead>
                                  <tr>
                                    <th scope="col" style={dataTableHeaderStyles}>
                                      Player
                                    </th>
                                    <th
                                      scope="col"
                                      style={{ ...dataTableHeaderStyles, textAlign: 'right' }}
                                    >
                                      Score
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {selectedTeamLineup.map((player) => (
                                    <tr key={player.key}>
                                      <td style={{ ...dataTableCellStyles, fontWeight: 800 }}>
                                        {player.playerName}
                                      </td>
                                      <td style={dataTableNumberCellStyles}>{player.score}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p style={{ ...hintTextStyles, marginTop: '8px' }}>
                    {mode === 'teams'
                      ? 'Select a scorecard to view its team total.'
                      : 'Select a game to view the frames.'}
                  </p>
                )}
              </>
            ) : (
              <p style={hintTextStyles}>{copy.selectPrompt}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
