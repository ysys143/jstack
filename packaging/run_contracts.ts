#!/usr/bin/env node
/** Build and validate a disposable Git snapshot, preserving the user's index. */
import { createHash } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { buildPackage } from './build.js';
import { runSuitesConcurrent } from '../scripts/run_suites.js';
import { isMain } from '../runtime/entry.js';
import { runProcess } from '../runtime/os.js';
import { integrationModeForPaths } from '../scripts/select_contract_suites.js';

export function initializeSnapshot(runtime: string, env: NodeJS.ProcessEnv, hooks: string): string {
  const git = (args: string[]) => {
    const result = spawnSync('git', ['-c', 'core.hooksPath=' + hooks, ...args], { cwd: runtime, env, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(`Disposable Git command failed: ${result.stderr || result.error?.message}`);
    return result.stdout.trim();
  };
  git(['init', '-q']);
  // Worker copies require stable loose objects. A commit may otherwise launch
  // background maintenance while cpSync is walking this disposable repository.
  git(['config', 'gc.auto', '0']);
  git(['config', 'maintenance.auto', 'false']);
  git(['add', '.']);
  git(['-c', 'user.name=jstack validation', '-c', 'user.email=validation@example.invalid', 'commit', '-qm', 'test: bind disposable runtime snapshot']);
  return git(['rev-parse', 'HEAD']);
}

/** Optional checkers these suites need, provided in a disposable home unless the caller supplies them. */
export const SPECIALIST_SUITES: Readonly<Record<string, string>> = { deck: 'deck', diagram: 'diagram-fonts', hwpx: 'hwpx' };
export const TLC_URL = 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
export const TLC_SHA256 = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';
export interface SuitePreparation { env?: NodeJS.ProcessEnv; unmeasured?: string }
export interface EnvironmentInstaller {
  specialist(feature: string, home: string): Promise<void>;
  tlc(destination: string): Promise<void>;
  statechartNode(env: NodeJS.ProcessEnv): string | undefined;
  java(env: NodeJS.ProcessEnv): boolean;
}
export interface SuiteEnvironments { owners: string[]; home?: string; prepare(label: string): Promise<SuitePreparation | undefined>; cleanup(): Promise<void> }

const typescriptNode = (candidate: string): boolean => {
  const run = spawnSync(candidate, ['--version'], { encoding: 'utf8', windowsHide: true });
  const [major = 0, minor = 0] = (/^v(\d+)\.(\d+)/.exec(run.stdout ?? '') ?? []).slice(1).map(Number);
  return run.status === 0 && ((major === 22 && minor >= 18) || (major === 23 && minor >= 6) || major > 23);
};

/**
 * Installs into the given disposable home only; reads, never changes, Node versions already on this machine.
 * The oldest qualifying nvm Node is preferred because CI runs statechart on Node 22.
 */
export function defaultInstaller(runtime: string, logs: string): EnvironmentInstaller {
  return {
    specialist: (feature, home) => new Promise((resolveSetup, rejectSetup) => {
      const log = openSync(join(logs, `specialist-${feature}.log`), 'w');
      const child = spawn(process.execPath, [join(runtime, 'runtime/specialists.js'), 'setup', feature, '--home', home], { stdio: ['ignore', log, log], windowsHide: true });
      child.on('error', error => { closeSync(log); rejectSetup(error); });
      child.on('close', status => { closeSync(log); if (status === 0) resolveSetup(); else rejectSetup(new Error(`specialists.js setup ${feature} exited ${status}; see specialist-${feature}.log in the evidence folder`)); });
    }),
    tlc: async destination => {
      const response = await fetch(TLC_URL, { signal: AbortSignal.timeout(600_000) });
      if (!response.ok) throw new Error(`download failed with HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer()), actual = createHash('sha256').update(bytes).digest('hex');
      if (actual !== TLC_SHA256) throw new Error(`sha256 ${actual} differs from the pinned ${TLC_SHA256}`);
      writeFileSync(destination, bytes);
    },
    statechartNode: env => {
      const versions = join(env.NVM_DIR ?? join(homedir(), '.nvm'), 'versions/node');
      const installed = existsSync(versions) ? readdirSync(versions).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(version => join(versions, version, 'bin/node')) : [];
      return [process.execPath, ...installed, 'node'].find(candidate => (candidate === 'node' || existsSync(candidate)) && typescriptNode(candidate));
    },
    java: env => spawnSync(env.JAVA || 'java', ['-version'], { windowsHide: true }).status === 0,
  };
}

/**
 * Starts installing the selected suites' optional checkers into one disposable home, once per run.
 * A caller's JSTACK_SPECIALIST_HOME, JSTACK_STATECHART_NODE or TLA2TOOLS is used as given.
 * A failed install makes the suite unmeasured, which fails it; it never skips or passes.
 */
export function suiteEnvironments(selected: string[], env: NodeJS.ProcessEnv, installer: EnvironmentInstaller, quick = false): SuiteEnvironments {
  const owners = (selected.length ? selected : [...Object.keys(SPECIALIST_SUITES), 'statechart'])
    .filter(owner => owner in SPECIALIST_SUITES || (owner === 'statechart' && !quick));
  const features = env.JSTACK_SPECIALIST_HOME ? [] : owners.filter(owner => owner in SPECIALIST_SUITES).map(owner => SPECIALIST_SUITES[owner]!);
  const needsTlc = owners.includes('statechart') && !env.TLA2TOOLS;
  const home = features.length || needsTlc ? mkdtempSync(join(tmpdir(), 'jstack-suite-home-')) : undefined;
  const settle = (name: string, work: () => Promise<void>, started = performance.now()) => Promise.resolve().then(work).then(() => { console.log(`[environment] ${name} ready in ${((performance.now() - started) / 1000).toFixed(1)}s`); return undefined; }, (error: unknown) => error instanceof Error ? error.message : String(error));
  // uv shares one Python and cache directory per home, so specialist setups run one after another.
  const installs = new Map<string, Promise<string | undefined>>();
  let chain: Promise<unknown> = Promise.resolve();
  for (const feature of features) {
    const result = chain.then(() => settle(feature, () => installer.specialist(feature, home!)));
    installs.set(feature, result); chain = result;
  }
  const jar = needsTlc ? join(home!, 'tla2tools.jar') : env.TLA2TOOLS;
  const tlc = needsTlc ? settle('tla2tools.jar', () => installer.tlc(jar!)) : Promise.resolve(undefined);
  return {
    owners, home,
    async prepare(label) {
      const owner = label.replace(/^skills\//, '');
      if (!owners.includes(owner)) return undefined;
      if (owner !== 'statechart') {
        if (env.JSTACK_SPECIALIST_HOME) return {};
        const feature = SPECIALIST_SUITES[owner]!, failure = await installs.get(feature);
        return failure ? { unmeasured: `the ${feature} optional environment is missing; installing it into the disposable home failed: ${failure}` } : { env: { JSTACK_SPECIALIST_HOME: home } };
      }
      const node = env.JSTACK_STATECHART_NODE || installer.statechartNode(env);
      if (!node) return { unmeasured: `no Node 22.18+ was found to run TypeScript directly (this Node is ${process.version}); set JSTACK_STATECHART_NODE` };
      if (!installer.java(env)) return { unmeasured: `java does not run (${env.JAVA || 'java'}); TLC needs Java 11 or later` };
      const failure = await tlc;
      if (failure) return { unmeasured: `tla2tools.jar 1.7.4 is missing; downloading it into the disposable home failed: ${failure}` };
      return { env: { JSTACK_STATECHART_NODE: node, TLA2TOOLS: jar } };
    },
    async cleanup() {
      await Promise.all([...installs.values(), tlc]);
      if (home) await rm(home, { recursive: true, force: true });
    },
  };
}

export interface ContractOptions { source: string; selected?: string[]; output?: string; planFile?: string; timingHistory?: string; quick?: boolean; followup?: boolean; deletion?: boolean }

/** A plan controls scope only when it is bound to the clean checkout being built. */
export function selectionFromPlan(plan: unknown, checkout: { head: string; tree: string; clean: boolean }): { selected: string[]; reason: string } {
  const value = plan as Record<string, unknown> | null;
  if (!value || value.schemaVersion !== 1 || !['shadow', 'enforce'].includes(String(value.mode)) ||
      !['full', 'scoped'].includes(String(value.scope)) || !['full', 'selected'].includes(String(value.execution)) ||
      !Array.isArray(value.selectedSuites) || (value.selectedSuites.length === 0 && !(value.scope === 'full' && value.execution === 'full')) ||
      value.selectedSuites.some(label => typeof label !== 'string' || !/^(?:[a-z0-9]+(?:-[a-z0-9]+)*|tests\/test_[a-z0-9_]+\.py)$/.test(label)) ||
      new Set(value.selectedSuites).size !== value.selectedSuites.length) throw new Error('Invalid contract selection plan');
  if (value.mode === 'shadow' && value.execution !== 'full') throw new Error('Shadow plan cannot select execution');
  if (value.execution === 'selected' && value.scope !== 'scoped') throw new Error('Selected execution needs a scoped plan');
  if (!checkout.clean || value.headCommit !== checkout.head || value.headTree !== checkout.tree) return { selected: [], reason: 'Plan does not match a clean checkout; running all contracts' };
  if (value.mode === 'shadow' || value.execution === 'full') return { selected: [], reason: value.mode === 'shadow' ? 'Shadow selection; running all contracts' : 'Planner requested full coverage' };
  return { selected: value.selectedSuites as string[], reason: 'Enforced selection bound to checkout' };
}

export function parseContractArgs(argv: string[]): Omit<ContractOptions, 'source'> {
  const result: Omit<ContractOptions, 'source'> = { selected: [] };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--quick') { result.quick = true; continue; }
    if (flag === '--followup') { result.followup = true; continue; }
    if (flag === '--deletion') { result.deletion = true; continue; }
    if (['--output', '--plan', '--timing-history'].includes(flag)) {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
      if (flag === '--output') result.output = value;
      else if (flag === '--plan') result.planFile = value;
      else result.timingHistory = value;
    } else if (flag.startsWith('--')) throw new Error(`Unknown contract option: ${flag}`);
    else result.selected!.push(flag);
  }
  if (result.planFile && result.selected!.length) throw new Error('Do not combine a selection plan with explicit suites');
  if (result.followup && (!result.quick || !result.planFile)) throw new Error('--followup requires --quick and --plan');
  if (result.deletion && result.quick) throw new Error('--deletion cannot be combined with --quick; quick contracts omit deletion controls');
  return result;
}
/** A git call that waits for nothing it cannot get: a hung child fails the run with its name instead of stalling it. */
export const GIT_BLOB_TIMEOUT_MS = 60_000;
/**
 * Copy one immutable blob from the source repository into the disposable snapshot. The blob goes through a
 * temporary file, so no child waits for standard input to close, and every git call has a deadline. Once a run
 * stopped here for 54 minutes with `git hash-object --stdin` waiting for input that never ended; it did not
 * repeat in later runs, so the cause is unknown and the hang is bounded rather than explained.
 */
export function copyFrozenBlob(blob: string, source: string, runtime: string, env: NodeJS.ProcessEnv, timeout = GIT_BLOB_TIMEOUT_MS): void {
  const git = (args: string[], cwd: string, extra: { maxBuffer?: number } = {}) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'buffer', stdio: ['ignore', 'pipe', 'pipe'], timeout, windowsHide: true, ...extra });
    if (result.error && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') throw new Error(`git ${args[0]} timed out after ${timeout} ms while copying frozen reference blob ${blob}`);
    return result;
  };
  if (git(['cat-file', '-e', blob], runtime).status === 0) return;
  const original = git(['cat-file', 'blob', blob], source, { maxBuffer: 64 * 1024 * 1024 });
  if (original.status !== 0) throw new Error(`Frozen reference blob is unavailable: ${blob}`);
  const directory = mkdtempSync(join(tmpdir(), 'frozen-blob-'));
  try {
    const file = join(directory, 'blob');
    writeFileSync(file, original.stdout);
    const copied = git(['hash-object', '-w', file], runtime);
    if (copied.status !== 0 || !copied.stdout.toString('utf8').trim().startsWith(blob)) throw new Error(`Frozen reference blob copy failed: ${blob}`);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

export async function runContracts(options: ContractOptions): Promise<number> {
  const source = resolve(options.source);
  let selected = options.selected ?? [], selectionPlan: unknown, selectionReason = selected.length ? 'Explicit suites' : 'Full coverage';
  if (options.planFile) {
    if (selected.length) throw new Error('Do not combine a selection plan with explicit suites');
    const bytes = readFileSync(options.planFile);
    if (bytes.length > 1024 * 1024) throw new Error('Contract selection plan exceeds 1 MiB');
    selectionPlan = JSON.parse(bytes.toString('utf8'));
    const git = (args: string[]) => {
      const result = spawnSync('git', args, { cwd: source, encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) throw new Error('Cannot bind contract selection to source Git tree');
      return result.stdout.trim();
    };
    const selection = selectionFromPlan(selectionPlan, { head: git(['rev-parse', 'HEAD']), tree: git(['rev-parse', 'HEAD^{tree}']), clean: git(['status', '--porcelain', '--untracked-files=all']) === '' });
    selected = selection.selected; selectionReason = selection.reason;
    if (options.quick) {
      const value = selectionPlan as Record<string, unknown>;
      if (selection.reason === 'Plan does not match a clean checkout; running all contracts' ||
          !Array.isArray(value.changedPaths) || !value.changedPaths.every(path => typeof path === 'string') ||
          (!options.followup && (value.integrationMode !== 'quick' || integrationModeForPaths(value.changedPaths as string[]) !== 'quick')) ||
          !Array.isArray(value.quickSuites) || value.quickSuites.length === 0 ||
          value.quickSuites.some(label => typeof label !== 'string' || !/^(?:[a-z0-9]+(?:-[a-z0-9]+)*|tests\/test_[a-z0-9_]+\.py)$/.test(label)) ||
          new Set(value.quickSuites).size !== value.quickSuites.length ||
          value.quickSuites.some(label => !(value.selectedSuites as string[]).includes(label))) {
        throw new Error('Quick contracts require a matching, classified change plan');
      }
      selected = value.quickSuites as string[];
      selectionReason = `Quick owner and host selection (${selected.length} suites)`;
    }
  }
  const root = options.output ? resolve(options.output) : mkdtempSync(join(tmpdir(), 'jstack-contracts-node-'));
  if (options.output) mkdirSync(root, { recursive: false });
  console.log(`Contract evidence: ${root}`);
  console.log(`${options.quick ? 'Quick contracts (deletion controls omitted)' : options.deletion ? 'Full contracts with deletion controls' : 'Contracts without deletion controls (pass --deletion to run them)'}: ${selectionReason}`);
  if (selectionPlan) writeFileSync(join(root, 'selection-plan.json'), JSON.stringify(selectionPlan, null, 2) + '\n');
  const built = await buildPackage(source, join(root, 'package')), runtime = join(root, 'jstack');
  cpSync(join(root, 'package/payload'), runtime, { recursive: true });
  const lookup = spawnSync('git', ['rev-parse', '--git-path', 'index'], { cwd: source, encoding: 'utf8' });
  if (lookup.status !== 0) throw new Error('Cannot locate source Git index');
  const indexPath = resolve(source, lookup.stdout.trim());
  const indexHash = () => existsSync(indexPath) ? createHash('sha256').update(readFileSync(indexPath)).digest('hex') : null;
  const before = indexHash();
  const env: NodeJS.ProcessEnv = { ...process.env, JSTACK_RUNTIME_ROOT: runtime, JSTACK_SUITE_EVIDENCE_DIR: join(root, 'suites'), JSTACK_PACKAGE_ROOT: join(root, 'package') };
  // Deletion controls are opt-in: they multiply owning-suite work and only guard
  // against contracts that no longer depend on the instructions they cover.
  // The environment is set explicitly so an inherited value cannot change the mode.
  if (options.quick) env.JSTACK_QUICK_CONTRACTS = '1';
  else delete env.JSTACK_QUICK_CONTRACTS;
  if (options.deletion) delete env.JSTACK_SKIP_DELETION;
  else env.JSTACK_SKIP_DELETION = '1';
  // Inherited Git overrides must not redirect disposable operations to the source index.
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  let code = 2, head: string | null = null, failure: string | undefined;
  let environments: SuiteEnvironments | undefined;
  try {
    head = initializeSnapshot(runtime, env, join(root, 'empty-hooks'));
    // Frozen reference headers can point to older blobs outside the current tree.
    // Copy only those immutable objects; never borrow or modify the source index.
    const frozenBlobs = new Set<string>();
    const scanReferences = (directory: string) => { for (const entry of readdirSync(directory, {withFileTypes:true})) { const path=join(directory,entry.name); if(entry.isDirectory()&&!['.git','node_modules','repos'].includes(entry.name))scanReferences(path); else if(entry.isFile()&&entry.name.endsWith('.lines')) { const match=/^# blob:\s*([0-9a-f]{7,40})\b/m.exec(readFileSync(path,'utf8')); if(match)frozenBlobs.add(match[1]); } } };
    scanReferences(runtime);
    for(const blob of frozenBlobs)copyFrozenBlob(blob,source,runtime,env);
    // Start the optional checkers first so their downloads overlap the locked npm installs below.
    environments = suiteEnvironments(selected, env, defaultInstaller(runtime, root), options.quick);
    if (!selected.length || selected.includes('dashboard')) {
      const dependencyRoot = join(root, 'dashboard-build-environment'); mkdirSync(dependencyRoot);
      for (const file of ['package.json', 'package-lock.json']) cpSync(join(runtime, 'skills/dashboard', file), join(dependencyRoot, file));
      const result = runProcess('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dependencyRoot, env, maxBuffer: 16 * 1024 * 1024 });
      writeFileSync(join(root, 'dashboard-dependencies.log'), (result.stdout ?? '') + (result.stderr ?? ''));
      if (result.status !== 0) throw new Error('Disposable dashboard dependency installation failed');
      env.JSTACK_DASHBOARD_DEPENDENCIES = join(dependencyRoot, 'node_modules');
    }
    // The pinned statechart upstream tests need fast-check; install its locked copy here, never in the source tree.
    if (!options.quick && (!selected.length || selected.includes('statechart'))) {
      const dependencyRoot = join(root, 'statechart-test-environment'); mkdirSync(dependencyRoot);
      for (const file of ['package.json', 'package-lock.json']) cpSync(join(runtime, 'skills/statechart/tests/environment', file), join(dependencyRoot, file));
      const result = runProcess('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dependencyRoot, env, maxBuffer: 16 * 1024 * 1024 });
      writeFileSync(join(root, 'statechart-dependencies.log'), (result.stdout ?? '') + (result.stderr ?? ''));
      if (result.status !== 0) throw new Error('Disposable statechart test dependency installation failed');
      env.JSTACK_STATECHART_DEPENDENCIES = join(dependencyRoot, 'node_modules');
    }
    if (!selected.length || selected.some(label => /test_repack\.(?:py|js)$/.test(label))) {
      const dependencyRoot = join(root, 'contributor-build-environment'); mkdirSync(dependencyRoot);
      for (const file of ['package.json', 'package-lock.json']) cpSync(join(source, file), join(dependencyRoot, file));
      const result = runProcess('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dependencyRoot, env, maxBuffer: 16 * 1024 * 1024 });
      writeFileSync(join(root, 'contributor-dependencies.log'), (result.stdout ?? '') + (result.stderr ?? ''));
      if (result.status !== 0) throw new Error('Disposable contributor dependency installation failed');
      env.JSTACK_BUILD_DEPENDENCIES = join(dependencyRoot, 'node_modules');
    }
    code = await runSuitesConcurrent({ root: runtime, selected, evidence: env.JSTACK_SUITE_EVIDENCE_DIR, env, inputFingerprint: built.sourceSha256, timingHistory: options.timingHistory, deferFloorParity: !options.deletion, prepare: environments.prepare });
  } catch (error) { failure = String(error); console.error(failure); }
  finally {
    // The disposable home holds only downloaded checkers; evidence and logs stay under the output folder.
    try { await environments?.cleanup(); }
    catch (error) { code = 2; failure = `Disposable suite home cleanup failed: ${String(error)}`; console.error(failure); }
    const preserved = before === indexHash();
    if (!preserved) code = 2;
    writeFileSync(join(root, 'summary.json'), JSON.stringify({ schemaVersion: 2, package: built, skills: selected, selectionReason, validationMode: options.quick ? options.followup ? 'quick-followup' : 'quick' : options.deletion ? 'full' : 'full-no-deletion', exitCode: code, sourceIndexPreserved: preserved, deletionSkipped: env.JSTACK_SKIP_DELETION === '1', nodeVersion: process.version, platform: process.platform, architecture: process.arch, runtimeGitHead: head, failure }, null, 2) + '\n');
  }
  return code;
}
export async function main(argv = process.argv.slice(2)): Promise<number> {
  return runContracts({ source: resolve(dirname(fileURLToPath(import.meta.url)), '../..'), ...parseContractArgs(argv) });
}
if (isMain(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(error => { console.error(String(error)); process.exitCode = 2; });
