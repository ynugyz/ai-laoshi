import {ReviewQueue} from './ReviewQueue';
import {usePreference} from '../lib/preferences';
import {finalsSubject} from '../lib/courseIds';
import { useContext, useEffect, useMemo, useState } from 'react';
import { StudyPrefsContext } from '../state/StudyPrefsContext';
import {ExamTriageSheet} from './ExamTriageSheet';
import {hasHomeroomPilot} from '../lib/ptpack';
import { useXunye } from '../state/XunyeContext';
import { loadRenderer } from './MathText';
import {
  buildDay,
  coverage,
  dayKey,
  dayStart,
  dueBackNodes,
  resumeStep,
  type Goal,
  type Hands,
} from '../lib/coach';
import { courseForPlan } from '../lib/coachRoutes';
import { doneHandsHint, routeHandsHint } from '../lib/coachCopy';
import { lessonTurn, sectionText, useBoard, type Guide, type Plan } from '../lib/guide';
import { writeView } from '../lib/view';
import { daysFrom,reviewInScope } from '../lib/learn';
import { LearningSummary } from './LearningSummary';
import { ScopeButton } from './CourseLinks';
import {CustomPacePanel} from './CustomPacePanel';
import {ScoreTierSwitch,useScoreTier} from './ScoreTierSwitch';
import {filterNodesByTier} from '../lib/scoreTier';
import {dailyCapOverride,readCustomPace,resetCustomPace} from '../lib/customPace';
import {officialCourse,slugFor} from '../lib/courseIds';

const DAY_OPTIONS: { value: Plan['days']; label: string }[] = [
  { value: 0, label: '今天 30 分钟' },
  { value: 3, label: '还有 3 天' },
  { value: 7, label: '还有 7 天' },
  { value: 14, label: '2 周以上' },
  { value: 10, label: '10 天以上' },
];

const GOAL_OPTIONS: { value: Goal; label: string }[] = [
  { value: 'base', label: '先拿基础分' },
  { value: 'high', label: '学全一点' },
  { value: 'drill', label: '只练题' },
];

