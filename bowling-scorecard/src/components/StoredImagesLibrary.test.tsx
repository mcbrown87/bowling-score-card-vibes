import type { ReactElement } from 'react';
import type { StoredImageSummary } from '@/types/stored-image';
import { ScorecardQueryProvider } from './ScorecardQueryProvider';
import { fireEvent, render as renderComponent, screen, waitFor } from '@testing-library/react';
import { StoredImagesLibrary } from './StoredImagesLibrary';
import {
  loadBowlingTeams,
  loadStoredImages,
  saveStoredGameCorrection,
  saveStoredImageTeam
} from '@/utils/storedImages';
import { createEmptyGame } from '@/utils/gameCreation';

const render = (ui: ReactElement) => renderComponent(ui, { wrapper: ScorecardQueryProvider });

jest.mock('@/utils/storedImages', () => ({
  loadBowlingTeams: jest.fn(),
  loadStoredImages: jest.fn(),
  normalizeStoredImage: jest.fn(),
  saveStoredGameCorrection: jest.fn(),
  saveStoredImageTeam: jest.fn()
}));

const mockedLoadBowlingTeams = loadBowlingTeams as jest.MockedFunction<typeof loadBowlingTeams>;
const mockedLoadStoredImages = loadStoredImages as jest.MockedFunction<typeof loadStoredImages>;
const mockedSaveStoredGameCorrection = saveStoredGameCorrection as jest.MockedFunction<
  typeof saveStoredGameCorrection
>;
const mockedSaveStoredImageTeam = saveStoredImageTeam as jest.MockedFunction<
  typeof saveStoredImageTeam
>;

const originalMatchMedia = window.matchMedia;
const buildImage = (page: number, index: number): StoredImageSummary => ({
  id: `image-page-${page}-${index + 1}`,
  previewUrl: '/test-preview.jpg',
  team: null,
  opponentTeam: null,
  isLeagueGame: false,
  originalFileName: `score-page-${page}-${index + 1}.jpg`,
  contentType: 'image/jpeg',
  sizeBytes: 1024,
  createdAt: '2026-04-05T12:00:00.000Z',
  isProcessingEstimate: false,
  lastEstimateError: null,
  games: [
    {
      id: `game-page-${page}-${index + 1}`,
      gameIndex: 0,
      team: null,
      isEstimate: false,
      playerName: `Library Player ${page}-${index + 1}`,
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
    }
  ]
});

const buildPage = (page: number, imageCount = 50, totalPages = 2) => ({
  images: Array.from({ length: imageCount }, (_, index) => buildImage(page, index)),
  page,
  pageSize: 50,
  totalImages: 75,
  totalPages,
  canEdit: true
});

beforeEach(() => {
  mockedLoadBowlingTeams.mockResolvedValue([{ id: 'team-1', name: 'Wednesday League' }]);
  mockedLoadStoredImages.mockReset().mockResolvedValue(buildPage(1));
  mockedSaveStoredGameCorrection.mockImplementation(async (_imageId, gameIndex, game) => ({
    ...game,
    id: `saved-${gameIndex}`,
    gameIndex,
    team: null,
    isEstimate: false
  }));
  mockedSaveStoredImageTeam.mockImplementation(async (imageId, assignment) => ({
    ...buildImage(1, 0),
    id: imageId,
    isLeagueGame: assignment.isLeagueGame ?? false,
    opponentTeam: null,
    team:
      assignment.teamName
        ? { id: 'created-team', name: assignment.teamName }
        : assignment.teamId
          ? { id: assignment.teamId, name: 'Wednesday League' }
          : null
  }));

  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width: 768px'),
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn()
  }));
});

afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

