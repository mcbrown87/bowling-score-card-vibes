import { BOWLING_EXTRACTION_PROMPT } from './bowling';

describe('bowling extraction prompts', () => {
  it('does not contain scorecard-specific player names or totals', () => {
    expect(BOWLING_EXTRACTION_PROMPT).not.toContain('M.C.B.');
    expect(BOWLING_EXTRACTION_PROMPT).not.toContain('29, 49, 68');
  });
});
