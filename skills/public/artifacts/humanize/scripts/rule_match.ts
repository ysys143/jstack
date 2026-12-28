/** Apply one ANCHORED rule, with its context conditions, to the prose of a document. */
import {pyLen,surfaceRegex} from './_common.js';
import {segment} from '../../../../../scripts/markdown_segment.js';
import type {Rule} from './taxonomy_rules.js';

export interface Hit {start:number;end:number;text:string;sentence:string;}
const BOUNDARY=/[.!?。…\n]/u;
const MARKERS=/^[\s#>*_\-+"'“‘(\[]*(?:\d{1,3}[.)]\s*)?[\s*_"'“‘(\[]*$/u;

function atPosition(prose:string,from:number,to:number,position:string):boolean {
  const head=prose.slice(0,from);
  if(position==='doc-start')return MARKERS.test(head.trimStart());
  if(position==='para-start')return MARKERS.test(head.split(/\n[ \t]*\n/).at(-1)!.trimStart());
  if(position==='sent-start')return MARKERS.test(head.split(/[.!?。…\n]/u).at(-1)!);
  if(position==='clause-end')return /^[\s"'”’)\]*_]*(?:$|[.!?。…,;:\n])/u.test(prose.slice(to));
  return true;
}
function near(prose:string,from:number,to:number,words:string[]):boolean {
  const left=prose.slice(0,from).split(BOUNDARY).at(-1)!,right=prose.slice(to).split(BOUNDARY)[0]!;
  const tokens=(value:string)=>value.toLowerCase().match(/[\p{L}\p{N}-]+/gu)??[];
  const window=new Set([...tokens(left).slice(-8),...tokens(right).slice(0,8)]);
  return words.some(word=>window.has(word.toLowerCase()));
}
export function match_rule(rule:Rule,text:string,options:{profile?:string;prose?:string}={}):Hit[] {
  if(!rule.surface||options.profile&&rule.profiles&&!rule.profiles.includes(options.profile))return [];
  const prose=options.prose??segment(text).prose,points=[...text],hits:Hit[]=[];
  for(const match of prose.matchAll(surfaceRegex(rule.surface,true))){
    if(!match[0])continue;
    const from=match.index,to=from+match[0].length;
    if(rule.position&&!atPosition(prose,from,to,rule.position))continue;
    if(rule.exclude_near&&near(prose,from,to,rule.exclude_near))continue;
    const start=pyLen(prose.slice(0,from)),end=start+pyLen(match[0]);
    const before=points.slice(0,start).join('').split(BOUNDARY).at(-1)!,after=points.slice(end).join('').split(BOUNDARY)[0]!;
    const span=points.slice(start,end).join('');
    hits.push({start,end,text:span,sentence:(before+span+after).replace(/\s+/g,' ').trim()});
  }
  if(rule.min_hits&&hits.length<rule.min_hits)return [];
  if(rule.max_per_1000_words!==undefined){
    const words=prose.match(/\S+/g)?.length??0;
    if(hits.length*1000<=rule.max_per_1000_words*words)return [];
  }
  return hits;
}
