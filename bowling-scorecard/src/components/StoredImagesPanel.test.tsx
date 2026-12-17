import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { StoredImagesPanel } from './StoredImagesPanel';
import type { StoredImageSummary } from '@/types/stored-image';
import type { Game } from '@/types/bowling';

const originalMatchMedia = window.matchMedia;

const buildImageSummary = (): StoredImageSummary => ({
  id: 'image-1',
  previewUrl: '/test-preview.jpg',
  team: null,
  originalFileName: 'score.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 1024,
  createdAt: '2026-04-05T12:00:00.000Z',
  isProcessingEstimate: false,
  lastEstimateError: null,
  games: [
    {
      id: 'game-1',
      gameIndex: 0,
      isEstimate: false,
      playerName: 'Player One',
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

beforeEach(() => {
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

describe('StoredImagesPanel', () => {
  it('shows the five-point breakdown for a complete league image', () => {
    const leagueImage = {
      ...buildImageSummary(),
      isLeagueGame: true,
      team: { id: 'home', name: 'Pin Pushers' },
      opponentTeam: { id: 'away', name: 'Spare Change' },
      leagueResult: {
        teamScore: 700,
        opponentScore: 690,
        teamPoints: 3.5,
        opponentPoints: 1.5,
        calculationVersion: 1,
        calculatedAt: '2026-04-05T12:00:00.000Z',
        points: [
          [210, 200, 1, 0],
          [180, 190, 0, 1],
          [160, 160, 0.5, 0.5],
          [150, 140, 1, 0]
        ].map(([teamScore, opponentScore, teamPoints, opponentPoints], pointIndex) => ({
          pointIndex,
          kind: 'PLAYER' as const,
          rank: pointIndex + 1,
          teamScore,
          opponentScore,
          teamPoints,
          opponentPoints,
          teamPlayer: { id: `home-player-${pointIndex}`, name: `Home Player ${pointIndex + 1}` },
          opponentPlayer: { id: `away-player-${pointIndex}`, name: `Away Player ${pointIndex + 1}` }
        })).concat({
          pointIndex: 4,
          kind: 'TEAM_TOTAL' as const,
          rank: null,
          teamScore: 700,
          opponentScore: 690,
          teamPoints: 1,
          opponentPoints: 0,
          teamPlayer: null,
          opponentPlayer: null
        })
      },
      games: [
        ...[210, 180, 160, 150].map((totalScore, gameIndex) => ({
          ...buildImageSummary().games[0], gameIndex, totalScore, playerName: `Home Player ${gameIndex + 1}`, team: { id: 'home', name: 'Pin Pushers' },
          tenthFrame: { ...buildImageSummary().games[0].tenthFrame, score: totalScore }
        })),
        ...[200, 190, 160, 140].map((totalScore, index) => ({
          ...buildImageSummary().games[0], gameIndex: index + 4, totalScore, playerName: `Away Player ${index + 1}`, team: { id: 'away', name: 'Spare Change' },
          tenthFrame: { ...buildImageSummary().games[0].tenthFrame, score: totalScore }
        }))
      ]
    } as StoredImageSummary;

    render(
      <StoredImagesPanel images={[leagueImage]} isLoading={false} error={null} onRetry={jest.fn()} />
    );

    expect(screen.queryByText('League points')).not.toBeInTheDocument();
    expect(screen.getByText('3.5 pts')).toBeVisible();
    expect(screen.getByText('1.5 pts')).toBeVisible();
    expect(screen.getByRole('table', { name: 'Pin Pushers versus Spare Change point breakdown' })).toBeVisible();
    expect(screen.queryByText('League game')).not.toBeInTheDocument();
    expect(screen.getByText('TEAM 1')).toBeVisible();
    expect(screen.getByText('TEAM 2')).toBeVisible();
    expect(screen.queryByText('High game')).not.toBeInTheDocument();
    expect(screen.queryByText('2nd game')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Team total ·/)).toHaveLength(2);
    expect(screen.getByText(/Home Player 1 ·/)).toBeVisible();
    expect(screen.getByText(/Away Player 1 ·/)).toBeVisible();
  });

  it('renders stored games on the desktop correction path without crashing', () => {
    render(
      <StoredImagesPanel
        images={[buildImageSummary()]}
        isLoading={false}
        error={null}
        onRetry={jest.fn()}
        onUpdateGame={jest.fn()}
        showScoreEstimateStatus
      />
    );

    expect(screen.getByText('Corrections saved for this game')).not.toBeVisible();
    fireEvent.click(screen.getByText('Review or correct scores'));
    expect(screen.getByText('Corrections saved for this game')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit frame 1' })).toBeVisible();
  });

  it('keeps the selected scorecard when a refresh inserts another image', () => {
    const first = buildImageSummary();
    const second = { ...first, id: 'image-2', originalFileName: 'second.jpg' };
    const newest = { ...first, id: 'image-3', originalFileName: 'newest.jpg' };
    const props = { isLoading: false, error: null, onRetry: jest.fn(), initialActiveIndex: 0 };
    const { rerender } = render(<StoredImagesPanel {...props} images={[first, second]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    expect(screen.getByAltText('Uploaded scorecard second.jpg')).toBeVisible();

    rerender(<StoredImagesPanel {...props} images={[newest, first, second]} />);

    expect(screen.getByAltText('Uploaded scorecard second.jpg')).toBeVisible();
    expect(screen.getByText('Image 3 of 3')).toBeVisible();
  });

  it('allows selecting a frame in desktop mode and exposes keyboard editing state', () => {
    render(
      <StoredImagesPanel
        images={[buildImageSummary()]}
        isLoading={false}
        error={null}
        onRetry={jest.fn()}
        onUpdateGame={jest.fn()}
      />
    );

    fireEvent.click(screen.getByText('Review or correct scores'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit frame 1' }));

    expect(screen.getByRole('button', { name: 'Edit frame 1' })).toHaveAttribute(
      'aria-current',
      'step'
    );
    expect(screen.getByTestId('scorecard-root')).toBeVisible();
  });

  it('adds a new player score, saves it with the next game index, and opens rename', async () => {
    const onUpdateGame = jest.fn();

    const Harness = () => {
      const [images, setImages] = useState([buildImageSummary()]);

      return (
        <StoredImagesPanel
          images={images}
          isLoading={false}
          error={null}
          onRetry={jest.fn()}
          onUpdateGame={async (imageId: string, gameIndex: number, updatedGame: Game) => {
            onUpdateGame(imageId, gameIndex, updatedGame);
            setImages((prev) =>
              prev.map((image) =>
                image.id === imageId
                  ? {
                      ...image,
                      games: [
                        ...image.games,
                        {
                          ...updatedGame,
                          id: `game-${gameIndex}`,
                          gameIndex,
                          isEstimate: false
                        }
                      ]
                    }
                  : image
              )
            );
          }}
        />
      );
    };

    render(<Harness />);

    fireEvent.click(screen.getByText('Review or correct scores'));
    fireEvent.click(screen.getByRole('button', { name: 'Add player score' }));

    await waitFor(() => expect(onUpdateGame).toHaveBeenCalled());
    expect(onUpdateGame).toHaveBeenCalledWith(
      'image-1',
      1,
      expect.objectContaining({
        playerName: 'Player',
        totalScore: 0,
        isEstimate: false
      })
    );
    expect(await screen.findByRole('dialog', { name: 'Edit player name' })).toBeVisible();
    expect(screen.getByText('Game 2 of 2')).toBeVisible();
  });

  it('creates a new team from the image team combobox', async () => {
    const onUpdateImageTeam = jest.fn();

    render(
      <StoredImagesPanel
        images={[buildImageSummary()]}
        isLoading={false}
        error={null}
        onRetry={jest.fn()}
        onUpdateImageTeam={onUpdateImageTeam}
        teams={[{ id: 'team-1', name: 'Wednesday League' }]}
      />
    );

    const input = screen.getByRole('combobox', { name: 'Team' });
    fireEvent.change(input, { target: { value: 'Friday Night' } });
    fireEvent.click(screen.getByRole('option', { name: 'Create Friday Night' }));

    await waitFor(() =>
      expect(onUpdateImageTeam).toHaveBeenCalledWith('image-1', { teamName: 'Friday Night' })
    );
  });

  it('clears the selected image team', async () => {
    const onUpdateImageTeam = jest.fn();

    render(
      <StoredImagesPanel
        images={[
          {
            ...buildImageSummary(),
            team: { id: 'team-1', name: 'Wednesday League' }
          }
        ]}
        isLoading={false}
        error={null}
        onRetry={jest.fn()}
        onUpdateImageTeam={onUpdateImageTeam}
        teams={[{ id: 'team-1', name: 'Wednesday League' }]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear team' }));

    await waitFor(() =>
      expect(onUpdateImageTeam).toHaveBeenCalledWith('image-1', { teamId: null })
    );
  });
});
