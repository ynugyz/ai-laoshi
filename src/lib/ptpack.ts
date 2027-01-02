import {cleanLessonText} from './lessonText.ts';
import {revisionIdForText} from './sourceAnchor.ts';
import {numberValue} from './numeric.ts';
import {normalizeCloze} from './cloze.ts';
import type {Drill} from './drill.ts';

function expressions(value:unknown):string[]{
  if(typeof value!=='string'||!value.startsWith('[')||!value.endsWith(']')||value.includes(' for '))return array(value).map(String)
  let depth=0,last=1
  const parts:string[]=[]
  for(let i=1;i<value.length-1;i++){
    if(value[i]==='(')depth++;
    if(value[i]===')')depth--;
    if(value[i]===','&&!depth){parts.push(value.slice(last,i).trim());last=i+1}
  }
  parts.push(value.slice(last,-1).trim())
  return parts
}
function references(s:string){return Array.from(s.matchAll(/\[([a-z][a-z0-9_.-]+)\]/gi),m=>m[1])}
function quoteInSection(sec:Section,quote:string,text:string){
  const refs=references(quote)
  return refs.length?refs.every(id=>sec.blocks.some(b=>b.id===id)):eq(text).includes(eq(quote))
}
export function findQuote(sec:Section,quote:string){
  const block=sec.blocks.find(b=>b.id===references(quote)[0])
  return block?blockText(block).slice(0,1600):quote
}

import type {CoursePack} from './coursePack.ts';
export const CANONICAL_ERROR_TAGS=[
  'row-op-sign','det-scale-power','cofactor-sign-perm','matrix-noncommute','rank-condition',
  'pivot-free-var','solution-structure','ortho-normalize','eigen-check','quad-half-posdef','concept-term-boundary'
] as const
export type CanonicalErrorTag=typeof CANONICAL_ERROR_TAGS[number]
export type CauseKind='slip'|'concept'|'stuck'
export type SectionExamMeta={weight:number;tier:'core-floor'|'standard'|'droppable';drop_reason?:string;must_formulas?:string[]}
export type StepCheckpoint={id:string;label:string;tag:CanonicalErrorTag;cause_type:CauseKind;nudge:string;scaffold?:string}
export type BreakthroughCheck={prompt:string;options:[string,string,string];answer:0|1|2}
export type Mistake={tag?:CanonicalErrorTag;cause_type?:CauseKind;wrong_idea:string;detect:string;ask:string;mastered_when:string;evidence:'blind'|'pending'};
export type Coach={exam?:SectionExamMeta;say:string;misconceptions:Mistake[];pass_criteria:{closed_book:true;no_hint:true;transfer:true};must_know:boolean;prereq:string[];review_days:number[]};
export type Problem={checkpoints?:StepCheckpoint[];breakthrough?:BreakthroughCheck;id:string;section:string;level:0|1|2|3;kind:'single'|'cloze'|'numeric'|'multi'|'open';
  stem:string;options?:string[]|null;params:Record<string,unknown>;answers:string[];solution:{step:string;why:string}[];
  traps:{value:string;wrong_idea:string;why:string;slot?:number}[];hint:string;source_quote:string;
  verify:string[];rubric:string[]};
type Block=Record<string,any>;
type Section={id:string;title:string;syllabus_ref:string;blocks:Block[]};
export type PTPack={format:'ai-laoshi-pack';version:2;meta:{
  id:string;title:string;version:number;authors:string[];contributors:string[];license:string;kind:'concept'|'calculation';
  course:Record<string,unknown>;audience:Record<string,unknown>;
  syllabus:{source:string;url:string;license:string;items:{id:string;title:string}[]}
};lecture:{sections:Section[]};coach:Record<string,Coach>;items:Problem[]};

function requireThat(value:unknown,reason:string):asserts value {if(!value)throw Error('课程包 v2 · '+reason)}
function fields(x:any,keys:string,where:string){
  requireThat(x && typeof x==='object'&&!Array.isArray(x),where+' 需要对象');
  const allowed=keys.split(' ');
  requireThat(Object.keys(x).every(k=>allowed.includes(k)),where+' 含未允许的字段');
}
function string(x:any){return typeof x==='string'&&!!x.trim()}
function id(x:any){return string(x)&&/^[a-z0-9][a-z0-9_.-]{0,90}$/i.test(x)&&!['prototype','constructor'].includes(x)}
function list(x:any){return Array.isArray(x)&&x.length>0}
function array(x:any){return Array.isArray(x)?x:x==null?[]:[x]}
function unique(rows:string[]){return rows.every(id)&&new Set(rows).size===rows.length}
function eq(s:string){return s.replace(/\s/g,'')}
function match(a:string,b:string){
  const x=numberValue(a),y=numberValue(b);
  return !!(x&&y&&x.n*y.d===y.n*x.d)
}
function sameTrapValue(a:string,b:string){
  const x=numberValue(a),y=numberValue(b);
  return x&&y?x.n*y.d===y.n*x.d:a.normalize('NFKC').trim()===b.normalize('NFKC').trim();
}

