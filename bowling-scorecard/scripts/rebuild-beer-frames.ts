import 'dotenv/config';

import { prisma } from '@/server/db/client';
import { syncBeerFrames } from '@/server/services/beerFrames';
import { lockLeagueGameSource } from '@/server/services/leagueGameResults';

async function main() {
  const images = await prisma.storedImage.findMany({ select: { id: true } });

  let count = 0;
  for (const { id } of images) {
    count += await prisma.$transaction(async (tx) => {
      await lockLeagueGameSource(tx, id);
      return syncBeerFrames(tx, id);
    });
  }

  console.log(`Synced ${count} beer frame${count === 1 ? '' : 's'} across ${images.length} scorecards.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
