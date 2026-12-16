/** Owning contracts for Claude Code mods: byte binding and provenance of imported mods, the switch and drawing of jstack's own, loading and wiring. */
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {dirname,join,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {check_contract_coverage,check_no_constant_assertions,check_total,type Result} from '../skills/_suite_lib.js';
const SUITE_FILE=fileURLToPath(import.meta.url),ROOT=dirname(dirname(SUITE_FILE)),MODS=join(ROOT,'mods');
const results:Result[]=[];
function check(name:string,ok:unknown,detail:unknown=''):void{results.push([name,Boolean(ok),detail]);console.log(`[${ok?'PASS':'FAIL'}] ${name}${detail?' — '+String(detail):''}`);}
function read(path:string):string{try{return readFileSync(path,'utf8');}catch{return '';}}
function json(path:string):any{try{return JSON.parse(readFileSync(path,'utf8'));}catch{return undefined;}}
function exists(path:string):boolean{try{return statSync(path).isFile();}catch{return false;}}
function files(dir:string):string[]{const out:string[]=[];const walk=(d:string)=>{for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory())walk(p);else out.push(relative(dir,p).split(sep).join('/'));}};walk(dir);return out.sort();}
const sha256=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
/** Files jstack adds to an imported mod folder; everything else must be bound to upstream bytes. */
const LOCAL=['NOTICE','UPSTREAM.sha256'];
/**
 * Each imported mod: the command it registers, the digest of its reviewed UPSTREAM.sha256 (so a regenerated
 * record needs a reviewed change here), and the deletion floor of each declared document.
 */
const DECLARED:Record<string,{command:string;record:string;per_file:Record<string,number>}>={
  'stack-viewer':{command:'stack',record:'b9598d48c2afc1d12bbf2f3d46d611e8ea6b1de3acf454d5cafa0e62beec1208',per_file:{'README.md':3,'NOTICE':5,'LICENSE':3,'UPSTREAM.sha256':12,'hooks/stack-viewer.tsx':3}},
};
/** jstack's own mods: the upstream a part was adapted from, its pin, the file with its license, and deletion floors. */
const OWN:Record<string,{upstream:string;pin:string;license:string;per_file:Record<string,number>}>={
  'spinner-cat':{upstream:'felix980131/taxi-horse',pin:'f6dfd7c',license:'LICENSE.taxi-horse',per_file:{'README.md':2,'NOTICE':2,'LICENSE.taxi-horse':1,'hooks/spinner-cat.tsx':4,'hooks/cat.tsx':2}},
};
/** The one module Claude Code loads for jstack; it registers every other mod. */
const LOADER='loader';

