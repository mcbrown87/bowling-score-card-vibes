# Bowling MCP testing notes

## Issue 001 — Tenth-frame representation

Observed December 12, 2026. The nine-element `frames` array was initially
interpreted as incomplete. Frame 10 is available separately in `tenthFrame`.
On scorecard `cmxe1ff420008okh5eyu0r5cg`, G.P.'s tenth is a spare with rolls
9, 1, 6 and a cumulative score of 210.

Read-only MCP verification covered 32 scorecards uploaded October 12 through
December 12, 2026, inclusive in America/New_York. Filtering by exact display
name yielded 16 G.P. games, nine league and seven non-league, with 14 estimates.
Scores ranged from 115 to 247 and averaged 155.94. All 16 games had nine regular
frames and a tenth-frame cumulative score equal to the total. Open, spare,
and strike endings were present. Frame points are consecutive cumulative-score
differences.

| Frame | Average points | Strikes | Spares | Opens |
| --- | ---: | ---: | ---: | ---: |
| 1 | 12.63 | 3 | 4 | 9 |
| 2 | 16.50 | 9 | 1 | 6 |
| 3 | 14.31 | 4 | 6 | 6 |
| 4 | 12.31 | 0 | 7 | 9 |
| 5 | 16.13 | 4 | 5 | 7 |
| 6 | 17.69 | 4 | 7 | 5 |
| 7 | 17.50 | 7 | 4 | 5 |
| 8 | 15.81 | 6 | 4 | 6 |
| 9 | 16.25 | 5 | 5 | 6 |
| 10 | 16.81 | 6 | 8 | 2 |

The first-ball frame strike rate was 48 of 160 (30.0%). Applying the UI's
fresh-rack definition, including qualifying bonus deliveries, yielded 49 of
175 (28.0%). Bonus deliveries contribute to tenth-frame points.

## Issue 002 — Player history

Implemented in the MCP server. Find the player ID with `list_players`, then
page through `get_player_scores` with the same filters. For the G.P. comparison
use `2026-10-12T00:00:00-04:00` and `2026-12-13T00:00:00-05:00` as the bounds.
Compare IDs and totals with the source scorecards, and check persisted player
links if the count differs from the display-name baseline.

For new issues, record the observation date, reproduction, expected behavior,
and resolution status.
