import { queryOptions } from '@tanstack/react-query';

import { loadStoredImages } from './storedImages';

export const SCORECARD_PAGE_SIZE = 50;
export const storedImagesKey = ['stored-images'] as const;
export const bowlingTeamsKey = ['bowling-teams'] as const;

export function storedImagesPageQuery(page: number) {
  return queryOptions({
    queryKey: [...storedImagesKey, page] as const,
    queryFn: ({ signal }) => loadStoredImages(page, SCORECARD_PAGE_SIZE, signal)
  });
}
