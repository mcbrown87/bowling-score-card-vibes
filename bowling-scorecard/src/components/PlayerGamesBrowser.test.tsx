import type { ReactElement } from 'react';
import { ScorecardQueryProvider } from './ScorecardQueryProvider';
import { fireEvent, render as renderComponent, screen, waitFor, within } from '@testing-library/react';
import { PlayerGamesBrowser } from './PlayerGamesBrowser';
import {
  loadStoredImages,
  loadTeamRosterStatus,
  recordBeerFramePurchase,
  renameBowlingTeam,
  saveTeamRosterPlayerStatus
} from '@/utils/storedImages';

const mockRouterPush = jest.fn();

const render = (ui: ReactElement) => renderComponent(ui, { wrapper: ScorecardQueryProvider });

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush
  })
}));

jest.mock('@/utils/storedImages', () => ({
  loadStoredImages: jest.fn(),
  loadTeamRosterStatus: jest.fn(),
  recordBeerFramePurchase: jest.fn(),
  renameBowlingTeam: jest.fn(),
  saveTeamRosterPlayerStatus: jest.fn()
}));

const mockedLoadStoredImages = loadStoredImages as jest.MockedFunction<typeof loadStoredImages>;
const mockedLoadTeamRosterStatus = loadTeamRosterStatus as jest.MockedFunction<
  typeof loadTeamRosterStatus
>;
const mockedSaveTeamRosterPlayerStatus = saveTeamRosterPlayerStatus as jest.MockedFunction<
  typeof saveTeamRosterPlayerStatus
>;
const originalInnerWidth = window.innerWidth;
const originalMatchMedia = window.matchMedia;

const buildGame = (
  playerName: string,
  runningTotals: number[],
  totalScore = runningTotals[9],
  overrides: Record<string, unknown> = {}
) => ({
  gameIndex: 0,
  isEstimate: false,
  playerName,
  totalScore,
  frames: Array.from({ length: 9 }, (_, index) => ({
    rolls: [{ pins: 4 }, { pins: 4 }],
    isStrike: false,
    isSpare: false,
    score: runningTotals[index]
  })),
  tenthFrame: {
    rolls: [{ pins: 4 }, { pins: 4 }, { pins: 0 }],
    isStrike: false,
    isSpare: false,
    score: totalScore
  },
  ...overrides
});

const buildStoredImagesPage = () => ({
  page: 1,
  pageSize: 50,
  totalImages: 3,
  totalPages: 1,
  canEdit: true,
  images: [
    {
      id: 'img-a1',
      previewUrl: '/a1.jpg',
      team: null,
      originalFileName: 'alice-1.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-01T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [buildGame('Alice', [8, 18, 30, 44, 60, 78, 98, 120, 144, 170])]
    },
    {
      id: 'img-a2',
      previewUrl: '/a2.jpg',
      team: null,
      originalFileName: 'alice-2.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-03T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [buildGame('Alice', [9, 29, 38, 58, 67, 87, 96, 116, 125, 145])]
    },
    {
      id: 'img-b1',
      previewUrl: '/b1.jpg',
      team: null,
      originalFileName: 'bob-1.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-02T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [buildGame('Bob', [20, 40, 49, 69, 78, 98, 107, 127, 136, 156])]
    }
  ]
});

const buildAliceHistoryPage = (scores: number[]) => ({
  page: 1,
  pageSize: 50,
  totalImages: scores.length,
  totalPages: 1,
  canEdit: true,
  images: scores.map((score, index) => ({
    id: `img-history-${index + 1}`,
    previewUrl: `/history-${index + 1}.jpg`,
    team: null,
    originalFileName: `alice-history-${index + 1}.jpg`,
    contentType: 'image/jpeg',
    sizeBytes: 1000,
    createdAt: `2026-04-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`,
    isProcessingEstimate: false,
    lastEstimateError: null,
    games: [buildGame('Alice', [8, 18, 30, 44, 60, 78, 98, 120, 144, score], score)]
  }))
});