describe('StoredImagesLibrary', () => {
  it('loads and renders stored images for the library view', async () => {
    render(<StoredImagesLibrary />);

    await waitFor(() => expect(mockedLoadStoredImages).toHaveBeenCalled());
    fireEvent.click(await screen.findByText('Review or correct scores'));
    expect(await screen.findByRole('button', { name: 'Edit frame 1' })).toBeVisible();
    expect(screen.queryByText('Corrections saved for this game')).not.toBeInTheDocument();
    expect(screen.getByText('Image 1 of 75')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Next Page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Previous Page' })).not.toBeInTheDocument();
  });

  it('shows cached scorecards immediately on returning to Library', async () => {
    const { rerender } = render(<StoredImagesLibrary />);
    await screen.findByText('Image 1 of 75');

    rerender(<div>Players</div>);
    rerender(<StoredImagesLibrary />);

    expect(screen.getByText('Image 1 of 75')).toBeVisible();
    expect(screen.queryByText('Loading your uploads…')).not.toBeInTheDocument();
    expect(mockedLoadStoredImages).toHaveBeenCalledTimes(1);
  });

  it('continues across page boundaries with the same previous and next image controls', async () => {
    mockedLoadStoredImages
      .mockResolvedValueOnce(buildPage(1, 50))
      .mockResolvedValueOnce(buildPage(2, 25));

    render(<StoredImagesLibrary />);

    await screen.findByText('Image 1 of 75');

    for (let index = 0; index < 50; index += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    }

    await waitFor(() => expect(mockedLoadStoredImages).toHaveBeenLastCalledWith(2, 50, expect.any(AbortSignal)));
    expect(await screen.findByText('Image 51 of 75')).toBeVisible();
    expect(screen.getByAltText('Uploaded scorecard score-page-2-1.jpg')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '← Previous' }));

    expect(await screen.findByText('Image 50 of 75')).toBeVisible();
    expect(screen.getByAltText('Uploaded scorecard score-page-1-50.jpg')).toBeVisible();
    expect(mockedLoadStoredImages).toHaveBeenCalledTimes(2);
  });

  it('saves a new player score using the next unused game index', async () => {
    mockedLoadStoredImages.mockResolvedValueOnce({
      ...buildPage(1, 1, 1),
      totalImages: 1,
      images: [
        {
          ...buildImage(1, 0),
          games: [
            {
              ...createEmptyGame('Library Player 1-1'),
              id: 'game-0',
              team: null,
              gameIndex: 0,
              isEstimate: false
            },
            {
              ...createEmptyGame('Library Player 1-1B'),
              id: 'game-2',
              team: null,
              gameIndex: 2,
              isEstimate: false
            }
          ]
        }
      ]
    });

    render(<StoredImagesLibrary />);

    fireEvent.click(await screen.findByText('Review or correct scores'));
    expect(screen.getByText('Game 1 of 2')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Add player score' }));

    await waitFor(() =>
      expect(mockedSaveStoredGameCorrection).toHaveBeenCalledWith(
        'image-page-1-1',
        3,
        expect.objectContaining({
          playerName: 'Player',
          totalScore: 0
        })
      )
    );
    expect(await screen.findByRole('dialog', { name: 'Edit player name' })).toBeVisible();
    expect(screen.getByText('Game 3 of 3')).toBeVisible();
  });

  it('saves an image team and updates the selected image', async () => {
    mockedLoadStoredImages.mockResolvedValueOnce({
      ...buildPage(1, 1, 1),
      totalImages: 1
    });

    render(<StoredImagesLibrary />);

    const input = await screen.findByRole('combobox', { name: 'Team' });
    fireEvent.change(input, { target: { value: 'Wednesday' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Wednesday League' }));

    await waitFor(() =>
      expect(mockedSaveStoredImageTeam).toHaveBeenCalledWith('image-page-1-1', {
        teamId: 'team-1'
      })
    );
    expect(await screen.findByDisplayValue('Wednesday League')).toBeVisible();
  });

  it.each([0, 7, 9])('hides the league-game toggle with %s scores', async (count) => {
    const image = buildImage(1, 0);
    mockedLoadStoredImages.mockResolvedValueOnce({
      ...buildPage(1, 1, 1),
      totalImages: 1,
      images: [{
        ...image,
        games: Array.from({ length: count }, (_, gameIndex) => ({ ...image.games[0], gameIndex }))
      }]
    });

    render(<StoredImagesLibrary />);

    expect(await screen.findByRole('combobox', { name: 'Team' })).toBeVisible();
    expect(screen.queryByRole('switch', { name: 'League game' })).not.toBeInTheDocument();
  });

  it('persists the league-game toggle with eight scores', async () => {
    const image = buildImage(1, 0);
    const games = Array.from({ length: 8 }, (_, gameIndex) => ({ ...image.games[0], gameIndex }));
    mockedLoadStoredImages.mockResolvedValueOnce({
      ...buildPage(1, 1, 1),
      totalImages: 1,
      images: [{ ...image, games }]
    });
    mockedSaveStoredImageTeam
      .mockResolvedValueOnce({ ...image, games, isLeagueGame: true })
      .mockResolvedValueOnce({
        ...image,
        games,
        isLeagueGame: true,
        opponentTeam: { id: 'team-1', name: 'Wednesday League' }
      });

    render(<StoredImagesLibrary />);

    const leagueSwitch = await screen.findByRole('switch', { name: 'League game' });
    expect(leagueSwitch).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(leagueSwitch);

    await waitFor(() =>
      expect(mockedSaveStoredImageTeam).toHaveBeenCalledWith('image-page-1-1', {
        isLeagueGame: true
      })
    );
    const results = await screen.findByRole('region', { name: 'League score breakdown' });
    expect(results).toBeVisible();
    expect(leagueSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Team 2: Unassigned' }));
    const input = screen.getByRole('combobox', { name: 'Team 2' });
    expect(input).toHaveFocus();
    fireEvent.click(await screen.findByRole('option', { name: 'Wednesday League' }));
    await waitFor(() =>
      expect(mockedSaveStoredImageTeam).toHaveBeenCalledWith('image-page-1-1', {
        opponentTeamId: 'team-1'
      })
    );
    await waitFor(() => expect(input).not.toBeInTheDocument());
  });

  it('opens the assigned team editor on double-click and excludes the other team', async () => {
    mockedLoadStoredImages.mockResolvedValueOnce({
      ...buildPage(1, 1, 1),
      images: [{
        ...buildImage(1, 0),
        isLeagueGame: true,
        team: { id: 'team-2', name: 'Tuesday League' },
        opponentTeam: { id: 'team-1', name: 'Wednesday League' }
      }]
    });

    render(<StoredImagesLibrary />);

    const team = await screen.findByRole('button', { name: 'Edit Team 1: Tuesday League' });
    fireEvent.click(team, { detail: 1 });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.doubleClick(team);
    const input = screen.getByRole('combobox', { name: 'Team 1' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.queryByRole('option', { name: 'Wednesday League' })).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await waitFor(() => expect(team).toHaveFocus());

    fireEvent.doubleClick(team);
    expect(screen.getByRole('combobox', { name: 'Team 1' })).toBeVisible();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
