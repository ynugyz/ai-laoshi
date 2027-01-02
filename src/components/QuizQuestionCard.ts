import { studyNotice } from '../lib/studyCopy.ts';
// R5-1 纯展示组件（不使用 JSX，便于在本地 Node 测试中直接渲染并核对未提交 DOM 不泄露答案）。
import { createElement, type ReactNode } from 'react';
import { buildSecondWrongHint } from '../lib/variantReview.ts';
import type { Citation, QuizAnswer, QuizQuestion, VariantHint } from '../lib/types.ts';
import type { WrongAnswerRecord } from '../lib/wrongReview.ts';
import {
  getQuizQuestionType,
  getQuizTypeLabel,
  isQuizAnswerCorrect,
  isQuizTextQuestion,
} from '../lib/quiz.ts';

export interface QuizQuestionCardProps {
  question: QuizQuestion;
  index: number;
  total: number;
  answer: QuizAnswer;
  submitted: boolean;
  citation?: Citation;
  wrongRecord?: WrongAnswerRecord | null;
  // R5-5：再错提示（相邻原句或换角度提示），仅在已提交且答错后渲染
  secondWrongHint?: VariantHint | null;
  onSelectOption?: (optionIndex: number) => void;
  onTextChange?: (value: string) => void;
  onOpenOriginal?: (record: WrongAnswerRecord) => void;
  onStartVariant?: (record: WrongAnswerRecord) => void;
  variantCheck?: { enabled: boolean; reason?: string };
  renderSource?: (citation: Citation) => ReactNode;
  renderText?: (text: string) => ReactNode;
}

