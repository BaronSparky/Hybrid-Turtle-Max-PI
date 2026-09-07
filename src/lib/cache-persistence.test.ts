import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ exists: vi.fn(), read: vi.fn() }));
vi.mock('fs', () => ({ default: { existsSync: mocks.exists, readFileSync: mocks.read } }));
import { rehydrateCache } from './cache-persistence';

describe('cache expiry opt-in for accounting metadata', () => {
  const options = { cacheKey: 'test', ttlMs: 60_000, version: '1.0' };
  beforeEach(() => {
    mocks.exists.mockReturnValue(true);
    mocks.read.mockReturnValue(JSON.stringify({ cachedAt: Date.now() - 120_000, ttlMs: 60_000, version: '1.0', data: { value: 27.35 } }));
  });
  it('keeps default expiry behavior for all existing callers', async () => {
    expect(await rehydrateCache(options)).toBeNull();
  });
  it('allows expired metadata only when the caller explicitly opts in', async () => {
    expect((await rehydrateCache(options, { allowExpired: true }))?.data).toEqual({ value: 27.35 });
  });
});