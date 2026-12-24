import { createHash, randomUUID } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { AGY_ID, CLAUDE_ID, CODEX_ID, DEVIN_ID, MARKETPLACE, OPTIONAL_HOSTS, command, hostMissing, hostIsStopped, listPlugins, locations, requestedHosts, jstackRows } from './hosts.js';
import type { Host, HostOptions, PluginRow } from './hosts.js';

export interface LifecycleOptions extends HostOptions { sourceRoot?: string; version?: string; from?: string }
interface Deployment { version: string; digest: string; target: string; pluginId: string; previous?: string }
interface Receipt { schemaVersion: 1; hosts: Partial<Record<Host, Deployment>> }
export interface HostState { host: Host; installed: boolean; discovered: boolean; version?: string; digest?: string; hookTrust: 'not-verified'; restartRequired: boolean; restoredPluginId?: string; skipped?: 'not-installed' | 'signed-out'; error?: string }
export interface LifecycleResult { ok: boolean; hosts: HostState[]; recoveryRequired?: string[] }
interface Snapshot { version: string; digest: string; root: string }
const RECEIPT = 'installation.json';
const owner = () => ({ pid: process.pid, hostname: hostname(), startedAt: new Date().toISOString() });
const AGY_MANIFEST = '.antigravity-plugin/plugin.json';
const DEVIN_MANIFEST = '.devin-plugin/plugin.json';
const pluginId = (host: Host): string => ({ claude: CLAUDE_ID, codex: CODEX_ID, agy: AGY_ID, devin: DEVIN_ID })[host];

function json(path: string): any { return JSON.parse(readFileSync(path, 'utf8')); }
function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, path);
}

/** Running a bundled Python script writes these beside it; no bundle ships them, so they are not a user's edit. */
const bytecode = (name: string) => name === '__pycache__' || /\.py[co]$/.test(name);

/** Hash relative names and bytes; links and special files are never installer input. */
export function treeDigest(root: string): string {
  const hash = createHash('sha256');
  function walk(path: string) {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error(`Symlinks are not supported: ${path}`);
    if (stat.isDirectory()) for (const entry of readdirSync(path).filter(name => !bytecode(name)).sort()) walk(join(path, entry));
    else if (stat.isFile()) {
      hash.update(relative(root, path).split(sep).join('/')); hash.update('\0');
      hash.update(readFileSync(path)); hash.update('\0');
    } else throw new Error(`Unsupported package entry: ${path}`);
  }
  walk(root);
  return hash.digest('hex');
}

function safeVersion(value: string): string {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value)) throw new Error(`Invalid version: ${value}`);
  return value;
}
function receipt(options: LifecycleOptions): Receipt {
  const path = join(locations(options).root, RECEIPT);
  if (!existsSync(path)) return { schemaVersion: 1, hosts: {} };
  const value = json(path);
  if (value.schemaVersion !== 1 || !value.hosts || typeof value.hosts !== 'object') throw new Error('Unsupported installation receipt');
  return value;
}
function save(options: LifecycleOptions, value: Receipt) { writeJson(join(locations(options).root, RECEIPT), value); }

function lock<T>(options: LifecycleOptions, run: () => T): T {
  const root = locations(options).root;
  noLinkedAncestors(root, locations(options).home);
  for (const name of ['versions', 'version-receipts', 'transactions', 'installation.json', 'marketplace', 'install.lock', 'recovery.lock']) noLinkedAncestors(join(root, name), root);
  mkdirSync(root, { recursive: true });
  if (existsSync(join(root, 'recovery.lock'))) throw new Error('Another recovery operation is active; preserve its lock');
  const pending = pendingTransactions(options);
  if (pending.length) throw new Error(`An interrupted transaction requires inspection before another mutation: ${pending.join(', ')}`);
  const path = join(root, 'install.lock');
  try { mkdirSync(path); } catch { throw new Error(`Another lifecycle operation is active, or a previous operation was interrupted: ${path}. Inspect its journal before removing the lock.`); }
  writeJson(join(path, 'owner.json'), owner());
  try {
    if (existsSync(join(root, 'recovery.lock'))) throw new Error('Recovery acquired the lifecycle guard; retry later');
    return run();
  } finally { rmSync(path, { recursive: true, force: true }); }
}

function pendingTransactions(options: LifecycleOptions): string[] {
  const root = join(locations(options).root, 'transactions');
  if (!existsSync(root)) return [];
  return readdirSync(root).filter(name => name.endsWith('.json')).map(name => join(root, name))
    .filter(path => !['committed', 'rolled-back'].includes(json(path).status));
}