function formatWrongTime(timestamp: number): string {
  if (!timestamp) return '时间未知';
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function QuizQuestionCard(props: QuizQuestionCardProps) {
  const { question, index, total, answer, submitted, onSelectOption, onTextChange, renderSource } =
    props;
  const type = getQuizQuestionType(question);
  const typeLabel = getQuizTypeLabel(question);
  const isText = isQuizTextQuestion(question);
  // 未提交时不调用答案判定，避免任何答案字段提前进入渲染结果
  const correct = submitted ? isQuizAnswerCorrect(question, answer) : false;
  const isWrong = submitted && !correct;
  const citation = submitted ? props.citation ?? question.citation : undefined;

  const head = createElement(
    'div',
    { className: 'quiz-q-head' },
    createElement('span', { className: 't-meta mono' }, `第 ${index + 1} / ${total} 题`),
    createElement('span', { className: 'tag tag-sunken' }, typeLabel),
    submitted
      ? isWrong
        ? createElement('span', { className: 'tag tag-weak' }, '答错')
        : createElement('span', { className: 'tag tag-ok' }, '答对')
      : null,
  );

  const renderText = props.renderText ?? ((text: string) => text);
  const stem = createElement('h3', { className: 't-section quiz-stem' }, renderText(question.stem));

  let body: ReactNode;
  if (isText) {
    const value = typeof answer === 'string' ? answer : '';
    const input = createElement('input', {
      type: 'text',
      className: 'quiz-input focus-inset',
      value,
      disabled: submitted,
      'aria-label': `第 ${index + 1} 题作答`,
      placeholder: type === 'numeric' ? '填写数值结果' : '填写结论',
      autoComplete: 'off',
      spellCheck: false,
      onChange: (event: { currentTarget: { value: string } }) => {
        if (!submitted) onTextChange?.(event.currentTarget.value);
      },
    });
    const review = submitted
      ? createElement(
          'div',
          { className: 'quiz-text-review' },
          createElement(
            'span',
            { className: 't-meta' },
            `你的答案：${value.trim() || '未作答'}`,
          ),
          createElement(
            'span',
            { className: `quiz-reference t-body ${isWrong ? 'is-wrong' : 'is-correct'}` },
            '参考答案：',
            renderText(question.answerText ?? question.options[question.answer] ?? ''),
          ),
        )
      : null;
    body = createElement(
      'div',
      { className: 'quiz-text-input-row' },
      input,
      review,
    );
  } else {
    const options = question.options.map((option, optionIndex) => {
      const selected = answer === optionIndex;
      const isCorrectOption = submitted && question.answer === optionIndex;
      let cls = 'quiz-option focus-inset';
      if (!submitted) {
        if (selected) cls += ' is-selected';
      } else if (isCorrectOption) {
        cls += ' is-correct';
      } else if (selected) {
        cls += ' is-wrong';
      }
      const children: ReactNode[] = [
        createElement('span', { key: 'letter', className: 'option-letter mono' }, String.fromCharCode(65 + optionIndex)),
        createElement('span', { key: 'text', className: 'option-text' }, renderText(option)),
      ];
      if (submitted && isCorrectOption) {
        children.push(
          createElement('span', { key: 'ok-tag', className: 'tag tag-ok option-tag' }, '正确答案'),
        );
      }
      if (submitted && selected && !isCorrectOption) {
        children.push(
          createElement('span', { key: 'weak-tag', className: 'tag tag-weak option-tag' }, '你的选择'),
        );
      }
      return createElement(
        'button',
        {
          key: optionIndex,
          type: 'button',
          role: 'radio',
          'aria-checked': selected,
          'aria-keyshortcuts': String(optionIndex + 1),
          disabled: submitted,
          className: cls,
          onClick: () => {
            if (!submitted) onSelectOption?.(optionIndex);
          },
        },
        ...children,
      );
    });
    body = createElement(
      'div',
      { className: 'quiz-options', role: 'radiogroup', 'aria-label': `第 ${index + 1} 题选项` },
      ...options,
    );
  }

  let displayExplanation = question.variant
    ? question.explanation.replace(/^受控重算：/, '重新计算：')
    : question.explanation;
  const quote = submitted && correct ? question.sourceQuote ?? citation?.snapshot?.quote : props.wrongRecord?.quote;
  if (submitted && quote && displayExplanation.includes(quote)) {
    displayExplanation = displayExplanation
      .split(quote)
      .join('')
      .replace(/(?:原文|原句|原句口径)[：:]?\s*$/u, '')
      .replace(/[；;，,：:。\s]+$/u, '')
      .trim();
  }
  const explain = submitted
    ? createElement(
        'div',
        { className: 'quiz-explain' },
        createElement(
          'div',
          { className: 't-meta quiz-explain-label' },
          isWrong ? '错题解析 · 原文依据' : '原文依据',
        ),
        correct && quote ? createElement('q', { className: 'quiz-source-quote' }, renderText(quote)) : null,
        displayExplanation
          ? createElement('p', { className: 't-body' }, renderText(displayExplanation))
          : null,
        citation
          ? createElement(
              'div',
              { className: 'quiz-explain-src' },
              renderSource ? renderSource(citation) : null,
              createElement(
                'span',
                { className: 't-meta' },
                `《${citation.docTitle}》· ${citation.heading}`,
              ),
            )
          : null,
      )
    : null;

  // R5-3 错答复盘：仅在已提交且答错时渲染，不提前泄露标准答案与错因
  const wrongRecord = submitted && isWrong ? props.wrongRecord ?? null : null;
  const originalReady = Boolean(
    wrongRecord &&
      wrongRecord.valid &&
      wrongRecord.sameRevision &&
      wrongRecord.anchor &&
      props.onOpenOriginal,
  );
  const originalReason = originalReady
    ? undefined
    : !props.onOpenOriginal
      ? '暂未接通原句跳转入口'
      : (wrongRecord?.invalidReason && studyNotice(wrongRecord.invalidReason)) || '同版原句不可定位';
  const variantBaseReady = Boolean(originalReady && props.onStartVariant);
  const variantReady = Boolean(
    variantBaseReady && (props.variantCheck ? props.variantCheck.enabled : true),
  );
  const variantReason = variantReady
    ? undefined
    : !props.onStartVariant
      ? '暂时不能换同类题'
      : !originalReady
        ? `${originalReason ?? '找不到对应原文'}，暂时无法换题`
        : (props.variantCheck?.reason && studyNotice(props.variantCheck.reason)) || '这道题缺少可重新计算的条件，暂时不能换题';
  const wrongReview =
    submitted && isWrong && wrongRecord
      ? createElement(
          'div',
          { className: 'quiz-wrong-review', 'data-wrong-review': 'true' },
          createElement(
            'div',
            {
              className: 'quiz-wrong-origin',
              'data-wrong-valid': wrongRecord.valid ? 'true' : 'false',
            },
            createElement(
              'span',
              { className: 't-meta' },
              originalReady
                ? `同版原句：${wrongRecord.locator}`
                : `同版原句不可用：${wrongRecord.invalidReason ? studyNotice(wrongRecord.invalidReason) : wrongRecord.locator}`,
            ),
            originalReady
              ? createElement('q', { className: 'quiz-wrong-quote' }, renderText(wrongRecord.quote))
              : null,
          ),
          createElement(
            'div',
            { className: 'quiz-wrong-actions' },
            createElement(
              'button',
              {
                type: 'button',
                className: 'btn btn-sm',
                disabled: !originalReady,
                'data-wrong-action': 'original',
                title: originalReady ? '打开同一版本的原句位置' : originalReason,
                onClick: () => {
                  if (originalReady) props.onOpenOriginal?.(wrongRecord);
                },
              },
              '看原句',
            ),
            createElement(
              'span',
              {
                className: 'quiz-wrong-variant-cell',
                style: {
                  display: 'inline-flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '4px',
                },
              },
              variantReady && createElement(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm',
                  'data-wrong-action': 'variant',
                  title: variantReady ? '按同一句原文换一道题再练' : variantReason,
                  onClick: () => {
                    if (variantReady) props.onStartVariant?.(wrongRecord);
                  },
                },
                '换一道再试',
              ),
              !variantReady
                ? createElement(
                    'span',
                    {
                      className: 't-meta quiz-wrong-disabled-note',
                      style: { fontSize: '13px' },
                    },
                    originalReady ? '这道题暂时不能换题，可以回看原句。' : originalReason ?? variantReason,
                  )
                : null,
            ),
          ),
          createElement(
            'div',
            { className: 'quiz-wrong-review-head' },
            createElement(
              'span',
              {
                className: 'quiz-cause-tag',
                'data-wrong-cause': wrongRecord.cause.kind,
              },
              wrongRecord.cause.label,
            ),
            createElement(
              'span',
              { className: 'quiz-wrong-concept' },
              wrongRecord.concept,
            ),
            wrongRecord.consecutiveWrong >= 2
              ? createElement(
                  'span',
                  { className: 'tag tag-weak' },
                  `连续错 ${wrongRecord.consecutiveWrong} 次`,
                )
              : null,
            createElement(
              'span',
              { className: 't-meta' },
              `作答记录：${formatWrongTime(wrongRecord.createdAt)}`,
            ),
          ),
          createElement(
            'div',
            { className: 'quiz-wrong-compare' },
            createElement(
              'span',
              { className: 't-meta' },
              renderText(`你的选择：${wrongRecord.userChoiceLabel}`),
            ),
            createElement(
              'span',
              { className: 't-meta' },
              renderText(`标准答案：${wrongRecord.standardAnswerLabel}`),
            ),
          ),
          createElement(
            'p',
            { className: 't-meta quiz-wrong-cause-detail' },
            `错因定位：${studyNotice(wrongRecord.cause.detail)}`,
          ),
        )
      : null;

  const fallbackSecondHint =
    submitted &&
    isWrong &&
    props.wrongRecord &&
    (props.wrongRecord.consecutiveWrong >= 2 || props.question.variant)
      ? buildSecondWrongHint({ record: props.wrongRecord, docs: [] })
      : null;
  const secondWrongHint =
    submitted && isWrong ? props.secondWrongHint ?? fallbackSecondHint : null;
  const secondHintNode = secondWrongHint
    ? createElement(
        'div',
        {
          className: 'quiz-second-hint',
          'data-second-wrong-hint': secondWrongHint.kind,
        },
        createElement(
          'span',
          { className: 't-meta quiz-second-hint-label' },
          secondWrongHint.label,
        ),
        createElement('p', { className: 't-body quiz-second-hint-text' }, studyNotice(secondWrongHint.text)),
      )
    : null;

  return createElement(
    'li',
    {
      className: `quiz-q ${submitted ? (isWrong ? 'is-wrong' : 'is-correct') : ''}`.trim(),
      'data-question-type': type,
      'data-quiz-question': 'true',
      tabIndex: -1,
    },
    head,
    stem,
    wrongReview,
    explain,
    secondHintNode,
    body,
  );
}
