/**
 * Compare style findings of a source and its rewrite occurrence by occurrence, so that fixing one
 * instance while adding the same pattern elsewhere is still reported as introduced.
 */
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {args,read,entry} from './_common.js';
import {parse_taxonomy,normalize} from './taxonomy_rules.js';
import {match_rule} from './rule_match.js';

export interface Finding {rule_id:string;severity:string|null;text_span:string;sentence:string;candidate_id:string;}
export interface Revision {resolved:Finding[];remaining:Finding[];introduced:Finding[];kept:Finding[];}

/** The Korean taxonomy for mostly Hangul text, the English one otherwise. */
export function default_taxonomy(text:string):string {
  const hangul=text.match(/[가-힣]/g)?.length??0,latin=text.match(/[A-Za-z]/g)?.length??0;
  const name=hangul*3>latin?'ai-tell-taxonomy.md':'en-taxonomy.md';
  return fileURLToPath(new URL(`../references/${name}`,import.meta.url));
}
export function findings(text:string,taxonomyPath:string,profile?:string):Finding[] {
  const source=normalize(text),out:Finding[]=[];
  for(const [id,rule]of Object.entries(parse_taxonomy(taxonomyPath).rules)){
    if(rule.klass!=='ANCHORED')continue;
    for(const hit of match_rule(rule,source,{profile}))
      out.push({rule_id:id,severity:rule.severity,text_span:hit.text,sentence:hit.sentence,candidate_id:`${id}:${hit.start}`});
  }
  return out;
}
const bigrams=(value:string)=>{const points=[...value.toLowerCase()];return new Set(points.slice(1).map((point,i)=>points[i]+point));};
function similarity(left:string,right:string):number {
  if(left===right)return 1;
  const a=bigrams(left),b=bigrams(right);if(!a.size||!b.size)return 0;
  return 2*[...a].filter(item=>b.has(item)).length/(a.size+b.size);
}
/** Below this sentence similarity two hits of one rule are different occurrences. */
export const SAME_SENTENCE=0.5;
export function compare(before:Finding[],after:Finding[],kept:Set<string>=new Set()):Revision {
  const pairs:{score:number;old:number;new:number}[]=[];
  before.forEach((left,i)=>after.forEach((right,j)=>{
    if(left.rule_id!==right.rule_id)return;
    const score=similarity(left.sentence,right.sentence);if(score>=SAME_SENTENCE)pairs.push({score,old:i,new:j});
  }));
  const usedOld=new Set<number>(),usedNew=new Set<number>(),result:Revision={resolved:[],remaining:[],introduced:[],kept:[]};
  for(const pair of pairs.sort((a,b)=>b.score-a.score)){
    if(usedOld.has(pair.old)||usedNew.has(pair.new))continue;
    usedOld.add(pair.old);usedNew.add(pair.new);
    (kept.has(before[pair.old]!.candidate_id)?result.kept:result.remaining).push(after[pair.new]!);
  }
  result.resolved=before.filter((_,i)=>!usedOld.has(i));result.introduced=after.filter((_,j)=>!usedNew.has(j));
  return result;
}
export function revision_diff(before:string,after:string,taxonomyPath=default_taxonomy(before),detectionPath?:string,profile?:string):Revision {
  const kept=new Set<string>(detectionPath?(JSON.parse(read(detectionPath)).kept??[]).map((item:any)=>item.candidate_id):[]);
  return compare(findings(before,taxonomyPath,profile),findings(after,taxonomyPath,profile),kept);
}
export function main(argv:string[]):number {
  const options=args(argv,['--before','--after','--taxonomy','--detection','--profile'],['before','after']);
  if(options.help){console.log('revision_diff.js --before FILE --after FILE [--taxonomy FILE] [--detection JSON] [--profile NAME]');return 0;}
  for(const path of [options.before!,options.after!])if(!existsSync(path))throw Error(`file missing: ${path}`);
  const result=revision_diff(read(options.before!),read(options.after!),options.taxonomy,options.detection,options.profile);
  console.log(JSON.stringify(result,null,2));
  return result.introduced.length?1:0;
}
entry(import.meta.url,main);
