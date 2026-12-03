/** Read AGY quota through the installed native CLI. */
import { execFile } from 'node:child_process';
import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { NEGATIVE_CACHE_SECONDS, type AntigravityUsageLimits } from '../types.js';
import { fileCachePath, loadFileCache, saveFileCache } from './file-cache.js';
import { hashToken } from './hash.js';
import { parseAgyUsageJson } from './antigravity-quota.js';

const inFlight = new Map<string, Promise<AntigravityUsageLimits | null>>();
const USAGE_TIMEOUT_MS = 15_000;

async function findAgy(): Promise<string | null> {
  const name = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const searchPath = Object.entries(process.env).find(([key]) => key.toLowerCase() === 'path')?.[1] ?? '';
  const dirs = [...searchPath.split(delimiter).filter(Boolean), join(homedir(), '.local', 'bin')];
  for (const dir of dirs) {
    try {
      const path = await realpath(join(dir, name));
      const info = await stat(path);
      if (!info.isFile()) continue;
      if (process.platform !== 'win32') await access(path, constants.X_OK);
      return path;
    } catch { /* Continue with the next PATH entry. */ }
  }
  return null;
}

export async function isAntigravityInstalled(): Promise<boolean> {
  return (await findAgy()) !== null;
}

function readUsage(path: string): Promise<AntigravityUsageLimits | null> {
  return new Promise(resolve => {
    execFile(path, ['usage', '--json'], { timeout: USAGE_TIMEOUT_MS, maxBuffer: 512 * 1024, windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
      if (error) { resolve(null); return; }
      try { resolve(parseAgyUsageJson(JSON.parse(stdout))); }
      catch { resolve(null); }
    });
  });
}

async function loadUsage(path: string, key: string, ttlSeconds: number): Promise<AntigravityUsageLimits | null> {
  const cache = fileCachePath('antigravity-usage-cli-v1-' + key + '.json');
  const failed = fileCachePath('antigravity-usage-cli-v1-error-' + key + '.json');
  const cached = await loadFileCache<AntigravityUsageLimits>(cache, ttlSeconds);
  if (cached) return cached.data;
  if (await loadFileCache<boolean>(failed, NEGATIVE_CACHE_SECONDS)) return null;
  const usage = await readUsage(path);
  if (usage) await saveFileCache(cache, usage);
  else await saveFileCache(failed, true);
  return usage;
}

export async function fetchAntigravityUsage(ttlSeconds = 60): Promise<AntigravityUsageLimits | null> {
  const path = await findAgy();
  if (!path) return null;
  const home = homedir();
  // Changes to either the CLI installation or the local profile settings invalidate the cache.
  const [binary, settings] = await Promise.all([
    stat(path).catch(() => null),
    stat(join(home, '.gemini', 'antigravity-cli', 'settings.json')).catch(() => null),
  ]);
  const key = hashToken(JSON.stringify([home, path, binary?.mtimeMs, settings?.mtimeMs]));
  const active = inFlight.get(key);
  if (active) return active;
  const pending = loadUsage(path, key, ttlSeconds).finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}