// Parse a small arithmetic grammar. Never run expressions from a course as scripts.
export function verifyNumber(source:string,params:Record<string,unknown>,answer:string){
  if(typeof source!=='string'||source.length>300)return false;
  const search=source.match(/^\[m for m in range\((\d+),\s*(\d+)\) if ([^=]+)==\s*([^\]]+)\]\[0\]$/);
  if(search){
    const lo=Number(search[1]),hi=Number(search[2]);
    if(hi>200||lo<0)return false;
    const right=search[4].match(/^Fraction\((\d+),\s*(\d+)\)$/);
    if(!right)return false;
    for(let m=lo;m<hi;m++)if(verifyNumber(search[3],{...params,m},right[1]+'/'+right[2]))return match(String(m),answer);
    return false;
  }
  source=source.replace(/Fraction\(['"](\d+(?:\.\d+)?)['"]\)/g,'($1)');
  const tokens=source.match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|\*\*|[()+*,\/-]/g);
  if(!tokens||tokens.join('')!==eq(source))return false;
  let pos=0;
  const take=(v:string)=>tokens[pos]===v&&++pos;
  function atom():number {
    if(take('-'))return -atom();
    if(take('+'))return atom();
    if(take('(')){const n=add();return take(')')?n:NaN}
    if(take('comb')){
      if(!take('('))return NaN;
      const n=add();if(!take(','))return NaN;
      const k=add();
      if(!take(')')||!Number.isInteger(n)||!Number.isInteger(k)||n<0||n>200||k<0||k>n)return NaN;
      let v=1;for(let i=1;i<=k;i++)v=v*(n-i+1)/i;
      return v;
    }
    if(take('Rational')||take('Fraction')){
      if(!take('('))return NaN;
      const a=add();if(!take(','))return NaN;
      const b=add();return take(')')?a/b:NaN;
    }
    const word=tokens![pos++];
    const num=Object.hasOwn(params,word)?params[word]:word;
    return typeof num==='number'||typeof num==='string'&&/^\d+(\.\d+)?$/.test(num)?Number(num):NaN;
  }
  function power():number{const a=atom();return take('**')?a**power():a}
  function product(){let v=power();while(true){if(take('*'))v*=power();else if(take('/'))v/=power();else return v}}
  function add(){let v=product();while(true){if(take('+'))v+=product();else if(take('-'))v-=product();else return v}}
  const value=add(),key=numberValue(answer);
  return !!key&&Number.isFinite(value)&&pos===tokens.length&&Math.abs(value-Number(key.n)/Number(key.d))<1e-9;
}
const base='type id section ';
const blockKeys:Record<string,string>={
  chapter_header:'chapter title toc_collapsible toc_default_open toc',section_header:'title',
  key_point:'text',definition:'terms note',table:'caption headers rows',diagram:'caption svg_alt',
  formula:'name equations meaning',example:'title problem steps result',
};
export function blockText(b:Block):string {
  requireThat(Object.hasOwn(blockKeys,b.type),'未知讲义块');
  fields(b,base+blockKeys[b.type],'lecture.blocks');
  switch(b.type){
    case 'chapter_header':return [b.chapter,b.title].filter(Boolean).join(' ');
    case 'section_header':return b.title;
    case 'key_point':return b.text;
    case 'definition':return [...b.terms.map((t:any)=>{
      fields(t,'term symbol gloss','definition');return [t.term,t.symbol,t.gloss].filter(Boolean).join('　')
    }),b.note].filter(Boolean).join('\n');
    case 'table':return [b.caption,b.headers.join('\t'),...b.rows.map((r:any[])=>r.join('\t'))].filter(Boolean).join('\n');
    case 'diagram':return [b.caption,b.svg_alt].filter(Boolean).join('\n');
    case 'formula':requireThat(string(b.meaning)&&list(b.equations),'公式缺少释义');
      return [b.name,...b.equations.map((e:any)=>{fields(e,'latex mathml','formula');return '$$'+e.latex+'$$'}),b.meaning].filter(Boolean).join('\n');
    case 'example':requireThat(string(b.problem)&&string(b.result)&&list(b.steps),'例题不完整');
      return [b.title,b.problem,...b.steps.map((s:any)=>{fields(s,'step action math_latex mathml reason','example');return [s.action,s.math_latex?'$'+s.math_latex+'$':'',s.reason].filter(Boolean).join('　')}),b.result].filter(Boolean).join('\n');
  }
  throw Error('未知讲义块')
}
function checkSafety(x:any,depth=0){
  requireThat(depth<20,'字段过深');
  if(typeof x==='string'){
    requireThat(x.length<=50000&&!/[\w.+-]{1,64}@[\w.-]+[.]\w+|[/\\](?:Users|home|private|Volumes)[/\\]|[a-z]:[\\/](?!\/)|\bsk-[\w-]{8,}|(?:身份证|姓名|学号|班级)\s*[:：]|(?:^|\D)1[3-9]\d{9}(?!\d)|<\s*(?:script|iframe|object)|data:image|javascript:|;base64,/i.test(x),'发现私人信息、路径或非数据内容')
  }else if(x&&typeof x==='object'){
    for(const [k,v] of Object.entries(x)){
      requireThat(!['__proto__','constructor','prototype','token','password','sessionKey','progress','notes','apiKey','ink'].includes(k),'包含私人字段');
      checkSafety(v,depth+1)
    }
  }
}
export function hasHomeroomPilot(pt?:PTPack):boolean{
  if(!pt?.meta.id.startsWith('linalg-')||!pt.items.length)return false
  // The 70% gate applies to the whole course. Single-step terms never need invented steps.
  return pt.lecture.sections.every(s=>pt.coach[s.id]?.exam&&
    pt.items.some(q=>q.section===s.id&&q.level===0&&q.checkpoints?.length&&q.breakthrough))&&
    pt.items.every(q=>q.solution.length<2||q.checkpoints?.length&&q.breakthrough)
}
const short=(s:unknown,max:number,min=1)=>typeof s==='string'&&s.trim().length>=min&&s.length<=max&&!/<[^>]*>|[\u0000-\u001f]/.test(s)
function validateTag(tag:CanonicalErrorTag,cause:CauseKind){
  requireThat(CANONICAL_ERROR_TAGS.includes(tag)&&['concept','slip','stuck'].includes(cause),'错因标签或分流类别无效')
}
function validateExam(exam:SectionExamMeta){
  fields(exam,'weight tier drop_reason must_formulas','exam')
  requireThat(Number.isInteger(exam.weight)&&exam.weight>=1&&exam.weight<=15&&
    ['core-floor','standard','droppable'].includes(exam.tier),'保分层级或权重无效')
  if('drop_reason' in exam)requireThat(short(exam.drop_reason,120),'取舍说明无效')
  if('must_formulas' in exam)requireThat(Array.isArray(exam.must_formulas)&&exam.must_formulas.length>=1&&exam.must_formulas.length<=3&&
    exam.must_formulas.every(s=>short(s,240)),'默写公式清单无效')
}
function validateSteps(q:Problem){
  if('checkpoints' in q){
    const rows=q.checkpoints
    requireThat(Array.isArray(rows)&&rows.length>=2&&rows.length<=4,'推导关口需有二至四步')
    rows.forEach((cp,i)=>{
      fields(cp,'id label tag cause_type nudge scaffold','checkpoint')
      validateTag(cp.tag,cp.cause_type)
      requireThat(cp.id==='s'+(i+1)&&short(cp.label,45,15)&&short(cp.nudge,70)&&
        (!('scaffold' in cp)||short(cp.scaffold,90)),'推导关口格式无效')
    })
  }
  if('breakthrough' in q){
    const b=q.breakthrough
    fields(b,'prompt options answer','breakthrough')
    requireThat(b&&short(b.prompt,120)&&Array.isArray(b.options)&&b.options.length===3&&
      b.options.every(o=>short(o,100)&&!(/^[A-H][.、．:：)）\s]/i.test(o.trim())))&&
      new Set(b.options.map(o=>o.trim())).size===3&&[0,1,2].includes(b.answer),'破局点核验无效')
  }
}
export function validatePack(input:unknown):PTPack {
  const x:any=structuredClone(input);
  fields(x,'format version meta lecture coach items','包头');
  if(x.format==='pagetrace-pack')x.format='ai-laoshi-pack';
  requireThat(x.format==='ai-laoshi-pack'&&x.version===2,'版本错误');
  checkSafety(x);
  const m=x.meta;
  fields(m,'id title version license authors contributors kind course audience syllabus','meta');
  requireThat(id(m.id)&&string(m.title)&&m.title.length<=60&&Number.isSafeInteger(m.version)&&m.version>0&&['concept','calculation'].includes(m.kind),'课程元数据不完整');
  requireThat(list(m.authors)&&m.authors.every(string)&&Array.isArray(m.contributors)&&m.contributors.every(string),'署名字段错误');
  fields(m.course,'school code textbook assessment term','course');
  fields(m.audience,'target_score hours','audience');
  requireThat(['closed','open','calculator_banned'].includes(m.course.assessment),'考核方式缺失');
  fields(m.syllabus,'source url license items','syllabus');
  const license=/^(?:MIT|CC-BY-4\.0|CC0-1\.0|Apache-2\.0)$/;
  requireThat(license.test(m.license)&&(license.test(m.syllabus.license)||m.syllabus.license==='自编'&&m.syllabus.source.startsWith('自编')),'需要明确允许分发的许可');
  requireThat(string(m.syllabus.source)&&!/(闭源|原卷|付费|内部题库|保留所有权利)/.test(m.syllabus.source+m.syllabus.url),'大纲来源不可用');
  requireThat(list(m.syllabus.items),'大纲为空');
  const syllabus=m.syllabus.items.map((s:any)=>{fields(s,'id title','大纲');return s.id});
  fields(x.lecture,'sections','lecture');
  const sections:Section[]=x.lecture.sections;
  requireThat(list(sections)&&sections.length<=50&&unique(syllabus)&&unique(sections.map(s=>s.id)),'大纲或章节编号无效');
  const ids=sections.map(s=>s.id);
  if(Array.isArray(x.coach)){
    const rows=x.coach.map(({section,...c}:any)=>[section,c]);
    requireThat(unique(rows.map((r:any)=>r[0])),'导师条目重复');
    x.coach=Object.fromEntries(rows);
  }
  fields(x.coach,ids.join(' '),'coach');
  requireThat(list(x.items)&&unique(x.items.map((q:any)=>q.id))&&x.items.every((q:any)=>ids.includes(q.section)),'题号或章节引用错误');
  requireThat(syllabus.every((t:string)=>sections.some(s=>s.syllabus_ref===t)),'大纲覆盖不全');
  const used=new Set<string>();
  for(const s of sections){
    fields(s,'id title syllabus_ref blocks','章节');
    requireThat(string(s.title)&&syllabus.includes(s.syllabus_ref)&&list(s.blocks)&&s.blocks.some(b=>b.type==='example'),'章节缺大纲或例题');
    const raw=s.blocks.map(blockText);
    requireThat(raw.every(string),'讲义内容为空');
    const text=raw.join('\n');
    const c=x.coach[s.id] as Coach;
    fields(c,'say misconceptions pass_criteria must_know prereq review_days exam','coach.'+s.id);
    if('exam' in c)validateExam(c.exam!)
    requireThat(string(c.say)&&Array.isArray(c.misconceptions)&&typeof c.must_know==='boolean'&&Array.isArray(c.prereq)&&c.prereq.every(id=>ids.includes(id))&&list(c.review_days)&&c.review_days.every(n=>Number.isInteger(n)&&n>0),'导师字段不完整');
    c.say=cleanLessonText(c.say).trim()
    requireThat(string(c.say),'导师讲稿缺正文')
    fields(c.pass_criteria,'closed_book no_hint transfer','pass_criteria');
    requireThat(c.pass_criteria.closed_book===true&&c.pass_criteria.no_hint===true&&c.pass_criteria.transfer===true,'通过标准不可放宽');
    for(const e of c.misconceptions){
      fields(e,'wrong_idea detect ask mastered_when evidence tag cause_type','misconceptions');
      if('tag' in e||'cause_type' in e)validateTag(e.tag!,e.cause_type!)
      requireThat([e.wrong_idea,e.detect,e.ask,e.mastered_when].every(string)&&['pending','blind'].includes(e.evidence),'错因缺判据')
    }
    const items:Problem[]=x.items.filter((q:Problem)=>q.section===s.id);
    const primary=items.filter(q=>q.level===0);
    requireThat(primary.length>0&&items.some(q=>q.level>0),'每节需要母题和变式');
    if(m.kind==='calculation')requireThat([1,2,3].every(l=>items.filter(q=>q.level===l).length>=primary.length),'计算题缺少三级变式');
    for(const q of items){
      fields(q,'id section level kind stem options params answers solution traps hint source_quote verify rubric checkpoints breakthrough','items.'+q.id);
      validateSteps(q)
      requireThat([0,1,2,3].includes(q.level)&&['single','cloze','numeric','multi','open'].includes(q.kind)&&string(q.stem)&&!used.has(eq(q.stem))&&string(q.hint),'题干重复或题型、提示不完整');
      used.add(eq(q.stem));
      requireThat(string(q.source_quote)&&quoteInSection(s,q.source_quote,text)&&!/(闭源|原卷|付费|内部题库)/.test(q.source_quote),'题目引用未定位到讲义');
      requireThat(Array.isArray(q.answers)&&q.answers.every(a=>typeof a==='string'||typeof a==='number'),'答案字段错误');
      q.answers=q.answers.map(String); q.verify=expressions(q.verify);q.rubric=array(q.rubric);
      if(q.kind==='single'){
        requireThat(Array.isArray(q.options)&&q.options.length>=2&&q.options.length<=8&&
          q.options.every(x=>string(x)&&x.length<=500&&!/^\s*[A-H][.、．:：)）]\s*/i.test(x))&&
          new Set(q.options).size===q.options.length&&q.options.includes(q.answers[0])&&!/^[A-H]$/i.test(q.answers[0])&&
          !/(?:^|\s)[A-H][.．:：]\s+/.test(q.stem),'请单独提供不带字母前缀的选项，答案填写原文')
      }
      requireThat(q.kind==='open'?list(q.rubric)&&q.rubric.every(string):q.kind==='multi'?q.answers.length>=2:q.kind==='cloze'?q.answers.length>0&&q.answers.length<=64:q.answers.length===1,'答案数量或评分要点不符');
      if(q.kind==='cloze')requireThat(new Set(q.answers.map(normalizeCloze)).size===q.answers.length,'填空答案归一化后重复');
      requireThat(q.params&&typeof q.params==='object'&&!Array.isArray(q.params)&&Array.isArray(q.traps)&&Array.isArray(q.solution),'题目参数不完整');
      for(const st of q.solution){
        fields(st,'step why','solution');
        requireThat(string(st.step)&&string(st.why),'题解步骤不完整')
      }
      for(const trap of q.traps){
        fields(trap,'value wrong_idea why slot','traps');
        requireThat(string(trap.why)&&c.misconceptions.some(m=>m.wrong_idea===trap.wrong_idea),'错因无法关联导师');
        trap.value=String(trap.value)
      }
      if(q.level===0&&q.kind!=='open'&&c.misconceptions.length>0)requireThat(q.traps.length>0,'母题至少需要一条错因陷阱');
      for(let i=0;i<q.traps.length;i++)for(let j=i+1;j<q.traps.length;j++){
        const a=q.traps[i],b=q.traps[j];
        requireThat(!(a.slot===undefined||b.slot===undefined||a.slot===b.slot)||!sameTrapValue(a.value,b.value),'同一作用空位存在重复的错因陷阱值 '+a.value);
      }
      if(q.kind==='numeric'||q.kind==='multi'&&q.answers.every(v=>numberValue(v)))
        requireThat(q.answers.length===q.verify.length,'每个数值格必须有且只有一个验算式')
      q.answers.forEach((ans,i)=>{
        requireThat(string(ans)&&(q.kind!=='multi'||!ans.includes('|'))&&ans.length<=(q.kind==='open'?2000:q.kind==='single'?500:q.kind==='cloze'?1000:90),'答案格无效');
        if(q.kind==='numeric'||q.kind==='multi'&&numberValue(ans))requireThat(verifyNumber(q.verify[i],q.params,ans),'验算不符 '+q.id+' 第 '+(i+1)+' 格')
      })
    }
  }
  const done=new Set<string>();
  function walk(k:string,stack:string[]){
    requireThat(!stack.includes(k),'先修环路 '+[...stack,k].join(' → '));
    if(done.has(k))return;
    for(const pre of x.coach[k].prereq)walk(pre,[...stack,k]);
    done.add(k)
  }
  ids.forEach(k=>walk(k,[]));
  return x as PTPack
}

