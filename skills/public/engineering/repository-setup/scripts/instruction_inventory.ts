/** Read-only repository instruction discovery. Discovery is never a host-loaded claim. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {createHash} from 'node:crypto';
import {isMain} from '../../../../../runtime/entry.js';
export const SCHEMA_VERSION=1;
export const SKIP_DIRS=new Set(['.git','.hg','.svn','.venv','venv','node_modules','__pycache__','.cache','cache','.tox','.mypy_cache','.pytest_cache','vendor']);
export const CLAUDE_NAMES=new Set(['CLAUDE.md','CLAUDE.local.md']);
export type Host='claude'|'codex'|'agy';
type Row=Record<string,any>;
export function inside(file:string,root:string):boolean{const relative=path.relative(root,file);return relative===''||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);}
export const rel=(file:string,root:string)=>path.relative(root,file).split(path.sep).join('/')||'.';
const compare=(a:string,b:string)=>{const left=[...a],right=[...b];for(let i=0;i<Math.min(left.length,right.length);i++){const n=left[i]!.codePointAt(0)!-right[i]!.codePointAt(0)!;if(n)return n;}return left.length-right.length;};
const isFile=(file:string)=>{try{return fs.statSync(file).isFile();}catch{return false;}};
const isDir=(file:string)=>{try{return fs.statSync(file).isDirectory();}catch{return false;}};
export function applies_from(file:string,root:string,kind:string):string{if(kind.startsWith('agy_')){const parts=path.relative(root,file).split(path.sep);const i=parts.findIndex(part=>AGY_DIRS.includes(part));if(i>=0)return path.join(root,...parts.slice(0,i));}if(kind==='claude_rule'){const parts=path.relative(root,file).split(path.sep);return path.join(root,...parts.slice(0,parts.indexOf('.claude')));}if(path.basename(file)==='CLAUDE.md'&&path.basename(path.dirname(file))==='.claude')return path.dirname(path.dirname(file));return path.dirname(file);}
export function scope_for(file:string,target:string,root:string,kind:string):string{const base=applies_from(file,root,kind);return inside(target,base)?'ancestor':inside(base,target)?'target_descendant':'unrelated';}
export function visible_markdown(text:string):string{const lines:string[]=[];let fenceChar:string|undefined,fenceLen=0;const input=text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/u);if(input.at(-1)==='')input.pop();for(const line of input){const marker=/^\s{0,3}(`{3,}|~{3,})/.exec(line);if(marker&&fenceChar===undefined){fenceChar=marker[1]![0];fenceLen=marker[1]!.length;continue;}if(marker&&marker[1]![0]===fenceChar&&marker[1]!.length>=fenceLen){fenceChar=undefined;fenceLen=0;continue;}if(fenceChar===undefined)lines.push(line.replace(/(`+)[^`]*\1/g,''));}return lines.join('\n');}
export function* walk(root:string,exclusions:Row[],findings:Row[]):Generator<string>{
  function* visit(here:string):Generator<string>{let entries:fs.Dirent[];try{entries=fs.readdirSync(here,{withFileTypes:true});}catch(error){findings.push({kind:'directory_walk_error',path:inside(here,root)?rel(here,root):here,detail:(error as Error).message});return;}
    const directories=entries.filter(entry=>entry.isDirectory()||entry.isSymbolicLink()&&isDir(path.join(here,entry.name))).map(entry=>entry.name).sort(compare),directorySet=new Set(directories),kept:string[]=[];
    for(const name of directories){const file=path.join(here,name);if(SKIP_DIRS.has(name))exclusions.push({path:rel(file,root),reason:'embedded_or_cache_directory'});else if(fs.lstatSync(file).isSymbolicLink()){let reason:string;try{const resolved=fs.realpathSync(file);reason=!inside(resolved,root)?'symlink_escape':inside(here,resolved)?'symlink_cycle':'symlink_directory_not_followed';}catch{reason='symlink_cycle_or_broken';}exclusions.push({path:rel(file,root),reason});findings.push({kind:reason,path:rel(file,root)});}else kept.push(name);}
    for(const name of entries.map(entry=>entry.name).filter(name=>!directorySet.has(name)).sort(compare))yield path.join(here,name);for(const name of kept)yield* visit(path.join(here,name));
  }yield* visit(root);
}
export function is_claude_rule(file:string,root:string):boolean{const parts=path.relative(root,file).split(path.sep);return path.extname(file)==='.md'&&parts.some((part,index)=>part==='.claude'&&parts[index+1]==='rules');}
const AGY_DIRS = ['.agents', '.agent', '_agents', '_agent'];
function agyKind(file: string, root: string): string {
  const parts = path.relative(root, file).split(path.sep);
  const base = parts.at(-1) ?? '';
  const index = parts.findIndex(part => AGY_DIRS.includes(part));
  if (base === 'AGENTS.md' || base === 'GEMINI.md')
    return index < 0 || index === parts.length - 2 ? 'agy_instruction' : '';
  if (index === parts.length - 2 && index >= 0 && base === 'rules.json') return 'agy_manifest';
  if (index === parts.length - 3 && index >= 0 && parts[index + 1] === 'rules' && base.endsWith('.md')) return 'agy_rule';
  return '';
}

function agyManifestRules(root: string, file: string, findings: Row[], visited = new Set<string>()): { file: string; excluded: boolean }[] {
  if (visited.has(file)) { findings.push({ kind: 'cyclic_rule_manifest', path: rel(file, root) }); return []; }
  const next = new Set([...visited, file]);
  const loaded = read_file(file, root, findings);
  if (!loaded) return [];
  let data: Row;
  try {
    data = JSON.parse(loaded[0]);
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
      ['entries','inherits','exclude'].some(key => data[key] !== undefined && !Array.isArray(data[key]))) throw new Error();
  } catch { findings.push({ kind: 'invalid_rule_manifest', path: rel(file, root) }); return []; }
  const base = path.dirname(path.dirname(file));
  function locate(value: unknown): string | undefined {
    if (typeof value !== 'string') return;
    const local = path.resolve(base, value), fallback = path.resolve(root, value);
    try {
      const real = fs.realpathSync(isFile(local) || isDir(local) ? local : fallback);
      if (inside(real, root)) return real;
      findings.push({ kind: 'rule_manifest_outside_root', path: rel(file, root), target: value });
    } catch { findings.push({ kind: 'missing_rule_manifest_path', path: rel(file, root), target: value }); }
  }
  function match(values: unknown, rule: string): boolean {
    const name = path.basename(rule);
    return Array.isArray(values) && [rule, name, name.replace(/\.md$/, '')].some(key => values.includes(key));
  }
  const rules: { file: string; excluded: boolean }[] = [];
  for (const entry of data.entries ?? []) {
    const selected = locate(entry?.path);
    if (!selected) continue;
    const files = isDir(selected) ? Array.isArray(entry.include_only)
      ? entry.include_only.filter((name: unknown): name is string => typeof name === 'string').map((name: string) => path.resolve(selected, name))
      : fs.readdirSync(selected).map(name => path.join(selected, name)) : [selected];
    for (const rule of files) {
      if (!inside(rule, selected) || !rule.endsWith('.md') || !isFile(rule)) continue;
      const name = isDir(selected) ? path.relative(selected, rule).split(path.sep).join('/') : path.basename(rule);
      if (!match(entry.exclude, name)) rules.push({ file: rule, excluded: match(data.exclude, name) });
    }
  }
  for (const inherit of data.inherits ?? []) {
    const declared = locate(inherit?.path);
    if (!declared || !isFile(declared)) continue;
    for (const item of agyManifestRules(root, declared, findings, next)) {
      const label = path.basename(item.file);
      if ((!inherit.include_only || match(inherit.include_only, label)) && !match(inherit.exclude, label))
        rules.push({ ...item, excluded: item.excluded || match(data.exclude, label) });
    }
  }
  return rules;
}

export function candidate(file:string,root:string,host:Host):[boolean,string]{if(host==='claude'){if(CLAUDE_NAMES.has(path.basename(file)))return [true,'claude_instruction'];if(is_claude_rule(file,root))return [true,'claude_rule'];}else if(host==='agy'){const kind=agyKind(file,root);return [Boolean(kind),kind];}else if(['AGENTS.md','AGENTS.override.md'].includes(path.basename(file)))return [true,'codex_instruction'];return [false,''];}
export function read_file(file:string,root:string,findings:Row[]):[string,string]|null{const shown=rel(file,root);try{const resolved=fs.realpathSync(file);if(!inside(resolved,root)){findings.push({kind:'symlink_escape',path:shown});return null;}if(!fs.statSync(resolved).isFile()){findings.push({kind:'non_regular_instruction',path:shown});return null;}const data=fs.readFileSync(file);let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data);}catch{findings.push({kind:'non_utf8_instruction',path:shown});return null;}return [text,createHash('sha256').update(data).digest('hex')];}catch(error){findings.push({kind:'unreadable_instruction',path:shown,detail:(error as Error).message});return null;}}
export function inventory(rootArgument:string,host:Host,targetArgument?:string):Row{
  let root:string,target:string;try{root=fs.realpathSync(path.resolve(rootArgument));target=fs.realpathSync(targetArgument===undefined?root:path.resolve(root,targetArgument));if(!isDir(root)||!isDir(target)||!inside(target,root))throw new Error();}catch{throw new Error('--root and --target must be directories, and target must be under root');}
  const findings:Row[]=[],exclusions:Row[]=[],records=new Map<string,Row>(),texts=new Map<string,string>();
  for(const file of walk(root,exclusions,findings)){const[yes,kind]=candidate(file,root,host);if(!yes)continue;const loaded=read_file(file,root,findings);if(!loaded)continue;const[text,digest]=loaded,scope=scope_for(file,target,root,kind);records.set(file,{path:rel(file,root),kind,scope,discovered:true,host_confirmed_loaded:false,active:scope==='ancestor',inactive_reason:scope==='target_descendant'?'on_demand_or_other_target':scope==='unrelated'?'outside_target_chain':null,sha256:digest,symlink:fs.lstatSync(file).isSymbolicLink(),imported_by:[]});texts.set(file,text);}
  if (host === 'agy') {
    const excluded = new Set<string>();
    for (const [file, item] of [...records]) {
      if (item.kind !== 'agy_manifest' || !item.active) continue;
      item.active = false;
      item.inactive_reason = 'rule_discovery_manifest';
      for (const rule of agyManifestRules(root, file, findings)) {
        if (rule.excluded) { excluded.add(rule.file); continue; }
        if (!records.has(rule.file)) {
          const loaded = read_file(rule.file, root, findings);
          if (!loaded) continue;
          records.set(rule.file, { path: rel(rule.file,root), kind: 'agy_rule', scope: 'ancestor', discovered: true,
            host_confirmed_loaded: false, active: true, inactive_reason: null, sha256: loaded[1],
            symlink: fs.lstatSync(rule.file).isSymbolicLink(), imported_by: [rel(file,root)] });
          texts.set(rule.file, loaded[0]);
        }
      }
      try {
        for (const name of (JSON.parse(texts.get(file)!).exclude ?? [])) {
          if (typeof name !== 'string') continue;
          for (const [rule, row] of records) {
            if (row.kind === 'agy_rule' && [path.basename(rule), path.basename(rule, '.md'), rel(rule,root)].includes(name)) excluded.add(rule);
          }
        }
      } catch { /* The manifest parser already records the error. */ }
    }
    for (const [file, row] of records) {
      if (row.kind === 'agy_manifest') continue;
      const text = texts.get(file)!;
      if (row.kind === 'agy_rule' && row.active) {
        const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1] ?? '';
        const trigger = /^trigger:\s*["']?([a-z_]+)/m.exec(front)?.[1];
        row.active = trigger === 'always_on' && !excluded.has(file);
        row.inactive_reason = excluded.has(file) ? 'excluded_by_rule_manifest' : row.active ? null
          : trigger && ['glob','model_decision','manual'].includes(trigger) ? 'host_trigger_confirmation_required' : 'missing_or_invalid_rule_trigger';
      }
      const bytes = Buffer.byteLength(text);
      if (bytes > 24_000) findings.push({ kind: 'agy_rule_size_limit', path: row.path, bytes, limit: 24_000 });
      if (/@\[[^\]]+\]\(/.test(text)) findings.push({ kind: 'agy_inline_include_requires_host_check', path: row.path });
    }
  }
  if(host==='codex'){const byDir=new Map<string,Map<string,string>>();for(const file of records.keys()){const parent=path.dirname(file);if(!byDir.has(parent))byDir.set(parent,new Map());byDir.get(parent)!.set(path.basename(file),file);}for(const pair of byDir.values()){const override=pair.get('AGENTS.override.md'),normal=pair.get('AGENTS.md');if(!override||!normal)continue;if(texts.get(override)!.trim())Object.assign(records.get(normal)!,{active:false,inactive_reason:'shadowed_by_AGENTS.override.md'});else Object.assign(records.get(override)!,{active:false,inactive_reason:'empty_override_falls_through'});}}
  if(host==='claude')for(const row of records.values())if(row.kind==='claude_rule')Object.assign(row,{active:false,inactive_reason:'host_scope_confirmation_required'});
  const imports:Row[]=[],visiting:string[]=[],visited=new Set<string>();
  const visit=(source:string)=>{let sourceId:string;try{sourceId=fs.realpathSync(source);}catch{return;}if(visited.has(sourceId))return;visiting.push(sourceId);
    for(const match of visible_markdown(texts.get(source)!).matchAll(/(?<!\S)@([^\s<>]+)/gu)){const token=match[1]!.replace(/[.,;:)]+$/,'');if(!token.includes('/')&&!token.startsWith('.')&&!token.toLowerCase().endsWith('.md'))continue;const edge:Row={source:rel(source,root),target:token};let dest:string;try{dest=fs.realpathSync(path.resolve(path.dirname(source),token));}catch(error){edge.status=(error as NodeJS.ErrnoException).code==='ENOENT'?'missing':'unreadable';findings.push({kind:edge.status==='missing'?'missing_import':'unreadable_import',...edge});imports.push(edge);continue;}
      if(!inside(dest,root)){edge.status='outside_root';findings.push({kind:'import_outside_root',...edge});}else if(!isFile(dest)){edge.status='missing';findings.push({kind:'missing_import',...edge});}else if(visiting.includes(dest)){edge.status='cycle';findings.push({kind:'cyclic_import',...edge,resolved:rel(dest,root)});}else{edge.resolved=rel(dest,root);if(!texts.has(dest)){const loaded=read_file(dest,root,findings);if(loaded){texts.set(dest,loaded[0]);records.set(dest,{path:rel(dest,root),kind:'imported_markdown',scope:scope_for(dest,target,root,'imported_markdown'),discovered:true,host_confirmed_loaded:false,active:true,inactive_reason:null,sha256:loaded[1],symlink:fs.lstatSync(dest).isSymbolicLink(),imported_by:[rel(source,root)]});}}if(texts.has(dest)){const imported=records.get(dest)!;imported.active=true;imported.inactive_reason=null;if(!imported.imported_by.includes(rel(source,root)))imported.imported_by.push(rel(source,root));edge.status='loaded';visit(dest);}else{edge.status='unreadable';findings.push({kind:'unreadable_import',...edge});}}imports.push(edge);
    }visiting.pop();visited.add(sourceId);
  };
  if(host==='claude')for(const[file,row]of [...records])if(row.active)visit(file);
  const links:Row[]=[];for(const[source,text]of texts)for(const match of visible_markdown(text).matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)){const token=match[1]!.trim().split(/\s+/,1)[0]?.replace(/^[<>]+|[<>]+$/g,'');if(!token||token.startsWith('#')||/^[A-Za-z][A-Za-z0-9+.-]*:/.test(token))continue;let status:string;try{const dest=fs.realpathSync(path.resolve(path.dirname(source),token.split('#',1)[0]!));status=inside(dest,root)?'ok':'outside_root';}catch(error){status=(error as NodeJS.ErrnoException).code==='ENOENT'?'missing':'unreadable';}const item={source:rel(source,root),target:token,status};links.push(item);if(status!=='ok')findings.push({kind:'broken_local_link',...item});}
  const duplicateLines=new Map<string,Set<string>>();for(const[file,row]of records){if(!row.active)continue;for(const raw of visible_markdown(texts.get(file)!).split('\n')){const line=raw.trim().split(/\s+/).join(' ');if([...line].length>=20&&!/^(#|\||---)/.test(line)){if(!duplicateLines.has(line))duplicateLines.set(line,new Set());duplicateLines.get(line)!.add(row.path);}}}
  const duplicates=[...duplicateLines].sort((a,b)=>compare(a[0],b[0])).filter(([,files])=>files.size>1).map(([line,files])=>({line,files:[...files].sort(compare),classification:'candidate_exact_duplicate'}));
  return {schema_version:SCHEMA_VERSION,status:findings.length?'findings':'clean',root,target,host,host_policy:{loaded_state:'not_runtime_confirmed',fallback_instruction_names:'unknown',user_global_configuration:'unknown_and_not_read'},files:[...records.values()].sort((a,b)=>compare(a.path,b.path)),imports,links,duplicates,findings,exclusions:exclusions.sort((a,b)=>compare(a.path,b.path))};
}
export function main(argv:string[]):number{const args:Record<string,string>={};for(let i=0;i<argv.length;i++){const key=argv[i]!;if(!['--root','--target','--host'].includes(key)||!argv[i+1]){console.error('usage: instruction_inventory --root DIR --host claude|codex|agy [--target DIR]');return 2;}args[key]=argv[++i]!;}if(!args['--root']||!['claude','codex','agy'].includes(args['--host']??'')){console.error('--root and --host claude|codex|agy are required');return 2;}try{console.log(JSON.stringify(inventory(args['--root'],args['--host'] as Host,args['--target']),null,2));return 0;}catch(error){console.error((error as Error).message);return 2;}}
if(isMain(import.meta.url))process.exitCode=main(process.argv.slice(2));
