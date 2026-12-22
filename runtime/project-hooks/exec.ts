/** Where a selected checker's executable comes from, shared by the hook and the status summary. */
import { existsSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { resolveExecutable } from './fingerprint.js';
import type { Selection } from './select.js';

/**
 * Python tools often live only in the project's virtual environment, not on PATH. Declared
 * project checks get the same lookup: they usually run the project's own tools.
 */
export function withProjectVenv(root: string, action: Pick<Selection, 'language' | 'subproject'>, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (action.language !== 'python' && action.language !== 'project') return env;
  const bin = process.platform === 'win32' ? 'Scripts' : 'bin';
  const dirs: string[] = [];
  for (let dir = action.subproject; ; dir = dirname(dir)) {
    const candidate = join(root, dir === '.' ? '' : dir, '.venv', bin);
    if (existsSync(candidate) && !dirs.includes(candidate)) dirs.push(candidate);
    if (!dir || dir === '.' || dirname(dir) === dir) break;
  }
  if (!dirs.length) return env;
  const key = 'PATH' in env || !('Path' in env) ? 'PATH' : 'Path';
  return { ...env, [key]: [...dirs, env[key] ?? ''].filter(Boolean).join(delimiter) };
}

/**
 * Resolve a selection's tool in an environment already prepared with `withProjectVenv`.
 * A declared command may name its executable by path (absolute, or relative to its `cwd`);
 * other tools are bare names found on PATH.
 */
export function resolveTool(root: string, action: Pick<Selection, 'tool' | 'subproject'>, env: NodeJS.ProcessEnv): string | undefined {
  if (!action.tool.includes('/') && !action.tool.includes('\\')) return resolveExecutable(action.tool, env);
  const file = isAbsolute(action.tool) ? action.tool : join(root, action.subproject, action.tool);
  try {
    const info = statSync(file);
    return info.isFile() && (process.platform === 'win32' || (info.mode & 0o111) !== 0) ? file : undefined;
  } catch { return undefined; }
}
/** The executable the hook would run for this selection, or undefined when it cannot be found. */
export function selectionExecutable(root: string, action: Selection, env: NodeJS.ProcessEnv): string | undefined {
  return resolveTool(root, action, withProjectVenv(root, action, env));
}

/** What the user can do when a checker is missing. Names the usual fix; installs nothing. */
export function installHint(action: Pick<Selection, 'language' | 'subproject' | 'tool'>): string {
  const where = action.subproject || '.';
  if (action.language === 'python') return `install it in the project's virtual environment (${where}/.venv), for example with \`uv sync\``;
  if (action.language === 'javascript') return `install the dependencies of '${where}' (node_modules)`;
  if (action.language === 'project') return `make \`${action.tool}\` available on PATH for the declared check`;
  return `install \`${action.tool}\``;
}