function board(lead:string,steps:string[],answer:string){
  const rows=steps.length>=2?steps:steps.length?[...steps,'用原题条件核对结果。']:['核对题目中的已知条件。','按评分要点复核作答。'];
  return [lead,...rows.slice(0,7).map((text,i)=>'### 第 '+(i+1)+' 步：'+text),'答案：'+answer].filter(Boolean).join('\n')
}
export function solution(q:Problem){
  return board('',q.solution.map(s=>cleanLessonText(s.step+'　'+s.why)),q.answers.join('，')||q.rubric.join('；'))
}
export function singleTrapValue(q:Problem,value:string){
  if(q.kind!=='single'||!q.options?.length)return value
  const trimmed=value.normalize('NFKC').trim()
  const idx=q.options.findIndex(o=>o.normalize('NFKC').trim()===trimmed)
  if(idx>=0)return String.fromCharCode(65+idx)
  if(/^[A-H]$/i.test(trimmed))return trimmed.toUpperCase()
  return value
}

export function drillFor(p:PTPack,q:Problem):Drill{
  const ex=p.lecture.sections.find(s=>s.id===q.section)!.blocks.find(b=>b.type==='example')!;
  const example=board('例题：'+ex.problem,ex.steps.map((s:any)=>[s.action,s.math_latex?'$'+s.math_latex+'$':'',s.reason].filter(Boolean).join('　')),String(ex.result));
  const answer=['cloze','single','open'].includes(q.kind)?undefined:q.answers.at(-1);
  return {own:true,example,stem:q.stem,solution:solution(q),...(answer&&numberValue(answer)?{answer}:{})}
}

