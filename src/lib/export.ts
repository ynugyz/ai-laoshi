// 导出工具：所有导出产物均附带来源标识（AI 生成 / 预制演示 / 本地编排 / 手写 / 合成语音说明）
import {containsCredential} from './modelLocal.ts';
import { formatDateTime, provenanceLabel } from './provenance.ts';
import { sourceRevisionOf } from './sourceAnchor.ts';
import { citeVersioned } from './generators.ts';
import { AUDIO_OPENING_DISCLOSURE_TEXT } from './lectureAudio.ts';
import {
  effectiveLineReadText,
  estimateLectureDuration,
  formatLectureDuration,
  lectureHonestLabel,
  lectureSegmentLabel,
  normalizeLectureSettings,
} from './lectureScript.ts';
import {
  entryKindLabel,
  formatSourceVersionLabel,
  generationLabel,
} from './noteProvenance.ts';
import type {
  Chunk,
  Citation,
  CompareArtifact,
  CompareDimensionCell,
  Doc,
  LectureArtifact,
  Note,
  OutlineArtifact,
  ReportArtifact,
} from './types.ts';
import type { GraphLayoutResult, GraphModel, GraphNode } from './knowledgeGraph.ts';

// R4-5：对外如实说明已实现与未实现的导出格式，绝不以改后缀伪装格式转换
export const EXPORT_FORMATS = ['Markdown', 'CSV', 'XLSX', 'PNG'] as const;
export const UNSUPPORTED_EXPORT_FORMATS = ['PDF', 'DOCX', 'PPTX'] as const;
export function getUnsupportedExportNotice(scope: string = 'export'): string {
  const scopeText =
    scope === 'graph'
      ? '图谱支持 PNG 与 Markdown 文字大纲'
      : scope === 'compare'
        ? '对照表支持 Markdown、CSV 与 XLSX'
        : scope === 'report'
          ? '报告支持 Markdown'
          : '支持 Markdown（笔记、提纲、报告）、对照表 CSV/XLSX 与图谱 PNG/文字大纲';
  return `${scopeText}；不支持 PDF、DOCX、PPTX 等格式，也不会通过改后缀伪装成其他格式转换。`;
}

