// 复习导师：只决定“下一步学哪一节”，不发请求、不判分、不改讲解。
import type { Goal, Guide, GuideNode, Plan } from './guide.ts';
import type { QuizQuestion } from './types.ts';

export type { Goal, Plan };
export type Course = { first: string[]; pre: Record<string, string[]>; includeAll?: boolean };
export const MINUTES = { 0: 30, 3: 45, 7: 35, 10: 25, 14: 20 } as const;

// 凌晨 4 点才算新的一天：过零点还在学的人，计划不会被打断。
const SHIFT = 4 * 36e5;
export const dayStart = (now = Date.now()) => new Date(now - SHIFT).setHours(0, 0, 0, 0) + SHIFT;
export const dayKey = (now = Date.now()) => {
  const d = new Date(now - SHIFT);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
export const isRecap = (n: GuideNode) => /易错点$/.test(n.title);
export type Hands = (n: GuideNode) => boolean;
const hasDrill: Hands = (n) => !!n.lesson?.drill;
// 分钟，未校准的假设，只用来排步，不在界面上逐步显示
export const cost = (n: GuideNode, hands: Hands = hasDrill) => (hands(n) ? 6 : isRecap(n) ? 3 : 2);

/** 全部候选，按先后排好。老师划的章在前，其次是课程的先学表，最后按原目录。 */
export function ranked(guide: Guide, plan: Pick<Plan, 'goal' | 'docs'>, course?: Course, hands: Hands = hasDrill): GuideNode[] {
  const inScope = (n: GuideNode) => !plan.docs?.length || n.spans.some((s) => plan.docs!.includes(s.docId));
  const scope = guide.nodes.filter(inScope);
  if (plan.goal === 'drill') return order(scope.filter(hands), course);
  const head = course ? scope.filter((n) => course.first.includes(n.id)) : scope.filter(hands);
  const rest = scope.filter((n) => !head.includes(n));
  // 只攻某几章或自有资料无先学表时，保留其余纯文字节按原序紧随其后
  return [...order(head, course), ...(plan.goal === 'high' || !course || course.includeAll || plan.docs?.length || !head.length ? rest : rest.filter(isRecap))];
}

function order(nodes: GuideNode[], course?: Course) {
  if (!course) return nodes;
  const at = (n: GuideNode) => {
    const i = course.first.indexOf(n.id);
    return i < 0 ? 999 : i;
  };
  return [...nodes].sort((a, b) => at(a) - at(b));
}

export type SectionPace = { sections:number; days:number };
export type ReviewOrder = {due:string[];off:string[];tracked:string[]};

/** 挑出需回流的前 3 节（不稳优先，其次看过但未动手的例题节），统一按挑章/只练题过滤与先学表排序。 */
export function dueBackNodes(
  guide: Guide,
  plan: Pick<Plan, 'goal' | 'docs'>,
  course?: Course,
  beforeFn: (n: GuideNode) => boolean = (n) => !!n.doneAt,
  hands: Hands = hasDrill,
  review?: ReviewOrder,
): GuideNode[] {
  const inScope = (n: GuideNode) => !plan.docs?.length || n.spans.some((s) => plan.docs!.includes(s.docId));
  const eligible = (n:GuideNode) => !review?.off.includes(n.id) && inScope(n) && (plan.goal!=='drill'||hands(n));
  const scheduled = review?.due.flatMap(id=>guide.nodes.filter(n=>n.id===id&&eligible(n)))??[];
  const match = (n: GuideNode) => !review?.tracked.includes(n.id) && beforeFn(n) && eligible(n);
  const list = ranked(guide, plan, course, hands);
  const shaky = order(
    guide.nodes.filter((n) => n.mark === 'shaky' && match(n)),
    course,
  );
  const untouched = list.filter((n) => n.mark === 'seen' && n.lesson?.drill && match(n) && !shaky.includes(n));
  return [...scheduled,...shaky, ...untouched].slice(0, 3);
}

/** 今天的几步：昨天及以前不稳的先回来，再按先后补满时间，最后收一节易错点。 */
export function buildDay(
  guide: Guide,
  plan: Pick<Plan, 'days' | 'goal' | 'docs'>,
  course?: Course,
  now = Date.now(),
  hands: Hands = hasDrill,
  review?:ReviewOrder,
  pace?:SectionPace,
): string[] {
  const start = dayStart(now);
  const cap = MINUTES[plan.days];
  const list = ranked(guide, plan, course, hands).filter(n=>!review?.off.includes(n.id));
  // 讲解一显示就会记“看过”，所以例题节只有 mark 不是 seen 才算动过手
  const back = dueBackNodes(guide, plan, course, (n) => !!n.doneAt && n.doneAt < start, hands, review);
  const fresh = list.filter((n) => !n.doneAt && !isRecap(n) && !back.includes(n));
  const ids: GuideNode[] = [];
  let used = 0;
  const recaps = list.filter((n) => isRecap(n) && !n.doneAt);
  for (const n of [...back, ...fresh, ...recaps]) {
    if (pace) {
      // 自定义上限按节计。到期复练优先，至少安排一次，不能塞回旧的分钟预算中。
      if (ids.length >= Math.max(1,pace.sections)) break;
    } else if (ids.length && used + cost(n, hands) > cap - (plan.goal === 'drill' || isRecap(n) ? 0 : 3)) break;
    ids.push(n);
    used += cost(n, hands);
  }
  if ((!pace || ids.length<pace.sections) && plan.goal !== 'drill' && ids.length && !ids.some(isRecap)) {
    const touched = ids.map((n) => n.spans[0].docId);
    const recap = guide.nodes.find((n) => !review?.off.includes(n.id) && isRecap(n) && !n.doneAt && n.spans[0].docId === mode(touched));
    if (recap) ids.push(recap);
  }
  return ids.map((n) => n.id);
}

const mode = (a: string[]) => a.reduce((best, x) => (a.filter((y) => y === x).length > a.filter((y) => y === best).length ? x : best), a[0]);

/** 做错两次时，只补这道题直接依赖、还没学过的一节。 */
export function insertPre(guide: Guide, course?: Course): string[] {
  const plan = guide.plan!;
  const i = plan.ids.indexOf(guide.at);
  const need = (course?.pre[guide.at] ?? [])
    .filter((id) => !plan.ids.includes(id) && guide.nodes.some((n) => n.id === id && !n.doneAt))
    .slice(0, 1);
  return i < 0 || !need.length ? plan.ids : [...plan.ids.slice(0, i + 1), ...need, ...plan.ids.slice(i + 1)];
}

/** 查出当前节可补充的一节直接前置（未学过且不在今天步骤中）。 */
export function directPre(guide: Guide, course?: Course): GuideNode | undefined {
  const plan = guide.plan;
  if (!plan || !plan.ids.includes(guide.at)) return undefined;
  for (const id of course?.pre[guide.at] ?? []) {
    if (plan.ids.includes(id)) continue;
    const node = guide.nodes.find((n) => n.id === id && !n.doneAt);
    if (node) return node;
  }
  return undefined;
}

/** 跨节串讲一行：依据前置表提示与前置节的关联。 */
export function preLink(guide: Guide, nodeId: string, course?: Course): string | undefined {
  for (const id of course?.pre[nodeId] ?? []) {
    const pre = guide.nodes.find((n) => n.id === id);
    if (!pre) continue;
    return pre.doneAt ? `这一步要用刚学的《${pre.title}》` : `会用到《${pre.title}》，先跟着做，卡住再补`;
  }
  return undefined;
}

/** 是否是昨天及以前遗留的不稳例题（隔天重做）。 */
export const isRedoDue = (node: GuideNode | undefined, now = Date.now()) =>
  !!node && !!node.lesson?.drill && node.mark === 'shaky' && !!node.doneAt && node.doneAt < dayStart(now);

/** 是否是昨天及以前遗留的不稳无例题节（隔天离卷微检回流）。 */
export const isRecallRedoDue = (node: GuideNode | undefined, now = Date.now()) =>
  !!node && !node.lesson?.drill && node.mark === 'shaky' && !!node.doneAt && node.doneAt < dayStart(now);

const BAD_RECALL_STEM = /下列|以下|哪项|哪一项|哪个选项/;
export type RecallPrompt = { stem: string; answer: string; quote: string };

/** 为无例题节挑一道可「合上，说一句」的离卷微检题（去选项、过滤依赖选项的题干，0 次 AI）。 */
export function recallPrompt(node: GuideNode | undefined, fallback?: QuizQuestion): RecallPrompt | undefined {
  if (!node || node.lesson?.drill) return undefined;
  for (const q of [node.lesson?.check, fallback, node.later]) {
    if (!q || !q.stem || BAD_RECALL_STEM.test(q.stem)) continue;
    const answer = (q.answerText ?? q.options[q.answer] ?? '').trim();
    const quote = (q.sourceQuote ?? q.citation?.text ?? '').trim();
    if (!answer) continue;
    return { stem: q.stem.trim(), answer, quote };
  }
  return undefined;
}

export function nextStep(guide: Guide, now = Date.now()): string | undefined {
  const { ids } = guide.plan!;
  const start = dayStart(now);
  const i = ids.indexOf(guide.at);
  const open = (id: string) => {
    const n = guide.nodes.find((x) => x.id === id);
    return !!n && !(n.doneAt && n.doneAt >= start);
  };
  return ids.slice(i + 1).find(open) ?? ids.slice(0, Math.max(0, i)).find(open);
}

/** 返回今日计划中待继续的步骤：当前步今天尚未完成时留在当前步，否则取下一步。 */
export function resumeStep(guide: Guide, now = Date.now()): string | undefined {
  const p = guide.plan;
  if (!p || !p.ids.length) return undefined;
  const cur = guide.nodes.find((n) => n.id === guide.at);
  if (cur && p.ids.includes(cur.id) && !(cur.doneAt && cur.doneAt >= dayStart(now))) return cur.id;
  return nextStep(guide, now);
}

/** 离开当前一步：没学过的记看过，已有结果不改，只把日期记到今天，避免跳过的节来回打转。 */
export function leaveStep(guide: Guide, now = Date.now(), opts?: { clearShaky?: boolean }): Guide {
  const start = dayStart(now);
  return {
    ...guide,
    nodes: guide.nodes.map((n) =>
      n.id !== guide.at || (n.doneAt && n.doneAt >= start)
        ? n
        : { ...n, mark: opts?.clearShaky ? 'seen' : n.doneAt && n.mark ? n.mark : 'seen', doneAt: now },
    ),
  };
}

/** 导师是否接管这个本子。老用户的在学路线没有 plan，保持原界面。 */
export const coachOn = (view: 'coach' | 'bench', guide: Guide | undefined | null, hasTurns: boolean) =>
  view === 'coach' && !!guide && (!!guide.plan || (!hasTurns && !guide.nodes.some((n) => n.doneAt)));

/** 当前该显示哪一屏。全部由已存的数据推出，不另存状态。 */
export function stage(guide: Guide | undefined | null, now = Date.now()): 'pick' | 'route' | 'step' | 'done' {
  if (!guide) return 'pick';
  const p = guide.plan;
  if (!p || p.day !== dayKey(now) || !p.ids.length) return 'route';
  if (guide.paused) return nextStep(guide, now) || !doneToday(guide, now) ? 'route' : 'done';
  return p.ids.includes(guide.at) ? 'step' : 'route';
}

const doneToday = (g: Guide, now: number) => (g.nodes.find((n) => n.id === g.at)?.doneAt ?? 0) >= dayStart(now);

/** 照这个节奏能走到哪。来不及的直说。 */
export function coverage(guide: Guide, plan: Pick<Plan, 'days' | 'goal' | 'docs'>, course?: Course, hands: Hands = hasDrill, review?:ReviewOrder, pace?:SectionPace) {
  const list = ranked(guide, plan, course, hands).filter((n) => !n.doneAt&&!review?.off.includes(n.id));
  if(pace)return {fit:Math.min(list.length,pace.sections*pace.days),total:list.length};
  let room = MINUTES[plan.days] * Math.max(1, plan.days);
  let n = 0;
  for (const x of list) {
    if ((room -= cost(x, hands)) < 0) break;
    n++;
  }
  return { fit: n, total: list.length };
}
