/**
 * Separate prose from the parts of a document that style rules must not judge.
 * The same segmentation feeds preservation checks, which watch the excluded parts for change.
 * Reimplemented from the segmentation idea in 0xBreadguy/ai-slop-lint (MIT OR Apache-2.0).
 */
export type SpanKind='frontmatter'|'fence'|'indented'|'blockquote'|'comment'|'code'|'url'|'quote';
export interface ProtectedSpan {kind:SpanKind;text:string;}
export interface Segmented {
  /** The document with every excluded code point replaced by a space: code point offsets and line breaks are unchanged. */
  prose:string;
  spans:ProtectedSpan[];
}
const blank=(text:string)=>text.replace(/[^\n]/gu,' ');
const LIST=/^\s*(?:[-*+]|\d{1,3}[.)])\s/;
const INLINE=/(<!--[\s\S]*?-->)|(?<!`)(`+)(?!`)([^\n]*?[^`\n])\2(?!`)|(\]\()([^)\s]+)|(https?:\/\/[^\s<>()[\]"'`가-힣]*[^\s<>()[\]"'`가-힣.,;:!?*_])|(["“「『])([^"“”「」『』\n]+)(["”」』])/gu;

export function segment(text:string):Segmented {
  const lines=text.split('\n'),spans:ProtectedSpan[]=[],out=[...lines];
  const take=(kind:SpanKind,from:number,to:number,value=lines.slice(from,to+1).join('\n'))=>{spans.push({kind,text:value});for(let i=from;i<=to;i++)out[i]=blank(lines[i]!);};
  let index=0;
  // A leading rule is front matter only when a key follows it; otherwise it is a thematic break.
  const delimiter=/^(---|\+\+\+)\s*$/.exec(lines[0]??'')?.[1];
  if(delimiter&&/^["']?[\w.-]+["']?\s*[:=]/.test(lines[1]??'')){
    const end=lines.findIndex((line,i)=>i>0&&line.trimEnd()===delimiter);
    if(end>0){take('frontmatter',0,end);index=end+1;}
  }
  let previousBlank=true,inList=false;
  for(;index<lines.length;index++){
    const line=lines[index]!,fence=/^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if(fence){
      let end=index+1;
      const closes=new RegExp(`^\\s*\\${fence[0]}{${fence.length},}\\s*$`);
      while(end<lines.length&&!closes.test(lines[end]!))end++;
      take('fence',index,Math.min(end,lines.length-1),lines.slice(index+1,end).join('\n'));
      index=end;previousBlank=false;continue;
    }
    if(!line.trim()){previousBlank=true;continue;}
    if(previousBlank&&!inList&&/^(?: {4}|\t)/.test(line)){
      let end=index;
      while(end+1<lines.length&&/^(?: {4}|\t)/.test(lines[end+1]!))end++;
      take('indented',index,end);index=end;previousBlank=false;continue;
    }
    if(/^\s*>/.test(line)){take('blockquote',index,index);previousBlank=false;continue;}
    inList=LIST.test(line)||inList&&/^\s/.test(line);
    previousBlank=false;
  }
  const prose=out.join('\n').replace(INLINE,(match,comment,ticks,code,link,destination,url,open,quoted,close)=>{
    if(comment){spans.push({kind:'comment',text:comment});return blank(match);}
    if(ticks){spans.push({kind:'code',text:code.trim()});return blank(match);}
    if(link){spans.push({kind:'url',text:destination});return link+blank(destination);}
    if(url){spans.push({kind:'url',text:url});return blank(url);}
    // Delimiters stay, so punctuation rules still see the quotation marks.
    spans.push({kind:'quote',text:quoted});return open+blank(quoted)+close;
  });
  return {prose,spans};
}
export const spanTexts=(spans:ProtectedSpan[],...kinds:SpanKind[])=>spans.filter(span=>kinds.includes(span.kind)).map(span=>span.text);