function sameDocs(a?: string[], b?: string[]) {
  const x = a?.length ? [...a].sort() : [];
  const y = b?.length ? [...b].sort() : [];
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

export function CoachPlan({
  mode,
  onStart,
  onClose,
}: {
  mode: 'route' | 'done';
  onStart?: () => void;
  onClose?: () => void;
}) {
  const { ws, docs, activeNotebook, mutateWs, teach, followSection, qaPending, server } = useXunye();
  const guide = ws.guide;
  const packId = ws.study?.pack?.id;
  const notice=null;
  const finals=finalsSubject(packId,ws.study?.pack?.rev);
  const edition=finals??slugFor(packId);
  const tier=useScoreTier(packId);
  const book=useContext(StudyPrefsContext);
  const settings=edition?readCustomPace(packId,book):null;
  // 此视图只用于计算。launch 始终从原 guide 派生，完整目录和全部已学记录随本保留。
  const scope=useMemo(()=>guide&&edition?{...guide,nodes:filterNodesByTier(guide.nodes,packId,tier)}:guide,
    [guide,edition,packId,tier]);
  const course=useMemo(()=>courseForPlan(ws.study?.pack,scope?.nodes),[ws.study?.pack,scope]);
  const now = Date.now();
  const today = dayKey(now);
  const start = dayStart(now);

  const [days, setDays] = useState<Plan['days']>(() => guide?.plan?.days ?? 0);
  const [goal, setGoal] = useState<Goal>(() => guide?.plan?.goal ?? 'base');
  const [pickedDocs, setPickedDocs] = useState<string[]>(() => guide?.plan?.docs ?? []);
  const [expanded,setExpanded]=usePreference('chapter',activeNotebook.id,false);
  const [pickingRoute, setPickingRoute] = useState(false);
  const [exam,setExam]=useState(ws.learn?.exam??'');
  const review=useMemo(()=>reviewInScope(ws.learn&&{...ws.learn,exam:exam||undefined},scope?.nodes,now),[ws.learn,exam,today,scope]);

  // 趁选课在线态空闲预热一次 KaTeX chunk，防止首步无公式中途断网后后续公式退化为裸源码
  useEffect(() => {
    void loadRenderer().catch(() => {});
  }, []);

  const hands: Hands = useMemo(
    () => (finals ? (n) => !!n.lesson : course ? (n) => !!n.lesson?.drill : (n) => !!n.lesson?.drill || useBoard(sectionText(n, docs))),
    [course, docs, finals],
  );

  const chapters = useMemo(() => {
    if (!guide) return [];
    const seen = new Set<string>();
    const list: { id: string; title: string; count: number }[] = [];
    for (const node of guide.nodes) {
      const docId = node.spans[0]?.docId;
      if (!docId || seen.has(docId)) continue;
      seen.add(docId);
      const doc = docs.find((d) => d.id === docId);
      const count = guide.nodes.filter((n) => n.spans.some((s) => s.docId === docId)).length;
      list.push({ id: docId, title: doc?.title ?? docId, count });
    }
    return list;
  }, [guide, docs]);

  const docFilter = pickedDocs.length ? pickedDocs : undefined;
  const scopeNodes = scope
    ? scope.nodes.filter((n) => !review?.off.includes(n.id)&&(!docFilter?.length || n.spans.some((s) => docFilter.includes(s.docId))))
    : [];
  const hasDrillInScope = scopeNodes.some(hands);
  const effectiveGoal: Goal = (goal === 'drill' && !hasDrillInScope)||(edition&&goal==='high') ? 'base' : goal;

  const remaining=scopeNodes.filter(n=>!n.doneAt&&(effectiveGoal!=='drill'||hands(n)));
  const drillRemaining=remaining.filter(hands).length;
  const pace=useMemo(()=>settings&&edition?{
    sections:dailyCapOverride(packId,Math.ceil(remaining.length/settings.targetDays),remaining.length,book),
    days:settings.targetDays,
  }:undefined,[packId,edition,settings,remaining.length,book]);

  // 若今天已有进行中的计划且参数未改，允许直接继续原计划的下一步
  const existingToday =
    !ws.studyPrefs?.replan && !!guide?.plan &&
    (!edition||guide.plan.ids.every(id=>scopeNodes.some(n=>n.id===id))) &&
    guide.plan.day === today &&
    guide.plan.ids.length > 0 &&
    guide.plan.days === days &&
    guide.plan.goal === effectiveGoal &&
    !guide.plan.ids.some(id=>review?.off.includes(id)) &&
    sameDocs(guide.plan.docs, docFilter);
  const resumeId = guide && existingToday ? resumeStep(guide, now) : undefined;
  const resumeIdx = resumeId && guide?.plan ? guide.plan.ids.indexOf(resumeId) : -1;
  const resuming = mode === 'route' && existingToday && resumeIdx >= 0;

  const computedIds = useMemo(
    () =>
      !scope
        ? []
        : resuming && scope.plan
          ? scope.plan.ids
          : buildDay(scope, { days, goal: effectiveGoal, docs: docFilter }, course, now, hands, review, pace),
    [resuming, guide, days, effectiveGoal, docFilter, course, now, hands, review, scope, pace],
  );

  const cov = useMemo(
    () =>
      !scope
        ? { fit: 0, total: 0 }
        : coverage(scope, { days, goal: effectiveGoal, docs: docFilter }, course, hands, review, pace),
    [guide, days, effectiveGoal, docFilter, course, hands, review, scope, pace],
  );

  if (!guide||!scope) return null;

  const stepNodes = computedIds
    .map((id) => guide.nodes.find((n) => n.id === id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  const launch = (ids: string[], nextDays: Plan['days'], nextGoal: Goal, nextDocs?: string[], targetAt?: string) => {
    if (!ids.length || qaPending) return;
    const at = targetAt ?? ids[0];
    const plan: Plan = {
      v: 1,
      days: nextDays,
      goal: nextGoal,
      ...(nextDocs?.length ? { docs: nextDocs } : {}),
      day: today,
      ids,
    };
    const nextGuide: Guide = { ...guide, at, paused: false, plan };
    writeView('coach');
    mutateWs((prev) => {
      const reopen = nextGoal === 'drill'
        ? prev.qaTurns.find((t) => t.guide?.guideId === nextGuide.id && t.guide.nodeId === at && t.guide.role === 'teach' && t.drill && !t.drill.open)
        : undefined;
      return {
        ...prev,
        ...(reopen ? { qaTurns: prev.qaTurns.map((t) => (t === reopen ? { ...t, drill: { ...t.drill!, open: true as const } } : t)) } : {}),
        guide: nextGuide,
        ...(prev.studyPrefs?.replan ? { studyPrefs: { ...prev.studyPrefs, replan: false } } : {}),
        learn: { ...(prev.learn ?? { v: 1 as const, log: [] }), exam: exam || undefined },
      };
    });
    onStart?.();
    const targetNode = nextGuide.nodes.find((n) => n.id === at);
    if (targetNode && !lessonTurn({ ...ws, guide: nextGuide }, targetNode)) {
      void teach(nextGuide);
    } else if(targetNode) {
      followSection(targetNode);
    }
  };

  // 收工卡
  if (mode === 'done' && !pickingRoute) {
    const plan = guide.plan!;
    const todayNodes = plan.ids
      .map((id) => guide.nodes.find((n) => n.id === id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
    const passed = todayNodes.filter((n) => n.mark === 'passed').length;
    const shaky = todayNodes.filter((n) => n.mark === 'shaky').length;
    const seen = todayNodes.length - passed - shaky;
    const tomorrow = dueBackNodes(scope, plan, course, (n) => !!n.doneAt, hands,reviewInScope(ws.learn,scope.nodes,daysFrom(now,1)));
    const moreIds = buildDay(scope, plan, course, now, hands, review, pace);
    const highIds =
      !edition&&!moreIds.length && plan.goal !== 'high'
        ? buildDay(scope, { ...plan, goal: 'high' }, course, now, hands, review, pace)
        : [];
    const baseFinished = !moreIds.length && highIds.length > 0;
    const doneHands = doneHandsHint(todayNodes, hands);

    return (
      <section className="coach-card coach-done" data-coach-card="done" data-coach-slot="main" data-edition={edition} aria-label="今日收工">
        <div className="coach-card-head">
          <span className="coach-course-tag">{activeNotebook.name}</span>
          {hasHomeroomPilot(ws.study?.pack?.ptpack)&&<ExamTriageSheet/>}
          <button
            type="button"
            className="btn-link coach-bench-link"
            data-coach-switch="bench" title="切换到复习工具"
            onClick={() => writeView('bench')}
          >
            复习工具
          </button>
        </div>
        <h1 className="coach-title">{baseFinished ? '先学的都过完了' : '今天收工'}</h1>
        {notice}
      <ReviewQueue/>
        <p className="coach-summary" data-coach-done-stats>
          做对 <span className="mono">{passed}</span> 节 · 还不稳 <span className="mono">{shaky}</span> 节 · 只看过{' '}
          <span className="mono">{seen}</span> 节
        </p>
        {doneHands && (
          <p className="coach-hands-hint" data-coach-done-hands>
            {doneHands}
          </p>
        )}
        {tomorrow.length > 0 && (
          <p className="coach-tomorrow" data-coach-tomorrow>
            明天先回来：{tomorrow.map((n) => n.title).join('、')}
          </p>
        )}
        <div className="coach-primary-row">
          {moreIds.length > 0 ? (
            <button
              type="button"
              className="btn btn-primary coach-cta"
              data-coach-more
              disabled={Boolean(qaPending)}
              onClick={() => launch(moreIds, plan.days, plan.goal, plan.docs)}
            >
              再来一组
            </button>
          ) : baseFinished ? (
            <button
              type="button"
              className="btn btn-primary coach-cta"
              data-coach-expand-high
              disabled={Boolean(qaPending)}
              onClick={() => {
                setGoal('high');
                launch(highIds, plan.days, 'high', plan.docs);
              }}
            >
              学全一点
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary coach-cta"
              data-coach-replan
              onClick={() => setPickingRoute(true)}
            >
              重新挑章
            </button>
          )}
          <button
            type="button"
            className="btn-link coach-secondary"
            data-coach-to-bench
            onClick={() => writeView('bench')}
          >
            去翻笔记
          </button>
        </div>
      </section>
    );
  }

  // 路线卡
  const drillCount = stepNodes.filter(hands).length;
  const aiCount = stepNodes.filter((n) => !n.lesson).length;
  const todoStepNodes = stepNodes.filter((n) => !(n.doneAt && n.doneAt >= start));
  const routeHands = routeHandsHint(todoStepNodes.length ? todoStepNodes : stepNodes, hands);
  const highFallbackIds =
    !edition&&!stepNodes.length && effectiveGoal !== 'high'
      ? buildDay(scope, { days, goal: 'high', docs: docFilter }, course, now, hands, review, pace)
      : [];

  const stepIdSet = new Set(stepNodes.map((n) => n.id));
  const restCount = scopeNodes.filter(
    (n) => !n.doneAt && (effectiveGoal !== 'drill' || hands(n)) && !stepIdSet.has(n.id),
  ).length;
  const coverageLine =
    settings && pace ? '按 '+settings.targetDays+' 天安排，每天 '+settings.dailyHours+' 小时。当前范围还剩 '+cov.total+' 节。' :
    days === 0
      ? stepNodes.length
        ? restCount > 0
          ? `今天先过这 ${stepNodes.length} 节，其余 ${restCount} 节先放下。`
          : `今天过完这 ${stepNodes.length} 节，这一轮就齐了。`
        : ''
      : cov.total > 0
        ? cov.fit >= cov.total
          ? `照这个节奏，${cov.total} 节都能过一遍。`
          : `照这个节奏，能过 ${cov.fit} 节，剩下 ${cov.total - cov.fit} 节先放下。`
        : '';

  const toggleChapter = (docId: string) => {
    setPickedDocs((prev) => (prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]));
  };

  return (
    <section className="coach-card coach-route" data-coach-card="route" data-coach-slot="main" data-edition={edition} aria-label="今日复习路线">
      <div className="coach-card-head">
        <h1 className="coach-title">{activeNotebook.name}</h1>
        {hasHomeroomPilot(ws.study?.pack?.ptpack)&&<ExamTriageSheet/>}
        <button
          type="button"
          className="btn-link coach-bench-link"
          data-coach-switch="bench" title="切换到复习工具"
          onClick={() => {
            if (onClose) onClose();
            else writeView('bench');
          }}
        >
          {onClose ? '返回' : '复习工具'}
        </button>
      </div>

      {notice}
      <ReviewQueue/>
      <div className="coach-pills" role="group" aria-label="复习时间">
        {DAY_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`coach-pill${!settings && days === opt.value ? ' is-active' : ''}`}
            data-coach-days={opt.value}
            aria-pressed={!settings && days === opt.value}
            onClick={() => {
              if(settings&&packId&&!resetCustomPace(packId,book))return;
              setDays(opt.value);setExam(opt.value===10?'':dayKey(daysFrom(now,opt.value)))}}
          >
            {edition?({0:'30 分钟',3:'3 天',7:'7 天',10:'10 天+',14:'2 周以上'})[opt.value]:opt.label}
          </button>
        ))}
      </div>

      <div className="coach-pills" role="group" aria-label="复习目标">
        {(edition?GOAL_OPTIONS.filter(opt=>opt.value!=='high'):GOAL_OPTIONS).map((opt) => {
          const disabled = opt.value === 'drill' && !hasDrillInScope;
          return (
            <button
              key={opt.value}
              type="button"
              className={`coach-pill${effectiveGoal === opt.value ? ' is-active' : ''}`}
              data-coach-goal={opt.value}
              aria-pressed={effectiveGoal === opt.value}
              disabled={disabled}
              onClick={() => setGoal(opt.value)}
            >
              {edition&&opt.value==='base'?'讲练结合':opt.label}
            </button>
          );
        })}
      </div>
      {edition&&packId&&<CustomPacePanel key={packId}
        packId={packId} remainingDrillCount={drillRemaining} remainingConceptCount={remaining.length-drillRemaining}
        summary={({pass:'保及格',high:'冲高分',ace:'冲满绩'})[tier]+' · '+(settings?
          settings.targetDays+' 天 × '+settings.dailyHours+' 小时':'自定义节奏')}>
        <ScoreTierSwitch packId={packId} nodes={guide.nodes}/>
      </CustomPacePanel>}
      <div className="course-tuning"><ScopeButton />
      <LearningSummary />
      <details className="learn-calendar">
        <summary>{exam?'考试日 '+exam:'定个考试日'}</summary>
        <label>按哪天安排复练 <input type="date" aria-label="考试日" value={exam} onChange={e=>setExam(e.target.value)}/></label>
        <p>每天最多复练 5 节，新课另算。临考时先换三节，至少隔半小时再做。</p>
      </details>
      </div>
      {slugFor(packId)&&<p className="edition-notice">按公开知识点自编练习，不代表校内考题。</p>}
      {!hasDrillInScope && (
        <p className="coach-hint" data-coach-no-drill>
          这份资料没有现成例题
        </p>
      )}

      {stepNodes.length > 0 ? (
        <>
          <p className="coach-summary" data-coach-plan-summary>
            {aiCount > 0
              ? `今天 ${stepNodes.length} 步，约用 ${aiCount} 次 AI`
              : drillCount > 0
                ? `今天 ${stepNodes.length} 步，会动手做 ${drillCount} 类题`
                : `今天 ${stepNodes.length} 步`}
          </p>
          <ol className="coach-steps" data-coach-steps>
            {stepNodes.map((n, i) => {
              const isBack = review?.due.includes(n.id) || n.mark === 'shaky' && !!n.doneAt && n.doneAt < start;
              const isDoneToday = !!n.doneAt && n.doneAt >= start;
              const isShakyToday = isDoneToday && n.mark === 'shaky';
              const isPassedToday = isDoneToday && !isShakyToday;
              const hasExercise = hands(n);
              return (
                <li
                  key={n.id}
                  className={`coach-step-item${isPassedToday ? ' is-done' : ''}${resuming && i === resumeIdx ? ' is-next' : ''}`}
                  data-coach-step-id={n.id}
                >
                  <button
                    type="button"
                    className="coach-step-btn"
                    data-coach-step-launch={n.id}
                    disabled={Boolean(qaPending)}
                    onClick={() => launch(computedIds, days, effectiveGoal, docFilter, n.id)}
                  >
                    <span className="coach-step-num mono">{i + 1}</span>
                    <span className="coach-step-title">{n.title}</span>
                    {isBack ? (
                      <span className="coach-badge coach-badge-back">{review?.due.includes(n.id)?'今天复练':'昨天不稳'}</span>
                    ) : isShakyToday ? (
                      <span className="coach-badge coach-badge-back">今天不稳</span>
                    ) : isPassedToday ? (
                      <span className="coach-badge coach-badge-done">今天已过</span>
                    ) : hasExercise ? (
                      <span className="coach-badge">有题</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="coach-cta-dock" data-coach-cta-dock>
            {routeHands && (
              <p className="coach-hands-hint" data-coach-route-hands>
                {routeHands}
              </p>
            )}
            <div className="coach-primary-row">
              <button
                type="button"
                className="btn btn-primary coach-cta"
                data-coach-go
                disabled={Boolean(qaPending)}
                onClick={() =>
                  launch(computedIds, days, effectiveGoal, docFilter, resuming && resumeId ? resumeId : computedIds[0])
                }
              >
                {resuming ? `继续第 ${resumeIdx + 1} 步` : '开始这一轮'}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="coach-empty-plan">
          <p className="coach-summary">
            {highFallbackIds.length > 0 ? '先学的都过完了。' : '当前范围里的内容都已过完。'}
          </p>
          {highFallbackIds.length > 0 && (
            <div className="coach-primary-row">
              <button
                type="button"
                className="btn btn-primary coach-cta"
                data-coach-expand-high
                onClick={() => setGoal('high')}
              >
                学全一点
              </button>
            </div>
          )}
        </div>
      )}

      {chapters.length > 1 && !slugFor(packId) && (
        <details className="coach-chapters" data-coach-chapters open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
          <summary>
            老师划了重点？只挑这几章
            {pickedDocs.length > 0 && <span className="coach-chapters-count">（已选 {pickedDocs.length} 章）</span>}
          </summary>
          <div className="coach-chapters-body">
            {pickedDocs.length > 0 && (
              <button type="button" className="btn-link coach-chapters-clear" onClick={() => setPickedDocs([])}>
                恢复全部章节
              </button>
            )}
            <div className="coach-chapter-list">
              {chapters.map((ch) => {
                const checked = pickedDocs.includes(ch.id);
                return (
                  <label key={ch.id} className={`coach-chapter-row${checked ? ' is-checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleChapter(ch.id)}
                    />
                    <span className="coach-chapter-name">{ch.title}</span>
                    <span className="coach-chapter-meta mono">{ch.count} 节</span>
                  </label>
                );
              })}
            </div>
          </div>
        </details>
      )}

      <footer className="coach-foot">
        {coverageLine && (
          <p className="coach-coverage" data-coach-coverage>
            {coverageLine}
          </p>
        )}
        <p className="coach-disclaimer" data-coach-disclaimer>
          {course ? '先后按「有题可练、后面常用到」排，不代表考试范围。' : '按有没有例题和算式排，不代表考试范围。'}
        </p>
      </footer>
    </section>
  );
}
