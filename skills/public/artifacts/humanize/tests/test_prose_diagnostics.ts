/** Segmentation, context conditions, occurrence tracking and preservation anchors. */
import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {segment} from '../../../../../scripts/markdown_segment.js';
import {machineTextCheck} from '../../../../../scripts/content_contract.js';
import {parse_taxonomy} from '../scripts/taxonomy_rules.js';
import {match_rule} from '../scripts/rule_match.js';
import {lint} from '../scripts/lint_taxonomy.js';
import {build_candidates} from '../scripts/prescan.js';
import {compare,findings,revision_diff} from '../scripts/revision_diff.js';
import {brief,main as proseLint} from '../scripts/prose_lint.js';

const EN=resolve(dirname(fileURLToPath(import.meta.url)),'..','references','en-taxonomy.md');
function file(t:TestContext,name:string,text:string){const root=mkdtempSync(join(tmpdir(),'prose-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const path=join(root,name);writeFileSync(path,text);return path;}

test('segmentation hides non-prose and keeps code point offsets',()=>{
  const text='---\ntitle: delve\n---\n# Head \u{1F600}\n\n```sh\ndelve\n```\n\n> delve\n\nUse `delve` at https://x.io/delve and say "delve".\n\n- item\n\n    delve in a list\n\n<!-- delve -->\n';
  const {prose,spans}=segment(text);
  assert.equal([...prose].length,[...text].length);
  assert.equal(prose.split('\n').length,text.split('\n').length);
  assert.equal(prose.match(/delve/g)?.length,1,'only the list continuation is prose');
  assert.deepEqual([...new Set(spans.map(span=>span.kind))].sort(),['blockquote','code','comment','fence','frontmatter','quote','url']);
});
test('a leading thematic break is not front matter',()=>{
  assert.match(segment('---\n\nWe delve.\n\n---\n').prose,/delve/);
});
test('prescan ignores code and quotations and reports the original span',t=>{
  const path=file(t,'in.md','```\ndelve tapestry\n```\n\n> delve\n\nWe delve \u{1F600} here.\n');
  const found=build_candidates(path,EN).candidates.filter((item:any)=>item.rule_id==='EN-7');
  assert.deepEqual(found.map((item:any)=>item.text_span),['delve']);
});
test('every context rule passes its own fixtures, and a broken fixture fails lint',t=>{
  assert.deepEqual(lint(EN)[1],[]);
  assert.equal(Object.values(parse_taxonomy(EN).rules).filter(rule=>rule.bad&&rule.ok).length,12);
  const broken=file(t,'t.md',readFileSync(EN,'utf8').replace('- ok: Read that again after checking the checksum table.','- ok: It failed. Read that again.'));
  assert.match(lint(broken)[1].join('\n'),/\[ok fixture\] EN-47/);
});
test('min_hits, density and profile conditions',()=>{
  const rule={id:'T-1',name:'t',severity:'S3',klass:'ANCHORED',surface:'very',metric:null,line:1};
  assert.equal(match_rule({...rule,min_hits:2},'very good').length,0);
  assert.equal(match_rule({...rule,max_per_1000_words:600},'very good').length,0);
  assert.equal(match_rule({...rule,max_per_1000_words:400},'very good').length,1);
  assert.equal(match_rule({...rule,profiles:['readme']},'very good',{profile:'blog'}).length,0);
});
test('a pattern moved to another sentence is introduced, not remaining',()=>{
  const diff=compare(findings('We delve into caching. The queue is short.',EN),findings('We study caching. Now the retry queue will delve.',EN));
  assert.equal(diff.resolved.length,1);assert.equal(diff.introduced.length,1);assert.equal(diff.remaining.length,0);
});
test('an unchanged or deliberately kept occurrence stays',t=>{
  const before='We delve into caching.';
  assert.equal(revision_diff(before,before,EN).remaining.length,1);
  const detection=file(t,'d.json',JSON.stringify({kept:[{candidate_id:findings(before,EN)[0]!.candidate_id}]}));
  assert.equal(revision_diff(before,before,EN,detection).kept.length,1);
});
test('technical anchors: unit, sign, URL, flag, identifier, code and English negation',()=>{
  const failures=(a:string,b:string)=>machineTextCheck(a,b).failures.join(' ');
  assert.match(failures('10 ms','10 s'),/numbers-changed/);
  assert.match(failures('set -5 now','set 5 now'),/numbers-changed/);
  assert.equal(failures('10 ms','10ms'),'');
  assert.equal(failures('pages 10-20','pages 10-20 only'),'');
  assert.match(failures('https://a.io/x','https://a.io/y'),/urls-changed/);
  assert.match(failures('pass --verbose','pass it'),/flags-changed/);
  assert.match(failures('call get_user()','call get_users()'),/identifiers-changed/);
  assert.match(failures('```\na > x\n```','```\na < x\n```'),/code-changed/);
  assert.ok(machineTextCheck('It cannot run.','It can run.').review_flags.includes('negation-changed'));
});
test('prose lint fails only at the chosen severity and compiles a brief',t=>{
  const path=file(t,'a.md','We delve.\n');
  const log=t.mock.method(console,'log',()=>{});
  assert.equal(proseLint([path]),0);
  assert.equal(proseLint(['--fail-on','S2',path]),1);
  assert.ok(log.mock.calls.some(call=>String(call.arguments[0]).includes('a.md:1: EN-7')));
  assert.match(brief(EN),/EN-55 \[S1\] .* -> cut/);
});
