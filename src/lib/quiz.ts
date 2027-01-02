import {matchesCloze} from './cloze.ts';
// R5-1 题库：题型扩展、范围/题量/难度配置、薄弱段来源与出题前独立唯一性校验。
// 本模块全部为确定性纯函数：不联网、不执行脚本、不改写原文，便于本地测试与浏览器共用。
import type {
  Chunk,
  Citation,
  Doc,
  PendingQuizQuestion,
  QaTurn,
  QuizAnswer,
  QuizAttempt,
  QuizCalcSpec,
  QuizCheck,
  QuizCheckIssue,
  QuizCheckKey,
  QuizConfig,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionType,
  QuizWeakSegment,
  QuizWeakStat,
  QuizWeakStats,
} from './types.ts';
import { FIXED_SEED, seededShuffle } from './rng.ts';
import { uid } from './provenance.ts';
import { quoteLocator, sourceRevisionOf } from './sourceAnchor.ts';
import { collectWeakRecords } from './knowledgeGraph.ts';
import { extractTermsLoose } from './terms.ts';
import { protectMath } from './mathText.ts';

export const QUIZ_ALL_TYPES: QuizQuestionType[] = [
  'cloze',
  'single',
  'judge',
  'numeric',
  'conditional',
];

export const QUIZ_TYPE_LABELS: Record<QuizQuestionType, string> = {
  cloze: '原文挖空',
  single: '单选',
  judge: '判断',
  numeric: '简短数值',
  conditional: '条件题',
};

export const QUIZ_DIFFICULTY_LABELS: Record<QuizDifficulty, string> = {
  easy: '基础',
  medium: '进阶',
  hard: '挑战',
};

export const QUIZ_CHECK_LABELS: Record<QuizCheckKey, string> = {
  conditions: '条件齐全',
  calculation: '计算正确',
  unique_answer: '答案唯一',
  distractors: '干扰项不重复',
  source: '出处可回',
};

export const DEFAULT_QUIZ_CONFIG: QuizConfig = {
  scope: 'current',
  weakSegmentIds: [],
  count: 5,
  difficulty: 'medium',
  types: QUIZ_ALL_TYPES.slice(),
};

export function normalizeQuizConfig(raw?: Partial<QuizConfig> | null): QuizConfig {
  const scope = raw?.scope === 'weak' ? 'weak' : 'current';
  const countRaw = Number(raw?.count);
  const count = Number.isFinite(countRaw)
    ? Math.min(20, Math.max(1, Math.trunc(countRaw)))
    : DEFAULT_QUIZ_CONFIG.count;
  const difficulty: QuizDifficulty =
    raw?.difficulty === 'easy' || raw?.difficulty === 'medium' || raw?.difficulty === 'hard'
      ? raw.difficulty
      : 'medium';
  const rawTypes = Array.isArray(raw?.types) ? raw.types : DEFAULT_QUIZ_CONFIG.types;
  const types: QuizQuestionType[] = [];
  for (const item of rawTypes) {
    if (QUIZ_ALL_TYPES.includes(item) && !types.includes(item)) types.push(item);
  }
  const weakIds = Array.isArray(raw?.weakSegmentIds)
    ? Array.from(new Set(raw.weakSegmentIds.filter((id): id is string => typeof id === 'string' && id.length > 0)))
    : [];
  return { scope, weakSegmentIds: weakIds, count, difficulty, types };
}

export function getQuizQuestionType(
  question: Pick<QuizQuestion, 'type' | 'options'>,
): QuizQuestionType {
  if (question.type && QUIZ_ALL_TYPES.includes(question.type)) return question.type;
  return 'cloze';
}

export function getQuizTypeLabel(question: Pick<QuizQuestion, 'type' | 'options'>): string {
  return QUIZ_TYPE_LABELS[getQuizQuestionType(question)];
}

export function isQuizTextQuestion(question: Pick<QuizQuestion, 'type' | 'options'>): boolean {
  const type = getQuizQuestionType(question);
  return type === 'numeric' || type === 'conditional' || question.options.length === 0;
}

export function initialQuizAnswer(question: Pick<QuizQuestion, 'type' | 'options'>): QuizAnswer {
  return isQuizTextQuestion(question) ? '' : -1;
}

export function isQuizAnswerAnswered(
  question: Pick<QuizQuestion, 'type' | 'options'>,
  answer: QuizAnswer | undefined,
): boolean {
  if (isQuizTextQuestion(question)) {
    return typeof answer === 'string' && answer.trim().length > 0;
  }
  return (
    typeof answer === 'number' &&
    Number.isInteger(answer) &&
    answer >= 0 &&
    answer < question.options.length
  );
}

function normalizeAnswerText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[。；;、，,]+$/, '')
    .toLowerCase();
}

