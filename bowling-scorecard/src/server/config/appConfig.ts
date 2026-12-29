import type { Prisma } from '@prisma/client';

import { prisma } from '@/server/db/client';
import type { ProviderName } from '@/server/providers/types';
import { DEFAULT_OPENAI_MODEL } from '@/server/config/defaults';

const APP_CONFIG_KEY = 'runtime-settings';

export type RuntimeSettings = {
  activeProvider: ProviderName;
  openaiModel: string;
  anthropicModel: string;
};

const envProvider = process.env.DEFAULT_PROVIDER;
const envDefaultProvider = envProvider === 'anthropic' || envProvider === 'stub'
  ? envProvider
  : 'openai';

const defaultSettings: RuntimeSettings = {
  activeProvider: envDefaultProvider,
  openaiModel: process.env.OPENAI_MODEL ?? DEFAULT_OPENAI_MODEL,
  anthropicModel: process.env.ANTHROPIC_MODEL ?? 'claude-3-7-sonnet-latest'
};

const mergeSettings = (value: Prisma.JsonValue | null | undefined): RuntimeSettings => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return defaultSettings;
  }

  const incoming = value as Partial<Omit<RuntimeSettings, 'activeProvider'>> & {
    activeProvider?: ProviderName | 'local';
  };
  return {
    activeProvider: incoming.activeProvider === 'local'
      ? 'openai'
      : incoming.activeProvider ?? defaultSettings.activeProvider,
    openaiModel: incoming.openaiModel ?? defaultSettings.openaiModel,
    anthropicModel: incoming.anthropicModel ?? defaultSettings.anthropicModel
  };
};

export async function getRuntimeSettings() {
  const record = await prisma.appConfig.findUnique({
    where: { key: APP_CONFIG_KEY }
  });

  return mergeSettings(record?.value);
}

export async function updateRuntimeSettings(partial: Partial<RuntimeSettings>) {
  const current = await getRuntimeSettings();
  const next = {
    ...current,
    ...partial
  };

  await prisma.appConfig.upsert({
    where: { key: APP_CONFIG_KEY },
    update: { value: next as unknown as Prisma.InputJsonValue },
    create: {
      key: APP_CONFIG_KEY,
      value: next as unknown as Prisma.InputJsonValue
    }
  });

  return next;
}

export async function getProviderModel(provider: ProviderName) {
  const settings = await getRuntimeSettings();

  switch (provider) {
    case 'anthropic':
      return settings.anthropicModel;
    case 'openai':
      return settings.openaiModel;
    case 'stub':
      return 'dev-stub';
  }
}