const buildTeamHistoryPage = () => ({
  page: 1,
  pageSize: 50,
  totalImages: 4,
  totalPages: 1,
  canEdit: true,
  images: [
    {
      id: 'img-wednesday',
      previewUrl: '/wednesday.jpg',
      team: { id: 'team-1', name: 'Wednesday League' },
      originalFileName: 'wednesday.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-04T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [
        buildGame('Alice', [8, 18, 30, 44, 60, 78, 98, 120, 144, 170], 170, {
          player: { id: 'player-alice', name: 'Alice' }
        }),
        {
          ...buildGame('Bob', [20, 40, 49, 69, 78, 98, 107, 127, 136, 156], 156, {
            gameIndex: 1,
            player: { id: 'player-bob', name: 'Bob' }
          }),
          totalScore: 0
        }
      ]
    },
    {
      id: 'img-wednesday-older',
      previewUrl: '/wednesday-older.jpg',
      team: { id: 'team-1', name: 'Wednesday League' },
      originalFileName: 'wednesday-older.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-01T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [
        buildGame('Alicia', [7, 17, 27, 37, 47, 57, 67, 77, 87, 150], 150, {
          player: { id: 'player-alice', name: 'Alice' }
        }),
        buildGame('Charlie', [6, 16, 26, 36, 46, 56, 66, 76, 86, 120], 120, {
          gameIndex: 1,
          player: { id: 'player-charlie', name: 'Charlie' }
        })
      ]
    },
    {
      id: 'img-friday',
      previewUrl: '/friday.jpg',
      team: { id: 'team-2', name: 'Friday Night' },
      originalFileName: 'friday.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-03T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [buildGame('Alice', [9, 29, 38, 58, 67, 87, 96, 116, 125, 145])]
    },
    {
      id: 'img-unassigned',
      previewUrl: '/unassigned.jpg',
      team: null,
      originalFileName: 'unassigned.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-02T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: [buildGame('Unassigned', [7, 17, 27, 37, 47, 57, 67, 77, 87, 97])]
    }
  ]
});

const buildLeagueTeamHistoryPage = () => ({
  page: 1,
  pageSize: 50,
  totalImages: 1,
  totalPages: 1,
  canEdit: true,
  images: [
    {
      id: 'img-league',
      previewUrl: '/league.jpg',
      team: { id: 'team-1', name: 'Home Team' },
      opponentTeam: { id: 'team-2', name: 'Away Team' },
      isLeagueGame: true,
      originalFileName: 'league.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1000,
      createdAt: '2026-04-04T12:00:00.000Z',
      isProcessingEstimate: false,
      lastEstimateError: null,
      games: Array.from({ length: 8 }, (_, index) =>
        buildGame(
          index < 4 ? `Home Player ${index + 1}` : `Away Player ${index - 3}`,
          [8, 18, 30, 44, 60, 78, 98, 120, 144, 100 + index],
          100 + index,
          { gameIndex: index }
        )
      )
    }
  ]
});

beforeEach(() => {
  mockedLoadStoredImages.mockResolvedValue(buildStoredImagesPage());
  mockedLoadTeamRosterStatus.mockResolvedValue({});
  mockedSaveTeamRosterPlayerStatus.mockImplementation(async (_teamId, playerId, isDisabled) =>
    isDisabled ? { [playerId]: true } : {}
  );
  window.localStorage.clear();
  window.innerWidth = 1200;
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: true,
    media: '(min-width: 768px) and (pointer: fine) and (hover: hover)',
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn()
  }));
});

afterEach(() => {
  jest.clearAllMocks();
  mockRouterPush.mockClear();
  window.innerWidth = originalInnerWidth;
  window.matchMedia = originalMatchMedia;
});

