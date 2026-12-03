import { beforeEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import type { AntigravityUsageLimits } from '../types.js';

const mocks = vi.hoisted(() => ({
  execFile: vi.fn(),
  realpath: vi.fn(),
  stat: vi.fn(),
  fileCache: new Map<string, unknown>(),
  home: '/probe-home',
}));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));
vi.mock('node:fs/promises', () => ({ access: vi.fn(), realpath: mocks.realpath, stat: mocks.stat }));
vi.mock('node:os', () => ({ homedir: () => mocks.home }));
vi.mock('../utils/file-cache.js', () => ({
  fileCachePath: (name: string) => name,
  loadFileCache: async (file: string) => mocks.fileCache.has(file) ? { data: mocks.fileCache.get(file) } : null,
  saveFileCache: async (file: string, value: unknown) => { mocks.fileCache.set(file, value); },
}));

import { fetchAntigravityUsage, isAntigravityInstalled } from '../utils/antigravity-client.js';
import { parseAgyUsageJson } from '../utils/antigravity-quota.js';

const payload = { command: { data: {
  groups: [
    { name: 'Gemini Models', buckets: [
      { window: '5h', remaining_fraction: 0.88, reset_time: '2030-12-01T06:00:00Z' },
      { window: 'weekly', remaining_fraction: 0.65, reset_time: '2030-12-06T00:00:00Z' },
    ] },
    { name: 'Claude and GPT models', buckets: [
      { window: '5h', remaining_fraction: 0, reset_time: '1970-01-01T00:00:00Z' },
      { window: 'weekly', remaining_fraction: 1 },
    ] },
  ],
} } };
const executable = join('/test binaries', process.platform === 'win32' ? 'agy.exe' : 'agy');

beforeEach(() => {
  mocks.fileCache.clear();
  mocks.home = '/probe-home';
  mocks.execFile.mockReset();
  mocks.realpath.mockResolvedValue(executable);
  mocks.stat.mockResolvedValue({ isFile: () => true, mtimeMs: 1 });
});

describe('Antigravity native CLI quota', () => {
  it('maps AGY groups and windows and preserves exhausted quota', () => {
    const limits = parseAgyUsageJson(payload);
    expect(limits?.groups.map(group => [group.label, group.fiveHour?.usedPercent, group.weekly?.usedPercent]))
      .toEqual([['Gemini', 12, 35], ['Claude', 100, 0]]);
    expect(limits?.groups[0].fiveHour?.resetAt).toBe('2030-12-01T06:00:00.000Z');
    expect(limits?.groups[1].fiveHour?.resetAt).toBeNull();
    expect(limits?.buckets.map(bucket => bucket.label)).toEqual(['Gemini 5h', 'Gemini 7d', 'Claude 5h', 'Claude 7d']);
  });

  it('keeps missing or invalid buckets distinct from exhausted quota', () => {
    const limits = parseAgyUsageJson({ command: { data: { groups: [{ name: 'Gemini Models', buckets: [
      { id: 'gemini-5h', remaining_fraction: -1 },
      { id: 'gemini-weekly', disabled: true, remaining_fraction: 1 },
    ] }] } } });
    expect(limits?.buckets.map(bucket => bucket.usedPercent)).toEqual([null, null, null, null]);
    expect(parseAgyUsageJson({ command: { data: { groups: [{ name: 'Unknown group', buckets: [] }] } } })).toBeNull();
  });

  it('uses bounded, shell-free CLI argv and shares cache across callers', async () => {
    mocks.execFile.mockImplementation((_path, _args, _options, callback) => callback(null, JSON.stringify(payload)));
    const results = await Promise.all([fetchAntigravityUsage(), fetchAntigravityUsage()]);
    expect(results[0]?.groups[0].fiveHour?.usedPercent).toBe(12);
    expect(results[0]).toEqual(results[1] as AntigravityUsageLimits);
    expect(mocks.execFile).toHaveBeenCalledTimes(1);
    expect(mocks.execFile).toHaveBeenCalledWith(executable, ['usage', '--json'],
      expect.objectContaining({ timeout: 15_000, windowsHide: true }), expect.any(Function));
    expect(await fetchAntigravityUsage()).toEqual(results[0]);
    expect(mocks.execFile).toHaveBeenCalledTimes(1);
    mocks.home = '/other-profile';
    await fetchAntigravityUsage();
    expect(mocks.execFile).toHaveBeenCalledTimes(2);
  });

  it.each(['nonzero', 'malformed'])('negative-caches %s CLI responses', async kind => {
    mocks.execFile.mockImplementation((_path, _args, _options, callback) => {
      if (kind === 'nonzero') callback(new Error('not authenticated'), '');
      else callback(null, '{bad json');
    });
    expect(await fetchAntigravityUsage()).toBeNull();
    expect(await fetchAntigravityUsage()).toBeNull();
    expect(mocks.execFile).toHaveBeenCalledTimes(1);
  });

  it('does not call the CLI when the executable cannot be resolved', async () => {
    mocks.realpath.mockRejectedValueOnce(new Error('missing')).mockRejectedValue(new Error('missing'));
    expect(await isAntigravityInstalled()).toBe(false);
    expect(await fetchAntigravityUsage()).toBeNull();
    expect(mocks.execFile).not.toHaveBeenCalled();
  });
});