function unsupportedFooter(scope: string): string[] {
  return [`> 导出说明：${getUnsupportedExportNotice(scope)}`, ''];
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadText(
  filename: string,
  content: string,
  mime: string = 'text/markdown;charset=utf-8',
): void {
  if(containsCredential(content)||containsCredential(filename))throw Error('文件中发现模型密钥，已停止导出。');
  downloadBlob(filename, new Blob([content], { type: mime }));
}

// 同一来源版本索引：提纲、对照表、报告、图谱文字大纲、笔记共用
export interface SourceVersionEntry {
  index: number;
  docId: string;
  docTitle: string;
  revisionId: string;
  revisionNo: number;
  docType?: string;
  heading: string;
  chunkId: string;
  locator?: string;
  quote?: string;
}

export function buildSourceVersionIndex(
  citations: Array<Citation | undefined | null>,
  docs: Doc[] = [],
): SourceVersionEntry[] {
  const docById = new Map(docs.map((doc) => [doc.id, doc]));
  const entries: SourceVersionEntry[] = [];
  const seen = new Set<string>();
  for (const citation of citations) {
    if (!citation) continue;
    const key = `${citation.index}|${citation.docId}|${citation.chunkId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const doc = docById.get(citation.docId);
    const revision = doc ? sourceRevisionOf(doc) : null;
    const revisionId =
      citation.snapshot?.revisionId ?? citation.anchor?.revisionId ?? revision?.revisionId ?? '';
    const revisionNo =
      citation.snapshot?.revisionNo ??
      citation.revisionNo ??
      revision?.revisionNo ??
      (revisionId ? 1 : 0);
    entries.push({
      index: citation.index,
      docId: citation.docId,
      docTitle: citation.docTitle,
      revisionId,
      revisionNo,
      docType: citation.docType ?? citation.snapshot?.docType ?? doc?.type,
      heading: citation.heading ?? citation.snapshot?.heading ?? '',
      chunkId: citation.chunkId,
      locator: citation.locator ?? citation.snapshot?.locator,
      quote: citation.snapshot?.quote ?? (citation.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
    });
  }
  entries.sort((a, b) => a.index - b.index);
  return entries;
}

function formatSourceVersionEntry(entry: SourceVersionEntry): string {
  const version = entry.revisionNo > 0 ? `v${entry.revisionNo}` : 'v未记录';
  const revision = entry.revisionId || 'revisionId 未记录';
  const locator = entry.locator || entry.heading || '未定位';
  return `- [${entry.index}] 《${entry.docTitle}》 · ${version} · revisionId ${revision} · 类型 ${entry.docType ?? '未知'} · 章节 ${entry.heading || '无'} · 段落 ${entry.chunkId || '无'} · ${locator}`;
}

function serializeSourceVersionSection(
  citations: Array<Citation | undefined | null>,
  docs: Doc[] = [],
): string[] {
  const entries = buildSourceVersionIndex(citations, docs);
  if (entries.length === 0) return [];
  return [
    '## 引用与来源版本索引',
    '',
    ...entries.map((entry) => formatSourceVersionEntry(entry)),
    '',
  ];
}

function sourceNote(
  provenance: 'preset' | 'live_ai' | 'local_compose',
  createdAt: number,
  model?: string,
): string[] {
  const lines: string[] = [];
  lines.push(`> 来源标识：${provenanceLabel(provenance, { createdAt, model })}`);
  lines.push(`> 生成时间：${formatDateTime(createdAt)}`);
  if (provenance === 'live_ai') {
    lines.push('> AI 生成标识：本文件包含 AI 生成文本，请对照原文核对后使用。');
  } else if (provenance === 'preset') {
    lines.push('> 预制演示标识：本文件为预制演示产物，由「艾老师」内本地编排规则生成于上述日期。');
  } else {
    lines.push('> 说明：本文件由本地摘录与编排规则整理，未调用在线模型。');
  }
  lines.push('> 导出工具：艾老师');
  return lines;
}

export function serializeOutline(o: OutlineArtifact): string {
  const lines: string[] = [`# ${o.title}`, '', ...sourceNote(o.provenance, o.createdAt, o.model), ''];
  const citations: Array<Citation | undefined> = [];
  if (o.provenance === 'live_ai' && o.rawText) {
    lines.push(o.rawText.trim(), '');
    for (const section of o.sections) {
      for (const point of section.points) citations.push(point.citation);
    }
  } else {
    for (const section of o.sections) {
      const categoryNote = section.category ? ' · 分类来源，逐条见角标' : '';
      lines.push(`## ${section.heading}`, '', `（《${section.docTitle}》${categoryNote}）`, '');
      for (const point of section.points) {
        const cite = point.citation ? ` [${point.citation.index}]` : '';
        if (point.citation) citations.push(point.citation);
        lines.push(`- ${point.text}${cite}`);
      }
      lines.push('');
    }
  }
  lines.push(...serializeSourceVersionSection(citations));
  lines.push(...unsupportedFooter('outline'));
  return lines.join('\n');
}

export function serializeCompare(c: CompareArtifact): string {
  const lines: string[] = [`# ${c.title}`, '', ...sourceNote(c.provenance, c.createdAt), ''];
  if (c.closedBook) {
    lines.push('> 闭卷状态：界面已折起为闭卷自测；本导出包含对照内容与证据编号。', '');
  }
  const citations: Array<Citation | undefined> = [];
  const dims = c.dimensions;
  if (dims && dims.columns.length > 0) {
    lines.push('## 维度对照（按来源/时段与相同维度对齐）', '');
    lines.push(
      `| 来源/时段 | ${dims.columns.map((col) => col.label + (col.custom ? '（自定义列·手写）' : '')).join(' | ')} |`,
    );
    lines.push(`| --- | ${dims.columns.map(() => '---').join(' | ')} |`);
    dims.rows.forEach((row, r) => {
      const cells = dims.columns.map((_, colIndex) => {
        const cell = dims.cells[r]?.[colIndex];
        if (!cell) return '缺失（不补零）';
        cell.citations.forEach((citation) => citations.push(citation));
        const citeText = cell.citations.length
          ? ` ${cell.citations.map((citation) => `[${citation.index}]`).join(' ')}`
          : '';
        const safeText = (cell.text ?? '').replace(/\|/g, '｜').replace(/\n/g, ' ');
        if (cell.status === 'missing') {
          return `${safeText ? safeText + ' ' : ''}缺失（不补零）${citeText}`;
        }
        if (cell.status === 'zero') {
          return `${safeText || '0'}〔零〕${citeText}`;
        }
        if (cell.status === 'conflict') {
          const withWho = cell.conflictWith?.join('、');
          return `${safeText || cell.rawValue || ''}〔冲突${withWho ? `：与${withWho}不一致` : ''}〕${citeText}`;
        }
        const customTag = cell.custom ? '（自定义列·手写）' : '';
        return `${safeText || cell.rawValue || ''}${customTag}${citeText}`;
      });
      lines.push(`| ${row.label.replace(/\|/g, '｜')} | ${cells.join(' | ')} |`);
    });
    lines.push('');
  }
  if (c.columns.length > 0 || c.rows.length > 0) {
    lines.push('## 关键词对照（词频/术语用途）', '');
    lines.push(`| 关键词 | ${c.columns.map((col) => col.docTitle).join(' | ')} |`);
    lines.push(`| --- | ${c.columns.map(() => '---').join(' | ')} |`);
    for (const row of c.rows) {
      const cells = row.cells.map((cell) => {
        if (cell.citation) citations.push(cell.citation);
        if (!cell.text) return '未提及';
        const cite = cell.citation ? ` [${cell.citation.index}]` : '';
        return `${cell.text.replace(/\|/g, '｜')}${cite}`;
      });
      lines.push(`| ${row.term} | ${cells.join(' | ')} |`);
    }
    lines.push('');
  }
  lines.push(...serializeSourceVersionSection(citations));
  lines.push(...unsupportedFooter('compare'));
  return lines.join('\n');
}

export function serializeLecture(l: LectureArtifact): string {
  const lines: string[] = [`# ${l.title}`, '', ...sourceNote(l.provenance, l.createdAt, l.model), ''];
  lines.push(`> 讲稿诚实标识：${lectureHonestLabel(l)}`);
  lines.push(
    `> 合成语音标识：听讲语音使用 AI 合成语音，仅通过现有同源语音接口以双预置音色（预置音色 A / 预置音色 B）分片合成，明确标注为合成语音、非真人录音（非双人音轨）；仅可解码真实音轨绘制采样峰值波形，下载音频合并文件与元数据同样带合成标识。完整讲稿开头会先实际播报一次开场合成声明「${AUDIO_OPENING_DISCLOSURE_TEXT}」（非原文、不计入证据与引用）。`,
  );
  lines.push(`> 依据资料：${l.docTitles.join('、')}`);
  const readOptions = { terms: l.terms, termReadings: l.termReadings };
  if (l.settings) {
    const settings = normalizeLectureSettings(l.settings);
    const estimated =
      typeof l.estimatedDurationSec === 'number'
        ? l.estimatedDurationSec
        : estimateLectureDuration(l.lines, settings.rate, readOptions);
    lines.push(
      `> 目标时长：${settings.targetDurationSec} 秒 · 语速：${settings.rate}× · 重点：${settings.emphasis ? '开启' : '关闭'} · 预计时长：${formatLectureDuration(estimated)}（${estimated} 秒）`,
    );
    if (l.engine === 'rule_script') {
      lines.push('> 编排方式：本地确定性规则串讲，未调用在线模型，非真人生成或双人录音。');
    }
  }
  if (l.durationNote) lines.push(`> 时长说明：${l.durationNote}`);
  lines.push('');
  const citations: Array<Citation | undefined> = [];
  for (const line of l.lines) {
    if (line.citation) citations.push(line.citation);
    const cite = line.citation ? ` [${line.citation.index}]` : '';
    const label = line.segmentLabel ?? lectureSegmentLabel(line.segmentKind);
    lines.push(`**讲者${line.speaker}（${label}）**：${line.text}${cite}`, '');
    if (typeof line.readText === 'string' && line.readText.trim().length > 0) {
      const auto = effectiveLineReadText({ ...line, readText: undefined }, readOptions);
      if (line.readEdited || line.readText !== auto) {
        lines.push(
          `- 读法${line.readEdited ? '（已校对）' : ''}：${line.readText}`,
          '',
        );
      }
    }
  }
  lines.push(...serializeSourceVersionSection(citations));
  lines.push(...unsupportedFooter('lecture'));
  return lines.join('\n');
}

export function serializeNote(n: Note): string {
  const entries = n.entries ?? [];
  const hasLiveAi = entries.some(
    (entry) => entry.kind === 'generated' && entry.provenance === 'live_ai',
  );
  const lines: string[] = [
    `# ${n.title || '未命名笔记'}`,
    '',
    `> 来源标识：${provenanceLabel('handwritten')}`,
    `> 最近更新：${formatDateTime(n.updatedAt)}`,
    '> 导出工具：艾老师',
  ];
  if (hasLiveAi) {
    lines.push('> AI 生成标识：本文件包含 AI 生成文本（已在身份与出处中逐条标明），请对照原文核对后使用。');
  }
  lines.push('');
  if (entries.length > 0) {
    lines.push('## 身份与出处（手写、引文、假设推演、生成内容分开记录）', '');
    entries.forEach((entry, index) => {
      lines.push(`### ${index + 1}. ${entryKindLabel(entry)}`);
      if (entry.origin) lines.push(`- 记录方式：${entry.origin}`);
      if (entry.generation) {
        lines.push(
          `- 生成身份：${entry.generation.label}${entry.generation.model ? ` · 模型 ${entry.generation.model}` : ''} · ${entry.generation.identified ? '已显式标识' : '未标识'}`,
        );
        if (entry.prompt) lines.push(`- 对应问题：${entry.prompt}`);
      } else if (entry.kind === 'hypothesis') {
        lines.push(
          `- 计算身份：受控计算${entry.hypothesis?.isHypothesis === false ? ' · 当前记录快照' : ' · 假设推演'}`,
        );
        lines.push(`- 条件：${entry.hypothesis?.conditionText ?? ''}`);
        lines.push(`- 原记录：${entry.hypothesis?.originalText ?? ''}`);
        lines.push(
          `- ${entry.hypothesis?.isHypothesis === false ? '当前值' : '假设值'}：${entry.hypothesis?.hypothesisText ?? ''}`,
        );
        lines.push(`- 计算器版本：${entry.hypothesis?.calculatorVersion ?? ''}`);
      } else if (entry.kind === 'generated') {
        lines.push(`- 生成身份：${generationLabel(entry.provenance)}`);
      } else if (entry.kind === 'citation') {
        lines.push('- 身份：原文引文（保留来源版本，不改写原文）');
      } else {
        lines.push('- 身份：手写');
      }
      (entry.sourceRefs ?? []).forEach((ref) => {
        lines.push(
          `- 来源：${formatSourceVersionLabel(ref)} · revisionId ${ref.revisionId} · 学习本 ${ref.notebookId}${ref.chunkId ? ` · 段落 ${ref.chunkId}` : ''}`,
        );
      });
      lines.push('');
    });
  }
  lines.push('## 正文', '', n.body, '');
  // 复用同一来源版本索引：把笔记条目引用的旧版来源汇总到文末，便于回读与核对
  const seenRefs = new Set<string>();
  const refLines: string[] = [];
  for (const entry of entries) {
    for (const ref of entry.sourceRefs ?? []) {
      const key = `${ref.notebookId}|${ref.sourceId}|${ref.revisionId}|${ref.chunkId ?? ''}`;
      if (seenRefs.has(key)) continue;
      seenRefs.add(key);
      refLines.push(
        `- 《${ref.docTitle}》 · v${ref.revisionNo ?? 1} · revisionId ${ref.revisionId} · 学习本 ${ref.notebookId}${ref.chunkId ? ` · 段落 ${ref.chunkId}` : ''}`,
      );
    }
  }
  if (refLines.length > 0) {
    lines.push('## 来源版本索引', '', ...refLines, '');
  }
  lines.push(...unsupportedFooter('note'));
  return lines.join('\n');
}

export function serializeReport(r: ReportArtifact): string {
  const lines: string[] = [`# ${r.title}`, '', ...sourceNote(r.provenance, r.createdAt, r.model), ''];
  if (r.summary) lines.push(`> 摘要：${r.summary}`, '');
  const citations: Array<Citation | undefined> = [];
  for (const section of r.sections) {
    lines.push(`## ${section.heading}`, '');
    for (const point of section.points) {
      if (point.citation) citations.push(point.citation);
      const cite = point.citation ? ` [${point.citation.index}]` : '';
      lines.push(`- ${point.text}${cite}`);
    }
    lines.push('');
  }
  if (r.practice && r.practice.length > 0) {
    lines.push('## 练习（带参考答案）', '');
    r.practice.forEach((item, index) => {
      if (item.citation) citations.push(item.citation);
      const cite = item.citation ? ` [${item.citation.index}]` : '';
      lines.push(`### 练习 ${index + 1}`, '');
      lines.push(`- 题目：${item.question}${cite}`);
      lines.push(`- 参考答案：${item.answer}${cite}`);
      if (item.explanation) lines.push(`- 解析：${item.explanation}`);
      lines.push('');
    });
  }
  lines.push(...serializeSourceVersionSection(citations));
  lines.push(...unsupportedFooter('report'));
  return lines.join('\n');
}

function formatCompareDimensionCell(cell: CompareDimensionCell | undefined): string {
  if (!cell) return '缺失（不补零）';
  const safeText = cell.text ?? '';
  if (cell.status === 'missing') {
    return `${safeText.trim() ? `${safeText.trim()} ` : ''}缺失（不补零）`;
  }
  if (cell.status === 'zero') return `${safeText.trim() || '0'}〔零〕`;
  if (cell.status === 'conflict') {
    const withWho = cell.conflictWith?.join('、');
    return `${safeText.trim() || cell.rawValue || ''}〔冲突${withWho ? `：与${withWho}不一致` : ''}〕`;
  }
  const customTag = cell.custom ? '（自定义列·手写）' : '';
  return `${safeText.trim() || cell.rawValue || ''}${customTag}`;
}

function compareDimensionRows(c: CompareArtifact): string[][] {
  const dims = c.dimensions;
  if (!dims || dims.columns.length === 0) return [];
  const rows: string[][] = [];
  rows.push([
    '来源/时段',
    ...dims.columns.map((col) => col.label + (col.custom ? '（自定义列·手写）' : '')),
    '引用',
  ]);
  dims.rows.forEach((row, r) => {
    const rowCitations: number[] = [];
    const cells = dims.columns.map((_, colIndex) => {
      const cell = dims.cells[r]?.[colIndex];
      if (cell) {
        for (const citation of cell.citations) rowCitations.push(citation.index);
      }
      return formatCompareDimensionCell(cell);
    });
    const uniqueCitations = Array.from(new Set(rowCitations)).sort((a, b) => a - b);
    rows.push([
      row.period ? `${row.label}（${row.period}）` : row.label,
      ...cells,
      uniqueCitations.map((index) => `[${index}]`).join(' '),
    ]);
  });
  return rows;
}

function compareKeywordRows(c: CompareArtifact): string[][] {
  if (c.columns.length === 0 && c.rows.length === 0) return [];
  const rows: string[][] = [];
  rows.push(['关键词', ...c.columns.map((col) => col.docTitle), '引用']);
  for (const row of c.rows) {
    const rowCitations: number[] = [];
    const cells = row.cells.map((cell) => {
      if (cell.citation) rowCitations.push(cell.citation.index);
      return cell.text ? cell.text : '未提及';
    });
    const uniqueCitations = Array.from(new Set(rowCitations)).sort((a, b) => a - b);
    rows.push([
      row.term,
      ...cells,
      uniqueCitations.map((index) => `[${index}]`).join(' '),
    ]);
  }
  return rows;
}

function compareSourceIndexRows(c: CompareArtifact, docs: Doc[] = []): string[][] {
  const citations: Citation[] = [];
  for (const row of c.dimensions?.cells ?? []) {
    for (const cell of row) citations.push(...cell.citations);
  }
  for (const row of c.rows) {
    for (const cell of row.cells) {
      if (cell.citation) citations.push(cell.citation);
    }
  }
  const entries = buildSourceVersionIndex(citations, docs);
  if (entries.length === 0) return [];
  return [
    ['角标', '资料', '版次', 'revisionId', '类型', '章节', '段落', '定位', '原文摘录'],
    ...entries.map((entry) => [
      `[${entry.index}]`,
      entry.docTitle,
      entry.revisionNo > 0 ? `v${entry.revisionNo}` : 'v未记录',
      entry.revisionId || 'revisionId 未记录',
      entry.docType ?? '未知',
      entry.heading || '无',
      entry.chunkId || '无',
      entry.locator || entry.heading || '未定位',
      entry.quote ?? '',
    ]),
  ];
}

function csvCell(value: string): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRowsText(rows: string[][]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function serializeCompareCsv(c: CompareArtifact, docs: Doc[] = []): string {
  const rows: string[][] = [];
  const dimRows = compareDimensionRows(c);
  if (dimRows.length > 0) {
    rows.push(...dimRows);
  }
  const keywordRows = compareKeywordRows(c);
  if (keywordRows.length > 0) {
    if (rows.length > 0) rows.push(['']);
    rows.push(['# 关键词对照（词频/术语用途）']);
    rows.push(...keywordRows);
  }
  const sourceRows = compareSourceIndexRows(c, docs);
  if (sourceRows.length > 0) {
    if (rows.length > 0) rows.push(['']);
    rows.push(['# 引用与来源版本索引']);
    rows.push(...sourceRows);
  }
  if (rows.length === 0) {
    rows.push(['# 暂无可对照内容']);
  }
  const note = [
    ['# 导出说明'],
    [`# 标题：${c.title}`],
    [`# 来源标识：${provenanceLabel(c.provenance, { createdAt: c.createdAt })}`],
    ...(c.provenance === 'preset'
      ? [['# 预制演示标识：本文件为预制演示产物。']]
      : []),
    [`# 格式说明：${getUnsupportedExportNotice('compare')}`],
  ];
  // 数据表从第一行开始，便于表格软件直接按表头回读；说明与生成标识放在文末
  return csvRowsText([...rows, [''], ...note]);
}

// ============ 最小真实 XLSX（OOXML）写出器：使用已装 JSZip 打包，不联网 ============
function xmlEscape(value: string): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnName(index: number): string {
  let n = index;
  let name = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    name = String.fromCharCode(65 + mod) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function worksheetXml(rows: string[][]): string {
  const rowXml = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((cell, colIndex) => {
          const ref = `${columnName(colIndex + 1)}${rowIndex + 1}`;
          return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEscape(cell)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetData>${rowXml}</sheetData></worksheet>`;
}

export async function buildCompareXlsx(c: CompareArtifact, docs: Doc[] = []): Promise<Uint8Array> {
  const mod = await import('jszip');
  const JSZipCtor = mod.default ?? mod;
  const zip = new JSZipCtor();
  const compareNoteRows: string[][] = [
    ['项目', '内容'],
    ['标题', c.title],
    ['来源标识', provenanceLabel(c.provenance, { createdAt: c.createdAt })],
    ['导出时间', formatDateTime(c.createdAt)],
  ];
  if (c.provenance === 'preset') {
    compareNoteRows.push(['预制演示标识', '本文件为预制演示产物，由「艾老师」本地编排规则生成。']);
  }
  compareNoteRows.push(['支持格式', 'Markdown、CSV、XLSX']);
  compareNoteRows.push(['不支持格式', 'PDF、DOCX、PPTX（不改后缀伪装格式转换）']);

  const sheets: { name: string; rows: string[][] }[] = [
    { name: '导出说明', rows: compareNoteRows },
  ];
  const dimRows = compareDimensionRows(c);
  if (dimRows.length > 0) sheets.push({ name: '维度对照', rows: dimRows });
  const keywordRows = compareKeywordRows(c);
  if (keywordRows.length > 0) sheets.push({ name: '关键词对照', rows: keywordRows });
  const sourceRows = compareSourceIndexRows(c, docs);
  if (sourceRows.length > 0) sheets.push({ name: '来源版本索引', rows: sourceRows });
  if (sheets.length === 1) {
    sheets.push({ name: '对照内容', rows: [['提示'], ['暂无可对照内容']] });
  }

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${sheetOverrides}</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
  );
  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlEscape(c.title)}</dc:title><dc:creator>艾老师</dc:creator></cp:coreProperties>`,
  );
  zip.file(
    'docProps/app.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>艾老师</Application></Properties>`,
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
      .map(
        (sheet, i) =>
          `<sheet name="${xmlEscape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join('')}</sheets></workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`,
  );
  sheets.forEach((sheet, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, worksheetXml(sheet.rows));
  });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export interface GraphOutlineExportOptions {
  docs?: Doc[];
  chunks?: Chunk[];
  weakByNode?: Record<string, string[]>;
  now?: number;
  provenance?: 'preset' | 'live_ai' | 'local_compose';
  model?: string;
}

export function serializeGraphOutline(
  model: GraphModel,
  layout: GraphLayoutResult,
  options: GraphOutlineExportOptions = {},
): string {
  const contentNodes = model.nodes.filter((node) => node.kind !== 'root');
  if (contentNodes.length === 0) {
    return ['# 知识图谱 · 文字大纲', '', '> 暂无可导出节点：还没有勾选资料或图谱为空。', ''].join(
      '\n',
    );
  }
  const docs = options.docs ?? [];
  const chunks = options.chunks ?? [];
  const docById = new Map(docs.map((doc) => [doc.id, doc]));
  const chunkById = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  const firstChunkByDoc = new Map<string, Chunk>();
  for (const chunk of chunks) {
    if (!firstChunkByDoc.has(chunk.docId)) firstChunkByDoc.set(chunk.docId, chunk);
  }
  const nodeById = new Map(model.nodes.map((node) => [node.id, node]));
  const layoutNodeById = new Map(layout.nodes.map((node) => [node.id, node]));
  const citations: Citation[] = [];
  const citationIndexBySource = new Map<string, number>();
  let nextCitationIndex = 1;
  const citationFor = (node: GraphNode | undefined): number | null => {
    if (!node?.docId) return null;
    const doc = docById.get(node.docId);
    if (!doc) return null;
    const chunk =
      (node.chunkId ? chunkById.get(node.chunkId) : undefined) ?? firstChunkByDoc.get(doc.id);
    if (!chunk) return null;
    const key = `${doc.id}|${chunk.id}`;
    const existing = citationIndexBySource.get(key);
    if (existing !== undefined) return existing;
    const index = nextCitationIndex++;
    citationIndexBySource.set(key, index);
    citations.push(citeVersioned(index, doc, chunk, node.excerpt ?? chunk.text));
    return index;
  };
  const citeTag = (node: GraphNode | undefined): string => {
    const index = citationFor(node);
    return index ? ` [${index}]` : '';
  };
  const weakByNode = options.weakByNode ?? {};
  const weakTag = (nodeId: string): string => {
    const list = weakByNode[nodeId];
    if (!list || list.length === 0) return '';
    return `〔段外薄弱标记：${list.join('；')}〕`;
  };
  const excerptLine = (node: GraphNode | undefined, indent: string): string | null => {
    const text = (node?.excerpt ?? '').replace(/\s+/g, ' ').trim();
    return text ? `${indent}- 摘录：${text}` : null;
  };
  const lines: string[] = [
    '# 知识图谱 · 文字大纲',
    '',
    ...sourceNote(
      options.provenance ?? 'local_compose',
      options.now ?? Date.now(),
      options.model,
    ),
    '',
    `> 统计：${model.tree.length} 份资料 · ${model.nodes.length} 个节点（当前可见 ${layout.nodes.length} 个）`,
    '',
    '## 图例',
    '',
    '- 根节点：已勾选资料',
    '- 资料节点：单份资料及其来源版本角标',
    '- 章节节点：资料内章节',
    '- 关键词节点：资料内关键词',
    '- 段外薄弱标记：与原句薄弱记录相连（原句支撑未通过、待核、冲突或撤回），标记停在节点框外',
    '',
  ];
  const visibleIds = new Set(layout.visibleIds);
  if (layout.nodes.length < model.nodes.length) {
    lines.push(
      `> 当前视图折叠了 ${model.nodes.length - layout.nodes.length} 个节点；本大纲保留完整层级，折叠状态不丢节点。`,
      '',
    );
  }
  lines.push('## 层级大纲', '');
  for (const doc of model.tree) {
    const docNode = nodeById.get(doc.id);
    const docLayout = layoutNodeById.get(doc.id);
    const collapsedNote =
      docLayout?.collapsed && docLayout.hiddenCount > 0
        ? `（当前视图已折叠，隐藏 ${docLayout.hiddenCount} 个下级节点）`
        : '';
    lines.push(
      `- 资料：《${doc.title}》${citeTag(docNode)}${weakTag(doc.id)}${collapsedNote}`,
    );
    const docExcerpt = excerptLine(docNode, '  ');
    if (docExcerpt) lines.push(docExcerpt);
    for (const section of doc.sections) {
      const sectionNode = nodeById.get(section.id);
      const sectionLayout = layoutNodeById.get(section.id);
      const sectionCollapsed =
        sectionLayout?.collapsed && sectionLayout.hiddenCount > 0
          ? `（当前视图已折叠，隐藏 ${sectionLayout.hiddenCount} 个下级节点）`
          : '';
      lines.push(
        `  - 章节：${section.heading}${citeTag(sectionNode)}${weakTag(section.id)}${sectionCollapsed}`,
      );
      const secExcerpt = excerptLine(sectionNode, '    ');
      if (secExcerpt) lines.push(secExcerpt);
      for (const term of section.terms) {
        const termNode = nodeById.get(term.id);
        lines.push(
          `    - 关键词：${term.label}${citeTag(termNode)}${weakTag(term.id)}`,
        );
        const termExcerpt = excerptLine(termNode, '      ');
        if (termExcerpt) lines.push(termExcerpt);
      }
    }
  }
  lines.push('');
  const weakLines: string[] = [];
  for (const [nodeId, records] of Object.entries(weakByNode)) {
    if (!records || records.length === 0) continue;
    const node = nodeById.get(nodeId);
    const label = node ? node.label : nodeId;
    for (const record of records) {
      weakLines.push(`- ${label}：${record}`);
    }
  }
  if (weakLines.length > 0) {
    lines.push('## 段外薄弱标记（与原句薄弱记录相连）', '', ...weakLines, '');
  }
  if (visibleIds.size === 0) {
    lines.push('> 当前视图没有可见节点，请展开折叠分支后再查看。', '');
  }
  lines.push(...serializeSourceVersionSection(citations, docs));
  lines.push(...unsupportedFooter('graph'));
  return lines.join('\n');
}
