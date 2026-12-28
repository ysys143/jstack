/**
 * Cheap deterministic style check of documents, without an LLM, plus the writing brief compiled
 * from the same rules. Advisory by default: only findings at --fail-on severity set a failing exit.
 */
import {fileURLToPath} from 'node:url';
import {read,entry} from './_common.js';
import {parse_taxonomy,type Rule} from './taxonomy_rules.js';
import {findings,default_taxonomy} from './revision_diff.js';

const RANK:Record<string,number>={S1:1,S2:2,S3:3};
export function lineOf(text:string,offset:number):number {return [...text].slice(0,offset).filter(point=>point==='\n').length+1;}
/** One line per ANCHORED rule that applies to the profile: severity, name and usual repair. */
export function brief(taxonomyPath:string,profile?:string):string {
  const applies=(rule:Rule)=>rule.klass==='ANCHORED'&&(!profile||!rule.profiles||rule.profiles.includes(profile));
  const rules=Object.values(parse_taxonomy(taxonomyPath).rules).filter(applies).sort((a,b)=>(RANK[a.severity??'S3']??3)-(RANK[b.severity??'S3']??3));
  return ['Writing brief: avoid these patterns while drafting.',...rules.map(rule=>`- ${rule.id} [${rule.severity??'-'}] ${rule.name}${rule.action?` -> ${rule.action}`:''}`)].join('\n');
}
const USAGE='prose_lint.js [--taxonomy FILE] [--profile NAME] [--fail-on S1|S2|S3|never] FILE... | --brief [--lang en|ko]';
export function main(argv:string[]):number {
  const options:Record<string,string>={},files:string[]=[];let compile=false;
  for(let i=0;i<argv.length;i++){
    const value=argv[i]!;
    if(value==='--help'){console.log(USAGE);return 0;}
    if(value==='--brief'){compile=true;continue;}
    if(['--taxonomy','--profile','--fail-on','--lang'].includes(value)){const next=argv[++i];if(!next)throw Error('Missing value for '+value);options[value.slice(2)]=next;continue;}
    if(value.startsWith('--'))throw Error('Invalid argument: '+value);
    files.push(value);
  }
  const failOn=options['fail-on']??'S1';
  if(failOn!=='never'&&!RANK[failOn])throw Error('--fail-on takes S1, S2, S3 or never');
  if(compile){
    const name=options.lang==='ko'?'ai-tell-taxonomy.md':'en-taxonomy.md';
    console.log(brief(options.taxonomy??fileURLToPath(new URL(`../references/${name}`,import.meta.url)),options.profile));return 0;
  }
  if(!files.length)throw Error(USAGE);
  let failed=0,total=0;
  for(const file of files){
    const text=read(file);
    for(const item of findings(text,options.taxonomy??default_taxonomy(text),options.profile)){
      total++;if(failOn!=='never'&&(RANK[item.severity??'S3']??3)<=RANK[failOn]!)failed++;
      console.log(`${file}:${lineOf(text.normalize('NFC'),Number(item.candidate_id.split(':')[1]))}: ${item.rule_id} [${item.severity??'-'}] ${item.text_span}`);
    }
  }
  console.log(`prose lint: ${total} findings, ${failed} at or above ${failOn}`);
  return failed?1:0;
}
entry(import.meta.url,main);