/** The single entry module a mod's own hooks.json declares, or undefined. */
function entryOf(dir:string):string|undefined{const modules:unknown=json(join(dir,'hooks/hooks.json'))?.modules;return Array.isArray(modules)&&modules.length===1&&typeof modules[0]==='string'?modules[0].replace(/^\.\//,''):undefined;}
function manifestCheck(name:string,dir:string):void{
  const manifest=json(join(dir,'.claude-plugin/plugin.json'));
  check(`${name}: plugin.json names the folder and the MIT license`,manifest?.name===name&&manifest?.license==='MIT',`${manifest?.name} ${manifest?.license}`);
}

function main():number{
  const present=readdirSync(MODS,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name).sort();
  check('Mods: every mod folder is declared by this suite',JSON.stringify(present)===JSON.stringify([...Object.keys(DECLARED),...Object.keys(OWN),LOADER].sort()),present.join(', '));
  // Inside a built package Claude reads the package-root hooks/ copy, so that copy must exist; a bare payload has only its own.
  const inPackage=exists(join(dirname(ROOT),'.claude-plugin/plugin.json')),claudeFile=inPackage?join(dirname(ROOT),'hooks/claude-hooks.json'):join(ROOT,'hooks/claude-hooks.json');
  const claude=json(claudeFile);
  for(const [name,spec] of Object.entries(DECLARED)){
    const dir=join(MODS,name),record=read(join(dir,'UPSTREAM.sha256'));
    // Byte binding: walk the folder, not the record, so a deleted record cannot hide a file.
    const header=/^# SHA-256 of imported files: ([^\s/]+\/[^\s/]+) @ ([0-9a-f]{40}) /m.exec(record);
    check(`${name}: UPSTREAM.sha256 names its repository and a full commit`,header,header?'':'no header');
    const reviewed=exists(join(dir,'UPSTREAM.sha256'))&&sha256(join(dir,'UPSTREAM.sha256'))===spec.record;
    check(`${name}: UPSTREAM.sha256 is the reviewed record`,reviewed,reviewed?'':'regenerated without updating this suite');
    const listed=new Map([...record.matchAll(/^([0-9a-f]{64}) {2}(\S.*)$/gm)].map(m=>[m[2],m[1]]));
    for(const rel of files(dir).filter(rel=>!LOCAL.includes(rel)))check(`${name}: ${rel} is recorded with its upstream bytes`,listed.get(rel)===sha256(join(dir,rel)),listed.get(rel)===sha256(join(dir,rel))?'':listed.has(rel)?'bytes differ from the record':'not recorded');
    check(`${name}: UPSTREAM.sha256 lists only files that exist`,[...listed.keys()].every(rel=>exists(join(dir,rel))),[...listed.keys()].filter(rel=>!exists(join(dir,rel))).join(', '));
    // Provenance the NOTICE must keep in step with the record.
    const notice=read(join(dir,'NOTICE')),repo=header?.[1]??'(unknown)',pin=header?.[2]??'(unknown)';
    check(`${name}: NOTICE links the upstream repository`,notice.includes(`https://github.com/${repo}`),repo);
    check(`${name}: NOTICE records the pinned commit`,notice.includes(`\`${pin.slice(0,7)}\``),pin.slice(0,7));
    check(`${name}: NOTICE says the copy is unchanged and names the local additions`,notice.includes('unchanged copy')&&notice.includes('the only local additions'));
    check(`${name}: NOTICE says the command is not namespaced`,notice.includes(`\`/${spec.command}\` registers under that bare name`)&&notice.includes(`\`/jstack:${spec.command}\` does not exist`));
    const license=read(join(dir,'LICENSE'));
    check(`${name}: LICENSE carries the MIT terms`,license.startsWith('MIT License')&&license.includes('Permission is hereby granted, free of charge'));
    // The mod stays a mod, so claude plugin test can run its upstream tests in place.
    manifestCheck(name,dir);
    const modules:unknown=json(join(dir,'hooks/hooks.json'))?.modules,own=Array.isArray(modules)?modules.filter((m):m is string=>typeof m==='string'):[];
    check(`${name}: its hooks.json names modules that exist`,own.length>0&&own.length===(modules as unknown[]).length&&own.every(m=>exists(join(dir,'hooks',m))),JSON.stringify(modules));
    const code=own.map(m=>read(join(dir,'hooks',m))).join('\n');
    check(`${name}: a module registers /${spec.command}`,new RegExp(`const COMMAND = '${spec.command}'`).test(code)&&code.includes('command: COMMAND'));
    check(`${name}: README says the mod only observes`,read(join(dir,'README.md')).includes('It only observes'));
    check_contract_coverage(check,SUITE_FILE,dir,{per_file:spec.per_file});
  }
  for(const [name,spec] of Object.entries(OWN)){
    const dir=join(MODS,name),entry=entryOf(dir),code=entry?read(join(dir,'hooks',entry)):'';
    manifestCheck(name,dir);
    check(`${name}: its hooks.json names one module that exists`,entry!==undefined&&exists(join(dir,'hooks',entry)),entry);
    const notice=read(join(dir,'NOTICE'));
    check(`${name}: NOTICE links the adapted upstream and records its pin`,notice.includes(`https://github.com/${spec.upstream}`)&&notice.includes(`\`${spec.pin}\``),spec.upstream);
    check(`${name}: NOTICE says what was adapted and that it was not copied`,notice.includes('Adapted from')&&notice.includes('not copied')&&notice.includes(spec.license));
    const license=read(join(dir,spec.license));
    check(`${name}: ${spec.license} carries the upstream MIT terms`,license.startsWith('MIT License')&&license.includes('Permission is hereby granted, free of charge')&&license.includes(spec.upstream.split('/')[0]??''));
    // Off by default: only spinnerCat set to true in the dashboard's display config turns it on.
    check(`${name}: the module reads its switch from the dashboard display config`,code.includes("'.claude/claude-dashboard.local.json'")&&/spinnerCat\s*===\s*true/.test(code));
    check(`${name}: the module draws only beside the terminal Spinner`,code.includes("component: 'Spinner'")&&code.includes("e.surface !== 'terminal'"));
    const client=/module="\.\/([\w-]+\.tsx)"/.exec(code)?.[1],surface=client?read(join(dir,'hooks',client)):'';
    check(`${name}: the surface module it mounts exists and draws`,client!==undefined&&/export default function \w+/.test(surface),client);
    check(`${name}: the cat stops while the window is unfocused or motion is reduced`,surface.includes('isWindowFocused')&&surface.includes('isMotionReduced'));
    const readme=read(join(dir,'README.md'));
    check(`${name}: README says how to turn it on and where it draws`,readme.includes('"spinnerCat": true')&&readme.includes('고양이 스피너')&&readme.includes('Claude Code terminal'));
    check(`${name}: README says it writes nothing and calls no network`,readme.includes('it writes')&&readme.includes('nothing, calls no network'));
    check_contract_coverage(check,SUITE_FILE,dir,{per_file:spec.per_file});
  }
  // The switch is documented where the agent acts on it, and dashboard setup keeps it.
  const dashboard=read(join(ROOT,'skills/dashboard/SKILL.md'));
  check('spinner-cat: the dashboard skill says how to turn it on and off',dashboard.includes('"spinnerCat": true')&&dashboard.includes('고양이 스피너 켜줘')&&dashboard.includes('고양이 스피너 꺼줘'));
  check('spinner-cat: /dashboard-setup keeps the spinnerCat key',read(join(ROOT,'commands/dashboard-setup.md')).includes('keep that key and its value'));
  for(const readme of ['README.md','README.ko.md'])check(`spinner-cat: ${readme} says how to turn it on`,read(join(ROOT,readme)).includes('고양이 스피너')&&read(join(ROOT,readme)).includes('"spinnerCat": true'));
  // The loader: one module that registers every other mod from its own folder.
  const loaderDir=join(MODS,LOADER),loaderEntry=entryOf(loaderDir),loaderCode=loaderEntry?read(join(loaderDir,'hooks',loaderEntry)):'';
  manifestCheck(LOADER,loaderDir);
  check(`${LOADER}: its hooks.json names one module that exists`,loaderEntry!==undefined&&exists(join(loaderDir,'hooks',loaderEntry)),loaderEntry);
  for(const name of [...Object.keys(DECLARED),...Object.keys(OWN)]){
    const entry=entryOf(join(MODS,name)),alias=/import \{ register as (\w+) \} from '\.\.\/\.\.\/([\w-]+)\/hooks\/([\w.-]+)'/g;
    const imported=[...loaderCode.matchAll(alias)].find(m=>m[2]===name&&m[3]===entry);
    check(`${LOADER}: registers ${name} from its own entry module`,imported!==undefined&&loaderCode.includes(`${imported[1]}(on, options)`),entry);
  }
  check_contract_coverage(check,SUITE_FILE,loaderDir,{per_file:{}});
  // Module paths resolve from the hooks/ directory Claude reads; it loads one hooks module per plugin.
  const declaredModules:unknown=claude?.modules;
  check('Wiring: the Claude hook file names one module, the most Claude Code loads per plugin',Array.isArray(declaredModules)&&declaredModules.length===1,JSON.stringify(declaredModules));
  check('Wiring: the Claude hook file loads the loader',JSON.stringify(declaredModules)===JSON.stringify([`../payload/mods/${LOADER}/hooks/${loaderEntry}`]),JSON.stringify(declaredModules));
  check('Wiring: every Claude hook module resolves into the payload',Array.isArray(declaredModules)&&declaredModules.length>0&&declaredModules.every(m=>typeof m==='string'&&m.startsWith('../payload/')&&exists(join(ROOT,m.slice('../payload/'.length)))));
  for(const shared of ['hooks/hooks.json','hooks/codex-hooks.json']){const value=json(join(ROOT,shared));check(`Wiring: ${shared}, which Codex reads, exists and declares no modules`,value!==undefined&&!('modules' in value));}
  check('Docs: NOTICE.md lists each mod with an upstream',[...Object.keys(DECLARED),...Object.keys(OWN)].every(name=>read(join(ROOT,'NOTICE.md')).includes(`\`hosts/claude/mods/${name}\``)));
  check('Docs: CAPABILITIES.md documents each mod command and the spinner cat switch',Object.values(DECLARED).every(spec=>read(join(ROOT,'CAPABILITIES.md')).includes(`\`/${spec.command}\``))&&Object.keys(OWN).every(name=>read(join(ROOT,'CAPABILITIES.md')).includes(`\`${name}\``))&&read(join(ROOT,'CAPABILITIES.md')).includes('"spinnerCat": true'));
  check_no_constant_assertions(check,SUITE_FILE);
  check_total(check,results,61);
  const passed=results.filter(([,ok])=>ok).length;
  console.log(`\n${passed}/${results.length} 통과`);
  return passed===results.length?0:1;
}
process.exitCode=main();
