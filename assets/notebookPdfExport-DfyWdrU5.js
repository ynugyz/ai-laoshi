import{d as W,b as G,p as X}from"./inkCodec-Bo4I3KUx.js";import{f as U,b as N,s as Y,i as z,d as Q,e as Z,g as B,h as J,j as V}from"./index-M_N3t6Hk.js";import"./vendor-DGJI70T3.js";const tt="这本还没有写下文字笔记或手写页，记一笔就能导出整本 PDF",j=180,et=12,q=60,I=960,_={ink:"#1F2328",accent:"#395EAA",hl:"#F6BE43"};function $t(e,n,t,s,o=Date.now()){const i=s?n.notes.map(r=>r.id===s.noteId?{...r,body:s.body}:r):n.notes,a=(n.guide?.nodes??[]).map(r=>({id:r.id,title:r.title}));return{notebookName:e.name?.trim()||"学习本",notes:i,ink:t??Z(n),guideNodes:a,highlights:n.studyPrefs?.highlights,exportedAt:o}}function R(e,n){const t=new Set(e.map(o=>o.id)),s=new Map;for(const o of n){if(!o||typeof o.key!="string"||!o.key.startsWith("ink:")||!o.value)continue;const i=o.key.slice(4);t.has(i)&&Array.isArray(o.value.strokes)&&o.value.strokes.length>0&&s.set(i,o.value)}return s}function nt(e){return e.notes.some(n=>(n.body??"").trim().length>0)?!0:R(e.notes,e.ink).size>0}function ot(e){if(!e||!Array.isArray(e.strokes)||e.strokes.length===0)return[];const n=e.strokes.map(a=>{const r=W(a.pts),p=Math.max(4,a.size*1.2),b=r.length?G(r):{top:0,bottom:0};return{stroke:a,top:Math.max(0,b.top-p),bottom:Math.min(e.h,b.bottom+p)}});let t=0;for(const a of n)a.bottom>t&&(t=a.bottom);const s=Math.min(Math.max(I,e.h),Math.max(I,Math.ceil((t+48)/480)*480)),o=[];for(let a=0;a<s;a+=I){const r=Math.min(I,s-a),p=a+r,b=n.filter(k=>k.bottom>=a-16&&k.top<=p+16).map(k=>k.stroke);o.push({top:a,height:r,strokes:b})}for(;o.length>1&&o[o.length-1].strokes.length===0;)o.pop();const i=o.length;return o.map((a,r)=>({pageIndex:r+1,pageTotal:i,top:a.top,height:a.height,strokes:a.strokes}))}function it(e){const n=e.replace(/\s+/g," ").trim();if(!n)return"";const t=[...n];return t.length<=j?n:t.slice(0,j).join("").trimEnd()+"…"}function st(e){const n=new Map;if(!e||typeof e!="object")return n;let t=0;for(const[s,o]of Object.entries(e)){if(t>=q)break;const i=J(s);if(!i||!Array.isArray(o))continue;const[a,r]=i,p=n.get(a)??[],b=new Set(p.map(k=>k.quote));for(const k of o){if(t>=q||p.length>=et)break;if(!k||typeof k.quote!="string")continue;const c=it(k.quote);!c||b.has(c)||(b.add(c),p.push({id:k.id||`${a}-${p.length}`,quote:c,surface:r}),t+=1)}p.length>0&&n.set(a,p)}return n}function at(e,n=[]){let t=e;for(const s of n){if(s.kind!=="generated"||s.origin!=="answer"||!s.sourceRefs?.length)continue;const o=Q(s);if(!t.includes(o))continue;const i=s.text.split(`
原句与出处
`)[0].replace(/^【AI 整理 · 请对照原文】\s*/,"");i.trim()&&(t=t.replace(o,()=>(s.prompt?"## "+s.prompt+`
`:"")+i))}return t}function rt(e){const n=e.exportedAt??Date.now(),t=e.notebookName?.trim()||"学习本",s=R(e.notes,e.ink),o=e.guideNodes??[],i=new Map,a=new Map;o.forEach((d,l)=>{if(!d?.id||!d?.title)return;const u={id:d.id,title:d.title,order:l};a.set(d.id,u),i.set(Y(d.id),u)});const r=[],p=new Map;let b=0,k=0;e.notes.forEach((d,l)=>{const u=(d.body??"").trim(),$=s.get(d.id),y=$?ot($):[],F=$?.strokes.length??0;if(!u&&y.length===0)return;u&&(b+=1),k+=y.length;const S=i.get(d.id);if(S){const D=p.get(S.id)??[];D.push({note:d,body:d.body??"",inkSlices:y,strokeCount:F,sectionTitle:S.title,arrayIdx:l}),p.set(S.id,D)}else z(d.id)?r.push({note:d,body:d.body??"",inkSlices:y,strokeCount:F,arrayIdx:l}):r.push({note:d,body:d.body??"",inkSlices:y,strokeCount:F,arrayIdx:l})});const c=b>0||k>0,m=c?st(e.highlights):new Map;r.sort((d,l)=>(d.note.createdAt||0)-(l.note.createdAt||0)||d.arrayIdx-l.arrayIdx);const f=[],v=[];let w=0,A=0;const g=(d,l,u,$)=>{w+=1;const y=String(w).padStart(2,"0"),F=`pdf-note-${w}`,S=d.body.trim().length>0,D=d.inkSlices.length>0,T=S&&D?"mixed":D?"ink":"text",M=d.note.title?.trim()||(l&&$?`演算 · ${$}`:"未命名笔记"),O=T==="mixed"?`${l?"随题图文":"文字 + 手写"} · ${d.inkSlices.length} 页`:T==="ink"?`${l?"随题演算":"手写草稿"} · ${d.inkSlices.length} 页`:l?"随题文字":"文字笔记";return v.push({indexLabel:y,anchorId:F,title:M,groupTitle:$||"我的笔记与草稿",badge:O}),{id:d.note.id,anchorId:F,indexLabel:y,title:M,body:d.body,entries:d.note.entries??[],updatedAt:d.note.updatedAt||d.note.createdAt||n,createdAt:d.note.createdAt||d.note.updatedAt||n,kind:T,isSectionDrill:l,...u?{sectionId:u}:{},...$?{sectionTitle:$}:{},strokeCount:d.strokeCount,inkSlices:d.inkSlices}};if(r.length>0){const d=r.map(l=>g(l,z(l.note.id)));f.push({id:"group-standalone",title:o.length>0?"我的笔记与草稿":"全部笔记与手写草稿",kind:"standalone",notes:d,highlights:[]})}const E=new Set;for(const[d,l]of o.entries()){const u=p.get(l.id)??[],$=m.get(l.id)??[];if(u.length===0&&$.length===0)continue;E.add(l.id),A+=$.length;const y=u.map(F=>g(F,!0,l.id,l.title));if(y.length===0&&$.length>0){w+=1;const F=String(w).padStart(2,"0"),S=`pdf-sec-${d+1}`;v.push({indexLabel:F,anchorId:S,title:l.title,groupTitle:"章节高亮摘录",badge:`${$.length} 条高亮`})}f.push({id:`pdf-sec-${d+1}`,title:l.title,kind:"section",sectionOrder:d+1,notes:y,highlights:$})}const x=[];for(const[d,l]of m.entries())E.has(d)||x.push(...l);if(x.length>0){A+=x.length,w+=1;const d=String(w).padStart(2,"0"),l="pdf-sec-other-highlights";v.push({indexLabel:d,anchorId:l,title:"个人高亮摘录",groupTitle:"站内划选",badge:`${x.length} 条高亮`}),f.push({id:l,title:"个人高亮摘录",kind:"other_highlights",notes:[],highlights:x})}return{notebookName:t,exportedAt:n,textNoteCount:b,inkPageCount:k,highlightCount:A,hasContent:c,groups:f,toc:v}}function h(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function K(e,n,t,s){if(!s)return t?`<div class="pdf-math-block pdf-math-fallback">${h(n)}</div>`:`<span class="pdf-math-inline pdf-math-fallback">${h(n)}</span>`;const o={displayMode:t,trust:!1,throwOnError:!1,strict:"ignore",maxSize:20,maxExpand:1e3,errorColor:"currentColor"};try{const i=t?e.split(/\\qquad\b/):[];let a;if(i.length>1&&i.length<=4&&i.every(r=>r.includes("=")&&!/\\(begin|end)\b/.test(r))){const r=i.map(p=>s.renderToString(p.trim(),o));r.every(p=>!p.includes("katex-error")&&!p.includes('mathcolor="currentColor"'))?a=r.map(p=>`<span class="pdf-math-row">${p}</span>`).join(""):a=s.renderToString(e,o)}else a=s.renderToString(e,o);return a.includes("katex-error")||a.includes('mathcolor="currentColor"')?t?`<div class="pdf-math-block pdf-math-fallback">${h(n)}</div>`:`<span class="pdf-math-inline pdf-math-fallback">${h(n)}</span>`:t?`<div class="pdf-math-block" data-math-rendered="true">${a}</div>`:`<span class="pdf-math-inline" data-math-rendered="true">${a}</span>`}catch{return t?`<div class="pdf-math-block pdf-math-fallback">${h(n)}</div>`:`<span class="pdf-math-inline pdf-math-fallback">${h(n)}</span>`}}function L(e){return e.replace(/(?<=\s)::(?=\s)/g,"：​")}function P(e,n){if(!e)return"";if(!e.includes("$")&&!e.includes("\\"))return h(L(e));const t=B(e);let s="";for(const o of t){if(o.kind==="text"){s+=h(L(o.text));continue}const i=K(o.tex,o.source,o.display,n);o.tail&&!o.display?s+=`<span class="pdf-math-keep">${i}${h(o.tail)}</span>`:s+=i}return s}function C(e,n,t){return e.split(/(`[^`\n]+`)/g).map((o,i)=>i%2===1?`<code class="pdf-inline-code">${h(n(o.slice(1,-1)))}</code>`:o.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((r,p)=>p%2===0?P(n(r),t):r.startsWith("**")?`<strong>${P(n(r.slice(2,-2)),t)}</strong>`:`<em>${P(n(r.slice(1,-1)),t)}</em>`).join("")).join("")}function H(e){if(!e.includes("|"))return null;const t=e.trim().replace(/^\|/,"").replace(/(?<!\\)\|$/,"").split(/(?<!\\)\|/);return t.length>1||e.trim().startsWith("|")?t.map(s=>s.trim().replace(/\\\|/g,"|")):null}function lt(e,n=[],t){const s=at(e,n).replace(/\r\n?/g,`
`);if(!s.trim())return"";const o=s.split(`
`),i=[],a=p=>{const b=p.join(`
`);if(!b.trim())return;const{masked:k,restore:c}=V(b),m=k.split(`
`);let f=0;for(;f<m.length;){const v=m[f],w=v.trim();if(!w){f+=1;continue}if(/^([-*_]\s*){3,}$/.test(w)){i.push('<hr class="pdf-hr" />'),f+=1;continue}const A=v.match(/^(#{1,4})\s+(.+)$/);if(A){const l=A[1].length<=2?"h3":"h4";i.push(`<${l} class="pdf-md-${l}">${C(A[2].trim(),c,t)}</${l}>`),f+=1;continue}const g=c(w);if(g.startsWith("$$")&&g.endsWith("$$")||g.startsWith("\\[")&&g.endsWith("\\]")){const l=B(g);if(l.length===1&&l[0].kind==="math"&&l[0].display){i.push(K(l[0].tex,l[0].source,!0,t)),f+=1;continue}}const E=H(v),x=E&&f+1<m.length?H(m[f+1]):null;if(E&&x&&x.length===E.length&&x.every(l=>/^:?-{2,}:?$/.test(l))){const l=[];for(f+=2;f<m.length;){const y=H(m[f]);if(!y||y.length!==E.length)break;l.push(y),f+=1}const u=`<thead><tr>${E.map(y=>`<th>${C(y,c,t)}</th>`).join("")}</tr></thead>`,$=l.length?`<tbody>${l.map(y=>`<tr>${y.map(F=>`<td>${C(F,c,t)}</td>`).join("")}</tr>`).join("")}</tbody>`:"";i.push(`<table class="pdf-table">${u}${$}</table>`);continue}if(/^\s*>\s?/.test(v)){const l=[];for(;f<m.length&&/^\s*>\s?/.test(m[f]);)l.push(m[f].replace(/^\s*>\s?/,"")),f+=1;i.push(`<blockquote class="pdf-quote">${l.map(u=>`<p>${C(u,c,t)}</p>`).join("")}</blockquote>`);continue}if(/^\s*[-*+]\s+/.test(v)){const l=[];for(;f<m.length&&/^\s*[-*+]\s+/.test(m[f]);)l.push(m[f].replace(/^\s*[-*+]\s+/,"")),f+=1;i.push(`<ul class="pdf-list">${l.map(u=>`<li>${C(u,c,t)}</li>`).join("")}</ul>`);continue}if(/^\s*\d+\.\s+/.test(v)){const l=[];for(;f<m.length&&/^\s*\d+\.\s+/.test(m[f]);)l.push(m[f].replace(/^\s*\d+\.\s+/,"")),f+=1;i.push(`<ol class="pdf-list pdf-list-ordered">${l.map(u=>`<li>${C(u,c,t)}</li>`).join("")}</ol>`);continue}const d=/^\[\d+\]\s+《|^【(?:生成内容|原文引文|原文摘录|假设推演|受控计算)|^来源：/.test(w);i.push(`<p class="${d?"pdf-md-meta":"pdf-md-p"}">${C(v,c,t)}</p>`),f+=1}};let r=0;for(let p=0;p<o.length;p++){const b=o[p].match(/^ {0,3}(`{3,}|~{3,})/);if(!b)continue;a(o.slice(r,p));const k=++p;for(;p<o.length;){const m=o[p].trim();if(m.length>=b[1].length&&m[0]===b[1][0]&&/^(?:`+|~+)$/.test(m))break;p+=1}const c=o.slice(k,p).join(`
`);i.push(`<pre class="pdf-code"><code>${h(c)}</code></pre>`),r=p+1}return a(o.slice(r)),i.join(`
`)}function dt(e,n,t,s="手写草稿页"){const o=n.replace(/[^a-zA-Z0-9_-]/g,"_"),i=`dot-${o}`,a=`clip-${o}`,r=[];for(const p of e.strokes){const b=_[p.c]??_.ink,k=p.c==="hl",c=t?t(p):"";if(c)r.push(`<path d="${c}" fill="${b}"${k?' fill-opacity="0.45" style="mix-blend-mode:multiply"':""} />`);else{const m=X(p.pts);m&&r.push(`<path d="${m}" fill="none" stroke="${b}" stroke-width="${p.size}" stroke-linecap="round" stroke-linejoin="round"${k?' stroke-opacity="0.45" style="mix-blend-mode:multiply"':""} />`)}}return[`<svg class="pdf-ink-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 ${e.top} 720 ${e.height}" width="720" height="${e.height}" style="aspect-ratio:720/${e.height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${h(s)}">`,"<defs>",`<pattern id="${i}" width="24" height="24" patternUnits="userSpaceOnUse">`,'<circle cx="12" cy="12" r="0.85" fill="#D5D2CA" />',"</pattern>",`<clipPath id="${a}"><rect x="0" y="${e.top}" width="720" height="${e.height}" /></clipPath>`,"</defs>",`<rect x="0" y="${e.top}" width="720" height="${e.height}" fill="#FFFFFF" />`,`<rect x="0" y="${e.top}" width="720" height="${e.height}" fill="url(#${i})" />`,`<g clip-path="url(#${a})">${r.join("")}</g>`,"</svg>"].join("")}const pt=`
@page {
  size: A4 portrait;
  margin: 16mm 14mm;
}
:root {
  color-scheme: light only;
}
*, *::before, *::after {
  box-sizing: border-box;
}
html, body {
  height: auto !important;
  min-height: 0 !important;
  max-height: none !important;
  overflow: visible !important;
  position: static !important;
  margin: 0 !important;
  padding: 0 !important;
  background: #FFFFFF !important;
  color: #1D1D1F !important;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif;
  font-size: 10.5pt;
  line-height: 1.72;
  -webkit-font-smoothing: antialiased;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}
.pdf-doc {
  max-width: 182mm;
  margin: 0 auto;
  background: #FFFFFF;
  color: #1D1D1F;
}
/* 紧凑型编辑部封面头 */
.pdf-cover {
  padding-bottom: 12pt;
  margin-bottom: 14pt;
  border-bottom: 1px solid #E5E4E0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-eyebrow {
  font-size: 8.5pt;
  letter-spacing: 0.08em;
  color: #66666D;
  margin: 0 0 4pt;
}
.pdf-title {
  margin: 0 0 6pt;
  font-size: 19pt;
  font-weight: 600;
  line-height: 1.28;
  color: #1D1D1F;
}
.pdf-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6pt 14pt;
  font-size: 9pt;
  color: #5C5C63;
}
.pdf-stats strong {
  font-weight: 600;
  color: #1D1D1F;
}
/* 目录概览 */
.pdf-toc {
  margin: 0 0 18pt;
  padding: 10pt 12pt;
  background: #FCFCFA;
  border: 1px solid #ECEAE4;
  border-radius: 6pt;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-toc-head {
  font-size: 9pt;
  font-weight: 600;
  color: #4F4F55;
  margin: 0 0 6pt;
  letter-spacing: 0.04em;
}
.pdf-toc-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76mm, 1fr));
  gap: 3pt 14pt;
}
.pdf-toc-item {
  display: flex;
  align-items: baseline;
  gap: 6pt;
  font-size: 9pt;
  line-height: 1.5;
  padding: 2pt 0;
  border-bottom: 1px solid #F2F1ED;
}
.pdf-toc-num {
  font-variant-numeric: tabular-nums;
  color: #85858C;
  font-size: 8.5pt;
  flex: none;
}
.pdf-toc-title {
  color: #1D1D1F;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pdf-toc-badge {
  flex: none;
  font-size: 8pt;
  color: #66666D;
}
/* 分组标题 */
.pdf-group {
  margin-bottom: 16pt;
}
.pdf-group:last-of-type {
  margin-bottom: 8pt;
}
.pdf-group-head {
  display: flex;
  align-items: baseline;
  gap: 8pt;
  padding-bottom: 4pt;
  margin: 0 0 10pt;
  border-bottom: 1px solid #ECEAE4;
  break-after: avoid;
  page-break-after: avoid;
}
.pdf-group-tag {
  font-size: 8.5pt;
  color: #66666D;
  font-variant-numeric: tabular-nums;
}
.pdf-group-title {
  margin: 0;
  font-size: 12.5pt;
  font-weight: 600;
  color: #1D1D1F;
}
/* 笔记卡片 */
.pdf-note-card {
  margin-bottom: 16pt;
  padding: 11pt 13pt;
  border: 1px solid #ECEAE4;
  border-radius: 6pt;
  background: #FFFFFF;
}
.pdf-note-card--compact {
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-note-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8pt;
  padding-bottom: 6pt;
  margin-bottom: 8pt;
  border-bottom: 1px solid #F2F1ED;
  break-after: avoid;
  page-break-after: avoid;
}
.pdf-note-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 6pt;
  min-width: 0;
}
.pdf-note-index {
  font-size: 8.5pt;
  font-variant-numeric: tabular-nums;
  color: #85858C;
}
.pdf-note-title {
  margin: 0;
  font-size: 11.5pt;
  font-weight: 600;
  color: #1D1D1F;
}
.pdf-note-meta {
  display: flex;
  align-items: center;
  gap: 6pt;
  flex: none;
  font-size: 8.5pt;
  color: #66666D;
}
.pdf-pill {
  display: inline-block;
  padding: 1pt 6pt;
  border: 1px solid #E5E4E0;
  border-radius: 999px;
  font-size: 8pt;
  color: #4F4F55;
  background: #FAF9F7;
}
/* 文字笔记排版 */
.pdf-note-body {
  color: #1D1D1F;
  overflow-wrap: anywhere;
}
.pdf-md-p {
  margin: 0 0 6pt;
  white-space: pre-wrap;
}
.pdf-md-meta {
  margin: 0 0 5pt;
  font-size: 9pt;
  color: #66666D;
  white-space: pre-wrap;
}
.pdf-md-h3 {
  margin: 10pt 0 5pt;
  font-size: 11pt;
  font-weight: 600;
  color: #1D1D1F;
  break-after: avoid;
  page-break-after: avoid;
}
.pdf-md-h4 {
  margin: 8pt 0 4pt;
  font-size: 10.5pt;
  font-weight: 600;
  color: #36363B;
  break-after: avoid;
  page-break-after: avoid;
}
.pdf-list {
  margin: 0 0 7pt;
  padding-left: 16pt;
  list-style: disc outside;
}
.pdf-list-ordered {
  list-style: decimal outside;
}
.pdf-list li {
  margin: 0 0 3pt;
}
.pdf-quote {
  margin: 6pt 0 8pt;
  padding: 5pt 10pt;
  border-left: 2pt solid #C8D6EE;
  background: #FAFBFD;
  color: #3A3A40;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-quote p {
  margin: 0 0 3pt;
}
.pdf-quote p:last-child {
  margin-bottom: 0;
}
.pdf-inline-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9pt;
  padding: 0.5pt 3.5pt;
  border-radius: 3pt;
  background: #F4F3F0;
  color: #1D1D1F;
}
.pdf-code {
  margin: 6pt 0 8pt;
  padding: 8pt 10pt;
  border: 1px solid #EAE8E3;
  border-radius: 5pt;
  background: #FAF9F7;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 8.8pt;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-table {
  width: 100%;
  border-collapse: collapse;
  margin: 7pt 0 9pt;
  font-size: 9.5pt;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-table th, .pdf-table td {
  border: 1px solid #E6E4DF;
  padding: 4.5pt 7pt;
  text-align: left;
  vertical-align: top;
}
.pdf-table th {
  background: #FAF9F7;
  font-weight: 600;
  color: #1D1D1F;
}
.pdf-hr {
  border: 0;
  border-top: 1px solid #ECEAE4;
  margin: 8pt 0;
}
/* KaTeX 打印保护 */
.pdf-math-keep {
  white-space: nowrap;
}
.pdf-math-inline .katex {
  font-size: 1em;
  color: #1D1D1F;
}
.pdf-math-block {
  margin: 7pt 0 9pt;
  text-align: center;
  break-inside: avoid;
  page-break-inside: avoid;
  overflow: visible;
}
.pdf-math-block .katex-display {
  margin: 0;
  overflow: visible !important;
}
.pdf-math-row {
  display: block;
  margin: 3pt 0;
}
.pdf-math-fallback {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9.5pt;
}
/* 手写草稿矢量页（平板二次勾画友好） */
.pdf-ink-wrap {
  margin-top: 8pt;
}
.pdf-ink-sheet {
  margin: 0 0 10pt;
  border: 1px solid #E4E2DC;
  border-radius: 6pt;
  background: #FFFFFF;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-ink-sheet:last-child {
  margin-bottom: 0;
}
.pdf-ink-caption {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4pt 9pt;
  font-size: 8.2pt;
  color: #66666D;
  background: #FCFBF9;
  border-bottom: 1px solid #EFECE6;
  border-radius: 6pt 6pt 0 0;
}
.pdf-ink-stage {
  padding: 6pt;
  background: #FFFFFF;
  border-radius: 0 0 6pt 6pt;
  display: flex;
  justify-content: center;
}
.pdf-ink-svg {
  display: block;
  width: auto;
  max-width: 100%;
  height: auto;
  max-height: 192mm;
}
/* 个人短高亮摘录 */
.pdf-highlights {
  margin: 8pt 0 14pt;
  padding: 9pt 12pt;
  border: 1px solid #EFECE3;
  border-radius: 6pt;
  background: #FFFEFA;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-highlights-title {
  margin: 0 0 6pt;
  font-size: 9pt;
  font-weight: 600;
  color: #5C5642;
}
.pdf-highlights-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.pdf-highlight-item {
  margin: 0 0 5pt;
  padding: 2pt 0 2pt 8pt;
  border-left: 2pt solid #E6D59A;
  font-size: 9.5pt;
  color: #2B2B30;
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-highlight-item:last-child {
  margin-bottom: 0;
}
/* 诚实页脚 */
.pdf-footer {
  margin-top: 10pt;
  padding-top: 7pt;
  border-top: 1px solid #ECEAE4;
  display: flex;
  justify-content: space-between;
  font-size: 8.2pt;
  color: #85858C;
  break-inside: avoid;
  page-break-inside: avoid;
}
@media print {
  html, body {
    background: #FFFFFF !important;
    color: #1D1D1F !important;
  }
  .pdf-doc {
    max-width: none;
  }
}
`;function ct(e,n={}){const{katex:t,strokePathRenderer:s,baseHref:o,extraHeadHtml:i}=n,a=[`<span>导出日期：<strong>${h(U(e.exportedAt))}</strong></span>`,`<span>共 <strong>${e.textNoteCount}</strong> 篇文字笔记 · <strong>${e.inkPageCount}</strong> 页手写草稿${e.highlightCount>0?` · <strong>${e.highlightCount}</strong> 条个人高亮`:""}</span>`],r=e.toc.length>0?`<nav class="pdf-toc" aria-label="笔记目录">
  <div class="pdf-toc-head">目录概览</div>
  <ol class="pdf-toc-list">
    ${e.toc.map(c=>`<li class="pdf-toc-item"><span class="pdf-toc-num">${h(c.indexLabel)}</span><span class="pdf-toc-title">${h(c.title)}</span><span class="pdf-toc-badge">${h(c.badge)}</span></li>`).join(`
    `)}
  </ol>
</nav>`:"";let p=0;const b=e.groups.map(c=>{const m=e.groups.length>1||c.kind==="section",f=c.kind==="section"&&c.sectionOrder?`第 ${c.sectionOrder} 节`:c.kind==="standalone"?"笔记":"摘录",v=m?`<div class="pdf-group-head" id="${h(c.id)}"><span class="pdf-group-tag">${h(f)}</span><h2 class="pdf-group-title">${h(c.title)}</h2></div>`:"",w=c.notes.map(g=>{const E=g.kind==="mixed"?g.isSectionDrill?"随题图文":"文字 + 手写":g.kind==="ink"?g.isSectionDrill?"随题演算":"手写草稿":g.isSectionDrill?"随题文字":"文字笔记",x=g.body.trim()?`<div class="pdf-note-body">${lt(g.body,g.entries,t)}</div>`:"",d=g.inkSlices.length>0?`<div class="pdf-ink-wrap">${g.inkSlices.map(u=>{p+=1;const $=u.pageTotal>1?`手写页 · 第 ${u.pageIndex}/${u.pageTotal} 页`:"手写草稿",y=dt(u,`ink-${p}`,s,`${g.title} ${$}`);return`<figure class="pdf-ink-sheet"><figcaption class="pdf-ink-caption"><span>${h($)}</span><span>${u.strokes.length} 笔 · 720×${u.height}</span></figcaption><div class="pdf-ink-stage">${y}</div></figure>`}).join("")}</div>`:"";return`<article class="pdf-note-card${g.body.length<480&&g.inkSlices.length===0?" pdf-note-card--compact":""}" id="${h(g.anchorId)}" data-pdf-note-kind="${g.kind}">
  <header class="pdf-note-head">
    <div class="pdf-note-title-wrap">
      <span class="pdf-note-index">${h(g.indexLabel)}</span>
      <h3 class="pdf-note-title">${h(g.title)}</h3>
    </div>
    <div class="pdf-note-meta">
      <span class="pdf-pill">${h(E)}</span>
      <time>${h(N(g.updatedAt))}</time>
    </div>
  </header>
  ${x}
  ${d}
</article>`}).join(`
`),A=c.highlights.length>0?`<aside class="pdf-highlights" aria-label="个人高亮摘录">
  <div class="pdf-highlights-title">个人高亮摘录（${c.highlights.length} 条）</div>
  <ul class="pdf-highlights-list">
    ${c.highlights.map(g=>`<li class="pdf-highlight-item">${P(g.quote,t)}</li>`).join(`
    `)}
  </ul>
</aside>`:"";return`<section class="pdf-group" data-pdf-group="${c.kind}">${v}
${w}
${A}</section>`}).join(`
`),k=`${e.notebookName} · 个人笔记与手写草稿`;return["<!doctype html>",'<html lang="zh-CN" data-print-theme="light">',"<head>",'<meta charset="utf-8" />','<meta name="viewport" content="width=device-width, initial-scale=1" />',`<title>${h(k)}</title>`,o?`<base href="${h(o)}" />`:"",i??"",`<style>${pt}</style>`,"</head>","<body>",'<main class="pdf-doc">','<header class="pdf-cover">','<p class="pdf-eyebrow">艾老师 · 个人学习本导出（可打印 / 平板二次勾画）</p>',`<h1 class="pdf-title">${h(e.notebookName)}</h1>`,`<div class="pdf-stats">${a.join("")}</div>`,"</header>",r,b,'<footer class="pdf-footer">',"<span>由「艾老师」本地生成 · 仅包含本人笔记、短高亮与手写笔迹</span>",`<span>${h(N(e.exportedAt))}</span>`,"</footer>","</main>","</body>","</html>"].filter(Boolean).join(`
`)}function ft(e){const n=[];for(const t of Array.from(e.head.querySelectorAll('link[rel="stylesheet"], style')))if(t.tagName==="LINK"){const s=t,o=s.href;if(!o)continue;if(/katex/i.test(o)){n.push(`<link rel="stylesheet" href="${h(o)}" />`);continue}try{const i=s.sheet?.cssRules;if(i){let a=!1;for(let r=0;r<Math.min(i.length,6);r++)if(i[r].cssText.includes("KaTeX_")){a=!0;break}a&&n.push(`<link rel="stylesheet" href="${h(o)}" />`)}}catch{}}else if(t.tagName==="STYLE"){const s=t.textContent??"";(/katex/i.test(t.getAttribute("data-vite-dev-id")??"")||s.includes("KaTeX_Main"))&&n.push(`<style>${s}</style>`)}return n.join(`
`)}function ht(e){for(const n of e.groups){for(const t of n.notes)if(t.body.includes("$")||t.body.includes("\\"))return!0;for(const t of n.highlights)if(t.quote.includes("$")||t.quote.includes("\\"))return!0}return!1}async function gt(e,n={}){if(!nt(e))return null;const t=rt(e);if(!t.hasContent)return null;const s=ht(t),o=t.inkPageCount>0,[i,a]=await Promise.all([s&&n.loadKatex?n.loadKatex().catch(()=>null):Promise.resolve(null),o&&n.loadStrokeSvgPath?n.loadStrokeSvgPath().catch(()=>null):Promise.resolve(null)]),r=typeof window<"u"&&window.location?.origin&&window.location.origin!=="null"?window.location.origin+"/":void 0,p=typeof document<"u"&&s?ft(document):"",b=ct(t,{katex:i,strokePathRenderer:a,baseHref:r,extraHeadHtml:p});return{model:t,html:b}}function mt(e,n){const t=Array.from(n.querySelectorAll('link[rel="stylesheet"]')),s=Promise.all(t.map(i=>new Promise(a=>{if(i.sheet){a();return}const r=()=>a();i.addEventListener("load",r,{once:!0}),i.addEventListener("error",r,{once:!0}),e.setTimeout(r,2500)}))),o=n.fonts&&typeof n.fonts.ready?.then=="function"?Promise.race([n.fonts.ready.then(()=>{}),new Promise(i=>e.setTimeout(i,2500))]):Promise.resolve();return Promise.all([s,o]).then(()=>new Promise(i=>{e.requestAnimationFrame(()=>e.requestAnimationFrame(()=>i()))}))}function ut(e){if(typeof document>"u"||typeof window>"u")return Promise.resolve(!1);for(const n of Array.from(document.querySelectorAll("iframe[data-xunye-pdf-print-frame]")))n.remove();return new Promise(n=>{const t=document.createElement("iframe");t.dataset.xunyePdfPrintFrame="true",t.setAttribute("aria-hidden","true"),t.tabIndex=-1,t.style.position="fixed",t.style.right="0",t.style.bottom="0",t.style.width="210mm",t.style.height="0",t.style.opacity="0",t.style.pointerEvents="none",t.style.border="0";let s=!1,o=0;const i=()=>{s||(s=!0,window.clearTimeout(o),t.remove())};t.onload=()=>{const a=t.contentWindow,r=t.contentDocument;if(!a||!r){i(),n(!1);return}a.addEventListener("afterprint",()=>{window.setTimeout(i,150)},{once:!0}),o=window.setTimeout(i,6e4),mt(a,r).then(()=>{try{a.focus(),a.print(),n(!0)}catch{i(),n(!1)}})},t.srcdoc=e,document.body.appendChild(t)})}async function vt(e,n={}){const t=await gt(e,n);return t?n.printHtml?(await n.printHtml(t.html,t.model),{ok:!0,model:t.model,html:t.html}):await ut(t.html)?{ok:!0,model:t.model,html:t.html}:{ok:!1,reason:"unsupported",message:"当前环境不支持打印导出，请稍后重试"}:{ok:!1,reason:"empty",message:tt}}export{tt as EMPTY_PDF_EXPORT_NOTICE,I as INK_SLICE_HEIGHT,et as MAX_HIGHLIGHTS_PER_SECTION,q as MAX_HIGHLIGHTS_TOTAL,j as MAX_HIGHLIGHT_QUOTE_CHARS,ct as buildNotebookPdfHtml,rt as buildNotebookPdfModel,at as cleanNoteReadingBody,$t as collectNotebookPdfInput,h as escapeHtml,vt as exportNotebookPdf,nt as hasExportableNotebookContent,ot as paginateInkDoc,gt as prepareNotebookPdfDocument,ut as printIsolatedNotebookHtml,dt as renderInkSliceSvg,lt as renderNoteMarkdownToHtml};