export function convert(input:unknown):CoursePack{
  const pt=validatePack(input),m=pt.meta;
  const sources:CoursePack['sources']=[],route:NonNullable<CoursePack['route']>=[];
  for(const sec of pt.lecture.sections){
    const {title,id}=sec;
    let text='';
    const blocks:CoursePack['sources'][number]['blocks']=[];
    const chunks:CoursePack['sources'][number]['chunks']=[];
    for(const b of sec.blocks){
      if(b.type==='table'){
        if(b.caption){
          const start=text.length;
          text+=b.caption;
          blocks.push({type:'p',start,end:text.length})
          chunks.push({heading:title,path:[title],start,end:text.length})
          text+='\n\n'
        }
        requireThat(list(b.headers)&&list(b.rows)&&b.rows.every((r:unknown)=>Array.isArray(r)&&r.length===b.headers.length),'表格列数不符')
        const start=text.length
        function cells(values:unknown[]):[number,number][] {
          return values.map((value,i)=>{
            requireThat(typeof value==='string'||typeof value==='number','表格需为文字或数字')
            if(i)text+='\t'
            const from=text.length
            text+=String(value)
            return [from,text.length]
          })
        }
        const headers=cells(b.headers)
        const rows=b.rows.map((r:unknown[])=>{text+='\n';return cells(r)})
        const end=text.length
        blocks.push({type:'p',start,end,table:{headers,rows}})
        chunks.push({heading:b.caption||title,path:[title],start,end})
        text+='\n\n'
        continue
      }
      const start=text.length;
      const row=blockText(b);
      text+=row;
      const end=text.length;
      const header=b.type.endsWith('_header');
      blocks.push({type:header?'h':'p',...(header?{level:b.type==='chapter_header'?1:2}:{}),start,end});
      chunks.push({heading:title,path:[title],start,end});
      text+='\n\n'
    }
    text=text.trimEnd();
    sources.push({id,title,type:'md',text,revisionId:revisionIdForText(id,text),blocks,chunks});
    const item=pt.items.find(q=>q.section===id&&q.level===0)!;
    const test=pt.items.find(q=>q.section===id&&q.kind==='cloze'&&/____/.test(q.stem))
      ??pt.items.find(q=>q.section===id&&q.kind==='single'&&q.options&&q.options.length<=4)
    const checks=test?[{
      stem:test.stem,quote:findQuote(sec,test.source_quote),hint:test.hint,
      ...(test.kind==='cloze'?{type:'cloze' as const,answer:test.answers[0],acceptedAnswers:test.answers.slice()}:
        {type:'single' as const,answer:test.answers[0],options:test.options!})
    }]:[]
    route.push({id,title,spans:[{source:id,start:0,end:text.length}],lesson:{text:pt.coach[id].say,ai:false,drill:drillFor(pt,item)},...(checks.length?{checks}:{})});
  }
  return {format:'ai-laoshi-course-pack',version:1,id:m.id,rev:m.version,title:m.title,author:m.authors.join('、').slice(0,30),rights:'original',license:m.license,tree:[],sources,route,
    study:{start:'guide',depth:'brief',ptpack:pt}}
}
