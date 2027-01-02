import {allowsTool,useTools,tools} from '../lib/optionalTools';
import { MathText } from './MathText';
import { LearningSummary } from './LearningSummary';
import { GuideRedo, PhotoReview } from './PhotoReview';
import { dueQuestions } from '../lib/guideReview';
import { PanelToggle } from './PanelToggle';
import { studyNotice } from '../lib/studyCopy';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { formatDate, formatDateTime, displayArtifactTitle, displayProvenance, provenanceTagClass } from '../lib/provenance';
import { sortExcerptsStable } from '../lib/noteProvenance';
import { isQuizIsolationActive, QUIZ_ISOLATION_EVENT } from '../lib/quizIsolation';
import {
  buildVariantWeakSegment,
  buildWrongCauseSpeechQueue,
  wrongCauseListenState,
  type WrongReviewGroup,
} from '../lib/wrongReview';
import {
  advanceWrongCauseLectureLine,
  beginWrongCauseLecture,
  completeWrongCauseLecture,
  createWrongCauseLectureSession,
  failWrongCauseLectureSpeaking,
  type WrongCauseLectureSession,
} from '../lib/wrongCauseLecture';
import {
  getRecheckPublicView,
  getRecheckResultView,
} from '../lib/variantReview';
import type { ArtifactMeta, ReviewRecheckTask, TabKind } from '../lib/types';
import { useXunye } from '../state/XunyeContext';
import { writeView } from '../lib/view';
import {
  IconCards,
  IconCompare,
  IconGraph,
  IconDiscover,
  IconLecture,
  IconOutline,
  IconQuiz,
} from './Icons';

interface CellDef {
  kind: TabKind | 'quiz';
  label: string;
  sub: string;
  icon: JSX.Element;
}

const CELLS: CellDef[] = [
  { kind: 'quiz', label: '闭卷自测', sub: '合上资料考自己', icon: <IconQuiz size={18} /> },
  { kind: 'cards', label: '闪卡', sub: '翻面核对答案并安排复习', icon: <IconCards size={18} /> },
  { kind: 'outline', label: '复习提纲', sub: '按勾选的资料整理要点', icon: <IconOutline size={18} /> },
  { kind: 'graph', label: '知识图谱', sub: '看清章节关系', icon: <IconGraph size={18} /> },
];

interface RightPanelProps {
  inDrawer?: boolean;
  onCloseDrawer?: () => void;
}

function ReviewRecheckItem({ task, now }: { task: ReviewRecheckTask; now: number }) {
  const { submitReviewRecheck } = useXunye();
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  const view = getRecheckPublicView(task, now);
  const dueText = formatDateTime(task.dueAt);
  const elementId = `recheck-entry-${encodeURIComponent(task.id)}`;
  const originTag = task.origin === 'test_record_import' ? '测试记录导入' : null;
  if (view.state === 'locked') {
    return (
      <li
        id={elementId}
        className="review-recheck-row is-locked"
        data-recheck-task={task.id}
        data-recheck-state="locked"
        data-recheck-origin={task.origin}
      >
        <div className="review-recheck-head t-meta">
          <span className="tag tag-sunken">未到期</span>
          {originTag && <span className="tag tag-sunken">{originTag}</span>}
          <span>{task.concept}</span>
          <span>
            到期 <span className="mono">{dueText}</span>
          </span>
        </div>
        <p className="t-small">{studyNotice(view.message)}</p>
      </li>
    );
  }
  if (view.state === 'answered') {
    const result = getRecheckResultView(task);
    return (
      <li
        id={elementId}
        className="review-recheck-row is-answered"
        data-recheck-task={task.id}
        data-recheck-state="answered"
        data-recheck-result="true"
        data-recheck-origin={task.origin}
      >
        <div className="review-recheck-head t-meta">
          <span className={result?.correct ? 'tag tag-ok' : 'tag tag-weak'}>
            {result?.correct ? '复查答对' : '复查答错'}
          </span>
          {originTag && <span className="tag tag-sunken">{originTag}</span>}
          <span>{task.concept}</span>
          <span>
            到期 <span className="mono">{dueText}</span>
          </span>
        </div>
        <p className="t-small review-recheck-stem"><MathText text={task.question.stem}/></p>
        <p className="t-meta">
          你的作答：{String(task.userAnswer ?? '')} · 标准答案：
          <MathText text={result?.answerText ?? ''} />
        </p>
        {result?.explanation && <p className="t-meta">解析：<MathText text={result.explanation} /></p>}
        {result?.controlledDetail && (
          <p className="t-meta">重新计算：{studyNotice(result.controlledDetail)}</p>
        )}
      </li>
    );
  }
  const question = view.question;
  const isChoice = question.options.length > 0;
  const submit = (answerOverride?: string | number) => {
    const answer = answerOverride !== undefined ? answerOverride : isChoice ? Number(draft) : draft;
    if (!isChoice && typeof answer === 'string' && answer.trim() === '') {
      setNotice('请先填写重新计算后的结果。');
      return;
    }
    const outcome = submitReviewRecheck(task.id, answer);
    if (!outcome.ok) setNotice(outcome.reason ?? '提交失败');
  };
  return (
    <li
      id={elementId}
      className="review-recheck-row is-due"
      data-recheck-task={task.id}
      data-recheck-state="due"
      data-recheck-origin={task.origin}
    >
      <div className="review-recheck-head t-meta">
        <span className="tag tag-mark">已到期</span>
        {originTag && <span className="tag tag-sunken">{originTag}</span>}
        <span>{task.concept}</span>
        <span>
          到期 <span className="mono">{dueText}</span>
        </span>
      </div>
      <p className="t-small review-recheck-stem"><MathText text={question.stem}/></p>
      {isChoice ? (
        <div className="review-recheck-options" role="group" aria-label="复查选项">
          {question.options.map((option, optionIndex) => (
            <button
              key={optionIndex}
              type="button"
              className="btn btn-sm"
              data-recheck-option={optionIndex}
              onClick={() => submit(optionIndex)}
            >
              <MathText text={option}/>
            </button>
          ))}
        </div>
      ) : (
        <div className="review-recheck-answer">
          <input
            className="quiz-input focus-inset"
            data-recheck-input
            aria-label="复查作答"
            value={draft}
            placeholder="填写复查题的计算结果"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-sm"
            data-recheck-submit
            onClick={() => submit()}
          >
            提交复查
          </button>
        </div>
      )}
      {notice && <p className="t-meta review-recheck-notice">{notice}</p>}
    </li>
  );
}

