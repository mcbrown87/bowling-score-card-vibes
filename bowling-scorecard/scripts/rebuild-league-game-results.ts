import 'dotenv/config';

import { prisma } from '@/server/db/client';
import { syncLeagueGameResult } from '@/server/services/leagueGameResults';

const flagValue = (name: string) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

async function main() {
  const tenantId = flagValue('--tenant-id');
  const storedImageId = flagValue('--image-id');
  const objectKeyPrefix = flagValue('--object-key-prefix');
  const images = await prisma.storedImage.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      ...(storedImageId ? { id: storedImageId } : {}),
      ...(objectKeyPrefix ? { objectKey: { startsWith: objectKeyPrefix } } : {}),
      isLeagueGame: true
    },
    select: { id: true }
  });

  let resultCount = 0;
  for (const image of images) {
    const result = await prisma.$transaction((tx) => syncLeagueGameResult(tx, image.id));
    if (result) resultCount += 1;
  }

  console.log(
    `Rebuilt ${resultCount} valid league result${resultCount === 1 ? '' : 's'} from ${images.length} tagged image${images.length === 1 ? '' : 's'}.`
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