function stage(options: LifecycleOptions): Snapshot {
  if (!options.sourceRoot) throw new Error('sourceRoot is required for install/update');
  const source = resolve(options.sourceRoot);
  const claude = json(join(source, '.claude-plugin/plugin.json'));
  const codex = json(join(source, '.codex-plugin/plugin.json'));
  const version = safeVersion(claude.version);
  if (claude.name !== 'jstack' || codex.name !== 'jstack' || codex.version !== version) throw new Error('The bundle must contain matching jstack manifests for both hosts');
  if (existsSync(join(source, AGY_MANIFEST))) requireAgyManifest(source, version);
  if (existsSync(join(source, DEVIN_MANIFEST))) requireDevinManifest(source, version);
  if (options.version && options.version !== version) throw new Error('Requested version differs from bundled version');
  const digest = treeDigest(source);
  const root = join(locations(options).root, 'versions', version);
  if (existsSync(root)) {
    if (treeDigest(root) !== digest) throw new Error(`Immutable version ${version} already exists with different bytes`);
  } else {
    mkdirSync(dirname(root), { recursive: true });
    const temp = `${root}.${randomUUID()}.tmp`;
    try { cpSync(source, temp, { recursive: true, errorOnExist: true, force: false });
      if (treeDigest(temp) !== digest) throw new Error('Bundle changed while copying');
      renameSync(temp, root);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }
  const evidence = join(locations(options).root, 'version-receipts', `${version}.json`);
  if (existsSync(evidence) && json(evidence).digest !== digest) throw new Error(`Retained version ${version} differs from its receipt`);
  writeJson(evidence, { version, digest });
  return { root, digest, version };
}

function retained(options: LifecycleOptions, version: string): Snapshot {
  const root = join(locations(options).root, 'versions', safeVersion(version));
  noLinkedAncestors(root, locations(options).root);
  noLinkedAncestors(join(locations(options).root, 'version-receipts', version + '.json'), locations(options).root);
  const digest = treeDigest(root);
  const evidence = json(join(locations(options).root, 'version-receipts', `${version}.json`));
  if (evidence.version !== version || evidence.digest !== digest) throw new Error('Retained package bytes differ from their installation receipt');
  const manifest = json(join(root, '.claude-plugin/plugin.json'));
  if (manifest.version !== version || manifest.name !== 'jstack') throw new Error('Retained package identity mismatch');
  return { root, version, digest };
}
function target(options: LifecycleOptions, host: Host): string {
  if (host === 'agy') return join(locations(options).agy, 'plugins', AGY_ID);
  return join(locations(options).root, 'marketplace', 'plugins', host, 'jstack');
}
function ensureOwned(options: LifecycleOptions, host: Host, deployment?: Deployment) {
  const path = target(options, host);
  noLinkedAncestors(path, host === 'agy' ? locations(options).home : locations(options).root);
  if (deployment && resolve(deployment.target) !== resolve(path)) throw new Error(`${host}: configured home differs from installation receipt`);
  if (existsSync(path)) {
    if (!deployment) throw new Error(`${host}: existing unowned path preserved: ${path}`);
    if (treeDigest(path) !== deployment.digest) throw new Error(`${host}: managed files were modified; preserved ${path}`);
  } else if (deployment) throw new Error(`${host}: managed installation is missing; inspect doctor output`);
}
function requireAgyManifest(root: string, version: string): void {
  if (!existsSync(join(root, AGY_MANIFEST))) throw new Error('This bundle predates AGY support');
  const manifest = json(join(root, AGY_MANIFEST));
  if (manifest.name !== AGY_ID || manifest.version !== version) throw new Error('AGY bundle manifest does not match jstack version');
}
function requireDevinManifest(root: string, version: string): void {
  if (!existsSync(join(root, DEVIN_MANIFEST))) throw new Error('This bundle predates Devin support');
  const manifest = json(join(root, DEVIN_MANIFEST));
  if (manifest.name !== DEVIN_ID || manifest.version !== version) throw new Error('Devin bundle manifest does not match jstack version');
}
function agyRow(options: HostOptions, path: string): PluginRow | undefined {
  const rows = jstackRows(listPlugins(options, 'agy'));
  if (rows.length > 1 || rows.some(row => row.id !== AGY_ID || typeof row.path !== 'string' || resolve(row.path) !== path))
    throw new Error('AGY registration does not identify the expected managed path');
  return rows[0];
}
function verifyAgy(options: LifecycleOptions, deployment: Deployment | undefined) {
  const path = target(options, 'agy');
  ensureOwned(options, 'agy', deployment);
  const row = agyRow(options, path);
  if (deployment ? deployment.pluginId !== AGY_ID || !row?.enabled || row.version !== deployment.version : row !== undefined)
    throw new Error('AGY registration differs from installation receipt');
}
function requireAgyStopped(options: HostOptions): void {
  if (!hostIsStopped(options, 'agy')) throw new Error('Close AGY sessions before changing the managed installation');
}
interface AgyTransaction {
  target: string;
  previous?: Deployment;
  next?: string;
  digest?: string;
}
/** A failed copy may leave a subset of old and new files. Preserve any unrelated bytes. */
function isAgyDeploymentCopy(path: string, roots: string[]): boolean {
  function matches(file: string): boolean {
    const st = lstatSync(file);
    if (st.isDirectory()) return readdirSync(file).every(name => bytecode(name) || matches(join(file, name)));
    if (!st.isFile()) return false;
    const bytes = readFileSync(file);
    const name = relative(path, file);
    return roots.some(root => {
      const original = join(root, name);
      return existsSync(original) && lstatSync(original).isFile() && bytes.equals(readFileSync(original));
    });
  }
  return !existsSync(path) || matches(path);
}
function agyRestorePlan(options: LifecycleOptions, entry: AgyTransaction, current?: Deployment) {
  const path = target(options, 'agy');
  const previous = entry.previous;
  if (entry.target !== path || (previous && (previous.target !== path || previous.pluginId !== AGY_ID)))
    throw new Error('AGY recovery target differs from the recorded installation');
  const old = previous ? retained(options, previous.version) : undefined;
  const next = entry.next ? retained(options, entry.next) : undefined;
  if ((old && old.digest !== previous?.digest) || (next && next.digest !== entry.digest))
    throw new Error('AGY recovery snapshots differ from the journal');
  if (current && (current.target !== path || current.pluginId !== AGY_ID || ![old?.digest, next?.digest].includes(current.digest)))
    throw new Error('AGY receipt changed after the interrupted operation');
  noLinkedAncestors(path, locations(options).home);
  const row = agyRow(options, path);
  if (row && ![old?.version, next?.version].includes(row.version)) throw new Error('AGY registration changed; preserved');
  const roots = [old, next].flatMap(snapshot => snapshot ? [snapshot.root] : []);
  if (!isAgyDeploymentCopy(path, roots)) throw new Error('AGY recover encountered unrelated files; preserved');
  requireAgyStopped(options);
  return { path, previous, old, row };
}
function restoreAgy(options: LifecycleOptions, state: Receipt, plan: ReturnType<typeof agyRestorePlan>): void {
  const { path, previous, old, row } = plan;
  requireAgyStopped(options);
  if (old) {
    requireAgyManifest(old.root, old.version);
    command(options, 'agy', ['plugin', 'install', old.root]);
  } else if (row) command(options, 'agy', ['plugin', 'uninstall', AGY_ID]);
  else if (existsSync(path)) {
    const quarantine = join(locations(options).root, 'transactions', 'agy-' + randomUUID());
    renameSync(path, quarantine);
  }
  verifyAgy(options, previous);
  if (previous) state.hosts.agy = previous;
  else delete state.hosts.agy;
  save(options, state);
}

function changeAgy(options: LifecycleOptions, state: Receipt, snapshot?: Snapshot, updating = false): HostState {
  const path = target(options, 'agy');
  const previous = state.hosts.agy;
  if (snapshot) requireAgyManifest(snapshot.root, snapshot.version);
  verifyAgy(options, previous);
  const next = snapshot ? { target: path, pluginId: AGY_ID, digest: snapshot.digest, version: snapshot.version,
    previous: previous?.version === snapshot.version ? previous?.previous : previous?.version } : undefined;
  if (next?.digest === previous?.digest) {
    return { host: 'agy', installed: Boolean(previous), discovered: Boolean(previous), version: previous?.version,
      digest: previous?.digest, hookTrust: 'not-verified', restartRequired: false };
  }
  // verifyAgy proved that a first install has neither a target nor a registration.
  // A verified update uses native replacement. Rollback and removal still need a stopped host.
  if (previous && !updating) requireAgyStopped(options);
  const journal = join(locations(options).root, 'transactions', randomUUID() + '.json');
  const entry = { host: 'agy', operation: snapshot ? 'deploy' : 'uninstall', owner: owner(), target: path,
    previous, next: snapshot?.version, digest: snapshot?.digest };
  writeJson(journal, { ...entry, status: 'prepared' });
  try {
    if (snapshot) command(options, 'agy', ['plugin', 'install', snapshot.root]);
    else command(options, 'agy', ['plugin', 'uninstall', AGY_ID]);
    verifyAgy(options, next);
    if (next) state.hosts.agy = next;
    else delete state.hosts.agy;
    save(options, state);
    writeJson(journal, { ...entry, status: 'committed' });
    return { host: 'agy', installed: Boolean(next), discovered: Boolean(next), version: next?.version, digest: next?.digest,
      hookTrust: 'not-verified', restartRequired: true };
  } catch (error) {
    try {
      restoreAgy(options, state, agyRestorePlan(options, entry, state.hosts.agy));
    } catch (recovery) {
      writeJson(journal, { ...entry, status: 'recovery-required', error: String(error), recoveryErrors: [String(recovery)] });
      throw new Error(`${String(error)}; recovery required: ${journal}; ${String(recovery)}`);
    }
    writeJson(journal, { ...entry, status: 'rolled-back', error: String(error) });
    throw new Error(String(error) + '; previous deployment restored');
  }
}
function conflicts(options: LifecycleOptions, host: Host, previous?: Deployment): PluginRow[] {
  const ownId = pluginId(host);
  return jstackRows(listPlugins(options, host)).filter(row => row.enabled && (row.id !== ownId || !previous));
}

function marketplace(options: LifecycleOptions, host: Host) {
  const root = join(locations(options).root, 'marketplace');
  const path = host === 'claude' ? join(root, '.claude-plugin', 'marketplace.json') : join(root, '.agents', 'plugins', 'marketplace.json');
  noLinkedAncestors(path, locations(options).root);
  const contents = host === 'claude'
    ? { name: MARKETPLACE, owner: { name: 'jstack' }, plugins: [{ name: 'jstack', source: './plugins/claude/jstack' }] }
    : { name: MARKETPLACE, interface: { displayName: 'jstack' }, plugins: [{ name: 'jstack', source: { source: 'local', path: './plugins/codex/jstack' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }] };
  if (existsSync(path) && JSON.stringify(json(path)) !== JSON.stringify(contents)) throw new Error('Managed marketplace was modified; preserving it');
  writeJson(path, contents);
  try { command(options, host, ['plugin', 'marketplace', 'add', root]); }
  catch (error) {
    if (!/already (?:exists|added|registered)/i.test(String(error))) throw error;
  }
}

/** Remove one plugin identity through the host's own command. */
function unregister(options: LifecycleOptions, host: Host, id = pluginId(host)): void {
  if (host === 'devin') command(options, host, ['plugins', 'remove', id, '--local']);
  else command(options, host, ['plugin', host === 'claude' ? 'uninstall' : 'remove', id, ...(host === 'claude' ? ['--scope', 'user'] : []), '--json']);
}

/**
 * Remove only the link to the managed folder, and before that folder moves: Devin hides a link
 * whose folder is gone but keeps it, so it would come back with the next folder at that path.
 */
function unlinkDevin(options: LifecycleOptions): void {
  const own = jstackRows(listPlugins(options, 'devin')).filter(row => resolve(row.path ?? '') === target(options, 'devin'));
  if (own.length) unregister(options, 'devin');
}

/** Devin links the managed folder, so the registration names that folder and follows its version. */
function registerDevin(options: LifecycleOptions, snapshot: Snapshot): void {
  const path = target(options, 'devin');
  requireDevinManifest(path, snapshot.version);
  command(options, 'devin', ['plugins', 'install', '--local', path, '--yes']);
  const rows = jstackRows(listPlugins(options, 'devin'));
  if (rows.length !== 1 || !rows[0]?.enabled || rows[0].version !== snapshot.version || resolve(rows[0].path ?? '') !== path)
    throw new Error(`devin: expected one linked ${DEVIN_ID} at ${snapshot.version}`);
}

function register(options: LifecycleOptions, host: Host, snapshot: Snapshot, updating = false, obsoleteId?: string): void {
  if (host === 'devin') return registerDevin(options, snapshot);
  marketplace(options, host);
  if (host === 'codex') {
    const result = JSON.parse(command(options, host, ['plugin', 'add', CODEX_ID, '--json']));
    if (result.pluginId !== CODEX_ID || result.version !== snapshot.version || typeof result.installedPath !== 'string') throw new Error('Codex returned an unexpected installation identity');
    if (treeDigest(result.installedPath) !== snapshot.digest) throw new Error('Codex cached package does not match the release');
  } else {
    const action = updating ? 'update' : 'install';
    command(options, host, ['plugin', action, CLAUDE_ID, '--scope', 'user', '--json', '--yes']);
  }
  if (obsoleteId && obsoleteId !== pluginId(host)) {
    try { unregister(options, host, obsoleteId); }
    catch (error) { if (!/not installed|not found/i.test(String(error))) throw error; }
  }
  const ownId = pluginId(host);
  const active = jstackRows(listPlugins(options, host)).filter(row => row.enabled);
  if (active.length !== 1 || active[0]?.id !== ownId || active[0]?.version !== snapshot.version) throw new Error(`${host}: expected one active ${ownId} at ${snapshot.version}`);
}

function deploy(options: LifecycleOptions, host: Host, snapshot: Snapshot, state: Receipt, transaction?: { journal: string; parent: string }): HostState {
  const recorded = state.hosts[host];
  const path = target(options, host);
  const legacy = recorded && (resolve(recorded.target) !== resolve(path) || recorded.pluginId !== pluginId(host)) ? recorded : undefined;
  const previous = legacy ? undefined : recorded;
  if (legacy) {
    const boundary = resolve(legacy.target).startsWith(`${resolve(locations(options).root)}${sep}`)
      ? locations(options).root : (host === 'claude' ? locations(options).claude : locations(options).root);
    noLinkedAncestors(legacy.target, boundary);
    if (!existsSync(legacy.target) || treeDigest(legacy.target) !== legacy.digest) throw new Error(`${host}: legacy managed files differ from their receipt; preserved`);
  } else ensureOwned(options, host, previous);
  const ownIds = new Set([pluginId(host), legacy?.pluginId]);
  // Devin has one plugin name for every source, so any row that is not the managed folder belongs to the user, blocked or not.
  const collision = jstackRows(listPlugins(options, host)).filter(row => host === 'devin' ? !previous || resolve(row.path ?? '') !== path
    : row.enabled && (!ownIds.has(row.id) || (!previous && !legacy)));
  if (collision.length) throw new Error(`${host}: existing active jstack installation preserved: ${collision.map(row => row.id).join(', ')}. Use explicit migrate.`);
  mkdirSync(dirname(path), { recursive: true });
  // Backups must never sit under a host's skill discovery directory: Claude
  // discovers every sibling manifest, including a renamed previous deployment.
  const scratch = join(dirname(dirname(path)), '.jstack-lifecycle', randomUUID());
  noLinkedAncestors(scratch, locations(options).root);
  mkdirSync(scratch, { recursive: true });
  const temp = join(scratch, 'new'), backup = join(scratch, 'old'), legacyBackup = join(scratch, 'legacy');
  cpSync(snapshot.root, temp, { recursive: true });
  if (treeDigest(temp) !== snapshot.digest) throw new Error('Deployment copy verification failed');
  const journal = transaction?.journal ?? join(locations(options).root, 'transactions', `${randomUUID()}.json`);
  const entry = { owner: owner(), parent: transaction?.parent, operation: 'deploy', host, target: path, backup, temporary: temp, previous, next: snapshot.version, digest: snapshot.digest, status: 'prepared' };
  writeJson(journal, entry);
  let replaced = false, activated = false, legacyMoved = false;
  try {
    if (legacy) { renameSync(legacy.target, legacyBackup); legacyMoved = true; }
    if (existsSync(path)) { renameSync(path, backup); replaced = true; }
    renameSync(temp, path); activated = true;
    writeJson(journal, { ...entry, status: 'activating' });
    register(options, host, snapshot, Boolean(previous), legacy?.pluginId);
    state.hosts[host] = { version: snapshot.version, digest: snapshot.digest, target: path, pluginId: pluginId(host),
      previous: recorded?.version !== snapshot.version ? recorded?.version : recorded?.previous };
    save(options, state);
    writeJson(journal, { ...entry, status: 'committed' });
    // Retain previous bytes outside discovery; open sessions may still reference them.
    return { host, installed: true, discovered: true, version: snapshot.version, digest: snapshot.digest, hookTrust: 'not-verified', restartRequired: true };
  } catch (error) {
    const failures: string[] = [];
    try {
      if (host === 'devin' && !previous) unlinkDevin(options);
      if (activated && existsSync(path)) {
        if (treeDigest(path) !== snapshot.digest) throw new Error('Activation changed managed files; compensation preserved them');
        renameSync(path, join(scratch, `failed-${randomUUID()}`));
      }
      if (replaced) {
        if (!previous || treeDigest(backup) !== previous.digest || existsSync(path)) throw new Error('Cannot prove safe backup restoration; files preserved');
        renameSync(backup, path);
      }
      if (legacyMoved) {
        const ownedLegacy = legacy!;
        if (existsSync(ownedLegacy.target) || treeDigest(legacyBackup) !== ownedLegacy.digest) throw new Error('Cannot prove safe legacy restoration; files preserved');
        renameSync(legacyBackup, ownedLegacy.target);
      }
      if (legacy) {
        const active = jstackRows(listPlugins(options, host)).filter(row => row.enabled);
        if (!active.some(row => row.id === legacy.pluginId && row.version === legacy.version)) throw new Error('Legacy host registration was not preserved');
      } else {
        if (previous) register(options, host, retained(options, previous.version), true);
        else if (host !== 'devin') {
          if (!hostIsStopped(options, host)) throw new Error(`Close ${host} sessions before recovery; cache removal deferred`);
          command(options, host, ['plugin', host === 'claude' ? 'uninstall' : 'remove', pluginId(host), '--scope', 'user', '--json']);
        }
      }
      if (recorded) state.hosts[host] = recorded; else delete state.hosts[host];
      save(options, state);
    } catch (compensation) { failures.push(String(compensation)); }
    writeJson(journal, { ...entry, status: failures.length ? 'recovery-required' : 'rolled-back', error: String(error), recoveryErrors: failures });
    throw new Error(`${String(error)}${failures.length ? `; recovery required: ${failures.join('; ')}; see ${journal}` : '; previous deployment restored'}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
    if (!existsSync(backup)) rmSync(scratch, { recursive: true, force: true });
  }
}

function prepareHomes(options: LifecycleOptions, hosts: Host[]) {
  for (const host of hosts) {
    if (host === 'agy' || host === 'devin') continue;
    const path = locations(options)[host]; noLinkedAncestors(path, path); mkdirSync(path, { recursive: true });
  }
}
function lifecycleHosts(options: LifecycleOptions, includeUnmanaged: boolean, state: Receipt): Host[] {
  const hosts = requestedHosts(options);
  if (!options.hosts) hosts.push(...OPTIONAL_HOSTS.filter(host => includeUnmanaged || state.hosts[host]));
  return hosts;
}
/** An unnamed host that is absent, or a Devin that is signed out, is skipped rather than failed. */
function skipped(options: LifecycleOptions, state: Receipt, host: Host): HostState | undefined {
  if (options.hosts || state.hosts[host] || !OPTIONAL_HOSTS.some(name => name === host)) return;
  const row = { host, installed: false, discovered: false, hookTrust: 'not-verified' as const, restartRequired: false };
  if (hostMissing(options, host)) return { ...row, skipped: 'not-installed' };
  if (host !== 'devin') return;
  try { listPlugins(options, host); }
  catch (error) { if (/must be logged in/i.test(String(error))) return { ...row, skipped: 'signed-out' }; }
  return undefined;
}
function execute(options: LifecycleOptions, select: (state: Receipt, host: Host) => Snapshot, operation: 'install' | 'update' | 'rollback'): LifecycleResult {
  return lock(options, () => {
    const state = receipt(options), hosts = lifecycleHosts(options, operation === 'install', state);
    prepareHomes(options, hosts);
    const results = hosts.map(host => {
      try {
        const skip = skipped(options, state, host);
        if (skip) return skip;
        const snapshot = select(state, host);
        return host === 'agy' ? changeAgy(options, state, snapshot, operation === 'update') : deploy(options, host, snapshot, state);
      }
      catch (error) { return { host, installed: Boolean(state.hosts[host]), discovered: false, version: state.hosts[host]?.version, hookTrust: 'not-verified' as const, restartRequired: false, error: String(error) }; }
    });
    return { ok: results.every(row => !row.error), hosts: results };
  });
}
export function install(options: LifecycleOptions = {}): LifecycleResult {
  let snapshot: Snapshot | undefined;
  return execute(options, () => snapshot ??= stage(options), 'install');
}
export function update(options: LifecycleOptions = {}): LifecycleResult {
  let snapshot: Snapshot | undefined;
  return execute(options, (state, host) => { if (!state.hosts[host]) throw new Error(`${host}: install before updating`); return snapshot ??= stage(options); }, 'update');
}
export function rollback(options: LifecycleOptions = {}): LifecycleResult {
  return execute(options, (state, host) => {
    const version = options.version ?? state.hosts[host]?.previous;
    if (!state.hosts[host] || !version) throw new Error(`${host}: no retained rollback version`);
    return retained(options, version);
  }, 'rollback');
}
export function status(options: LifecycleOptions = {}): LifecycleResult {
  const state = receipt(options);
  const hosts = lifecycleHosts(options, true, state).map(host => {
    const deployment = state.hosts[host];
    // A fresh CLI list proves discovery, not whether an already-open session
    // has reloaded. Keep the restart requirement conservative in status output.
    const result: HostState = { host, installed: Boolean(deployment), discovered: false, version: deployment?.version, digest: deployment?.digest, hookTrust: 'not-verified', restartRequired: Boolean(deployment) };
    try {
      const skip = skipped(options, state, host);
      if (skip) return skip;
      if (host === 'agy' && deployment) {
        verifyAgy(options, deployment);
        result.discovered = true;
        return result;
      }
      if (deployment) {
        ensureOwned(options, host, deployment);
        const active = jstackRows(listPlugins(options, host)).filter(row => row.enabled);
        result.discovered = active.length === 1 && active[0]?.id === deployment.pluginId && active[0]?.version === deployment.version;
        if (!result.discovered) result.error = 'Host discovery differs from installation receipt';
      } else {
        const active = jstackRows(listPlugins(options, host)).filter(row => row.enabled);
        if (active.length) result.error = `jstack is installed outside this manager: ${active.map(row => row.id).join(', ')}`;
      }
    } catch (error) { result.error = String(error); }
    return result;
  });
  const recoveryRequired = pendingTransactions(options);
  return { ok: hosts.every(row => !row.error) && !recoveryRequired.length, hosts, ...(recoveryRequired.length ? { recoveryRequired } : {}) };
}
export function doctor(options: LifecycleOptions = {}): LifecycleResult { return status(options); }
export function uninstall(options: LifecycleOptions = {}): LifecycleResult {
  return lock(options, () => {
    const state = receipt(options);
    const hosts = lifecycleHosts(options, false, state).map(host => {
      try {
        const deployment = state.hosts[host];
        if (host === 'agy') return changeAgy(options, state);
        if (deployment) {
          ensureOwned(options, host, deployment);
          if (host === 'codex' && !hostIsStopped(options, host)) throw new Error('Close Codex sessions and retry uninstall; destructive cache removal deferred');
          const backup = join(dirname(dirname(deployment.target)), '.jstack-lifecycle', randomUUID(), 'removed');
          noLinkedAncestors(backup, locations(options).root);
          mkdirSync(dirname(backup), { recursive: true });
          const journal = join(locations(options).root, 'transactions', `${randomUUID()}.json`);
          const entry = { owner: owner(), operation: 'uninstall', host, target: deployment.target, backup, previous: deployment };
          writeJson(journal, { ...entry, status: 'prepared' });
          let moved = false, unregistered = false;
          try {
            unregister(options, host); unregistered = true;
            renameSync(deployment.target, backup); moved = true;
            if (jstackRows(listPlugins(options, host)).some(row => row.id === deployment.pluginId && row.enabled)) throw new Error('Host still discovers the removed plugin');
            delete state.hosts[host]; save(options, state);
            writeJson(journal, { ...entry, status: 'committed' });
            // Preserve the removed deployment outside discovery; no eager garbage collection.
          } catch (error) {
            const recoveryErrors: string[] = [];
            try {
              if (moved) renameSync(backup, deployment.target);
              if (unregistered) register(options, host, retained(options, deployment.version));
              state.hosts[host] = deployment; save(options, state);
            } catch (recovery) { recoveryErrors.push(String(recovery)); }
            writeJson(journal, { ...entry, status: recoveryErrors.length ? 'recovery-required' : 'rolled-back', error: String(error), recoveryErrors });
            throw new Error(`${String(error)}${recoveryErrors.length ? `; recovery required: ${journal}` : '; previous deployment restored'}`);
          }
        }
        return { host, installed: false, discovered: false, hookTrust: 'not-verified' as const, restartRequired: true };
      } catch (error) { return { host, installed: Boolean(state.hosts[host]), discovered: false, hookTrust: 'not-verified' as const, restartRequired: true, error: String(error) }; }
    });
    return { ok: hosts.every(row => !row.error), hosts };
  });
}

/** Migration is explicit and limited to a single user-scoped legacy Claude identity. */
export function migrate(options: LifecycleOptions = {}): LifecycleResult {
  if (!options.from) throw new Error('migrate requires an explicit legacy plugin identity in from');
  if (requestedHosts(options).some(host => host !== 'claude')) throw new Error('Explicit migration is supported only for Claude Code');
  return lock(options, () => {
    const state = receipt(options);
    prepareHomes(options, ['claude']);
    const existing = jstackRows(listPlugins(options, 'claude')).filter(row => row.enabled);
    if (existing.length !== 1 || existing[0]?.id !== options.from || existing[0]?.scope !== 'user') throw new Error('Migration requires exactly the specified active user-scoped jstack plugin');
    if (state.hosts.claude) throw new Error('Claude already has a managed deployment; migration only accepts an unmanaged legacy installation');
    ensureOwned(options, 'claude');
    const snapshot = stage(options);
    const journal = join(locations(options).root, 'transactions', `${randomUUID()}.json`);
    const child = join(locations(options).root, 'transactions', `${randomUUID()}.json`);
    const entry = { owner: owner(), operation: 'migrate', host: 'claude', from: options.from, previous: existing[0], next: snapshot.version, digest: snapshot.digest, child };
    writeJson(journal, { ...entry, status: 'prepared' });
    try {
      command(options, 'claude', ['plugin', 'disable', options.from, '--scope', 'user']);
      const result = deploy(options, 'claude', snapshot, state, { journal: child, parent: journal });
      writeJson(journal, { ...entry, status: 'committed' });
      return { ok: true, hosts: [result] };
    } catch (error) {
      try {
        command(options, 'claude', ['plugin', 'enable', options.from, '--scope', 'user']);
        writeJson(journal, { ...entry, status: 'rolled-back', error: String(error) });
      } catch (recovery) {
        writeJson(journal, { ...entry, status: 'recovery-required', error: String(error), recoveryError: String(recovery) });
        throw new Error(`${String(error)}; legacy activation recovery required: ${journal}`);
      }
      throw error;
    }
  });
}

function stoppedOwner(value: any): void {
  if (!value || value.hostname !== hostname() || !Number.isSafeInteger(value.pid) || value.pid <= 0) throw new Error('Cannot establish interrupted owner identity; lock preserved');
  try { process.kill(value.pid, 0); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return; throw new Error('Cannot establish owner cessation; lock preserved'); }
  throw new Error('Transaction owner is still live; lock preserved');
}
function noLinkedAncestors(path: string, boundary: string): void {
  if (resolve(path) !== resolve(boundary) && !resolve(path).startsWith(`${resolve(boundary)}${sep}`)) throw new Error('Recovery path escaped its ownership boundary');
  for (let current = resolve(path); ; current = dirname(current)) {
    let entry; try { entry = lstatSync(current); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (entry?.isSymbolicLink()) throw new Error(`Linked installer path preserved: ${current}`);
    if (current === resolve(boundary)) break;
  }
}

/** Explicit interrupted-operation recovery. Always restores the last receipt-backed deployment. */
export function recover(options: LifecycleOptions = {}): LifecycleResult {
  const root = locations(options).root, lockPath = join(root, 'install.lock'), guard = join(root, 'recovery.lock');
  noLinkedAncestors(root, locations(options).home);
  mkdirSync(root, { recursive: true });
  try { mkdirSync(guard); } catch { throw new Error('Another recovery operation is active; preserve its lock'); }
  try {
    if (existsSync(lockPath)) { noLinkedAncestors(lockPath, root); stoppedOwner(json(join(lockPath, 'owner.json'))); }
    const journals = pendingTransactions(options);
    // A migration's enable compensation may finish while deployment compensation
    // remains pending. Reconcile its recorded parent even if it was marked terminal.
    for (const path of [...journals]) {
      const entry = json(path);
      if (entry.operation === 'deploy' && entry.parent !== undefined) {
        if (typeof entry.parent !== 'string' || dirname(entry.parent) !== join(root, 'transactions') || !/^[0-9a-f-]{36}\.json$/.test(entry.parent.split(sep).pop() ?? '')) throw new Error('Invalid deployment parent journal');
        noLinkedAncestors(entry.parent, root);
        const parent = json(entry.parent);
        if (parent.operation !== 'migrate' || parent.child !== path) throw new Error('Deployment parent does not own its child journal');
        if (!journals.includes(entry.parent)) journals.push(entry.parent);
      }
    }
    const state = receipt(options);
    const interrupted = new Set(journals.map(path => json(path).host));
    const selected = lifecycleHosts(options, false, state);
    if (!options.hosts) selected.push(...OPTIONAL_HOSTS.filter(host => interrupted.has(host) && !selected.includes(host)));
    const migrations = journals.filter(path => json(path).operation === 'migrate').map(path => {
      noLinkedAncestors(path, root);
      const entry = json(path);
      stoppedOwner(entry.owner);
      if (entry.host !== 'claude' || !selected.includes('claude')) throw new Error('Recovery must include the recorded migration host');
      if (typeof entry.from !== 'string' || entry.previous?.id !== entry.from || entry.previous?.scope !== 'user' || entry.previous?.enabled !== true) throw new Error('Invalid recorded legacy migration identity');
      if (!hostIsStopped(options, 'claude')) throw new Error('Close Claude sessions before migration recovery; registration changes deferred');
      if (typeof entry.child !== 'string' || dirname(entry.child) !== join(root, 'transactions') || !/^[0-9a-f-]{36}\.json$/.test(entry.child.split(sep).pop() ?? '')) throw new Error('Invalid migration child journal');
      const legacyRows = jstackRows(listPlugins(options, 'claude'));
      const legacy = legacyRows.filter(row => row.id === entry.from);
      if (legacy.length !== 1 || legacy[0].scope !== 'user' || legacy[0].version !== entry.previous.version || legacy[0].name !== entry.previous.name) throw new Error('Legacy registration changed since migration; preserved');
      if (legacyRows.some(row => row.enabled && ![entry.from, CLAUDE_ID].includes(row.id))) throw new Error('Unrelated active legacy registration preserved');
      if (existsSync(entry.child)) {
        noLinkedAncestors(entry.child, root);
        const child = json(entry.child);
        if (child.parent !== path || child.operation !== 'deploy' || child.host !== 'claude' || child.previous || child.next !== entry.next || child.digest !== entry.digest) throw new Error('Migration deployment journal does not match its parent');
        if (child.status !== 'rolled-back' && !journals.includes(entry.child)) journals.push(entry.child);
        if (child.status === 'rolled-back') ensureOwned(options, 'claude');
      } else {
        ensureOwned(options, 'claude');
        if (state.hosts.claude) throw new Error('Managed receipt appeared before migration deployment; preserved');
      }
      return { path, entry };
    });
    if (migrations.length > 1) throw new Error('Overlapping migrations require review; preserved');
    const agyWork = journals.filter(path => json(path).host === 'agy').map(path => {
      noLinkedAncestors(path, root);
      const entry = json(path);
      stoppedOwner(entry.owner);
      if (!selected.includes('agy')) throw new Error('Recovery must include every interrupted host');
      if (!['deploy', 'uninstall'].includes(entry.operation) || (entry.operation === 'deploy' ? !entry.next || !entry.digest : !entry.previous || entry.next))
        throw new Error('Invalid AGY transaction in journal');
      agyRestorePlan(options, entry, state.hosts.agy);
      return { path, entry };
    });
    if (agyWork.length > 1) throw new Error('Overlapping AGY transactions require review; preserved');
    const work = journals.filter(path => {
      const entry = json(path);
      return entry.operation !== 'migrate' && entry.host !== 'agy';
    }).map(path => {
      noLinkedAncestors(path, root);
      const entry = json(path);
      stoppedOwner(entry.owner);
      const host: Host = entry.host;
      if (!selected.includes(host)) throw new Error('Recovery must include every interrupted host');
      if (!['deploy', 'uninstall'].includes(entry.operation)) throw new Error('Unknown transaction operation; no files changed');
      const destination = target(options, host);
      if (entry.target !== destination) throw new Error('Recovery destination does not match configured home');
      const scratchRoot = join(dirname(dirname(destination)), '.jstack-lifecycle');
      if (typeof entry.backup !== 'string' || dirname(dirname(entry.backup)) !== scratchRoot || !/^[0-9a-f-]{36}$/.test(dirname(entry.backup).split(sep).pop() ?? '') || !['old', 'removed'].includes(entry.backup.split(sep).pop() ?? '')) throw new Error('Unowned recovery backup path preserved');
      for (const candidate of [destination, entry.backup]) noLinkedAncestors(candidate, root);
      const previous: Deployment | undefined = entry.previous;
      if (previous && (previous.target !== destination || previous.pluginId !== pluginId(host))) throw new Error('Invalid previous deployment ownership');
      if (previous) noLinkedAncestors(join(root, 'versions', safeVersion(previous.version)), root);
      if (entry.operation === 'deploy') noLinkedAncestors(join(root, 'versions', safeVersion(entry.next)), root);
      const old = previous ? retained(options, previous.version) : undefined;
      if (old && old.digest !== previous!.digest) throw new Error('Previous deployment hash differs from retained evidence');
      const next = entry.operation === 'deploy' ? retained(options, entry.next) : undefined;
      if (next && next.digest !== entry.digest) throw new Error('Next deployment hash differs from retained evidence');
      const current = state.hosts[host];
      if (current && (current.target !== destination || ![old?.digest, next?.digest].includes(current.digest))) throw new Error('Installation receipt changed after interrupted operation');
      const present = existsSync(destination) ? treeDigest(destination) : undefined;
      if (present && ![old?.digest, next?.digest].includes(present)) throw new Error('Managed files were modified; recovery preserved them');
      if (existsSync(entry.backup) && (!old || treeDigest(entry.backup) !== old.digest)) throw new Error('Recovery backup was modified; preserved');
      if (host === 'codex' && !hostIsStopped(options, host)) throw new Error('Close Codex sessions before recovery; destructive cache changes deferred');
      return { path, entry, host, destination, previous, old, next, present };
    });
    if (new Set(work.map(row => row.host)).size !== work.length) throw new Error('Overlapping host transactions require review; preserved');
    for (const item of work) {
      const { path, entry, host, destination, previous, old, present } = item;
      if (host === 'devin' && !old) unlinkDevin(options);
      // All paths and bytes were verified before the first mutation. Keep retained
      // versions and backup bytes until the receipt and host registration commit.
      if (old && present !== old.digest) {
        const scratch = dirname(entry.backup);
        noLinkedAncestors(scratch, locations(options).root);
        mkdirSync(scratch, { recursive: true });
        const ready = join(scratch, `restore-${randomUUID()}`);
        cpSync(old.root, ready, { recursive: true });
        if (treeDigest(ready) !== old.digest) throw new Error('Recovery copy failed verification; destination preserved');
        if (existsSync(destination)) renameSync(destination, join(scratch, `superseded-${randomUUID()}`));
        renameSync(ready, destination);
      } else if (!old && existsSync(destination)) {
        mkdirSync(dirname(entry.backup), { recursive: true });
        renameSync(destination, join(dirname(entry.backup), `superseded-${randomUUID()}`));
      }
      if (old) register(options, host, old);
      else if (host !== 'devin') unregister(options, host);
      if (previous) state.hosts[host] = previous; else delete state.hosts[host];
      save(options, state);
      writeJson(path, { ...entry, status: 'rolled-back', recoveredAt: new Date().toISOString() });
      // Backups remain outside discovery for review; recovery never garbage-collects them.
    }
    for (const { path, entry } of agyWork) {
      restoreAgy(options, state, agyRestorePlan(options, entry, state.hosts.agy));
      writeJson(path, { ...entry, status: 'rolled-back', recoveredAt: new Date().toISOString() });
    }
    for (const { path, entry } of migrations) {
      // Reconcile the exact user-scoped identity through the official CLI, never registry edits.
      const before = jstackRows(listPlugins(options, 'claude')).filter(row => row.id === entry.from);
      if (before.length !== 1 || before[0].scope !== 'user' || before[0].version !== entry.previous.version) throw new Error('Legacy registration changed during recovery; journal retained');
      if (!before[0].enabled) command(options, 'claude', ['plugin', 'enable', entry.from, '--scope', 'user']);
      const active = jstackRows(listPlugins(options, 'claude')).filter(row => row.enabled);
      if (active.length !== 1 || active[0].id !== entry.from || active[0].version !== entry.previous.version || active[0].scope !== 'user') throw new Error('Legacy activation recovery did not restore the recorded identity');
      writeJson(path, { ...entry, status: 'rolled-back', recoveredAt: new Date().toISOString() });
    }
    if (existsSync(lockPath)) rmSync(lockPath, { recursive: true });
    const result = status(options);
    for (const { entry } of migrations) {
      const index = result.hosts.findIndex(row => row.host === 'claude');
      result.hosts[index] = { host: 'claude', installed: false, discovered: true, version: entry.previous.version, restoredPluginId: entry.from, hookTrust: 'not-verified', restartRequired: true };
    }
    result.ok = result.hosts.every(row => !row.error) && !result.recoveryRequired?.length;
    return result;
  } finally { rmSync(guard, { recursive: true, force: true }); }
}