export function RightPanel({ inDrawer = false, onCloseDrawer }: RightPanelProps = {}) {
  const {
    ws,
    docs,
    chunks,
    viewport,
    drawer,
    setDrawer,
    ensureTab,
    openQuiz, startGivenQuiz,
    openLecture,
    openCompare,
    openRecordedArtifact,
    generateReport, generateHandout, generateInfographic, generateVideoOverview, createControlledExercise,
    generateOutlineLocal,
    reviewQuizAttempt,
    mutateWs,
    openExcerptSource,
    excerptToCard,
    excerptToNote,
    removeExcerpt,
    showToast,
    wrongAnswerIndex,
    reviewRechecks,
    reviewTestRecords,
    checkConceptVariant,
    exportReviewTestRecords,
    restoreReviewTestRecords,
    openSourceAnchor,
    openVariantQuiz,
  } = useXunye();

  const activeKind = ws.tabs.find((t) => t.id === ws.activeTabId)?.kind ?? null;
  const checkedCount = ws.checkedDocIds.filter((id) => docs.some((d) => d.id === id)).length;
  const sortedExcerpts = useMemo(() => sortExcerptsStable(ws.excerpts), [ws.excerpts]);

  const sortedArtifacts = useMemo(
    () => [...ws.artifacts].sort((a, b) => b.createdAt - a.createdAt),
    [ws.artifacts],
  );
  const presetHasQaGap = Boolean(ws.preset?.gaps.some((gap) => gap.kind === 'qa'));
  const presetHasAudioGap = Boolean(ws.preset?.gaps.some((gap) => gap.kind === 'audio'));
  const showDevtools = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('devtools') === '1';
    } catch {
      return false;
    }
  }, []);

  const enabled=useTools();
  const [ttsSupported, setTtsSupported] = useState(false);
  const [causeSpeaking, setCauseSpeaking] = useState(false);
  const [causeLecture, setCauseLecture] = useState<WrongCauseLectureSession | null>(null);
  const causeLectureRef = useRef<WrongCauseLectureSession | null>(null);
  const causeLectureGroupRef = useRef<WrongReviewGroup | null>(null);
  const [reviewNow, setReviewNow] = useState(() => Date.now());
  const due=dueQuestions(ws.guide,docs,reviewNow);
  const [testNotice, setTestNotice] = useState('');
  const testFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ws.guide && (!reviewRechecks || reviewRechecks.length === 0)) return;
    setReviewNow(Date.now());
    const timer = window.setInterval(() => setReviewNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [reviewRechecks,ws.guide]);

  const handleExportTestRecords = () => {
    const json = exportReviewTestRecords();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `艾老师-隔离测试记录-${formatDate(Date.now()).replace(/-/g, '')}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setTestNotice('已导出仅测试记录（隔离测试时钟模拟，非隔日实测）。');
  };

  const handleRestoreTestRecords = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const raw = await file.text();
    const result = restoreReviewTestRecords(raw);
    if (result.ok) {
      setTestNotice(
        `已恢复 ${result.imported} 条隔离测试记录，接通 ${result.importedRechecks ?? 0} 道复查到期入口${
          result.skippedRechecks ? `（跳过 ${result.skippedRechecks} 条重复/无效）` : ''
        }（仅测试记录，非隔日实测）；本地共 ${result.total} 条。`,
      );
      setReviewNow(Date.now());
    } else {
      setTestNotice(result.error ?? '测试记录恢复失败');
    }
  };
  const causeSpeakRef = useRef(false);
  const activeWrongGroups = wrongAnswerIndex.activeGroups;
  const staleWrongGroups = useMemo(
    () => wrongAnswerIndex.groups.filter((group) => !group.valid || !group.sameRevision),
    [wrongAnswerIndex.groups],
  );
  const causeQueue = useMemo(
    () => buildWrongCauseSpeechQueue(activeWrongGroups),
    [activeWrongGroups],
  );
  const causeListenState = wrongCauseListenState(ttsSupported, causeQueue.length);

  function updateCauseLecture(next: WrongCauseLectureSession | null) {
    causeLectureRef.current = next;
    setCauseLecture(next);
  }

  function ttsAvailableNow(): boolean {
    return false;
  }

  function resolveVariantForGroup(group: WrongReviewGroup) {
    const base = buildVariantWeakSegment(group);
    if (!base.enabled) return base;
    const check = checkConceptVariant(group);
    return check.enabled ? base : { ...base, enabled: false, reason: check.reason };
  }

  function stopCauseSpeech(markStopped: boolean = false) {
    causeSpeakRef.current = false;
    if (ttsSupported || ttsAvailableNow()) window.speechSynthesis.cancel();
    setCauseSpeaking(false);
    if (markStopped) {
      const current = causeLectureRef.current;
      if (current && current.status === 'speaking') {
        updateCauseLecture(
          failWrongCauseLectureSpeaking(current, '已停止播报，解释文本与证据仍保留。'),
        );
      }
    }
  }

  useEffect(() => {
    const onIsolation = () => {
      causeSpeakRef.current = false;
      if (ttsSupported) window.speechSynthesis.cancel();
      setCauseSpeaking(false);
      const current = causeLectureRef.current;
      if (current && current.status === 'speaking') {
        updateCauseLecture(
          failWrongCauseLectureSpeaking(
            current,
            '已进入闭卷隔离，短篇已停止，解释文本与证据保留。',
          ),
        );
      }
    };
    window.addEventListener(QUIZ_ISOLATION_EVENT, onIsolation);
    return () => {
      window.removeEventListener(QUIZ_ISOLATION_EVENT, onIsolation);
      causeSpeakRef.current = false;
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [ttsSupported]);

  function finishCauseLecture(session: WrongCauseLectureSession) {
    causeSpeakRef.current = false;
    setCauseSpeaking(false);
    const group = causeLectureGroupRef.current;
    if (!group) {
      const missing = completeWrongCauseLecture(session, {
        enabled: false,
        reason: '错因来源已失效，变式入口未接通；解释文本已保留。',
      });
      updateCauseLecture(missing.session);
      return;
    }
    const variant = resolveVariantForGroup(group);
    const outcome = completeWrongCauseLecture(session, {
      enabled: variant.enabled,
      reason: variant.enabled ? undefined : variant.reason,
    });
    updateCauseLecture(outcome.session);
    if (outcome.openVariant) {
      // 播完直接换一道同一原句范围的变式
      openVariantQuiz(group);
      closeDrawerIfNeeded();
    }
  }

  function speakCauseLectureLine(session: WrongCauseLectureSession, lineIndex: number): void {
    return;
  }

  function failCauseSpeaking(session: WrongCauseLectureSession, reason: string) {
    causeSpeakRef.current = false;
    setCauseSpeaking(false);
    updateCauseLecture(failWrongCauseLectureSpeaking(session, reason));
  }

  function startCauseLecture(group: WrongReviewGroup) {
    if (!group || isQuizIsolationActive()) return;
    stopCauseSpeech(false);
    if (ttsAvailableNow()) window.speechSynthesis.cancel();
    const created = createWrongCauseLectureSession({ group, docs, chunks });
    causeLectureGroupRef.current = group;
    const next = beginWrongCauseLecture(created, ttsAvailableNow());
    updateCauseLecture(next);
    if (next.status !== 'speaking' || !next.script) {
      causeSpeakRef.current = false;
      setCauseSpeaking(false);
      return;
    }
    causeSpeakRef.current = true;
    setCauseSpeaking(true);
    speakCauseLectureLine(next, 0);
  }

  function startCauseQueue() {
    if (!causeListenState.enabled) return;
    if (causeSpeakRef.current) {
      stopCauseSpeech(true);
      return;
    }
    if (isQuizIsolationActive()) return;
    const firstKey = causeQueue[0]?.groupKey;
    const firstGroup = activeWrongGroups.find((group) => group.key === firstKey);
    if (!firstGroup) return;
    startCauseLecture(firstGroup);
  }

  function focusRecheckEntry(taskId: string) {
    setReviewNow(Date.now());
    const element = document.getElementById(`recheck-entry-${encodeURIComponent(taskId)}`);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
    const input = element?.querySelector<HTMLInputElement>('[data-recheck-input]');
    input?.focus();
  }

  const closeDrawerIfNeeded = () => {
    if (drawer === 'right' && viewport.width < 1150) setDrawer(null);
  };

  const handleCell = (kind: CellDef['kind']) => {
    switch (kind) {
      case 'quiz':
        openQuiz();
        break;
      case 'graph':
        ensureTab('graph');
        break;
      case 'cards':
        ensureTab('cards');
        break;
      case 'outline': {
        const selected = new Set(ws.checkedDocIds);
        const outline = ws.outline;
        const sources = outline?.sourceDocIds ?? outline?.sections.flatMap(section =>
          [section.docId, ...section.points.map(point => point.citation?.docId)].filter((id): id is string => Boolean(id))) ?? [];
        const matches = selected.size === new Set(sources).size && sources.every(id => selected.has(id));
        if (checkedCount > 0 && !matches) generateOutlineLocal();
        else ensureTab('outline');
        break;
      }
    }
    closeDrawerIfNeeded();
  };

  const openArtifact = (a: ArtifactMeta) => {
    closeDrawerIfNeeded();
    switch (a.kind) {
      case 'outline':
      case 'compare':
      case 'lecture':
        openRecordedArtifact(a);
        break;
      case 'cards':
        ensureTab('cards');
        break;
      case 'quiz':
        if (a.refId) reviewQuizAttempt(a.refId);
        break;
      case 'handout':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeHandoutId: a.refId ?? prev.activeHandoutId }));
        ensureTab('handout');
        break;
      case 'infographic':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeInfographicId: a.refId ?? prev.activeInfographicId }));
        ensureTab('infographic');
        break;
      case 'video':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeVideoId: a.refId ?? prev.activeVideoId }));
        ensureTab('video');
        break;
      case 'exercise':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeExerciseId: a.refId ?? prev.activeExerciseId }));
        ensureTab('exercise');
        break;
      case 'report':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeReportId: a.refId ?? prev.activeReportId }));
        ensureTab('reports');
        break;
      case 'note': {
        const exists = ws.notes.some((n) => n.id === a.refId);
        if (!exists) {
          showToast('这篇笔记已经被删除了');
          return;
        }
        mutateWs((prev) => ({ ...prev, activeNoteId: a.refId ?? prev.activeNoteId }));
        ensureTab('notes');
        break;
      }
      default:
        ensureTab('qa');
    }
  };

  const artifactLabel = (a: ArtifactMeta) => {
    const model = a.model ?? (a.kind === 'outline' && ws.outline?.id === a.refId ? ws.outline?.model : undefined);
    return displayProvenance(a.provenance, { createdAt: a.createdAt, model });
  };

  const preset = sortedArtifacts.filter(a => a.provenance === 'preset');
  const mine = sortedArtifacts.filter(a => a.provenance !== 'preset');
  const experiment = (run: () => void) => () => {
    closeDrawerIfNeeded();
    run();
  };

  const renderArtifactList = (items: ArtifactMeta[]) => (
    <ul className="artifact-list">
      {items.map((a) => (
        <li key={a.id}>
          <button
            type="button"
            className="artifact-row focus-inset"
            data-preset-artifact={a.provenance === 'preset' ? a.kind : undefined}
            data-tip={
              a.sourceTitles?.length
                ? `出处：${a.sourceTitles.map((t) => `《${t}》`).join('、')}`
                : undefined
            }
            onClick={() => openArtifact(a)}
          >
            <span className="artifact-title">{displayArtifactTitle(a)}</span>
            <span className="artifact-meta t-meta">
              <span className={provenanceTagClass(a.provenance)}>{artifactLabel(a)}</span>
              <span className="mono">{formatDateTime(a.createdAt)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <aside className="panel right-panel" aria-label="复习">
      <div className="panel-head">
        <h2 className="t-panel">复习</h2>
        <div className="head-actions">
          {inDrawer && viewport.width <= 600 && (
            ws.guide ? (
              <button
                type="button"
                className="btn-link"
                data-mobile-back-coach title="切换到导师带练"
                onClick={() => {
                  writeView('coach');
                  setDrawer(null);
                  ensureTab('qa');
                }}
              >
                回到带练
              </button>
            ) : (
              <button
                type="button"
                className="btn-link"
                data-mobile-back-qa
                onClick={() => {
                  setDrawer(null);
                  ensureTab('qa');
                }}
              >
                返回问答
              </button>
            )
          )}
          {!inDrawer && <PanelToggle side="right" />}
          {inDrawer && onCloseDrawer && (
            <button
              type="button"
              className="btn btn-sm drawer-close"
              aria-label="关闭复习面板"
              onClick={onCloseDrawer}
            >
              关闭
            </button>
          )}
        </div>
      </div>
      <div className="right-scroll">
        <div className="six-grid" role="group" aria-label="常用学习工具" data-main-tools="true">
          {CELLS.filter(c=>allowsTool(c.kind)).map((cell) => {
            const active = cell.kind !== 'quiz' && activeKind === cell.kind;
            return (
              <button
                key={cell.kind}
                data-tool={cell.kind}
                data-tip={cell.sub}
                type="button"
                className={`six-cell focus-inset ${active ? 'is-active' : ''}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => handleCell(cell.kind)}
              >
                <span className="six-icon">{cell.icon}</span>
                <span className="six-text">
                  <span className="six-label">{cell.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        <details hidden={![...enabled].some(k=>!['graph','cards','outline'].includes(k))} className="right-section experiment-tools"  data-experiments="true">
          <summary className="right-h">更多 · 实验</summary>
          <div className="experiment-actions">
            <button type="button" className="menu-item" hidden={!enabled.has('discover')} data-open-discovery="true"
              onClick={experiment(() => ensureTab('discover'))}><IconDiscover size={16} />发现与研究</button>
            <button type="button" className="menu-item" hidden={!enabled.has('lecture')} data-experiment="lecture"
              onClick={experiment(() => openLecture(true))}><IconLecture size={16} />朗读串讲（实验）</button>
            <button type="button" className="menu-item" hidden={!enabled.has('compare')} data-experiment="compare"
              onClick={experiment(() => openCompare(true))}><IconCompare size={16} />对照表</button>
            <button type="button" className="menu-item" hidden={!enabled.has('handout')} data-create-handout="true"
              onClick={experiment(generateHandout)}>逐页讲义</button>
            <button type="button" className="menu-item" hidden={!enabled.has('infographic')} data-create-infographic="true"
              onClick={experiment(generateInfographic)}>单页信息图</button>
            <button type="button" className="menu-item" hidden={!enabled.has('video')} data-create-video="true"
              onClick={experiment(generateVideoOverview)}>视频概览</button>
            <button type="button" className="menu-item" hidden={!enabled.has('exercise')} data-create-exercise="true"
              onClick={experiment(createControlledExercise)}>交互练习</button>
            {([['faq', 'FAQ'], ['brief', '简报'], ['practice_report', '带练习报告'], ['study_guide', '学习指南']] as const)
              .map(([kind, label]) => (
                <button key={kind} type="button" className="menu-item" hidden={!enabled.has('reports')} data-report-kind={kind}
                  onClick={experiment(() => generateReport(kind))}>{label}</button>
              ))}
          </div>
        </details>

        <PhotoReview />
        <GuideRedo />
        {(wrongAnswerIndex.total > 0 || staleWrongGroups.length > 0) && (
        <section className="right-section review-section" aria-label="待复习">
          <LearningSummary compact/>
          <div className="right-section-head">
            <h3 className="right-h">待复习</h3>
            <span className="t-meta mono">{wrongAnswerIndex.total + staleWrongGroups.length}</span>
          </div>
          {wrongAnswerIndex.total > 0 && (
            <>
          <div className="review-bar" data-review-bar="true">
            <span className="review-bar-text">
              {`错题 ${wrongAnswerIndex.total} 道，点“看原句”复习`}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              data-review-action="listen-causes"
              disabled={!causeListenState.enabled}
              data-tip={
                causeListenState.enabled
                  ? causeSpeaking
                    ? '停止语音复盘'
                    : '把错题原因整理成一段 1 分钟左右的语音讲解，听完再换一道题练'
                  : causeListenState.reason
              }
              onClick={startCauseQueue}
            >
              {causeSpeaking ? '停止复盘错因' : '复盘错因'}
            </button>
          </div>
          {!causeListenState.enabled && causeListenState.reason && (
            <p className="t-meta review-disabled-note">{causeListenState.reason}</p>
          )}
            </>
          )}
          {causeLecture && (
            <div
              className={`review-cause-lecture is-${causeLecture.status}`}
              data-cause-lecture="true"
              data-cause-lecture-status={causeLecture.status}
              data-cause-lecture-failure={causeLecture.failureStage ?? ''}
            >
              <div className="review-cause-lecture-head">
                <span className="tag tag-accent">语音复盘</span>
                <span className="tag tag-sunken">本机合成语音</span>
                {causeLecture.script && (
                  <span className="t-meta">
                    预计 <span className="mono">{Math.round(causeLecture.script.estimatedDurationSec)}</span>{' '}
                    秒 · 20–90 秒 · 甲乙双人
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const group = causeLectureGroupRef.current ?? activeWrongGroups[0];
                    if (group) startCauseLecture(group);
                  }}
                  disabled={!causeLectureGroupRef.current && activeWrongGroups.length === 0}
                >
                  重播短篇
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    stopCauseSpeech(false);
                    updateCauseLecture(null);
                  }}
                >
                  关闭
                </button>
              </div>
              {causeLecture.script && (
                <>
                  <p className="t-small review-cause-lecture-title">{causeLecture.script.title}</p>
                  <p className="t-meta">
                    证据范围：仅该条错因原句
                    {causeLecture.script.evidence.adjacentQuotes.length > 0 ? '与必要邻句' : ''}
                    （{causeLecture.script.docTitle}）· 本地规则编排双人短篇，非真人生成
                  </p>
                  <ol className="review-cause-lines">
                    {causeLecture.script.lines.map((line, idx) => (
                      <li
                        key={line.id}
                        className={`review-cause-line${
                          idx === causeLecture.activeLineIndex ? ' is-active' : ''
                        }`}
                        data-cause-line={idx}
                        data-cause-speaker={line.speaker}
                      >
                        <span className="review-cause-speaker">{line.speaker}</span>
                        <span>{line.text}</span>
                      </li>
                    ))}
                  </ol>
                  {causeLecture.script.evidence.adjacentQuotes.length > 0 && (
                    <p className="t-meta">
                      必要邻句：{causeLecture.script.evidence.adjacentQuotes.join(' ')}
                    </p>
                  )}
                  <p className="t-meta">解释文本：{causeLecture.explanationText}</p>
                </>
              )}
              {!causeLecture.script && (
                <p className="t-meta">解释文本：{causeLecture.explanationText}</p>
              )}
              {causeLecture.status === 'speaking' && (
                <p className="t-meta">
                  正在播报第 <span className="mono">{causeLecture.activeLineIndex + 1}</span> /{' '}
                  {causeLecture.script?.lines.length ?? 0} 句，听完自动换一道同类题。
                </p>
              )}
              {causeLecture.status === 'completed' && (
                <p className="t-meta">讲解已播完，正在换一道同类题…</p>
              )}
              {causeLecture.status === 'variant_opened' && (
                <p className="t-meta">讲解已播完，已换一道同类题。</p>
              )}
              {causeLecture.status === 'failed' && (
                <div
                  className="review-cause-failure"
                  role="status"
                  data-cause-failure={causeLecture.failureStage ?? ''}
                >
                  <span className="tag tag-weak">未接通 · 失败状态</span>
                  <p className="t-small review-cause-failure-reason">
                    {causeLecture.failureReason}
                  </p>
                  <p className="t-meta">解释文本仍保留：{causeLecture.explanationText}</p>
                </div>
              )}
            </div>
          )}
          {wrongAnswerIndex.resolvedGroups.length > 0 && (
            <p
              className="t-meta review-resolved-note"
              data-review-resolved={wrongAnswerIndex.resolvedGroups.length}
            >
              已搞定 <span className="mono">{wrongAnswerIndex.resolvedGroups.length}</span>{' '}
              处薄弱点（历史错题记录仍保留）
            </p>
          )}
          {activeWrongGroups.length > 0 && (
            <ul className="review-list">
              {activeWrongGroups.slice(0, 6).map((group) => {
                const variant = resolveVariantForGroup(group);
                const canOriginal = Boolean(
                  group.valid && group.sameRevision && group.anchor,
                );
                return (
                  <li
                    key={group.key}
                    className="review-row"
                    data-wrong-cause={group.cause.kind}
                    data-consecutive-wrong={
                      group.consecutiveWrong >= 2
                        ? String(group.consecutiveWrong)
                        : undefined
                    }
                  >
                    <div className="review-row-head">
                      <span className="review-cause-tag" data-wrong-cause={group.cause.kind}>
                        {group.cause.label}
                      </span>
                      <span className="review-concept">{group.concept}</span>
                      {group.consecutiveWrong >= 2 && (
                        <span className="tag tag-weak">
                          连续错 {group.consecutiveWrong} 次
                        </span>
                      )}
                      <span className="t-meta">
                        待复习 <span className="mono">{group.count}</span>
                      </span>
                    </div>
                    <p className="review-quote"><MathText text={group.quote}/></p>
                    <div className="review-compare t-meta">
                      <span>你的选择：<MathText text={group.latest.userChoiceLabel}/></span>
                      <span>标准答案：<MathText text={group.standardAnswerLabel}/></span>
                    </div>
                    <div className="t-meta">
                      同版原句：{group.docTitle} · v{group.revisionNo ?? '—'} · 第{' '}
                      {group.paragraphNo ?? '—'} 段
                    </div>
                    <div className="review-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        data-wrong-action="original"
                        disabled={!canOriginal}
                        data-tip={
                          canOriginal
                            ? '在阅读器打开同版原句'
                            : group.invalidReason ?? '同版原句不可定位'
                        }
                        onClick={() => {
                          if (!canOriginal || !group.anchor) return;
                          closeDrawerIfNeeded();
                          openSourceAnchor(group.anchor);
                        }}
                      >
                        看原句
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        data-wrong-action="listen-cause-lecture"
                        disabled={!canOriginal}
                        data-tip={
                          canOriginal
                            ? '听这条错因的语音讲解，听完换一道同类题再练'
                            : group.invalidReason ?? '找不到对应原文，暂时无法生成语音讲解'
                        }
                        onClick={() => {
                          if (!canOriginal) return;
                          startCauseLecture(group);
                        }}
                      >
                        听这条错因
                      </button>
                      {variant.enabled && (<button
                        type="button"
                        className="btn btn-sm"
                        data-wrong-action="variant"
                        disabled={!variant.enabled}
                        data-tip={
                          variant.enabled
                            ? '按同一句原文换一道题再练'
                            : (variant.reason && studyNotice(variant.reason)) || '找不到对应原文，暂时不能换题'
                        }
                        onClick={() => {
                          if (!variant.enabled) return;
                          openVariantQuiz(group);
                          closeDrawerIfNeeded();
                        }}
                      >
                        换一道再试
                      </button>)}
                      <span className="t-meta">作答 {formatDateTime(group.latestAt)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {staleWrongGroups.length > 0 && (
            <div className="review-stale" data-review-stale="true">
              <p className="t-meta">
                过期错题 {staleWrongGroups.length} 条：这份资料更新过，这里是旧版原文。
              </p>
              <ul className="review-stale-list">
                {staleWrongGroups.slice(0, 3).map((group) => (
                  <li
                    key={group.key}
                    className="review-stale-row"
                    data-wrong-cause={group.cause.kind}
                  >
                    <span className="t-meta">
                      {group.cause.label} · {group.concept} · 作答 v{group.revisionNo ?? '—'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      data-wrong-action="original"
                      disabled
                      data-tip={studyNotice(group.invalidReason ?? '同版原句不可定位')}
                    >
                      看原句
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        )}

        {sortedArtifacts.length > 0 && (
        <section className="right-section" aria-label="最近产物">
          {mine.length > 0 && (
            <div className="right-section-head">
              <h3 className="right-h">最近保存</h3>
              <span className="t-meta mono">{mine.length}</span>
            </div>
          )}
          <div className="artifacts-wrap" data-preset-summary={ws.preset ? 'true' : undefined}>
            {mine.length > 0 && (
              <div className="artifact-group" data-artifact-group="mine">
                {renderArtifactList(mine.slice(0, 4))}
                {mine.length > 4 && (
                  <details className="artifact-more" data-artifact-more="true">
                    <summary className="t-meta artifact-more-summary">更多产物（{mine.length - 4}）</summary>
                    {renderArtifactList(mine.slice(4))}
                  </details>
                )}
              </div>
            )}
            {preset.length > 0 && (
              <details className="artifact-more" data-artifact-group="preset">
                <summary className="t-meta artifact-more-summary">示例产物（{preset.length}）</summary>
                <div className="artifact-more-body">
                  {ws.preset && <p className="t-meta preset-summary-line">示例生成于 {formatDate(ws.preset.seededAt)}</p>}
                  {ws.preset && (
                    <>
                      <p className="t-meta preset-source-line">
                        出处：
                        {ws.preset.sourceTitles.map((title) => `《${title}》`).join('、')}
                      </p>
                      {presetHasQaGap && (
                        <p className="t-meta" data-preset-gap="qa">
                          示例不含 AI 回答，提问时再生成。
                        </p>
                      )}
                      {presetHasAudioGap && (
                        <p className="t-meta" data-preset-gap="audio">
                          示例没有录音，可以看文字稿。
                        </p>
                      )}
                    </>
                  )}
                  {renderArtifactList(preset)}
                </div>
              </details>
            )}
          </div>
        </section>
        )}

        {sortedExcerpts.length > 0 && (
        <section className="right-section" aria-label="摘录">
          <div className="right-section-head">
            <h3 className="right-h">摘录</h3>
            <span className="t-meta mono">{ws.excerpts.length}</span>
          </div>
          <ul className="excerpt-list">
              {sortedExcerpts.slice(0, 12).map((e) => (
                <li key={e.id} className="excerpt-row" data-excerpt-id={e.id}>
                  <p className="excerpt-text">{e.text}</p>
                  <div className="excerpt-meta t-meta">
                    <span>
                      《{e.docTitle}》
                      {typeof e.paragraphNo === 'number' ? ` · 第 ${e.paragraphNo} 段` : ''}
                      {typeof e.revisionNo === 'number' ? ` · v${e.revisionNo}` : ''}
                    </span>
                    {e.origin === 'answer' && (
                      <span className="tag tag-mark">
                        {studyNotice(e.generationLabel ?? '回答生成')}
                      </span>
                    )}
                    {e.origin === 'deduction' && (
                      <span className="tag tag-mark">
                        {studyNotice(e.generationLabel ?? '假设推演')}
                      </span>
                    )}
                    <span className="mono">{formatDate(e.createdAt)}</span>
                  </div>
                  <div className="excerpt-actions">
                    {e.sourceRefs && e.sourceRefs.length > 0 ? (
                      e.sourceRefs.map((ref, sourceIndex) => (
                        <button
                          key={`${e.id}-source-${sourceIndex}`}
                          type="button"
                          className="btn-link"
                          data-excerpt-source-index={sourceIndex}
                          data-tip={`《${ref.docTitle}》${typeof ref.revisionNo === 'number' ? ` v${ref.revisionNo}` : ''}${ref.quote ? ` · ${ref.quote}` : ''}`}
                          onClick={() => {
                            closeDrawerIfNeeded();
                            openExcerptSource(e, ref);
                          }}
                        >
                          {e.sourceRefs!.length > 1 ? `回原句 ${sourceIndex + 1}` : '看原文'}
                        </button>
                      ))
                    ) : e.sourceRef || e.anchor || e.chunkId ? (
                      <button
                        type="button"
                        className="btn-link"
                        data-excerpt-source-index={0}
                        onClick={() => {
                          closeDrawerIfNeeded();
                          openExcerptSource(e);
                        }}
                      >
                        看原文
                      </button>
                    ) : null}
                    <button type="button" className="btn-link" onClick={() => excerptToNote(e.id)}>
                      写入笔记
                    </button>
                    <button type="button" className="btn-link" onClick={() => excerptToCard(e.id)}>
                      转闪卡
                    </button>
                    <button
                      type="button"
                      className="btn-link excerpt-del"
                      onClick={() => removeExcerpt(e.id)}
                    >
                      移除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
        </section>
        )}

        {due.length>0 && <section className="right-section">
          <button type="button" className="btn guide-review" data-guide-review onClick={()=>startGivenQuiz(due)}>
            带学抽查 · {due.length} 题
          </button>
        </section>}
        {reviewRechecks.length > 0 && (
          <section
            className="right-section review-recheck-section"
            aria-label="隔日复查"
            data-review-rechecks="true"
          >
            <div className="right-section-head">
              <h3 className="right-h">隔日复查</h3>
              <span className="t-meta mono">{reviewRechecks.length}</span>
            </div>
            <p className="t-meta review-recheck-note">
              答对后，隔一天再练一次。提交前不会显示答案。
            </p>
            <ul className="review-recheck-list">
              {reviewRechecks.slice(0, 6).map((task) => (
                <ReviewRecheckItem key={task.id} task={task} now={reviewNow} />
              ))}
            </ul>
          </section>
        )}

        {showDevtools && (
          <section
            className="right-section review-test-record-section"
            aria-label="隔离测试记录"
            data-review-test-records="true"
          >
            <div className="right-section-head">
              <h3 className="right-h">隔离测试记录</h3>
              <span className="t-meta mono">{reviewTestRecords.length}</span>
            </div>
            <p className="t-meta review-test-note">
              只导出与恢复隔离测试时钟下的模拟测试记录，不含学习本正文或普通资料；明确标注为模拟测试记录，不代表隔日实测。
            </p>
            <div className="review-test-actions">
              <button
                type="button"
                className="btn btn-sm"
                data-review-test-export
                onClick={handleExportTestRecords}
              >
                导出测试记录
              </button>
              <button
                type="button"
                className="btn btn-sm"
                data-review-test-import
                onClick={() => testFileRef.current?.click()}
              >
                恢复测试记录
              </button>
              <input
                ref={testFileRef}
                type="file"
                accept=".json,application/json"
                className="cards-file-input"
                data-review-test-file
                aria-label="选择仅测试记录 JSON 文件"
                onChange={handleRestoreTestRecords}
              />
            </div>
            {testNotice && (
              <p className="t-meta review-test-notice" role="status" data-review-test-notice>
                {testNotice}
              </p>
            )}
            {reviewTestRecords.length > 0 && (
              <ul className="review-test-list">
                {reviewTestRecords
                  .slice(-3)
                  .reverse()
                  .map((record) => {
                    const linkedRecheck = reviewRechecks.find(
                      (task) => task.testRecordId === record.id,
                    );
                    const linkedView = linkedRecheck
                      ? getRecheckPublicView(linkedRecheck, reviewNow)
                      : null;
                    return (
                      <li
                        key={record.id}
                        className="review-test-row t-meta"
                        data-test-only={record.testOnly ? 'true' : 'false'}
                        data-simulated={record.simulated ? 'true' : 'false'}
                      >
                        <span className="tag tag-mark">模拟测试记录 · 非隔日实测</span>
                        <span className="mono">{record.id}</span>
                        <span>
                          隔离时钟到期 <span className="mono">{formatDateTime(record.dueAt)}</span>
                        </span>
                        {linkedRecheck && linkedView && (
                          <div className="review-test-recheck-entry">
                            {linkedView.state === 'locked' && (
                              <span className="tag tag-sunken" data-test-recheck-locked={linkedRecheck.id}>
                                复查未到期 · 不提前揭示
                              </span>
                            )}
                            {linkedView.state === 'due' && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                data-test-recheck-entry={linkedRecheck.id}
                                onClick={() => focusRecheckEntry(linkedRecheck.id)}
                              >
                                到期入口 · 去复查
                              </button>
                            )}
                            {linkedView.state === 'answered' && (
                              <span className="tag tag-ok">复查已提交</span>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