function normalizeSentence(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

function normalizeKey(value: string): string {
  return normalizeSentence(value).replace(/[，。；：！？、,.;:!?·"'“”‘’（）()《》【】\[\]—\-_/]/g, '');
}

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function compactKey(value: string): string {
  return normalizeSentence(value).replace(/[，。；：！？、,.;:!?]/g, '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 先隔离整行，再切句。表格和现成卡中的标点不能把后半行伪装成定义。
function completeQuizSource(text:string) {
  const line=text.trim().replace(/^[（(]?\d+[）).、]\s*/,'');
  return !/[：:]\s*$/.test(line) && !/^(?:整理人|记录人|编辑|作者|来源|校对|姓名|班级|学号)\s*[：:]/.test(line)
    && !/^(?:比如|例如|举个?例|例子|比方说|举一个例子|以.+为例)/.test(line);
}

function cleanQuizText(text: string): boolean {
  return !/[|｜$\\{}^]|::|(?:^|\s)(?:课程|导航|tags)[：:]/i.test(protectMath(text).masked);
}

function splitSentences(text: string): string[] {
  const { masked, restore } = protectMath(text);
  return masked.split(/\r?\n/).filter(cleanQuizText).flatMap(line =>
    (line.match(/[^。！？；!?;]+[。！？；!?;]?/g) ?? [])
      .map(s => restore(s.trim())).filter(Boolean));
}

function blankTerm(quote: string, term: string): string {
  const at = quote.indexOf(term);
  if (at === -1) return quote;
  const after = quote.slice(at + term.length);
  const rest = after.replace(/^(?:\s*[（(]\s*[A-Za-z][A-Za-z0-9 .,'’/&，、;；\-]*[）)])+/, '');
  return quote.slice(0, at) + '____' + rest;
}

function hasCompletePremise({ chunk, sentence }: GenSentence): boolean {
  return ![chunk.heading, ...(chunk.path ?? [])].some(title => /例题|练习|推导步骤|演算过程/.test(title))
    && !/[为降升增减]\s*[-+−]?\s*\d/.test(sentence)
    && cleanQuizText(sentence);
}

function extractComparableNumber(value: string): number | null {
  const m = value.normalize('NFKC').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function extractUnitSignature(value: string): string {
  const norm = value.normalize('NFKC');
  const match = norm.match(/(%|‰|kpa|mpa|pa|°c|℃|g|kg|mg|ml|mm|cm|km|min|h|件|条|个|人|次)\s*$/i);
  return match ? match[1].toLowerCase() : '';
}

function answersEquivalentStrict(answer: string, expected: string, question: QuizQuestion): boolean {
  const a = normalizeAnswerText(answer);
  const e = normalizeAnswerText(expected);
  if (!a || !e) return false;
  if (a === e) return true;
  const an = extractComparableNumber(answer);
  const en = extractComparableNumber(expected);
  if (an === null || en === null) return false;
  if (extractUnitSignature(answer) !== extractUnitSignature(expected)) return false;
  const tolerance =
    question.tolerance !== undefined
      ? question.tolerance
      : extractUnitSignature(expected) === '%'
        ? 0.05
        : 1e-6;
  return Math.abs(an - en) <= tolerance;
}

export function isQuizAnswerCorrect(
  question: Pick<QuizQuestion, 'type' | 'options' | 'answer' | 'answerText' | 'acceptedAnswers' | 'tolerance'>,
  answer: QuizAnswer | undefined,
): boolean {
  if (!isQuizTextQuestion(question)) {
    const idx = typeof answer === 'number' ? answer : Number(answer);
    return Number.isInteger(idx) && idx === question.answer;
  }
  if (typeof answer !== 'string' || !answer.trim()) return false;
  const accepted = [question.answerText, ...(question.acceptedAnswers ?? [])].filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0,
  );
  if(getQuizQuestionType(question)==='cloze')return matchesCloze(answer,accepted);
  const userNorm = normalizeAnswerText(answer);
  if (accepted.some((item) => normalizeAnswerText(item) === userNorm)) return true;
  if (getQuizQuestionType(question) !== 'numeric') return false;
  const target = accepted[0];
  if (!target) return false;
  const targetNum = extractComparableNumber(target);
  const userNum = extractComparableNumber(answer);
  if (targetNum === null || userNum === null) return false;
  const targetUnit = extractUnitSignature(target);
  const userUnit = extractUnitSignature(answer);
  if (targetUnit === '%' && userUnit && userUnit !== '%') return false;
  if (targetUnit && targetUnit !== '%' && userUnit && userUnit !== targetUnit) return false;
  const tolerance =
    question.tolerance !== undefined ? question.tolerance : targetUnit === '%' ? 0.05 : 1e-6;
  return Math.abs(targetNum - userNum) <= tolerance;
}

// —— 受控数值提取与重算（不使用 eval / Function） ——

const UNIT_PATTERN =
  '%|‰|kPa|MPa|Pa|°C|℃|kg|mg|mL|km|cm|mm|min|kg|g|m|L|h|件|条|个|人|次|份|台|组|元|万元|小时|天|秒';

export interface LabeledNumber {
  label: string;
  value: number;
  unit: string;
}

function stripLabelPrefixes(prefix: string): string {
  let s = prefix.trim().replace(/[：:]\s*$/, '').trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const word of [
      '当前批次',
      '当前',
      '本批次',
      '该批次',
      '该批',
      '批次',
      '其中',
      '此外',
      '另外',
      '已知',
      '测得',
      '记录',
      '抽查',
      '抽检',
      '合计',
      '共计',
      '约',
      '达到',
      '保持在',
      '为',
      '是',
      '有',
      '共',
      '达',
      '的',
    ]) {
      if (s.startsWith(word) && s.length > word.length) {
        s = s.slice(word.length).trim();
        changed = true;
      }
    }
  }
  return s;
}

export function extractLabeledNumbers(text: string): LabeledNumber[] {
  const norm = text.normalize('NFKC').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const clauses = norm.split(/[，,；;。！？!?]/).map((s) => s.trim()).filter(Boolean);
  const out: LabeledNumber[] = [];
  const unitRe = new RegExp(`(${UNIT_PATTERN})\\s*$`);
  for (const clause of clauses) {
    const numMatch = clause.match(/(-?\d+(?:\.\d+)?)\s*([^\d\s]{0,4})?\s*$/);
    if (!numMatch || numMatch.index === undefined) continue;
    const before = clause.slice(0, numMatch.index).trim();
    const label = stripLabelPrefixes(before);
    if (!label || label.length < 2 || label.length > 8) continue;
    if (!/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]*$/.test(label)) continue;
    const value = Number(numMatch[1]);
    if (!Number.isFinite(value)) continue;
    let unit = '';
    const tail = numMatch[2]?.trim() ?? '';
    if (tail) {
      const um = tail.match(unitRe);
      if (um) unit = um[1];
    }
    if (!unit) {
      const after = clause.slice((numMatch.index ?? 0) + numMatch[1].length).trim();
      const um = after.match(new RegExp(`^(${UNIT_PATTERN})(?:$|\\s)`));
      if (um) unit = um[1];
    }
    out.push({ label, value, unit });
  }
  return out;
}

export function extractLabelValues(text: string, label: string): number[] {
  if (!label) return [];
  const norm = text.normalize('NFKC').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const re = new RegExp(
    `${escapeRegExp(label)}\\s*(?:为|是|有|共|达到|保持在|达|约|：|:)?\\s*(-?\\d+(?:\\.\\d+)?)`,
    'g',
  );
  const values: number[] = [];
  for (const m of norm.matchAll(re)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && !values.includes(n)) values.push(n);
  }
  return values;
}

function extractLiteralMatches(
  text: string,
  label: string,
): { value: number; unit: string }[] {
  if (!label) return [];
  const norm = text.normalize('NFKC').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const re = new RegExp(
    `${escapeRegExp(label)}\\s*(?:为|是|有|共|达到|保持在|达|约|：|:)?\\s*(-?\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})?`,
    'g',
  );
  const out: { value: number; unit: string }[] = [];
  for (const m of norm.matchAll(re)) {
    const value = Number(m[1]);
    if (!Number.isFinite(value)) continue;
    const unit = m[2] ?? '';
    if (!out.some((item) => item.value === value && item.unit === unit)) {
      out.push({ value, unit });
    }
  }
  return out;
}

export interface CalcEvaluation {
  ok: boolean;
  value?: string;
  numeric?: number;
  unit?: string;
  detail: string;
  missingLabel?: string;
  ambiguous?: boolean;
  issue?: QuizCheckIssue;
}

function formatCalculatedNumber(value: number, decimals?: number): string {
  if (decimals !== undefined) return value.toFixed(decimals);
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 1000) / 1000);
}

function formatValueWithUnit(value: number, unit: string, decimals?: number): string {
  const num = formatCalculatedNumber(value, decimals);
  if (!unit) return num;
  if (unit === '%' || unit === '‰' || unit === '℃' || unit === '°C') return `${num}${unit}`;
  return `${num} ${unit}`;
}

export function evaluateQuizCalc(calc: QuizCalcSpec, quote: string): CalcEvaluation {
  if (calc.kind === 'ratio_percent') {
    const numValues = extractLabelValues(quote, calc.numeratorLabel);
    if (numValues.length === 0) {
      return {
        ok: false,
        missingLabel: calc.numeratorLabel,
        detail: `原文缺少前提「${calc.numeratorLabel}」`,
        issue: 'missing_premise',
      };
    }
    if (numValues.length > 1) {
      return {
        ok: false,
        ambiguous: true,
        detail: `原文中「${calc.numeratorLabel}」存在多个不同数值，答案不唯一`,
        issue: 'ambiguous',
      };
    }
    const denValues = extractLabelValues(quote, calc.denominatorLabel);
    if (denValues.length === 0) {
      return {
        ok: false,
        missingLabel: calc.denominatorLabel,
        detail: `原文缺少前提「${calc.denominatorLabel}」`,
        issue: 'missing_premise',
      };
    }
    if (denValues.length > 1) {
      return {
        ok: false,
        ambiguous: true,
        detail: `原文中「${calc.denominatorLabel}」存在多个不同数值，答案不唯一`,
        issue: 'ambiguous',
      };
    }
    const den = denValues[0];
    if (den === 0) {
      const value = '条件未定义';
      return {
        ok: true,
        value,
        detail: `${calc.numeratorLabel} ÷ ${calc.denominatorLabel} 分母为 0，按规则写作「条件未定义」`,
        missingLabel: undefined,
      };
    }
    const computed = (numValues[0] / den) * 100;
    const decimals = calc.decimals ?? 1;
    const value = `${computed.toFixed(decimals)}%`;
    if (calc.resultLabel) {
      const resultMatches = extractLiteralMatches(quote, calc.resultLabel);
      if (resultMatches.length > 1) {
        return {
          ok: false,
          ambiguous: true,
          detail: `原文中「${calc.resultLabel}」存在多个不同数值，答案不唯一`,
          issue: 'ambiguous',
        };
      }
      if (resultMatches.length === 1) {
        const stated = resultMatches[0].value;
        const unitOk = !resultMatches[0].unit || resultMatches[0].unit === '%';
        if (!unitOk || Math.abs(stated - computed) > 0.051) {
          return {
            ok: false,
            detail: `原文标注的「${calc.resultLabel}」与受控重算结果 ${value} 不一致`,
            issue: 'calc_mismatch',
          };
        }
      }
    }
    return {
      ok: true,
      value,
      numeric: computed,
      unit: '%',
      detail: `${calc.numeratorLabel} ${numValues[0]} ÷ ${calc.denominatorLabel} ${den} × 100% = ${value}`,
    };
  }

  if (calc.kind === 'fraction_percent') {
    const label = calc.fractionLabel;
    if (!label) {
      return { ok: false, missingLabel: label, detail: '缺少分数结果口径', issue: 'missing_premise' };
    }
    const norm = quote.normalize('NFKC');
    const re = new RegExp(
      `${escapeRegExp(label)}\\s*(?:为|是|约|：|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*[/／]\\s*(\\d+(?:\\.\\d+)?)`,
      'g',
    );
    const pairs: { n: number; d: number }[] = [];
    for (const m of norm.matchAll(re)) {
      const n = Number(m[1]);
      const d = Number(m[2]);
      if (!Number.isFinite(n) || !Number.isFinite(d)) continue;
      if (!pairs.some((p) => p.n === n && p.d === d)) pairs.push({ n, d });
    }
    if (pairs.length === 0) {
      return {
        ok: false,
        missingLabel: label,
        detail: `原文缺少前提「${label}」的分子分母`,
        issue: 'missing_premise',
      };
    }
    if (pairs.length > 1) {
      return {
        ok: false,
        ambiguous: true,
        detail: `原文中「${label}」存在多个不同分数，答案不唯一`,
        issue: 'ambiguous',
      };
    }
    const { n, d } = pairs[0];
    if (d === 0) {
      return {
        ok: true,
        value: '条件未定义',
        detail: `${label} 的分母为 0，按规则写作「条件未定义」`,
      };
    }
    const computed = (n / d) * 100;
    const decimals = calc.decimals ?? 1;
    const value = `${computed.toFixed(decimals)}%`;
    return {
      ok: true,
      value,
      numeric: computed,
      unit: '%',
      detail: `${label} ${n}/${d} = ${value}`,
    };
  }

  if (calc.kind === 'difference') {
    const a = extractLabelValues(quote, calc.minuendLabel);
    const b = extractLabelValues(quote, calc.subtrahendLabel);
    if (a.length === 0) {
      return { ok: false, missingLabel: calc.minuendLabel, detail: `原文缺少前提「${calc.minuendLabel}」`, issue: 'missing_premise' };
    }
    if (b.length === 0) {
      return { ok: false, missingLabel: calc.subtrahendLabel, detail: `原文缺少前提「${calc.subtrahendLabel}」`, issue: 'missing_premise' };
    }
    if (a.length > 1 || b.length > 1) {
      return { ok: false, ambiguous: true, detail: '原文存在多个不同数值，差值答案不唯一', issue: 'ambiguous' };
    }
    const diff = a[0] - b[0];
    const value = formatValueWithUnit(diff, calc.unit ?? '', calc.decimals);
    return {
      ok: true,
      value,
      numeric: diff,
      unit: calc.unit ?? '',
      detail: `${calc.minuendLabel} ${a[0]} - ${calc.subtrahendLabel} ${b[0]} = ${value}`,
    };
  }

  // literal：按原文标注的数值与单位逐字复核
  const matches = extractLiteralMatches(quote, calc.label);
  if (matches.length === 0) {
    return {
      ok: false,
      missingLabel: calc.label,
      detail: `原文缺少前提「${calc.label}」`,
      issue: 'missing_premise',
    };
  }
  const distinct = Array.from(new Set(matches.map((m) => `${m.value}|${m.unit}`)));
  if (distinct.length > 1) {
    return {
      ok: false,
      ambiguous: true,
      detail: `原文中「${calc.label}」存在多个不同数值，答案不唯一`,
      issue: 'ambiguous',
    };
  }
  const item = matches[0];
  const unit = calc.unit ?? item.unit ?? '';
  if (calc.unit && item.unit && calc.unit !== item.unit) {
    return {
      ok: false,
      detail: `原文「${calc.label}」单位为 ${item.unit}，与题目口径 ${calc.unit} 不一致`,
      issue: 'calc_mismatch',
    };
  }
  const value = formatValueWithUnit(item.value, unit);
  return {
    ok: true,
    value,
    numeric: item.value,
    unit,
    detail: `原文标注「${calc.label}」为 ${value}`,
  };
}

// —— 定义句与条件句解析（生成与独立校验共用同一文本事实，但分别重扫原文） ——

function definitionBodyOf(term: string, sentence: string): string | null {
  if (!term || !sentence.includes(term)) return null;
  const s = sentence.trim();
  const t = escapeRegExp(term);
  let m = s.match(new RegExp(`^["“「]?\\s*${t}\\s*["”」]?\\s*[：:]\\s*(.+)$`));
  if (m) return m[1].replace(/^[：:\s]+/, '').trim() || null;
  m = s.match(new RegExp(`^["“「]?\\s*${t}\\s*(?:是指|指的是|是)\\s*(.+)$`));
  if (m) return m[1].replace(/^[：:\s]+/, '').trim() || null;
  return null;
}

function isDefinitionTerm(term: string, sentence: string): boolean {
  if (!sentence.includes(term)) return false;
  return (
    sentence.includes(`${term}：`) ||
    sentence.includes(`${term}:`) ||
    sentence.startsWith(term) ||
    sentence.includes(`叫做${term}`) ||
    sentence.includes(`称为${term}`) ||
    sentence.includes(`${term}是指`) ||
    sentence.includes(`${term}指的是`)
  );
}

interface ParsedDefinition {
  term: string;
  body: string;
}

function parseDefinitionStatement(sentence: string): ParsedDefinition | null {
  const s = sentence.trim().replace(/^["“「]/, '').replace(/["”」]$/, '');
  let m = s.match(/^([^：:「」“”"，。；\s]{2,12})\s*[：:]\s*(.+)$/);
  if (m) return { term: m[1].trim(), body: m[2].trim() };
  m = s.match(/^([^：:「」“”"，。；\s]{2,12})\s*(?:是指|指的是)\s*(.+)$/);
  if (m) return { term: m[1].trim(), body: m[2].trim() };
  return null;
}

export interface ParsedConditional {
  condition: string;
  consequence: string;
  expected: string;
}

export function parseConditionalSentence(sentence: string): ParsedConditional | null {
  const s = sentence.replace(/\s+/g, ' ').trim().replace(/[。；;]$/, '');
  let condition = '';
  let consequence = '';
  let m = s.match(/^当(.+?)时[，,]?\s*(.+)$/);
  if (m) {
    condition = m[1];
    consequence = m[2];
  } else if ((m = s.match(/^若(.+?)[，,]\s*(?:则|就)?\s*(.+)$/))) {
    condition = m[1];
    consequence = m[2];
  } else if ((m = s.match(/^如果(.+?)[，,]\s*(?:那么|则|就)?\s*(.+)$/))) {
    condition = m[1];
    consequence = m[2];
  } else if ((m = s.match(/^只要(.+?)[，,]\s*(?:就)?\s*(.+)$/))) {
    condition = m[1];
    consequence = m[2];
  }
  if (!condition.trim() || !consequence.trim()) return null;
  const quoteMatch = consequence.match(
    /(?:写成|写作|记为|记作|称为|标为|显示为|填写为|填为)\s*[“"「]([^”"」]{1,24})[”"」]/,
  );
  const expected = quoteMatch ? quoteMatch[1].trim() : consequence.replace(/^(?:则|就|那么)/, '').trim();
  return { condition: condition.trim(), consequence: consequence.trim(), expected };
}

// —— 出题前独立校验 ——

export interface QuizValidationContext {
  docs: Doc[];
  chunks: Chunk[];
  scopeDocIds?: string[];
  weakSegments?: QuizWeakSegment[];
  expectedWeakSegmentId?: string;
}

export interface QuizValidationResult {
  checks: QuizCheck[];
  passed: boolean;
  disposition: 'accepted' | 'pending_review' | 'blocked';
  issues: QuizCheck[];
}

function passCheck(key: QuizCheckKey, detail: string): QuizCheck {
  return { key, label: QUIZ_CHECK_LABELS[key], status: 'pass', detail };
}

function skipCheck(key: QuizCheckKey, detail: string): QuizCheck {
  return { key, label: QUIZ_CHECK_LABELS[key], status: 'skip', detail };
}

function failCheck(
  key: QuizCheckKey,
  issue: QuizCheckIssue,
  detail: string,
): QuizCheck {
  return { key, label: QUIZ_CHECK_LABELS[key], status: 'fail', detail, issue };
}

interface ResolvedQuizSource {
  ok: boolean;
  doc?: Doc;
  chunk?: Chunk;
  quote?: string;
  detail: string;
  issue?: QuizCheckIssue;
}

function resolveQuestionSource(
  draft: QuizQuestion,
  ctx: QuizValidationContext,
): ResolvedQuizSource {
  const citation = draft.citation;
  if (!citation) {
    return { ok: false, detail: '题目缺少来源出处', issue: 'source_invalid' };
  }
  const doc = ctx.docs.find((item) => item.id === citation.docId);
  if (!doc) {
    return { ok: false, detail: '来源资料已不在当前学习本，无法回原文', issue: 'source_invalid' };
  }
  if (ctx.scopeDocIds && !ctx.scopeDocIds.includes(doc.id)) {
    return { ok: false, detail: `来源《${doc.title}》不在本次勾选范围`, issue: 'source_invalid' };
  }
  const chunk = ctx.chunks.find(
    (item) => item.id === citation.chunkId && item.docId === doc.id,
  );
  if (!chunk) {
    return { ok: false, detail: `来源《${doc.title}》的原文段落已失效`, issue: 'source_invalid' };
  }
  const revision = sourceRevisionOf(doc);
  if (citation.snapshot?.revisionId && citation.snapshot.revisionId !== revision.revisionId) {
    return {
      ok: false,
      detail: `来源《${doc.title}》修订版本已变化，旧题出处失效`,
      issue: 'source_invalid',
    };
  }
  if (
    citation.snapshot?.revisionNo !== undefined &&
    citation.snapshot.revisionNo !== revision.revisionNo
  ) {
    return {
      ok: false,
      detail: `来源《${doc.title}》修订号不一致，旧题出处失效`,
      issue: 'source_invalid',
    };
  }
  if (citation.revisionNo !== undefined && citation.revisionNo !== revision.revisionNo) {
    return {
      ok: false,
      detail: `引用修订号与当前资料不一致，旧题出处失效`,
      issue: 'source_invalid',
    };
  }
  if (citation.snapshot?.docId && citation.snapshot.docId !== doc.id) {
    return { ok: false, detail: '引用快照归属与来源不一致', issue: 'source_invalid' };
  }
  if (citation.snapshot?.chunkId && citation.snapshot.chunkId !== chunk.id) {
    return { ok: false, detail: '引用快照段落与来源段落不一致', issue: 'source_invalid' };
  }
  if (citation.snapshot?.docTitle && citation.snapshot.docTitle !== doc.title) {
    return { ok: false, detail: '引用快照标题与当前来源不一致', issue: 'source_invalid' };
  }
  const quote = normalizeSpace(
    draft.sourceQuote ?? citation.snapshot?.quote ?? draft.explanation ?? '',
  );
  if (!quote) {
    return { ok: false, detail: '题目缺少可核对的原文引句', issue: 'source_invalid' };
  }
  if (!normalizeSpace(chunk.text).includes(quote)) {
    return {
      ok: false,
      detail: `引句不在《${doc.title}》当前原文段落中，可能已修订或移除`,
      issue: 'source_invalid',
    };
  }
  const segmentId = draft.weakSegmentId ?? ctx.expectedWeakSegmentId;
  if (segmentId && (ctx.weakSegments || ctx.expectedWeakSegmentId)) {
    const segment = ctx.weakSegments?.find((item) => item.id === segmentId);
    if (!segment) {
      return { ok: false, detail: '指定薄弱段的来源记录已不存在', issue: 'source_invalid' };
    }
    if (!segment.valid) {
      return {
        ok: false,
        detail: segment.reason ?? '指定薄弱段的来源已失效',
        issue: 'source_invalid',
      };
    }
    if (segment.docId !== doc.id) {
      return { ok: false, detail: '指定薄弱段与题目来源资料不一致', issue: 'source_invalid' };
    }
    if (segment.chunkId && segment.chunkId !== chunk.id) {
      return { ok: false, detail: '指定薄弱段与题目来源段落不一致', issue: 'source_invalid' };
    }
    if (segment.quote && !normalizeSpace(chunk.text).includes(normalizeSpace(segment.quote))) {
      return { ok: false, detail: '指定薄弱段引句已无法在当前原文定位', issue: 'source_invalid' };
    }
  }
  return {
    ok: true,
    doc,
    chunk,
    quote,
    detail: `可回到《${doc.title}》${quoteLocator(doc, chunk, quote)} · ${chunk.heading}`,
  };
}

function checkConditions(
  draft: QuizQuestion,
  type: QuizQuestionType,
  src: ResolvedQuizSource,
): QuizCheck {
  if (!src.ok || !src.quote) {
    return failCheck('conditions', 'missing_premise', '来源不可用，无法核对题干前提是否齐全');
  }
  // R5-5 变式题的前提与受控重算以变式自身的 calcInput 为准，来源仍回溯同版原句
  const premiseSource = draft.variant?.calcInput ?? src.quote;
  const quoteNorm = normalizeSentence(premiseSource);
  const stemNorm = normalizeSentence(draft.stem);
  const conditions = (draft.conditions ?? []).map((item) => item.trim()).filter(Boolean);
  if (type === 'conditional' && conditions.length === 0) {
    return failCheck('conditions', 'missing_premise', '条件题缺少明确前提条件');
  }
  if ((type === 'numeric' || type === 'conditional') && conditions.length === 0) {
    return failCheck('conditions', 'missing_premise', '数值/条件题缺少明确前提或已知量');
  }
  for (const condition of conditions) {
    const cn = normalizeSentence(condition);
    if (!cn) continue;
    if (!quoteNorm.includes(cn)) {
      return failCheck('conditions', 'missing_premise', `原文依据缺少前提「${condition}」`);
    }
    if (type === 'conditional' && !stemNorm.includes(cn)) {
      return failCheck('conditions', 'missing_premise', `题干没有完整写出前提「${condition}」`);
    }
    const missingRe = new RegExp(
      `(?:缺少|缺失|尚未给出|未给出|尚无|没有给出|暂缺|待补)[^。；]{0,10}${escapeRegExp(condition)}|${escapeRegExp(condition)}[^。；]{0,6}(?:缺失|未给出|待补|待核|尚无|暂缺)`,
    );
    if (missingRe.test(premiseSource)) {
      return failCheck('conditions', 'missing_premise', `原文提示前提「${condition}」缺失，不能据此出题`);
    }
  }
  if (draft.calc) {
    if (draft.calc.kind === 'ratio_percent') {
      for (const label of [draft.calc.numeratorLabel, draft.calc.denominatorLabel]) {
        if (extractLabelValues(premiseSource, label).length === 0) {
          return failCheck('conditions', 'missing_premise', `原文缺少计算前提「${label}」`);
        }
      }
    } else if (draft.calc.kind === 'fraction_percent') {
      const re = new RegExp(
        `${escapeRegExp(draft.calc.fractionLabel)}\\s*(?:为|是|约|：|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*[/／]\\s*(\\d+(?:\\.\\d+)?)`,
      );
      if (!re.test(premiseSource.normalize('NFKC'))) {
        return failCheck(
          'conditions',
          'missing_premise',
          `原文缺少计算前提「${draft.calc.fractionLabel}」的分子分母`,
        );
      }
    } else if (draft.calc.kind === 'difference') {
      for (const label of [draft.calc.minuendLabel, draft.calc.subtrahendLabel]) {
        if (extractLabelValues(premiseSource, label).length === 0) {
          return failCheck('conditions', 'missing_premise', `原文缺少计算前提「${label}」`);
        }
      }
    } else if (draft.calc.kind === 'literal') {
      if (extractLiteralMatches(premiseSource, draft.calc.label).length === 0) {
        return failCheck('conditions', 'missing_premise', `原文缺少前提「${draft.calc.label}」`);
      }
    }
  }
  return passCheck(
    'conditions',
    conditions.length > 0 ? `前提齐全：${conditions.join('、')}` : '原句即依据，题干前提齐全',
  );
}

function checkCalculation(
  draft: QuizQuestion,
  type: QuizQuestionType,
  src: ResolvedQuizSource,
): QuizCheck {
  if (!draft.calc) {
    if (type === 'numeric') {
      return failCheck('calculation', 'calc_mismatch', '数值题缺少受控计算依据，无法核对计算正确性');
    }
    return skipCheck(
      'calculation',
      type === 'conditional' ? '非数值条件题，无需数值重算' : '选择题不涉及数值计算',
    );
  }
  if (!src.ok || !src.quote) {
    return failCheck('calculation', 'calc_mismatch', '来源不可用，无法执行受控重算');
  }
  const evalInput = draft.variant?.calcInput ?? src.quote;
  const evaluation = evaluateQuizCalc(draft.calc, evalInput);
  if (!evaluation.ok || !evaluation.value) {
    return failCheck(
      'calculation',
      evaluation.issue ?? 'calc_mismatch',
      evaluation.detail,
    );
  }
  const answer = draft.answerText ?? draft.acceptedAnswers?.[0] ?? '';
  if (!answer.trim()) {
    return failCheck('calculation', 'calc_mismatch', '题目缺少答案，无法与受控重算结果比对');
  }
  if (!answersEquivalentStrict(answer, evaluation.value, draft)) {
    return failCheck(
      'calculation',
      'calc_mismatch',
      `受控重算结果为 ${evaluation.value}，与题目答案「${answer}」不一致`,
    );
  }
  return passCheck('calculation', `受控重算通过：${evaluation.detail}`);
}

function definitionBodiesFor(subject: string, docChunks: Chunk[]): Set<string> {
  const bodies = new Set<string>();
  for (const chunk of docChunks) {
    for (const sentence of splitSentences(chunk.text)) {
      if (!sentence.includes(subject)) continue;
      const body = definitionBodyOf(subject, sentence);
      if (body) bodies.add(normalizeKey(body));
    }
  }
  return bodies;
}

function truthOfLabel(value: string): boolean | null {
  const key = normalizeKey(value);
  if (['正确', '对', '是', 'true', 't', '√'].includes(key)) return true;
  if (['错误', '错', '否', 'false', 'f', '×'].includes(key)) return false;
  return null;
}

function deriveJudgeTruth(
  statement: string,
  docChunks: Chunk[],
): { truth: boolean | null; ambiguous?: boolean; detail: string } {
  const stmtNorm = normalizeSentence(statement);
  const sentences = docChunks.flatMap((chunk) => splitSentences(chunk.text));
  const exact = sentences.some((sentence) => normalizeSentence(sentence) === stmtNorm);
  const parsed = parseDefinitionStatement(statement);
  if (parsed) {
    const bodies = definitionBodiesFor(parsed.term, docChunks);
    if (bodies.size > 1) {
      return {
        truth: null,
        ambiguous: true,
        detail: `原文对「${parsed.term}」存在多种不同说明，判断答案不唯一`,
      };
    }
    if (bodies.size === 1) {
      return {
        truth: bodies.has(normalizeKey(parsed.body)),
        detail: bodies.has(normalizeKey(parsed.body))
          ? `原文对「${parsed.term}」的说明与陈述一致`
          : `原文对「${parsed.term}」的说明与陈述不同`,
      };
    }
    if (exact) return { truth: true, detail: '陈述与原文一致' };
    return {
      truth: null,
      ambiguous: true,
      detail: `原文没有对「${parsed.term}」的明确说明，无法判定判断题真伪`,
    };
  }
  if (exact) return { truth: true, detail: '陈述与原文一致' };
  return {
    truth: null,
    ambiguous: true,
    detail: '原文未找到该判断陈述的直接依据，无法确认答案唯一',
  };
}

function checkUniqueAnswer(
  draft: QuizQuestion,
  type: QuizQuestionType,
  src: ResolvedQuizSource,
  ctx: QuizValidationContext,
): QuizCheck {
  if (!src.ok || !src.doc || !src.chunk || !src.quote) {
    return failCheck('unique_answer', 'source_invalid', '来源不可用，无法独立确认答案唯一');
  }
  const docChunks = ctx.chunks.filter((chunk) => chunk.docId === src.doc!.id);
  const quoteNorm = normalizeSentence(src.quote);
  const stemNorm = normalizeSentence(draft.stem);

  if (type === 'cloze') {
    const blankCount = (draft.stem.match(/_{2,}/g) ?? []).length;
    if (blankCount !== 1) {
      return failCheck(
        'unique_answer',
        'ambiguous',
        `题干挖空数量为 ${blankCount}，无法保证答案唯一`,
      );
    }
    if (
      !Number.isInteger(draft.answer) ||
      draft.answer < 0 ||
      draft.answer >= draft.options.length
    ) {
      return failCheck('unique_answer', 'answer_mismatch', '未指定唯一正确选项');
    }
    const correct = draft.options[draft.answer] ?? '';
    if (!correct.trim()) {
      return failCheck('unique_answer', 'answer_mismatch', '正确选项为空');
    }
    if (draft.options.some((opt, i) => i !== draft.answer && normalizeKey(opt) === normalizeKey(correct))) {
      return failCheck('unique_answer', 'ambiguous', '存在多个与答案相同或等价的选项');
    }
    if (normalizeKey(draft.stem.replace(/_{2,}/g, '')).includes(normalizeKey(correct))) {
      return failCheck('unique_answer', 'ambiguous', '题干未挖空答案，答案直接暴露');
    }
    const reconstructing = Array.from(
      new Set(
        draft.options
          .filter(opt => normalizeSentence(draft.stem.replace(/_{2,}/g, opt)) === quoteNorm ||
            (src.quote!.includes(opt) && normalizeSentence(blankTerm(src.quote!, opt)) === stemNorm))
          .map((opt) => normalizeKey(opt)),
      ),
    );
    if (reconstructing.length > 1) {
      return failCheck('unique_answer', 'ambiguous', '多个选项都能还原原文，答案不唯一');
    }
    if (reconstructing.length === 0) {
      return failCheck('unique_answer', 'answer_mismatch', '没有选项能还原原文依据');
    }
    if (normalizeKey(correct) !== reconstructing[0]) {
      return failCheck('unique_answer', 'answer_mismatch', '标注的正确选项与原文还原结果不一致');
    }
    return passCheck('unique_answer', `原文只能还原出唯一答案「${correct}」`);
  }

  if (type === 'single') {
    const subject =
      (draft.subject ?? '').trim() ||
      draft.stem.match(/「([^」]{2,20})」/)?.[1]?.trim() ||
      draft.stem.match(/“([^”]{2,20})”/)?.[1]?.trim() ||
      '';
    if (!subject) {
      return failCheck('unique_answer', 'ambiguous', '单选题未指明判断对象，答案不唯一');
    }
    if (
      !Number.isInteger(draft.answer) ||
      draft.answer < 0 ||
      draft.answer >= draft.options.length
    ) {
      return failCheck('unique_answer', 'answer_mismatch', '未指定唯一正确选项');
    }
    const correct = draft.options[draft.answer] ?? '';
    if (draft.answerText && normalizeKey(draft.answerText) !== normalizeKey(correct)) {
      return failCheck('unique_answer', 'answer_mismatch', '答案标注与正确选项不一致');
    }
    if (normalizeKey(draft.stem).includes(normalizeKey(correct))) {
      return failCheck('unique_answer', 'ambiguous', '题干直接露出正确选项');
    }
    if (draft.options.some((opt, i) => i !== draft.answer && normalizeKey(opt) === normalizeKey(correct))) {
      return failCheck('unique_answer', 'ambiguous', '存在多个与正确选项等价的选项');
    }
    if (!quoteNorm.includes(normalizeSentence(correct))) {
      return failCheck('unique_answer', 'answer_mismatch', '正确选项不在本题原文依据中');
    }
    const bodies = definitionBodiesFor(subject, docChunks);
    if (bodies.size > 1) {
      return failCheck(
        'unique_answer',
        'ambiguous',
        `原文对「${subject}」存在多种不同说明，单选答案不唯一`,
      );
    }
    if (bodies.size === 1 && !bodies.has(normalizeKey(correct))) {
      return failCheck('unique_answer', 'answer_mismatch', '正确选项与原文对目标的说明不一致');
    }
    for (let i = 0; i < draft.options.length; i++) {
      if (i === draft.answer) continue;
      if (bodies.has(normalizeKey(draft.options[i]))) {
        return failCheck('unique_answer', 'ambiguous', '存在多个符合原文说明的选项');
      }
    }
    return passCheck('unique_answer', `只有一项符合原文对「${subject}」的说明`);
  }

  if (type === 'judge') {
    if (
      !Number.isInteger(draft.answer) ||
      draft.answer < 0 ||
      draft.answer >= draft.options.length
    ) {
      return failCheck('unique_answer', 'answer_mismatch', '未指定唯一判断结论');
    }
    const statement =
      (draft.statement ?? '').trim() ||
      draft.stem.match(/“([^”]+)”/)?.[1]?.trim() ||
      draft.stem.match(/「([^」]+)」/)?.[1]?.trim() ||
      '';
    if (!statement) {
      return failCheck('unique_answer', 'ambiguous', '判断题缺少明确陈述');
    }
    if (!stemNorm.includes(normalizeSentence(statement))) {
      return failCheck('unique_answer', 'answer_mismatch', '题干与判断陈述不一致');
    }
    const optionTruths = draft.options.map((opt) => truthOfLabel(opt));
    if (optionTruths.some((item) => item === null)) {
      return failCheck('unique_answer', 'answer_mismatch', '判断题选项必须是唯一正确与错误');
    }
    const correctTruth = optionTruths[draft.answer];
    if (correctTruth === null) {
      return failCheck('unique_answer', 'answer_mismatch', '判断题未指向有效结论');
    }
    if (optionTruths.filter((item) => item === correctTruth).length !== 1) {
      return failCheck('unique_answer', 'ambiguous', '判断题存在多个同义结论选项');
    }
    if (draft.answerText !== undefined) {
      const answerTruth = truthOfLabel(draft.answerText);
      if (answerTruth === null || answerTruth !== correctTruth) {
        return failCheck('unique_answer', 'answer_mismatch', '答案标注与判断选项不一致');
      }
    }
    const derived = deriveJudgeTruth(statement, docChunks);
    if (derived.ambiguous || derived.truth === null) {
      return failCheck('unique_answer', 'ambiguous', derived.detail);
    }
    if (derived.truth !== correctTruth) {
      return failCheck('unique_answer', 'answer_mismatch', `独立核对结论为${derived.truth ? '正确' : '错误'}，与题目答案不一致`);
    }
    return passCheck('unique_answer', derived.detail);
  }

  if (type === 'numeric') {
    const answer = draft.answerText ?? '';
    if (!answer.trim()) {
      return failCheck('unique_answer', 'ambiguous', '数值题缺少唯一答案');
    }
    if (normalizeKey(draft.stem).includes(normalizeKey(answer))) {
      return failCheck('unique_answer', 'ambiguous', '题干直接露出答案，无法确认答案唯一');
    }
    if (!draft.calc) {
      return failCheck('unique_answer', 'answer_mismatch', '数值题缺少受控计算依据，无法确认答案唯一');
    }
    const evaluation = evaluateQuizCalc(draft.calc, draft.variant?.calcInput ?? src.quote);
    if (!evaluation.ok || !evaluation.value) {
      if (evaluation.ambiguous) {
        return failCheck('unique_answer', 'ambiguous', evaluation.detail);
      }
      return failCheck('unique_answer', 'answer_mismatch', evaluation.detail);
    }
    if (!answersEquivalentStrict(answer, evaluation.value, draft)) {
      return failCheck(
        'unique_answer',
        'answer_mismatch',
        `题目答案「${answer}」与唯一重算值 ${evaluation.value} 不一致`,
      );
    }
    return passCheck('unique_answer', `受控重算只得到唯一数值 ${evaluation.value}`);
  }

  // conditional（文本条件题）
  const answer = draft.answerText ?? '';
  if (!answer.trim()) {
    return failCheck('unique_answer', 'ambiguous', '条件题缺少唯一答案');
  }
  if (normalizeKey(draft.stem).includes(normalizeKey(answer))) {
    return failCheck('unique_answer', 'ambiguous', '题干直接露出答案，无法确认答案唯一');
  }
  if (draft.variant) {
    if (!draft.calc) {
      return failCheck('unique_answer', 'answer_mismatch', '变式条件题缺少受控计算依据');
    }
    const evaluation = evaluateQuizCalc(draft.calc, draft.variant.calcInput);
    if (!evaluation.ok || !evaluation.value) {
      return failCheck(
        'unique_answer',
        evaluation.ambiguous ? 'ambiguous' : 'answer_mismatch',
        evaluation.detail,
      );
    }
    if (!answersEquivalentStrict(answer, evaluation.value, draft)) {
      return failCheck('unique_answer', 'answer_mismatch', '变式条件题答案与受控重算不一致');
    }
    return passCheck('unique_answer', `变式条件下受控重算只得到唯一结论「${evaluation.value}」`);
  }
  const conditions = (draft.conditions ?? []).map((item) => item.trim()).filter(Boolean);
  if (conditions.length === 0) {
    return failCheck('unique_answer', 'ambiguous', '条件题缺少明确前提条件');
  }
  const conditionNorm = normalizeSentence(conditions[0]);
  const expectedSet = new Set<string>();
  for (const chunk of docChunks) {
    for (const sentence of splitSentences(chunk.text)) {
      const parsed = parseConditionalSentence(sentence);
      if (!parsed) continue;
      if (normalizeSentence(parsed.condition) !== conditionNorm) continue;
      expectedSet.add(normalizeKey(parsed.expected));
    }
  }
  if (expectedSet.size === 0) {
    return failCheck(
      'unique_answer',
      'missing_premise',
      `原文未找到条件「${conditions[0]}」对应的唯一结论，缺少可核对前提`,
    );
  }
  if (expectedSet.size > 1) {
    return failCheck(
      'unique_answer',
      'ambiguous',
      `条件「${conditions[0]}」在原文中对应多个不同结论，答案不唯一`,
    );
  }
  if (!expectedSet.has(normalizeKey(answer))) {
    return failCheck('unique_answer', 'answer_mismatch', '题目答案与原文条件结论不一致');
  }
  if (draft.calc) {
    const evaluation = evaluateQuizCalc(draft.calc, src.quote);
    if (!evaluation.ok || !evaluation.value) {
      return failCheck(
        'unique_answer',
        evaluation.ambiguous ? 'ambiguous' : 'answer_mismatch',
        evaluation.detail,
      );
    }
    if (!answersEquivalentStrict(answer, evaluation.value, draft)) {
      return failCheck('unique_answer', 'answer_mismatch', '条件题答案与受控重算不一致');
    }
  }
  return passCheck('unique_answer', `条件「${conditions[0]}」只对应唯一结论「${answer}」`);
}

function checkDistractors(draft: QuizQuestion, type: QuizQuestionType): QuizCheck {
  if (type === 'numeric' || type === 'conditional') {
    return skipCheck('distractors', '非选择题，无干扰项');
  }
  if (type === 'judge') {
    if (draft.options.length !== 2) {
      return failCheck('distractors', 'duplicate_distractor', '判断题必须只有两个互斥选项');
    }
  } else if (draft.options.length < 2) {
    return failCheck('distractors', 'duplicate_distractor', '选择题选项不足两个');
  }
  const seen = new Map<string, string>();
  for (const option of draft.options) {
    if (!cleanQuizText(option)) {
      return failCheck('distractors', 'ambiguous', '选项含表格、闪卡或不完整的公式');
    }
    if (!option.trim()) {
      return failCheck('distractors', 'duplicate_distractor', '存在空选项');
    }
    const key = normalizeKey(option);
    if (seen.has(key)) {
      return failCheck(
        'distractors',
        'duplicate_distractor',
        `干扰项重复：「${seen.get(key)}」与「${option}」`,
      );
    }
    seen.set(key, option);
  }
  return passCheck('distractors', `${draft.options.length} 个选项互不重复`);
}

export function validateQuizQuestion(
  draft: QuizQuestion,
  ctx: QuizValidationContext,
): QuizValidationResult {
  const type = getQuizQuestionType(draft);
  const src = resolveQuestionSource(draft, ctx);
  const checks: QuizCheck[] = [
    checkConditions(draft, type, src),
    checkCalculation(draft, type, src),
    checkUniqueAnswer(draft, type, src, ctx),
    checkDistractors(draft, type),
    src.ok
      ? passCheck('source', src.detail)
      : failCheck('source', src.issue ?? 'source_invalid', src.detail),
  ];
  const issues = checks.filter((check) => check.status === 'fail');
  const passed = issues.length === 0;
  const pending = issues.some(
    (issue) => issue.issue === 'ambiguous' || issue.issue === 'source_invalid',
  );
  const disposition: QuizValidationResult['disposition'] = passed
    ? 'accepted'
    : pending
      ? 'pending_review'
      : 'blocked';
  return { checks, passed, disposition, issues };
}

// —— 指定薄弱段与薄弱统计 ——

function findSentenceForQuote(chunk: Chunk, quote: string): string {
  const sentences = splitSentences(chunk.text);
  const qNorm = normalizeSentence(quote);
  const exact = sentences.find((sentence) => normalizeSentence(sentence).includes(qNorm));
  if (exact) return exact;
  const reverse = sentences.find((sentence) => qNorm.includes(normalizeSentence(sentence)));
  return reverse ?? quote;
}

export function collectQuizWeakSegments(
  docs: Doc[],
  chunks: Chunk[],
  turns: QaTurn[] = [],
  attempts: QuizAttempt[] = [],
): QuizWeakSegment[] {
  const segments: QuizWeakSegment[] = [];
  const seen = new Set<string>();
  const push = (segment: QuizWeakSegment) => {
    if (seen.has(segment.id)) return;
    seen.add(segment.id);
    segments.push(segment);
  };

  for (const record of collectWeakRecords(turns)) {
    const quotes = record.quotes.length > 0 ? record.quotes : [record.text];
    const docIds = record.docIds.length > 0 ? record.docIds : [];
    let doc: Doc | undefined;
    let chunk: Chunk | undefined;
    let matchedQuote = quotes[0] ?? record.text ?? '';
    for (const docId of docIds) {
      const candidateDoc = docs.find((item) => item.id === docId);
      if (!candidateDoc) continue;
      doc = doc ?? candidateDoc;
      for (const quote of quotes) {
        const qNorm = normalizeSpace(quote);
        if (!qNorm) continue;
        const candidateChunk = chunks.find(
          (item) => item.docId === docId && normalizeSpace(item.text).includes(qNorm),
        );
        if (candidateChunk) {
          chunk = candidateChunk;
          matchedQuote = findSentenceForQuote(candidateChunk, quote);
          break;
        }
      }
      if (chunk) break;
    }
    const valid = Boolean(
      doc &&
        chunk &&
        matchedQuote &&
        normalizeSpace(chunk.text).includes(normalizeSpace(matchedQuote)),
    );
    const revision = doc ? sourceRevisionOf(doc) : null;
    const docTitle = doc?.title ?? docs.find((item) => item.id === docIds[0])?.title ?? '来源已移除';
    push({
      id: record.id,
      origin: 'weak_record',
      label: `原句薄弱 · ${record.kindLabel || record.statusLabel}`,
      detail:
        `${record.question ? `「${record.question.slice(0, 16)}」` : ''}${
          record.text ? ` ${record.text.slice(0, 36)}` : ''
        }`.trim() || record.statusLabel,
      docId: doc?.id ?? docIds[0] ?? `missing-${record.id}`,
      docTitle,
      chunkId: chunk?.id,
      heading: chunk?.heading ?? record.headings[0],
      quote: matchedQuote || quotes[0] || record.text,
      revisionId: revision?.revisionId,
      revisionNo: revision?.revisionNo,
      valid,
      reason: valid
        ? undefined
        : doc
          ? '原句在当前来源中无法定位，可能已修订'
          : '来源资料已移除',
    });
  }

  for (const attempt of attempts) {
    attempt.questions.forEach((question, index) => {
      const answer = attempt.answers[index];
      if (answer === undefined || answer === null) return;
      if (isQuizAnswerCorrect(question, answer)) return;
      const doc = docs.find((item) => item.id === question.citation.docId);
      const chunk = chunks.find(
        (item) => item.id === question.citation.chunkId && item.docId === question.citation.docId,
      );
      const rawQuote = normalizeSpace(
        question.sourceQuote ??
          question.citation.snapshot?.quote ??
          question.explanation ??
          question.citation.text ??
          '',
      );
      const matchedQuote = chunk && rawQuote ? findSentenceForQuote(chunk, rawQuote) : rawQuote;
      const revision = doc ? sourceRevisionOf(doc) : null;
      const revisionOk =
        !question.citation.snapshot?.revisionId ||
        (revision !== null &&
          question.citation.snapshot.revisionId === revision.revisionId);
      const valid = Boolean(
        doc &&
          chunk &&
          rawQuote &&
          normalizeSpace(chunk.text).includes(rawQuote) &&
          revisionOk,
      );
      push({
        id: `attempt:${attempt.id}:${question.id}`,
        origin: 'wrong_answer',
        label: `错题 · ${getQuizTypeLabel(question)}`,
        detail: question.stem.slice(0, 48),
        docId: doc?.id ?? question.citation.docId,
        docTitle: doc?.title ?? question.citation.docTitle ?? '来源不可用',
        chunkId: chunk?.id ?? question.citation.chunkId,
        heading: chunk?.heading ?? question.citation.heading,
        quote: matchedQuote || rawQuote,
        revisionId: revision?.revisionId ?? question.citation.snapshot?.revisionId,
        revisionNo: revision?.revisionNo ?? question.citation.revisionNo,
        valid,
        reason: valid
          ? undefined
          : doc
            ? chunk
              ? '来源修订已变化或引句无法定位'
              : '来源段落已不存在'
            : '来源资料已移除',
      });
    });
  }

  return segments;
}

export function buildQuizWeakStats(input: {
  turns?: QaTurn[];
  attempts?: QuizAttempt[];
  pendingReview?: PendingQuizQuestion[];
  blocked?: PendingQuizQuestion[];
}): QuizWeakStats {
  const excludedList = [...(input.pendingReview ?? []), ...(input.blocked ?? [])];
  const pendingQuestionIds = new Set(excludedList.map((item) => item.id));
  const pendingSegmentIds = new Set(
    excludedList
      .map((item) => item.weakSegmentId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const items: QuizWeakStat[] = [];
  const wrongByKey = new Map<string, QuizWeakStat>();
  let excludedPending = 0;
  for (const attempt of input.attempts ?? []) {
    attempt.questions.forEach((question, index) => {
      const answer = attempt.answers[index];
      if (answer === undefined || answer === null) return;
      if (isQuizAnswerCorrect(question, answer)) return;
      if (
        pendingQuestionIds.has(question.id) ||
        (question.weakSegmentId && pendingSegmentIds.has(question.weakSegmentId))
      ) {
        excludedPending += 1;
        return;
      }
      const quote =
        question.sourceQuote ?? question.citation.snapshot?.quote ?? question.explanation ?? '';
      const key = `${question.citation.docId}|${question.citation.chunkId ?? ''}|${normalizeSentence(quote).slice(0, 40)}`;
      const existing = wrongByKey.get(key);
      if (existing) {
        existing.count += 1;
        return;
      }
      const item: QuizWeakStat = {
        id: question.id,
        origin: 'wrong_answer',
        docId: question.citation.docId,
        docTitle: question.citation.docTitle,
        heading: question.citation.heading,
        chunkId: question.citation.chunkId,
        quote,
        count: 1,
      };
      wrongByKey.set(key, item);
      items.push(item);
    });
  }
  for (const record of collectWeakRecords(input.turns ?? [])) {
    if (pendingSegmentIds.has(record.id)) {
      excludedPending += 1;
      continue;
    }
    items.push({
      id: record.id,
      origin: 'weak_record',
      docId: record.docIds[0] ?? '',
      docTitle: '',
      heading: record.headings[0],
      chunkId: undefined,
      quote: record.quotes[0] ?? record.text,
      count: 1,
    });
  }
  return { total: items.length, items, excludedPending };
}

// —— 题目生成（候选先产出，统一交给独立校验器，不直接信任生成结果） ——

function makeQuizCitation(
  index: number,
  doc: Doc,
  chunk: Chunk,
  quote: string,
): Citation {
  const revision = sourceRevisionOf(doc);
  const locator = `${quoteLocator(doc, chunk, quote)} · ${chunk.heading}`;
  const sourceQuote = (quote || chunk.text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return {
    index,
    chunkId: chunk.id,
    docId: doc.id,
    docTitle: doc.title,
    heading: chunk.heading,
    text: chunk.text,
    docType: doc.type,
    revisionNo: revision.revisionNo,
    locator,
    snapshot: {
      docId: doc.id,
      chunkId: chunk.id,
      docTitle: doc.title,
      docType: doc.type,
      heading: chunk.heading,
      revisionId: revision.revisionId,
      revisionNo: revision.revisionNo,
      locator,
      quote: sourceQuote,
    },
  };
}

export interface GenerateQuizInput {
  docs: Doc[];
  chunks: Chunk[];
  checkedDocIds: string[];
  weakSegments?: QuizWeakSegment[];
  turns?: QaTurn[];
  attempts?: QuizAttempt[];
  config: QuizConfig;
  now?: number;
}

export interface QuizGenerationResult {
  questions: QuizQuestion[];
  pendingReview: PendingQuizQuestion[];
  blocked: PendingQuizQuestion[];
  stats: QuizWeakStats;
  weakSegments: QuizWeakSegment[];
  config: QuizConfig;
  generatedAt: number;
}

interface GenSentence {
  doc: Doc;
  chunk: Chunk;
  sentence: string;
  weakSegmentId?: string;
}

interface GenDefinition {
  doc: Doc;
  chunk: Chunk;
  sentence: string;
  term: string;
  body: string;
  weakSegmentId?: string;
}

interface GenScope {
  docs: Doc[];
  chunks: Chunk[];
  sentences: GenSentence[];
  definitions: GenDefinition[];
  terms: string[];
  selectedWeak: QuizWeakSegment[];
}

function buildGenScope(
  input: GenerateQuizInput,
  config: QuizConfig,
): GenScope {
  const weakSegments = input.weakSegments ?? [];
  if (config.scope === 'weak') {
    const selectedIds = new Set(config.weakSegmentIds ?? []);
    const selectedWeak = weakSegments.filter((segment) => selectedIds.has(segment.id));
    const docs: Doc[] = [];
    const chunks: Chunk[] = [];
    const sentences: GenSentence[] = [];
    const seenSentence = new Set<string>();
    for (const segment of selectedWeak) {
      if (!segment.valid) continue;
      const doc = input.docs.find((item) => item.id === segment.docId);
      const chunk = input.chunks.find(
        (item) => item.id === segment.chunkId && item.docId === segment.docId,
      );
      if (!doc || !chunk) continue;
      if (!docs.some((item) => item.id === doc.id)) docs.push(doc);
      if (!chunks.some((item) => item.id === chunk.id)) chunks.push(chunk);
      const targetQuote = normalizeSpace(segment.quote);
      const candidates = splitSentences(chunk.text).filter((sentence) => {
        const sn = normalizeSentence(sentence);
        return sn.includes(normalizeSentence(targetQuote)) || normalizeSentence(targetQuote).includes(sn);
      });
      const picked = candidates.length > 0 ? candidates : splitSentences(segment.quote);
      for (const sentence of picked) {
        if (!completeQuizSource(sentence)) continue;
        const key = `${chunk.id}:${normalizeSentence(sentence)}`;
        if (seenSentence.has(key)) continue;
        seenSentence.add(key);
        sentences.push({ doc, chunk, sentence, weakSegmentId: segment.id });
      }
    }
    const terms = collectScopeTerms(chunks, sentences);
    const definitions = collectScopeDefinitions(sentences, terms);
    return { docs, chunks, sentences, definitions, terms, selectedWeak };
  }

  const checked = new Set(input.checkedDocIds);
  const docs = input.docs.filter((doc) => checked.has(doc.id));
  const chunks = input.chunks.filter((chunk) => checked.has(chunk.docId));
  const sentences: GenSentence[] = [];
  const seenSentence = new Set<string>();
  const docById = new Map(docs.map((doc) => [doc.id, doc]));
  for (const chunk of chunks) {
    const doc = docById.get(chunk.docId);
    if (!doc) continue;
    for (const sentence of splitSentences(chunk.text)) {
      if (sentence.length < 8 || sentence.length > 140 || !completeQuizSource(sentence)) continue;
      const key = `${chunk.id}:${normalizeSentence(sentence)}`;
      if (seenSentence.has(key)) continue;
      seenSentence.add(key);
      sentences.push({ doc, chunk, sentence });
    }
  }
  const terms = collectScopeTerms(chunks, sentences);
  const definitions = collectScopeDefinitions(sentences, terms);
  return { docs, chunks, sentences, definitions, terms, selectedWeak: [] };
}

function collectScopeTerms(chunks: Chunk[], sentences: GenSentence[]): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const add = (term: string) => {
    const clean = term.trim();
    if (clean.length < 2 || seen.has(clean) || !cleanQuizText(clean) ||
        /^(?:课程|标签|类型|导航|tags|章节)$/i.test(clean)) return;
    seen.add(clean);
    order.push(clean);
  };
  for (const chunk of chunks) {
    const prose = splitSentences(chunk.text).join('\n');
    for (const term of chunk.terms ?? []) if (prose.includes(term)) add(term);
    for (const term of extractTermsLoose(prose)) add(term);
    // 章节标题与定义起首吻合时，可以直接取原文中的完整术语。
    const title = (chunk.heading ?? '').replace(/^\s*(?:\d+\.)*\d+[.、\s]*/, '').trim();
    if (/^[\u4e00-\u9fffA-Za-z]{2,10}$/.test(title) && prose.startsWith(title + '是')) add(title);
  }
  for (const item of sentences) {
    for (const term of extractTermsLoose(item.sentence)) add(term);
  }
  return order;
}

function collectScopeDefinitions(sentences: GenSentence[], terms: string[]): GenDefinition[] {
  const out: GenDefinition[] = [];
  const seen = new Set<string>();
  const orderedTerms = terms.slice().sort((a, b) => b.length - a.length);
  for (const item of sentences) {
    for (const term of orderedTerms) {
      if (!isDefinitionTerm(term, item.sentence)) continue;
      const body = definitionBodyOf(term, item.sentence);
      if (!body || body.length < 3 || body.length > 120 || !completeQuizSource(body) || !cleanQuizText(body)) continue;
      const key = `${normalizeKey(term)}|${normalizeKey(body)}|${normalizeKey(item.sentence)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        doc: item.doc,
        chunk: item.chunk,
        sentence: item.sentence,
        term,
        body,
        weakSegmentId: item.weakSegmentId,
      });
      break;
    }
  }
  return out;
}

function makeDraft(
  type: QuizQuestionType,
  difficulty: QuizDifficulty,
  fields: Partial<QuizQuestion> & {
    stem: string;
    options: string[];
    answer: number;
    explanation: string;
    citation: Citation;
  },
): QuizQuestion {
  return {
    id: uid('q'),
    type,
    difficulty,
    ...fields,
  };
}

function difficultyClozeScore(item: GenSentence, terms: string[]): number {
  const def = terms.some((term) => isDefinitionTerm(term, item.sentence));
  const numeric = /\d/.test(item.sentence);
  const conditional = /当|若|如果|只要/.test(item.sentence);
  return (def ? 100 : 0) + (conditional ? 30 : 0) + (numeric ? 20 : 0) + Math.min(item.sentence.length, 120) / 10;
}

function generateClozeCandidates(scope: GenScope, config: QuizConfig): QuizQuestion[] {
  if (scope.terms.length < 4) return [];
  const limit = Math.max(config.count * 2, 12);
  const scored = scope.sentences
    .filter((item) => item.sentence.length >= 14 && item.sentence.length <= 110)
    .map((item, order) => ({ item, order, score: difficultyClozeScore(item, scope.terms) }))
    .sort((a, b) => {
      if (config.difficulty === 'easy') {
        const scoreDiff = b.score - a.score;
        if (scoreDiff !== 0) return scoreDiff;
      } else if (config.difficulty === 'hard') {
        const scoreDiff = a.score - b.score;
        if (scoreDiff !== 0) return scoreDiff;
      } else {
        const da = a.score >= 100 ? 0 : 1;
        const db = b.score >= 100 ? 0 : 1;
        if (da !== db) return da - db;
      }
      return a.order - b.order;
    });
  const drafts: QuizQuestion[] = [];
  const usedTerms = new Set<string>();
  const usedSentences = new Set<string>();
  let seq = 0;
  for (const { item } of scored) {
    if (drafts.length >= limit) break;
    if (usedSentences.has(item.sentence)) continue;
    const present = scope.terms
      .filter((term) => item.sentence.includes(term))
      .sort((a, b) => b.length - a.length);
    for (const target of present) {
      if (usedTerms.has(target)) continue;
      const occurrences = item.sentence.split(target).length - 1;
      if (occurrences !== 1) continue;
      const stem = blankTerm(item.sentence, target);
      if ((stem.match(/_{2,}/g) ?? []).length !== 1) continue;
      const pool = scope.terms.filter(
        (term) =>
          term !== target &&
          !normalizeKey(stem).includes(normalizeKey(term)) &&
          normalizeKey(term) !== normalizeKey(target),
      );
      if (pool.length < 3) continue;
      const distractors = seededShuffle(pool, FIXED_SEED + seq * 13 + 1).slice(0, 3);
      const options = seededShuffle([target, ...distractors], FIXED_SEED + seq * 29 + 7);
      const answer = options.indexOf(target);
      if (options.length < 4 || answer < 0) continue;
      seq += 1;
      usedTerms.add(target);
      usedSentences.add(item.sentence);
      drafts.push(
        makeDraft('cloze', config.difficulty, {
          stem,
          options,
          answer,
          answerText: target,
          explanation: item.sentence,
          citation: makeQuizCitation(1, item.doc, item.chunk, item.sentence),
          sourceQuote: item.sentence,
          conditions: [],
          weakSegmentId: item.weakSegmentId,
        }),
      );
      break;
    }
  }
  return drafts;
}

function generateSingleCandidates(scope: GenScope, config: QuizConfig): QuizQuestion[] {
  const byTerm = new Map<string, GenDefinition>();
  for (const def of scope.definitions) {
    if (!byTerm.has(def.term)) byTerm.set(def.term, def);
  }
  const entries = Array.from(byTerm.values());
  if (entries.length < 2) return [];
  const ordered = entries.slice().sort((a, b) => {
    if (config.difficulty === 'easy') return a.body.length - b.body.length;
    if (config.difficulty === 'hard') return b.body.length - a.body.length;
    return a.term.localeCompare(b.term, 'zh-Hans-CN');
  });
  const drafts: QuizQuestion[] = [];
  const limit = Math.max(config.count * 2, 12);
  let seq = 0;
  for (const entry of ordered) {
    if (drafts.length >= limit) break;
    const pool = entries.filter(
      (other) =>
        other.term !== entry.term &&
        normalizeKey(other.body) !== normalizeKey(entry.body) &&
        normalizeKey(other.body).length > 0,
    );
    const shuffledPool = seededShuffle(pool, FIXED_SEED + seq * 17 + 3);
    const picked = shuffledPool.slice(0, 3);
    if (picked.length < 2) continue;
    const options = seededShuffle(
      [entry.body, ...picked.map((item) => item.body)],
      FIXED_SEED + seq * 31 + 5,
    );
    const answer = options.indexOf(entry.body);
    if (answer < 0) continue;
    seq += 1;
    drafts.push(
      makeDraft('single', config.difficulty, {
        stem: `关于「${entry.term}」，下列哪一项是原文的直接说明？`,
        options,
        answer,
        answerText: entry.body,
        explanation: entry.sentence,
        citation: makeQuizCitation(1, entry.doc, entry.chunk, entry.sentence),
        sourceQuote: entry.sentence,
        conditions: [],
        subject: entry.term,
        weakSegmentId: entry.weakSegmentId,
      }),
    );
  }
  return drafts;
}

function generateJudgeCandidates(scope: GenScope, config: QuizConfig): QuizQuestion[] {
  const defs = scope.definitions;
  if (defs.length === 0) return [];
  const trueDrafts: QuizQuestion[] = [];
  const falseDrafts: QuizQuestion[] = [];
  const seenStatements = new Set<string>();
  for (const entry of defs) {
    const statement = entry.sentence.trim();
    const key = normalizeSentence(statement);
    if (!seenStatements.has(key)) {
      seenStatements.add(key);
      trueDrafts.push(
        makeDraft('judge', config.difficulty, {
          stem: `判断：下面这句话与原文一致吗？“${statement}”`,
          options: ['正确', '错误'],
          answer: 0,
          answerText: '正确',
          explanation: entry.sentence,
          citation: makeQuizCitation(1, entry.doc, entry.chunk, entry.sentence),
          sourceQuote: entry.sentence,
          conditions: [],
          subject: entry.term,
          statement,
          weakSegmentId: entry.weakSegmentId,
        }),
      );
    }
  }
  for (const entry of defs) {
    for (const other of defs) {
      if (other.term === entry.term) continue;
      if (normalizeKey(other.body) === normalizeKey(entry.body)) continue;
      const idx = entry.sentence.indexOf(entry.term);
      if (idx < 0) continue;
      const swapped =
        entry.sentence.slice(0, idx) + other.term + entry.sentence.slice(idx + entry.term.length);
      const key = normalizeSentence(swapped);
      if (seenStatements.has(key) || normalizeKey(swapped) === normalizeKey(other.sentence)) continue;
      seenStatements.add(key);
      falseDrafts.push(
        makeDraft('judge', config.difficulty, {
          stem: `判断：下面这句话与原文一致吗？“${swapped}”`,
          options: ['正确', '错误'],
          answer: 1,
          answerText: '错误',
          explanation: other.sentence,
          citation: makeQuizCitation(1, other.doc, other.chunk, other.sentence),
          sourceQuote: other.sentence,
          conditions: [],
          subject: other.term,
          statement: swapped,
          weakSegmentId: other.weakSegmentId,
        }),
      );
    }
  }
  let ordered: QuizQuestion[];
  if (config.difficulty === 'easy') ordered = trueDrafts;
  else if (config.difficulty === 'hard') ordered = [...falseDrafts, ...trueDrafts];
  else {
    ordered = [];
    const maxLen = Math.max(trueDrafts.length, falseDrafts.length);
    for (let i = 0; i < maxLen; i++) {
      if (trueDrafts[i]) ordered.push(trueDrafts[i]);
      if (falseDrafts[i]) ordered.push(falseDrafts[i]);
    }
  }
  return ordered.slice(0, Math.max(config.count * 3, 18));
}

function generateNumericCandidates(scope: GenScope, config: QuizConfig): QuizQuestion[] {
  const ratioDrafts: QuizQuestion[] = [];
  const literalDrafts: QuizQuestion[] = [];
  const seenStems = new Set<string>();
  const seenLiteral = new Set<string>();
  let seq = 0;
  const limit = Math.max(config.count * 2, 12);
  for (const item of scope.sentences) {
    if (ratioDrafts.length + literalDrafts.length >= limit * 2) break;
    if (!hasCompletePremise(item)) continue;
    const facts = extractLabeledNumbers(item.sentence);
    if (facts.length === 0) continue;

    // 1) 比例重算题：原文结果与受控重算一致才生成，校验器会再次独立复算
    for (const resultFact of facts) {
      if (resultFact.unit !== '%') continue;
      const resultLabel = resultFact.label;
      if (!resultLabel) continue;
      const operands = facts.filter(
        (fact) =>
          fact !== resultFact &&
          fact.label !== resultLabel &&
          fact.unit !== '%' &&
          fact.unit !== '‰',
      );
      let pair: [LabeledNumber, LabeledNumber] | null = null;
      for (const a of operands) {
        for (const b of operands) {
          if (a === b || a.label === b.label || b.value === 0) continue;
          const computed = (a.value / b.value) * 100;
          if (Math.abs(Number(computed.toFixed(1)) - resultFact.value) <= 0.05) {
            pair = [a, b];
            break;
          }
        }
        if (pair) break;
      }
      if (!pair) continue;
      const [num, den] = pair;
      const computed = (num.value / den.value) * 100;
      const answerText = `${computed.toFixed(1)}%`;
      const stem = `按原文数据，已知${num.label}为 ${formatValueWithUnit(
        num.value,
        num.unit,
      )}、${den.label}为 ${formatValueWithUnit(
        den.value,
        den.unit,
      )}，${resultLabel}是多少（保留一位小数）？`;
      if (normalizeKey(stem).includes(normalizeKey(answerText))) continue;
      if (seenStems.has(normalizeKey(stem))) continue;
      seenStems.add(normalizeKey(stem));
      seq += 1;
      ratioDrafts.push(
        makeDraft('numeric', config.difficulty, {
          stem,
          options: [],
          answer: -1,
          answerText,
          tolerance: 0.05,
          explanation: item.sentence,
          citation: makeQuizCitation(1, item.doc, item.chunk, item.sentence),
          sourceQuote: item.sentence,
          conditions: [num.label, den.label],
          calc: {
            kind: 'ratio_percent',
            numeratorLabel: num.label,
            denominatorLabel: den.label,
            resultLabel,
            decimals: 1,
          },
          weakSegmentId: item.weakSegmentId,
        }),
      );
    }

    // 2) 原文分数的百分比重算
    const fractionRe =
      /([\u4e00-\u9fa5]{2,8}率)\s*(?:为|是|约|：|:)?\s*(\d+(?:\.\d+)?)\s*[/／]\s*(\d+(?:\.\d+)?)/g;
    for (const match of item.sentence.normalize('NFKC').matchAll(fractionRe)) {
      const label = match[1];
      const n = Number(match[2]);
      const d = Number(match[3]);
      if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) continue;
      const computed = (n / d) * 100;
      const answerText = `${computed.toFixed(1)}%`;
      const stem = `按原文数据，${label} = 分子 ÷ 分母，原文给出的分数是 ${n}/${d}，约等于多少百分比（保留一位小数）？`;
      if (normalizeKey(stem).includes(normalizeKey(answerText))) continue;
      if (seenStems.has(normalizeKey(stem))) continue;
      seenStems.add(normalizeKey(stem));
      seq += 1;
      ratioDrafts.push(
        makeDraft('numeric', config.difficulty, {
          stem,
          options: [],
          answer: -1,
          answerText,
          tolerance: 0.05,
          explanation: item.sentence,
          citation: makeQuizCitation(1, item.doc, item.chunk, item.sentence),
          sourceQuote: item.sentence,
          conditions: [label],
          calc: { kind: 'fraction_percent', fractionLabel: label, decimals: 1 },
          weakSegmentId: item.weakSegmentId,
        }),
      );
    }

    // 3) 原文标注的短数值（含单位）：过滤脱离上下文的抽样动作词与例题题设碎片
    const actionLabelRe = /(?:取|抽|抛|掷|选|摸|投|买|设|例|记为|放回|依次|随机|任选|任取|假设|已知|其中|共|含|有|第)/;
    const exampleSetupRe = /(?:^|\s|：|:)(?:例|设有|现有|某厂|某班|盒中|袋中|箱中|一批|从.{0,12}中任[取抽选]|不放回|有放回)/;
    for (const fact of facts) {
      if (!fact.unit || fact.unit === '%' || fact.unit === '‰') continue;
      if (fact.label.length < 2) continue;
      if (actionLabelRe.test(fact.label)) continue;
      const answerText = formatValueWithUnit(fact.value, fact.unit);
      const condition = bracketedConditionBeforeValue(item.sentence, fact.label, fact.value);
      if (!condition && exampleSetupRe.test(item.sentence)) continue;
      const stem = condition
        ? `在“${condition}”的条件下，${fact.label}是多少${fact.unit}？`
        : `按原文记录，${fact.label}是多少${fact.unit}？`;
      const key = `${normalizeKey(fact.label)}|${normalizeKey(answerText)}`;
      if (seenLiteral.has(key)) continue;
      if (normalizeKey(stem).includes(normalizeKey(answerText))) continue;
      seenLiteral.add(key);
      seq += 1;
      literalDrafts.push(
        makeDraft('numeric', config.difficulty, {
          stem,
          options: [],
          answer: -1,
          answerText,
          explanation: item.sentence,
          citation: makeQuizCitation(1, item.doc, item.chunk, item.sentence),
          sourceQuote: item.sentence,
          conditions: [fact.label],
          calc: { kind: 'literal', label: fact.label, unit: fact.unit },
          weakSegmentId: item.weakSegmentId,
        }),
      );
    }
  }
  const ordered =
    config.difficulty === 'easy'
      ? [...literalDrafts, ...ratioDrafts]
      : [...ratioDrafts, ...literalDrafts];
  void seq;
  return ordered.slice(0, limit);
}

function bracketedConditionBeforeValue(
  sentence: string,
  label: string,
  value: number,
): string | null {
  const norm = sentence.normalize('NFKC');
  if (!label) return null;
  const labelRe = new RegExp(
    `${escapeRegExp(label)}\\s*(?:为|是|有|共|达到|保持在|达|约|：|:)?\\s*${escapeRegExp(String(value))}(?!\\d)`,
    'g',
  );
  const match = labelRe.exec(norm);
  if (!match || match.index === undefined) return null;
  const before = norm.slice(0, match.index);
  const bracketRe = /[（(]([^（）()]{1,60})[）)]/g;
  let condition: string | null = null;
  for (const item of before.matchAll(bracketRe)) {
    const text = item[1].trim();
    if (!text) continue;
    if (/[≥≤><=＞＜]|才提醒|才|条件|阈值|当|时/.test(text)) condition = text;
  }
  return condition;
}

function generateConditionalCandidates(scope: GenScope, config: QuizConfig): QuizQuestion[] {
  const drafts: QuizQuestion[] = [];
  const seen = new Set<string>();
  const limit = Math.max(config.count * 2, 12);
  const anaphoraRe = /(?:^|[，,、\s])(?:该|此|其|这[个种格项条类步]|上述|前述|上式|下式|它|两者|二者)|该[格行列表项条步式图段]/;
  const fragmentAnswerRe = /^(?:立刻|马上|即可|说明|可知|容易看出|显然|故|于是|因此)/;
  for (const item of scope.sentences) {
    if (drafts.length >= limit) break;
    if (!hasCompletePremise(item)) continue;
    const parsed = parseConditionalSentence(item.sentence);
    if (!parsed) continue;
    if (anaphoraRe.test(parsed.condition)) continue;
    const answerText = parsed.expected;
    if (!answerText || answerText.length > 60) continue;
    if (/[$\\]/.test(answerText) || fragmentAnswerRe.test(answerText)) continue;
    const stem = `当“${parsed.condition}”时，原文给出的结果是什么？`;
    if (normalizeKey(stem).includes(normalizeKey(answerText))) continue;
    const key = `${normalizeKey(parsed.condition)}|${normalizeKey(answerText)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    drafts.push(
      makeDraft('conditional', config.difficulty, {
        stem,
        options: [],
        answer: -1,
        answerText,
        explanation: item.sentence,
        citation: makeQuizCitation(1, item.doc, item.chunk, item.sentence),
        sourceQuote: item.sentence,
        conditions: [parsed.condition],
        weakSegmentId: item.weakSegmentId,
      }),
    );
  }
  return drafts;
}

function makeInvalidWeakDraft(
  segment: QuizWeakSegment,
  config: QuizConfig,
  index: number,
): QuizQuestion {
  const type = config.types[0] ?? 'cloze';
  const citation: Citation = {
    index,
    chunkId: segment.chunkId ?? '',
    docId: segment.docId,
    docTitle: segment.docTitle || '来源已失效',
    heading: segment.heading ?? '',
    text: segment.quote,
    revisionNo: segment.revisionNo,
    snapshot: {
      docId: segment.docId,
      chunkId: segment.chunkId,
      docTitle: segment.docTitle,
      heading: segment.heading ?? '',
      revisionId: segment.revisionId,
      revisionNo: segment.revisionNo,
      quote: segment.quote,
    },
  };
  return {
    id: uid('q'),
    type,
    difficulty: config.difficulty,
    stem: `薄弱段：${segment.label}`,
    options: type === 'numeric' || type === 'conditional' ? [] : ['待复核'],
    answer: type === 'numeric' || type === 'conditional' ? -1 : 0,
    answerText: '',
    explanation: segment.detail || segment.quote,
    citation,
    sourceQuote: segment.quote,
    conditions: [],
    weakSegmentId: segment.id,
  };
}

const QUIZ_GENERATORS: Record<
  QuizQuestionType,
  (scope: GenScope, config: QuizConfig) => QuizQuestion[]
> = {
  cloze: generateClozeCandidates,
  single: generateSingleCandidates,
  judge: generateJudgeCandidates,
  numeric: generateNumericCandidates,
  conditional: generateConditionalCandidates,
};

function quizTopic(question: QuizQuestion): string {
  const calc = question.calc;
  if (calc?.kind === 'literal') return calc.label;
  if (calc?.kind === 'ratio_percent') return calc.resultLabel ?? '';
  if (calc?.kind === 'fraction_percent') return calc.fractionLabel;
  if (question.type === 'cloze') return question.answerText ?? '';
  return question.subject ?? question.conditions?.[0] ?? '';
}

export function generateQuiz(input: GenerateQuizInput): QuizGenerationResult {
  const now = input.now ?? Date.now();
  const config = normalizeQuizConfig(input.config);
  const weakSegments = input.weakSegments ?? [];
  const scope = buildGenScope(input, config);
  const pendingReview: PendingQuizQuestion[] = [];
  const blocked: PendingQuizQuestion[] = [];
  const acceptedByType = new Map<QuizQuestionType, QuizQuestion[]>();
  const validationCtx: QuizValidationContext = {
    docs: input.docs,
    chunks: input.chunks,
    scopeDocIds: config.scope === 'current' ? input.checkedDocIds : undefined,
    weakSegments,
  };

  // 指定薄弱段失效时仍留一条待复核记录，绝不把失效来源伪装成可答题目
  if (config.scope === 'weak') {
    scope.selectedWeak.forEach((segment, index) => {
      if (segment.valid) return;
      const draft = makeInvalidWeakDraft(segment, config, index + 1);
      const result = validateQuizQuestion(draft, validationCtx);
      const failed = result.checks.filter((check) => check.status === 'fail');
      pendingReview.push({
        id: draft.id,
        kind: 'pending_review',
        question: { ...draft, checks: result.checks },
        failedChecks: failed,
        createdAt: now,
        weakSegmentId: segment.id,
      });
    });
  }

  const orderedTypes = QUIZ_ALL_TYPES.filter((type) => config.types.includes(type));
  for (const type of orderedTypes) {
    const generator = QUIZ_GENERATORS[type];
    const drafts = generator(scope, config);
    const accepted: QuizQuestion[] = [];
    for (const draft of drafts) {
      // 指定薄弱段模式：为候选题绑定对应薄弱段，校验器据此核对来源仍可回
      if (config.scope === 'weak' && !draft.weakSegmentId) {
        const matchedSegment = scope.selectedWeak.find((segment) => {
          if (!segment.valid) return false;
          if (segment.chunkId && segment.chunkId !== draft.citation.chunkId) return false;
          if (segment.docId !== draft.citation.docId) return false;
          return (
            normalizeSpace(segment.quote).length > 0 &&
            normalizeKey(draft.sourceQuote ?? '').includes(normalizeKey(segment.quote))
          );
        });
        if (matchedSegment) draft.weakSegmentId = matchedSegment.id;
      }
      if (config.scope === 'weak') {
        validationCtx.expectedWeakSegmentId = undefined;
      }
      const result = validateQuizQuestion(draft, validationCtx);
      if (result.passed) {
        accepted.push({ ...draft, checks: result.checks });
      } else {
        const item: PendingQuizQuestion = {
          id: draft.id,
          kind: result.disposition === 'pending_review' ? 'pending_review' : 'blocked',
          question: { ...draft, checks: result.checks },
          failedChecks: result.issues,
          createdAt: now,
          weakSegmentId: draft.weakSegmentId,
        };
        if (result.disposition === 'pending_review') pendingReview.push(item);
        else blocked.push(item);
      }
    }
    acceptedByType.set(type, accepted);
  }

  // 先给候选较少的题型留位。去重横跨题型、资料和薄弱段，跳过重复项后继续找下一道。
  const selected: QuizQuestion[] = [];
  const usedQuotes = new Set<string>();
  const usedTopics = new Set<string>();
  const usedDefinitions = new Set<string>();
  const priority = [...orderedTypes].sort((a, b) =>
    (acceptedByType.get(a)?.length ?? 0) - (acceptedByType.get(b)?.length ?? 0));
  while (selected.length < config.count) {
    const batch = new Map<QuizQuestionType, QuizQuestion>();
    for (const type of priority) {
      const list = acceptedByType.get(type) ?? [];
      while (list.length) {
        const candidate = list.shift()!;
        const quote = normalizeKey(candidate.sourceQuote ?? candidate.citation.text);
        const topic = normalizeKey(quizTopic(candidate));
        if (!quote || usedQuotes.has(quote) || (topic && usedTopics.has(topic))) continue;
        // 换词判断题会借用另一条定义。考过同一释义时，不能把它再当成下一题的干扰陈述。
        const definitions = [candidate.sourceQuote, candidate.statement]
          .flatMap(text => text ? [parseDefinitionStatement(text)?.body] : [])
          .filter((body): body is string => Boolean(body)).map(normalizeKey);
        if (definitions.some(body => usedDefinitions.has(body))) continue;
        definitions.forEach(body => usedDefinitions.add(body));
        batch.set(type, candidate);
        usedQuotes.add(quote);
        if (topic) usedTopics.add(topic);
        break;
      }
    }
    if (batch.size === 0) break;
    for (const type of orderedTypes) {
      const candidate = batch.get(type);
      if (candidate) selected.push(candidate);
      if (selected.length === config.count) break;
    }
  }
  const questions = selected.map((question, index) => ({
    ...question,
    citation: { ...question.citation, index: index + 1 },
  }));

  const stats = buildQuizWeakStats({
    turns: input.turns,
    attempts: input.attempts,
    pendingReview,
    blocked,
  });

  return {
    questions,
    pendingReview,
    blocked,
    stats,
    weakSegments,
    config,
    generatedAt: now,
  };
}

// __QUIZ_CONTINUE__
