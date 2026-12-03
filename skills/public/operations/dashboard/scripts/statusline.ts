#!/usr/bin/env node

/**
 * Claude Dashboard Status Line
 * Displays model info, context usage, rate limits, and more
 * @handbook 2.2-import-order
 * @handbook 4.6-config-caching
 * @handbook 6.1-hierarchical-defense
 */

import { readFile, stat } from 'fs/promises';
import { join } from 'path';
import { homedir } from 'os';

import type { StdinInput, Config, WidgetContext, UsageLimits } from './types.js';
import { DEFAULT_CONFIG, parsePreset } from './types.js';
import { COLORS, colorize, setTheme, setSeparatorStyle } from './utils/colors.js';
import { ICON } from './utils/emoji.js';
import { fetchUsageLimits } from './utils/api-client.js';
import { getTranslations } from './utils/i18n.js';
import { formatOutput, getLines } from './widgets/index.js';

// The plugin's own config, not one of Claude Code's files, so it deliberately
// stays on homedir() rather than following CLAUDE_CONFIG_DIR: setup writes it to
// ~/.claude unconditionally, and relocating the read would silently reset an
// existing multi-account user's dashboard to DEFAULT_CONFIG.
const CONFIG_PATH = join(homedir(), '.claude', 'claude-dashboard.local.json');

const AGY_CONFIG_PATH = join(process.env.JSTACK_AGY_STATUSLINE_DIR ?? join(homedir(), '.gemini', 'antigravity-cli'), 'claude-dashboard.local.json');
const AGY_DEFAULT: Config = { ...DEFAULT_CONFIG, displayMode: 'custom', lines: [['model', 'context', 'version'], ['antigravityUsage']] };
const AGY_WIDGETS = new Set(['model', 'context', 'version', 'antigravityUsage', 'antigravityUsageAll', 'cacheHit', 'tokenBreakdown']);

/**
 * Cached config with mtime-based invalidation
 */
let configCache: {
  path: string;
  config: Config;
  mtime: number;
} | null = null;

/**
 * Read and parse stdin JSON
 */
async function readStdin(): Promise<StdinInput | null> {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.from(chunk));
    }
    const content = Buffer.concat(chunks).toString('utf-8');
    return JSON.parse(content) as StdinInput;
  } catch {
    return null;
  }
}

/**
 * Load user configuration with mtime-based cache and migration support
 */
async function loadConfig(path: string, defaults: Config): Promise<Config> {
  try {
    // Check mtime for cache invalidation
    const fileStat = await stat(path);
    const mtime = fileStat.mtimeMs;

    // Return cached if mtime matches
    if (configCache?.path === path && configCache.mtime === mtime) {
      return configCache.config;
    }

    const content = await readFile(path, 'utf-8');
    const userConfig = JSON.parse(content);

    // Migrate old config format (add displayMode if missing)
    const config: Config = {
      ...defaults,
      ...userConfig,
    };

    // Apply preset shorthand if configured
    if (config.preset) {
      const lines = parsePreset(config.preset);
      if (lines.length > 0) {
        config.displayMode = 'custom';
        config.lines = lines;
      }
    }

    // Cache result
    configCache = { path, config, mtime };
    return config;
  } catch {
    return defaults;
  }
}

/**
 * Convert a single stdin rate limit window (epoch seconds) to UsageLimits field format (ISO string).
 */
function convertStdinLimit(window: { used_percentage: number; resets_at: number }) {
  return {
    utilization: window.used_percentage,
    resets_at: new Date(window.resets_at * 1000).toISOString(),
  };
}

/**
 * Convert stdin rate_limits (Unix epoch seconds) to UsageLimits format (ISO string).
 * Returns null when stdin doesn't provide rate_limits (before first API response or older Claude Code).
 */
function parseStdinRateLimits(stdin: StdinInput): UsageLimits | null {
  const rl = stdin.rate_limits;
  if (!rl) return null;

  return {
    five_hour: rl.five_hour ? convertStdinLimit(rl.five_hour) : null,
    seven_day: rl.seven_day ? convertStdinLimit(rl.seven_day) : null,
    seven_day_sonnet: null, // Not available in stdin
    seven_day_fable: null, // Not available in stdin
  };
}

/**
 * Main entry point
 */
async function main(): Promise<void> {
  const stdin = await readStdin();
  if (!stdin) {
    console.log(process.env.JSTACK_AGY_STATUSLINE_DIR ? 'AGY --' : colorize(ICON.warning, COLORS.yellow));
    return;
  }
  const agy = stdin.product === 'antigravity';
  const config = { ...await loadConfig(agy ? AGY_CONFIG_PATH : CONFIG_PATH, agy ? AGY_DEFAULT : DEFAULT_CONFIG) };
  if (agy) {
    const lines = getLines(config).map(line => line.filter(widget => AGY_WIDGETS.has(widget))).filter(line => line.length > 0);
    config.displayMode = 'custom';
    config.lines = lines.length ? lines : AGY_DEFAULT.lines;
  }

  // Initialize theme and separator
  setTheme(config.theme);
  setSeparatorStyle(config.separator);

  // Get translations
  const translations = getTranslations(config);

  // Build rate limits: prefer stdin, fallback to API
  const stdinLimits = agy ? null : parseStdinRateLimits(stdin);
  let rateLimits: UsageLimits | null;

  if (agy) {
    rateLimits = null;
  } else if (!stdinLimits) {
    // Stdin rate_limits not yet available — full API fallback
    rateLimits = await fetchUsageLimits(config.cache.ttlSeconds);
  } else if (config.plan === 'max') {
    // Hybrid: stdin for 5h/7d, API only for seven_day_sonnet + seven_day_fable
    const apiLimits = await fetchUsageLimits(config.cache.ttlSeconds);
    rateLimits = {
      ...stdinLimits,
      seven_day_sonnet: apiLimits?.seven_day_sonnet ?? null,
      seven_day_fable: apiLimits?.seven_day_fable ?? null,
    };
  } else {
    rateLimits = stdinLimits;
  }

  // Create widget context
  const ctx: WidgetContext = {
    stdin,
    config,
    translations,
    rateLimits,
  };

  // Format output using widget system
  const output = await formatOutput(ctx);

  console.log(agy ? output.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u20E3]/gu, '') : output);
}

// Run
main().catch(() => {
  console.log(process.env.JSTACK_AGY_STATUSLINE_DIR ? 'AGY --' : colorize(ICON.warning, COLORS.yellow));
});