describe('PlayerGamesBrowser', () => {
  it('renders a player heatmap on the selected scorecard', async () => {
    render(<PlayerGamesBrowser />);

    await waitFor(() => expect(mockedLoadStoredImages).toHaveBeenCalled());

    expect(await screen.findByText('Frame heatmap')).toBeVisible();
    expect(screen.getByTestId('frame-box-1')).toHaveAttribute('data-heat-intensity', '0.12');
    expect(screen.getByTestId('frame-box-10')).toHaveAttribute('data-heat-intensity', '0.78');
  });

  it('groups scorecards by team in team mode', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());

    render(<PlayerGamesBrowser mode="teams" />);

    expect(await screen.findByText('Games by team')).toBeVisible();
    expect(await screen.findByText('2 teams · 3 scorecards')).toBeVisible();
    const wednesdayButton = screen.getByRole('button', {
      name: /Wednesday League 2 scorecards/i
    });
    expect(wednesdayButton).toBeVisible();
    expect(screen.getByRole('button', { name: /Friday Night 1 scorecard/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Wednesday League 2 scorecards Best: 326/i })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Unassigned/i })).not.toBeInTheDocument();
    expect(await screen.findByText(/Viewing Wednesday League — score 326/)).toBeVisible();
    expect(screen.queryByText('Frame heatmap')).not.toBeInTheDocument();
  });

  it('renames the selected team and refreshes its scorecard history', async () => {
    const page = buildTeamHistoryPage();
    const team = page.images.find((image) => image.team?.name === 'Wednesday League')?.team;
    if (!team) throw new Error('Missing Wednesday League fixture');
    mockedLoadStoredImages.mockResolvedValue(page);
    jest.mocked(renameBowlingTeam).mockImplementationOnce(async (_id, name) => {
      mockedLoadStoredImages.mockResolvedValue({
        ...page,
        images: page.images.map((image) => image.team?.id === team.id
          ? { ...image, team: { ...team, name } }
          : image)
      });
    });

    render(<PlayerGamesBrowser mode="teams" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Rename team' }));
    const input = screen.getByRole('textbox', { name: 'Team name' });
    expect(input).toHaveValue('Wednesday League');
    fireEvent.change(input, { target: { value: '  Wednesday   Rollers  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByText(/Viewing Wednesday Rollers — score 326/)).toBeVisible();
    expect(renameBowlingTeam).toHaveBeenCalledWith(team.id, 'Wednesday Rollers');
    await waitFor(() => expect(input).not.toBeInTheDocument());
  });

  it('splits a league scorecard between its two teams', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildLeagueTeamHistoryPage());

    render(<PlayerGamesBrowser mode="teams" />);

    expect(await screen.findByText('2 teams · 2 scorecards')).toBeVisible();
    const homeTeamButton = screen.getByRole('button', { name: /Home Team 1 scorecard/i });
    const awayTeamButton = screen.getByRole('button', { name: /Away Team 1 scorecard/i });
    expect(homeTeamButton).toBeVisible();
    expect(awayTeamButton).toBeVisible();

    fireEvent.click(homeTeamButton);

    const homeRoster = await screen.findByRole('table', { name: 'Team roster' });
    await waitFor(() => expect(within(homeRoster).getByText('Home Player 1')).toBeVisible());
    expect(within(homeRoster).queryByText('Away Player 1')).not.toBeInTheDocument();

    fireEvent.click(awayTeamButton);

    await waitFor(() => expect(within(homeRoster).getByText('Away Player 1')).toBeVisible());
    expect(within(homeRoster).queryByText('Home Player 1')).not.toBeInTheDocument();
  });

  it('shows the selected team as an aggregate of its players', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());

    render(<PlayerGamesBrowser mode="teams" />);

    expect(await screen.findByText('Team roster')).toBeVisible();

    expect(screen.getByText('Showing: 2')).toBeVisible();
    expect(screen.getAllByText('Best: 326')).toHaveLength(2);
    expect(screen.getByText('Average: 298')).toBeVisible();
    expect(screen.getByText('Splits: 0/0 (N/A)')).toBeVisible();
    expect(screen.getByLabelText('Timeline metric')).toHaveValue('score');

    const roster = screen.getByRole('table', { name: 'Team roster' });
    expect(within(roster).getByText('Alice')).toBeVisible();
    expect(within(roster).getByText('160')).toBeVisible();
    expect(within(roster).getByText('170')).toBeVisible();
    expect(within(roster).getByText('Bob')).toBeVisible();
    expect(within(roster).getByText('Charlie')).toBeVisible();
    expect(screen.queryByText('Alicia')).not.toBeInTheDocument();
  });

  it('limits team roster statistics to the scorecards shown', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());

    render(<PlayerGamesBrowser mode="teams" />);

    const roster = await screen.findByRole('table', { name: 'Team roster' });
    expect(within(roster).getByRole('row', { name: /Alice 2 160 170/i })).toBeVisible();
    expect(within(roster).getByText('Charlie')).toBeVisible();

    fireEvent.change(screen.getByLabelText('Scorecards shown'), { target: { value: '1' } });

    await waitFor(() => {
      expect(within(roster).getByRole('row', { name: /Alice 1 170 170/i })).toBeVisible();
    });
    expect(within(roster).getByRole('row', { name: /Bob 1 156 156/i })).toBeVisible();
    expect(within(roster).queryByText('Charlie')).not.toBeInTheDocument();
  });

  it('can disable and re-enable players from the team roster', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    render(<PlayerGamesBrowser mode="teams" />);

    const roster = await screen.findByRole('table', { name: 'Team roster' });
    expect(within(roster).getByText('Bob')).toBeVisible();

    fireEvent.contextMenu(within(roster).getByRole('row', { name: /Bob 1 156 156/i }));

    await waitFor(() => expect(mockedSaveTeamRosterPlayerStatus).toHaveBeenCalledWith('team-1', 'player-bob', true));
    await waitFor(() => expect(within(roster).queryByText('Bob')).not.toBeInTheDocument());
    expect(screen.getByLabelText(/Show all/)).toBeVisible();
    expect(screen.getByText('Show all (1 disabled)')).toBeVisible();

    fireEvent.click(screen.getByLabelText(/Show all/));

    const inactiveBobRow = within(roster).getByRole('row', { name: /Bob 1 156 156 .*Disabled/i });
    expect(inactiveBobRow).toBeVisible();
    fireEvent.click(within(inactiveBobRow).getByRole('button', { name: 'Enable' }));

    await waitFor(() => expect(mockedSaveTeamRosterPlayerStatus).toHaveBeenCalledWith('team-1', 'player-bob', false));
    await waitFor(() => expect(screen.queryByText('Show all (1 disabled)')).not.toBeInTheDocument());
    expect(within(roster).getByRole('row', { name: /Bob 1 156 156/i })).toBeVisible();
  });

  it('updates the latest lineup when a different team scorecard is selected', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());

    render(<PlayerGamesBrowser mode="teams" />);

    await screen.findByText(/Viewing Wednesday League — score 326/);
    expect(screen.getByText('Selected lineup')).toBeVisible();
    expect(within(screen.getByRole('table', { name: 'Selected lineup' })).getByText('Bob')).toBeVisible();

    fireEvent.click(screen.getByText('wednesday-older.jpg • Score 270 • 3-game avg 270 • std dev 0'));

    await waitFor(() => expect(screen.getByText(/Viewing Wednesday League — score 270/)).toBeVisible());
    const lineup = screen.getByRole('table', { name: 'Selected lineup' });
    expect(within(lineup).getByText('Charlie')).toBeVisible();
    expect(within(lineup).queryByText('Bob')).not.toBeInTheDocument();
  });

  it('charts the same roll-derived statistics as the players view', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());

    render(<PlayerGamesBrowser mode="teams" />);

    const metricSelect = await screen.findByLabelText('Timeline metric');
    expect(screen.queryByText('Lineup spot performance')).not.toBeInTheDocument();
    expect(screen.queryByText('Slot strength')).not.toBeInTheDocument();

    fireEvent.change(metricSelect, { target: { value: 'strikePercentage' } });
    expect(screen.getByRole('img', { name: 'Strike percentage over time' })).toBeVisible();
    expect(screen.getByText('3-game strike percentage average')).toBeVisible();

    fireEvent.change(metricSelect, { target: { value: 'openFrames' } });
    expect(screen.getByRole('img', { name: 'Open frames per player over time' })).toBeVisible();
    expect(screen.getByText('3-game open frames per player average')).toBeVisible();

    fireEvent.change(metricSelect, { target: { value: 'splitCount' } });
    expect(screen.getByRole('img', { name: 'Splits per player over time' })).toBeVisible();

    fireEvent.change(metricSelect, { target: { value: 'longestStrikeRun' } });
    expect(screen.getByRole('img', { name: 'Longest player strike run over time' })).toBeVisible();
  });

  it('keeps disabled players out of the active team roster without slot analytics', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildTeamHistoryPage());
    mockedLoadTeamRosterStatus.mockResolvedValue({ 'player-bob': true });

    render(<PlayerGamesBrowser mode="teams" />);

    expect(await screen.findByText('Team roster')).toBeVisible();
    await waitFor(() => expect(screen.getByText('Show all (1 disabled)')).toBeVisible());

    const roster = screen.getByRole('table', { name: 'Team roster' });
    expect(within(roster).queryByText('Bob')).not.toBeInTheDocument();
    expect(screen.queryByText('Lineup spot performance')).not.toBeInTheDocument();
    expect(screen.queryByText('Slot strength')).not.toBeInTheDocument();
  });

  it('recomputes the heatmap when a different player is selected', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);
    fireEvent.click(screen.getByRole('button', { name: /Bob/i }));

    await waitFor(() => expect(screen.getByText(/Viewing Bob/)).toBeVisible());
    expect(screen.getByTestId('frame-box-1')).toHaveAttribute('data-heat-intensity', '0.78');
    expect(screen.getByTestId('frame-box-3')).toHaveAttribute('data-heat-intensity', '0.12');
  });

  it('limits the selected player view when a recent-game filter is selected', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    fireEvent.change(screen.getByLabelText('Games shown'), { target: { value: '1' } });

    await waitFor(() => expect(screen.getByText('Showing: 1 of 2')).toBeVisible());
    expect(screen.getByText(/Viewing Alice — score 145/)).toBeVisible();
    expect(screen.getByText(/Source: alice-2.jpg/)).toBeVisible();
    expect(screen.queryByText(/Score 170/)).not.toBeInTheDocument();
  });

  it('shows a 3-game rolling average on the score timeline', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    expect(screen.getByText('3-game average')).toBeVisible();
    expect(screen.queryByText('Corrected')).not.toBeInTheDocument();
    expect(screen.queryByText('Estimate')).not.toBeInTheDocument();
    expect(screen.queryByText('Selected')).not.toBeInTheDocument();
    expect(
      screen.getByText('alice-1.jpg • Score 170 • 3-game avg 170 • std dev 0')
    ).toBeInTheDocument();
    expect(
      screen.getByText('alice-2.jpg • Score 145 • 3-game avg 157 • std dev 13')
    ).toBeInTheDocument();
  });

  it('switches the player timeline to roll-derived metrics', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);
    fireEvent.change(screen.getByLabelText('Timeline metric'), {
      target: { value: 'strikePercentage' }
    });

    expect(screen.getByRole('img', { name: 'Strike percentage over time' })).toBeVisible();
    expect(screen.getByText('3-game strike percentage average')).toBeVisible();
    expect(
      screen.getByText('alice-1.jpg • Strike % 0.0% • 3-game avg 0.0% • std dev 0.0 pp')
    ).toBeInTheDocument();
  });

  it('shows N/A when a game has no spare opportunities', async () => {
    const perfectFrames = Array.from({ length: 9 }, () => ({
      rolls: [{ pins: 10 }],
      isStrike: true,
      isSpare: false
    }));
    mockedLoadStoredImages.mockResolvedValue({
      ...buildStoredImagesPage(),
      totalImages: 1,
      images: [{
        ...buildStoredImagesPage().images[0],
        originalFileName: 'perfect.jpg',
        games: [buildGame('Alice', Array(10).fill(300), 300, {
          frames: perfectFrames,
          tenthFrame: {
            rolls: [{ pins: 10 }, { pins: 10 }, { pins: 10 }],
            isStrike: true,
            isSpare: false,
            score: 300
          }
        })]
      }]
    });
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);
    fireEvent.change(screen.getByLabelText('Timeline metric'), {
      target: { value: 'spareConversionPercentage' }
    });

    expect(screen.getByText('N/A')).toBeVisible();
    expect(screen.getByText('perfect.jpg • Spare conversion N/A')).toBeInTheDocument();
  });

  it('summarizes split conversion and exposes it as a timeline metric', async () => {
    const page = buildStoredImagesPage();
    page.images = page.images.slice(0, 2).map((image, index) => {
      const game = image.games[0];
      return {
        ...image,
        games: [{
          ...game,
          frames: game.frames.map((frame, frameIndex) =>
            frameIndex === 0
              ? {
                  ...frame,
                  rolls: [
                    { pins: index === 0 ? 7 : 8, isSplit: true },
                    { pins: index === 0 ? 3 : 1 }
                  ],
                  isSpare: index === 0
                }
              : frame
          )
        }]
      };
    });
    page.totalImages = 2;
    mockedLoadStoredImages.mockResolvedValue(page);

    render(<PlayerGamesBrowser />);

    expect(await screen.findByText('Splits: 1/2 (50.0%)')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Timeline metric'), {
      target: { value: 'splitConversionPercentage' }
    });
    expect(screen.getByRole('img', { name: 'Split conversion over time' })).toBeVisible();
    expect(screen.getByText('alice-1.jpg • Split conversion 100.0% • 3-game avg 100.0% • std dev 0.0 pp')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Timeline metric'), {
      target: { value: 'splitCount' }
    });
    expect(screen.getByRole('img', { name: 'Number of splits over time' })).toBeVisible();
    expect(screen.getByText('alice-1.jpg • Splits 1 • 3-game avg 1.0 • std dev 0.0')).toBeInTheDocument();
  });

  it('recalculates the rolling average from visible games after filtering', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    fireEvent.change(screen.getByLabelText('Games shown'), { target: { value: '1' } });

    await waitFor(() =>
      expect(
        screen.getByText('alice-2.jpg • Score 145 • 3-game avg 145 • std dev 0')
      ).toBeInTheDocument()
    );
    expect(
      screen.queryByText('alice-2.jpg • Score 145 • 3-game avg 157 • std dev 13')
    ).not.toBeInTheDocument();
  });

  it('cycles the rolling average window from the chart legend', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildAliceHistoryPage([100, 110, 120, 130, 140, 200]));

    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    expect(
      screen.getByText('alice-history-6.jpg • Score 200 • 3-game avg 156 • std dev 31')
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Change rolling average window. Current window is 3 games.'
      })
    );

    expect(
      screen.getByRole('button', {
        name: 'Change rolling average window. Current window is 6 games.'
      })
    ).toBeVisible();
    expect(
      screen.getByText('alice-history-6.jpg • Score 200 • 6-game avg 133 • std dev 32')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('alice-history-6.jpg • Score 200 • 3-game avg 156 • std dev 31')
    ).not.toBeInTheDocument();
  });

  it('rounds score timeline y-axis ticks to whole scores', async () => {
    mockedLoadStoredImages.mockResolvedValue(buildAliceHistoryPage([122, 124, 109]));

    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    expect(screen.getByText('125')).toBeVisible();
    expect(screen.queryByText('124.98331244775333')).not.toBeInTheDocument();
  });

  it('toggles score, rolling average, and rolling standard deviation from the legend line controls', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    expect(screen.getByTestId('score-line')).toBeInTheDocument();
    expect(screen.getByTestId('rolling-average-line')).toBeInTheDocument();
    expect(screen.getByTestId('rolling-stddev-band')).toBeInTheDocument();
    expect(
      screen.getByText('alice-1.jpg • Score 170 • 3-game avg 170 • std dev 0')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide score line' }));

    expect(screen.queryByTestId('score-line')).not.toBeInTheDocument();
    expect(screen.getByTestId('rolling-average-line')).toBeInTheDocument();
    expect(screen.getByTestId('rolling-stddev-band')).toBeInTheDocument();
    expect(
      screen.queryByText('alice-1.jpg • Score 170 • 3-game avg 170 • std dev 0')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show rolling average only' }));

    expect(screen.queryByTestId('score-line')).not.toBeInTheDocument();
    expect(screen.getByTestId('rolling-average-line')).toBeInTheDocument();
    expect(screen.queryByTestId('rolling-stddev-band')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide rolling average' }));

    expect(screen.queryByTestId('score-line')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rolling-average-line')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rolling-stddev-band')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show score line' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show rolling average and standard deviation' })
    );

    expect(screen.getByTestId('score-line')).toBeInTheDocument();
    expect(screen.getByTestId('rolling-average-line')).toBeInTheDocument();
    expect(screen.getByTestId('rolling-stddev-band')).toBeInTheDocument();
    expect(
      screen.getByText('alice-1.jpg • Score 170 • 3-game avg 170 • std dev 0')
    ).toBeInTheDocument();
  });

  it('loads every stored image page before grouping player games', async () => {
    mockedLoadStoredImages.mockImplementation(async (page = 1) => {
      if (page === 1) {
        return {
          ...buildStoredImagesPage(),
          totalImages: 4,
          totalPages: 2
        };
      }

      return {
        page: 2,
        pageSize: 50,
        totalImages: 4,
        totalPages: 2,
        images: [
          {
            id: 'img-a0',
            previewUrl: '/a0.jpg',
            team: null,
            originalFileName: 'alice-0.jpg',
            contentType: 'image/jpeg',
            sizeBytes: 1000,
            createdAt: '2026-03-30T12:00:00.000Z',
            isProcessingEstimate: false,
            lastEstimateError: null,
            games: [buildGame('Alice', [7, 17, 27, 37, 47, 57, 67, 77, 87, 97])]
          }
        ]
      };
    });

    render(<PlayerGamesBrowser />);

    await waitFor(() => expect(mockedLoadStoredImages).toHaveBeenCalledTimes(2));

    expect(mockedLoadStoredImages).toHaveBeenNthCalledWith(1, 1, 50, expect.any(AbortSignal));
    expect(mockedLoadStoredImages).toHaveBeenNthCalledWith(2, 2, 50, expect.any(AbortSignal));
    expect(await screen.findByText('2 players · 4 games')).toBeVisible();
    expect(screen.getByRole('button', { name: /Alice 3 games/i })).toBeVisible();
    expect(screen.getByLabelText('Games shown')).toHaveValue('0');
    expect(screen.getByText('Showing: 3')).toBeVisible();
  });

  it('links player games to the source library page', async () => {
    mockedLoadStoredImages.mockImplementation(async (page = 1) => {
      if (page === 1) {
        return {
          page: 1,
          pageSize: 50,
          totalImages: 51,
          totalPages: 2,
          images: Array.from({ length: 50 }, (_, index) => ({
            id: `img-page-1-${index}`,
            previewUrl: `/page-1-${index}.jpg`,
            team: null,
            originalFileName: `page-1-${index}.jpg`,
            contentType: 'image/jpeg',
            sizeBytes: 1000,
            createdAt: `2026-03-01T12:${String(index).padStart(2, '0')}:00.000Z`,
            isProcessingEstimate: false,
            lastEstimateError: null,
            games: [
              buildGame(
                index === 0 ? 'Alice' : `Player ${index}`,
                [8, 18, 30, 44, 60, 78, 98, 120, 144, 170]
              )
            ]
          }))
        };
      }

      return {
        page: 2,
        pageSize: 50,
        totalImages: 51,
        totalPages: 2,
        images: [
          {
            id: 'img-target-page-2',
            previewUrl: '/target-page-2.jpg',
            team: null,
            originalFileName: 'target-page-2.jpg',
            contentType: 'image/jpeg',
            sizeBytes: 1000,
            createdAt: '2026-04-30T12:00:00.000Z',
            isProcessingEstimate: false,
            lastEstimateError: null,
            games: [buildGame('Alice', [9, 29, 38, 58, 67, 87, 96, 116, 125, 145])]
          }
        ]
      };
    });

    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice — score 145/);
    fireEvent.click(screen.getByRole('button', { name: 'Open this game in the library view' }));

    expect(mockRouterPush).toHaveBeenCalledWith(
      '/library?imageId=img-target-page-2&gameIndex=0&page=2'
    );
  });

  it('counts only the sole missed first-ball strikes on the player’s own team', async () => {
    const page = buildStoredImagesPage();
    const team = { id: 'home', name: 'Home' };
    const opponentTeam = { id: 'away', name: 'Away' };
    const makeGame = (name: string, gameIndex: number, strikes: number[]) => {
      const game = buildGame(name, Array(10).fill(150));
      const strike = { rolls: [{ pins: 10 }], isStrike: true, isSpare: false };
      return {
        ...game,
        gameIndex,
        team: gameIndex < 3 ? team : opponentTeam,
        frames: game.frames.map((frame, index) => strikes.includes(index + 1) ? strike : frame),
        tenthFrame: strikes.includes(10) ? { ...strike, score: 150 } : {
          rolls: [{ pins: 9 }, { pins: 1 }, { pins: 10 }], isStrike: false, isSpare: true, score: 150
        }
      };
    };
    mockedLoadStoredImages.mockResolvedValue({
      ...page,
      totalImages: 2,
      images: [
        {
          ...page.images[0],
          team,
          opponentTeam,
          isLeagueGame: true,
          beerFrames: {
            eligibleTeamIds: [team.id],
            frames: [
              { teamId: team.id, playerId: null, playerName: null, gameIndex: 0, frameNumber: 1, boughtAt: null },
              { teamId: team.id, playerId: null, playerName: null, gameIndex: 1, frameNumber: 4, boughtAt: null },
              { teamId: team.id, playerId: null, playerName: null, gameIndex: 0, frameNumber: 10, boughtAt: null }
            ]
          },
          games: [
            makeGame('Alice', 0, [2, 4]),
            makeGame('Bob', 1, [1, 2, 10]),
            makeGame('Carol', 2, [1, 2, 3, 4, 10]),
            makeGame('Drew', 3, [])
          ]
        },
        {
          ...page.images[1],
          team,
          opponentTeam: null,
          isLeagueGame: false,
          games: [makeGame('Alice', 0, []), makeGame('Bob', 1, [1])]
        }
      ]
    });

    const { unmount } = render(<PlayerGamesBrowser />);
    await screen.findByText(/Viewing Alice/);
    expect(screen.getByText('Beer frames: 2')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Timeline metric'), { target: { value: 'beerFrames' } });

    const chart = screen.getByRole('img', { name: 'Beer frames over time' });
    expect(within(chart).getByText(/alice-1\.jpg • Beer frames 2/)).toBeInTheDocument();
    expect(within(chart).getByText('alice-2.jpg • Beer frames N/A')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Games shown'), { target: { value: '1' } });
    expect(screen.getByText('Beer frames: N/A')).toBeVisible();

    unmount();
    render(<PlayerGamesBrowser mode="teams" />);
    fireEvent.change(await screen.findByLabelText('Timeline metric'), { target: { value: 'beerFrames' } });

    const teamChart = screen.getByRole('img', { name: 'Beer frames over time' });
    expect(within(teamChart).getByText(/alice-1\.jpg • Beer frames 3/)).toBeInTheDocument();
    expect(within(teamChart).getByText('alice-2.jpg • Beer frames N/A')).toBeInTheDocument();
  });

  it.each([
    { name: 'persisted beer frames', eligible: true, hasBeerFrame: true, expected: 1 },
    { name: 'complete lineups with no beer frames', eligible: true, hasBeerFrame: false, expected: 0 },
    { name: 'incomplete lineups', eligible: false, hasBeerFrame: false, expected: 'N/A' }
  ])('handles $name in the team beer-frame timeline', async ({ eligible, hasBeerFrame, expected }) => {
    const page = buildStoredImagesPage();
    const team = { id: 'home', name: 'Home' };
    const games = ['Alice', 'Bob', 'Carol'].map((name, gameIndex) => ({
      ...buildGame(name, Array(10).fill(150)),
      gameIndex,
      team
    }));
    mockedLoadStoredImages.mockResolvedValue({
      ...page,
      totalImages: 1,
      images: [{
        ...page.images[0],
        team,
        games,
        beerFrames: {
          eligibleTeamIds: eligible ? [team.id] : [],
          frames: hasBeerFrame ? [{ teamId: team.id, playerId: null, playerName: null, gameIndex: 0, frameNumber: 1, boughtAt: null }] : []
        }
      }]
    });

    render(<PlayerGamesBrowser mode="teams" />);
    fireEvent.change(await screen.findByLabelText('Timeline metric'), { target: { value: 'beerFrames' } });

    const chart = screen.getByRole('img', { name: 'Beer frames over time' });
    expect(within(chart).getByText(new RegExp(`alice-1\\.jpg • Beer frames ${expected}\\b`))).toBeInTheDocument();
  });

  it('lists unpaid frames across all games and updates the picker after recording a purchase', async () => {
    window.innerWidth = 500;
    const page = buildStoredImagesPage();
    const frame = {
      teamId: null,
      playerId: null,
      playerName: 'Alice',
      gameIndex: 0,
      frameNumber: 3
    };
    mockedLoadStoredImages.mockResolvedValue({
      ...page,
      canEdit: true,
      images: page.images.map((image, index) => ({
        ...image,
        isLeagueGame: false,
        opponentTeam: null,
        games: image.games.map((game) => ({ ...game, team: null })),
        beerFrames: index === 0 ? {
          eligibleTeamIds: [null],
          frames: [
            { ...frame, boughtAt: null },
            { ...frame, frameNumber: 5, boughtAt: '2026-04-01T15:00:00.000Z' }
          ]
        } : undefined
      }))
    });
    jest.mocked(recordBeerFramePurchase).mockResolvedValueOnce('2026-04-02T15:00:00.000Z');

    render(<PlayerGamesBrowser />);
    const card = await screen.findByRole('region', { name: 'Beer frames owed' });
    expect(within(card).getByText(/alice-1.jpg/)).toBeVisible();
    expect(within(card).getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('option', { name: 'Alice (2) · 1 beer frame owed' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Games shown'), { target: { value: '1' } });

    fireEvent.click(within(card).getByRole('checkbox', { name: 'Beers bought for frame 3' }));
    await waitFor(() => expect(card).not.toBeInTheDocument());
    expect(recordBeerFramePurchase).toHaveBeenCalledWith('img-a1', frame);
    expect(screen.getByRole('option', { name: 'Alice (2)' })).toBeInTheDocument();
  });

  it('shows a frame trend preview on hover for hover-capable layouts', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);
    expect(screen.queryByText('3-game frame avg')).not.toBeInTheDocument();

    const frameWrapper = screen.getByTestId('frame-box-1').parentElement;
    expect(frameWrapper).not.toBeNull();

    fireEvent.mouseEnter(frameWrapper as HTMLElement);

    expect(screen.getByTestId('frame-trend-preview-1')).toBeVisible();
    expect(screen.getByTestId('frame-trend-raw-line-1')).toBeInTheDocument();
    expect(screen.getByTestId('frame-trend-average-line-1')).toBeInTheDocument();
  });

  it('applies the shared legend controls to frame trend previews', async () => {
    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Change rolling average window. Current window is 3 games.'
      })
    );

    expect(screen.getByText('6-game average')).toBeVisible();

    const frameWrapper = screen.getByTestId('frame-box-1').parentElement;
    expect(frameWrapper).not.toBeNull();

    fireEvent.mouseEnter(frameWrapper as HTMLElement);

    expect(screen.getByTestId('frame-trend-preview-1')).toBeVisible();
    expect(screen.getByText('6-game avg 9')).toBeVisible();
    expect(screen.getByTestId('frame-trend-raw-line-1')).toBeInTheDocument();
    expect(screen.getByTestId('frame-trend-average-line-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide score line' }));

    expect(screen.getByTestId('frame-trend-preview-1')).toBeVisible();
    expect(screen.queryByTestId('frame-trend-raw-line-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('frame-trend-average-line-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show rolling average only' }));

    expect(screen.getByTestId('frame-trend-preview-1')).toBeVisible();
    expect(screen.queryByTestId('frame-trend-raw-line-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('frame-trend-average-line-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide rolling average' }));

    expect(screen.queryByTestId('frame-trend-preview-1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show score line' }));
    fireEvent.mouseEnter(frameWrapper as HTMLElement);
    expect(screen.getByTestId('frame-trend-preview-1')).toBeVisible();
    expect(screen.getByTestId('frame-trend-raw-line-1')).toBeInTheDocument();
    expect(screen.queryByTestId('frame-trend-average-line-1')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Show rolling average and standard deviation' })
    );

    expect(screen.getByTestId('frame-trend-preview-1')).toBeVisible();
    expect(screen.getByTestId('frame-trend-raw-line-1')).toBeInTheDocument();
    expect(screen.getByTestId('frame-trend-average-line-1')).toBeInTheDocument();
  });

  it('does not show frame trend previews when hover is unavailable', async () => {
    window.matchMedia = jest.fn().mockImplementation(() => ({
      matches: false,
      media: '(min-width: 768px) and (pointer: fine) and (hover: hover)',
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn()
    }));

    render(<PlayerGamesBrowser />);

    await screen.findByText(/Viewing Alice/);
    expect(screen.queryByText('3-game frame avg')).not.toBeInTheDocument();

    const frameWrapper = screen.getByTestId('frame-box-1').parentElement;
    expect(frameWrapper).not.toBeNull();

    fireEvent.mouseEnter(frameWrapper as HTMLElement);

    expect(screen.queryByTestId('frame-trend-preview-1')).not.toBeInTheDocument();
  });
});
