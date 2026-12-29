const findUnique = jest.fn();
const upsert = jest.fn();

jest.mock('@/server/db/client', () => ({
  prisma: {
    appConfig: {
      findUnique,
      upsert
    }
  }
}));

describe('appConfig runtime settings', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    delete process.env.DEFAULT_PROVIDER;
    delete process.env.OPENAI_MODEL;
    delete process.env.ANTHROPIC_MODEL;
  });

  it('returns environment-backed defaults when no runtime record exists', async () => {
    process.env.DEFAULT_PROVIDER = 'stub';
    process.env.OPENAI_MODEL = 'gpt-test';
    process.env.ANTHROPIC_MODEL = 'claude-test';
    findUnique.mockResolvedValue(null);

    jest.resetModules();
    const { getRuntimeSettings } = await import('@/server/config/appConfig');

    await expect(getRuntimeSettings()).resolves.toEqual({
      activeProvider: 'stub',
      openaiModel: 'gpt-test',
      anthropicModel: 'claude-test'
    });
  });

  it('falls back to OpenAI for the retired provider', async () => {
    findUnique.mockResolvedValue({
      value: {
        activeProvider: 'local'
      }
    });

    const { getRuntimeSettings } = await import('@/server/config/appConfig');

    await expect(getRuntimeSettings()).resolves.toMatchObject({
      activeProvider: 'openai',
      openaiModel: 'gpt-6.1-sol',
      anthropicModel: 'claude-3-7-sonnet-latest'
    });
  });

  it('upserts partial runtime updates on top of current settings', async () => {
    findUnique.mockResolvedValue({
      value: {
        activeProvider: 'openai',
        openaiModel: 'gpt-old',
        anthropicModel: 'claude-old'
      }
    });

    const { updateRuntimeSettings } = await import('@/server/config/appConfig');
    const settings = await updateRuntimeSettings({
      activeProvider: 'anthropic'
    });

    expect(settings).toEqual({
      activeProvider: 'anthropic',
      openaiModel: 'gpt-old',
      anthropicModel: 'claude-old'
    });
    expect(upsert).toHaveBeenCalledWith({
      where: { key: 'runtime-settings' },
      update: { value: settings },
      create: {
        key: 'runtime-settings',
        value: settings
      }
    });
  });

  it('resolves provider-specific models from runtime settings', async () => {
    findUnique.mockResolvedValue({
      value: {
        openaiModel: 'gpt-runtime',
        anthropicModel: 'claude-runtime'
      }
    });

    const { getProviderModel } = await import('@/server/config/appConfig');

    await expect(getProviderModel('openai')).resolves.toBe('gpt-runtime');
    await expect(getProviderModel('anthropic')).resolves.toBe('claude-runtime');
    await expect(getProviderModel('stub')).resolves.toBe('dev-stub');
  });
});
