// 艾老师 30 秒带逛引导（Guided Tour）纯状态机与双端文案契约（零外部依赖）

export const GUIDED_TOUR_KEY = 'xunye:tour:v1';
export const GUIDED_TOUR_FORCE_KEY = 'xunye:tour:force';
export const GUIDED_TOUR_START_EVENT = 'xunye:guided-tour-start';
export const GUIDED_TOUR_DISMISS_EVENT = 'xunye:guided-tour-dismiss';

export type TourStatus = 'idle' | 'active' | 'done' | 'skipped';

export interface TourRecord {
  v: 1;
  status: TourStatus;
  step: number; // 0..4
  updatedAt: number;
}

export type TourPlacement = 'top' | 'bottom' | 'left' | 'right' | 'dock';

export interface TourStepCopy {
  title: string;
  body: string; // 严格 <= 28 字
}

export interface TourStepSpec {
  id: 'home' | 'route' | 'drill' | 'source' | 'ask';
  desktop: TourStepCopy;
  mobile: TourStepCopy;
  targets: (mobile: boolean, viewportWidth: number) => string[];
  prefer: Array<'top' | 'bottom' | 'left' | 'right'>;
  fallbackHint: string;
}

export const GUIDED_TOUR_STEPS: readonly TourStepSpec[] = [
  {
    id: 'home',
    desktop: {
      title: '挑一门课，或拖入讲义',
      body: '点现成课卡马上学，也可以把自己的讲义拖进来。',
    },
    mobile: {
      title: '点一门课，或导入讲义',
      body: '点下面课卡直接开始，没找到就点底部导入讲义。',
    },
    targets: () => ['[data-clean-home] .home-courses', '[data-home-import="true"]', '.qa-empty'],
    prefer: ['bottom', 'right', 'top'],
    fallbackHint: '回到首页即可选课或导入讲义。',
  },
  {
    id: 'route',
    desktop: {
      title: '按考试时间定今天节奏',
      body: '选天数和目标，学习顺序会自动排好，点任意一节就能开始。',
    },
    mobile: {
      title: '选天数，直接点任意一节',
      body: '选天数自动排路线，点任意一节或底部按钮直接开始。',
    },
    targets: () => [
      '[data-coach-card="route"] .coach-pills',
      '[data-coach-go]',
      '[data-coach-card="route"]',
    ],
    prefer: ['right', 'left', 'bottom', 'top'],
    fallbackHint: '点上面任意一门课，就能看到路线卡。',
  },
  {
    id: 'drill',
    desktop: {
      title: '看通式，分数空框都能判',
      body: '会做可直接跳过例题；填分数、百分号或空框都能对答案。',
    },
    mobile: {
      title: '填分数或空框，直接对答案',
      body: '空框点「对答案」能纸上自检，填分数百分号也全认。',
    },
    targets: () => [
      '[data-drill-input]',
      '.drill-form',
      '[data-lesson-card]',
      '[data-coach-skip-to-drill]',
      '[data-coach-page]',
      '[data-coach-bar]',
    ],
    prefer: ['right', 'left', 'bottom', 'top'],
    fallbackHint: '点「开始这一轮」进入学习即可体验。',
  },
  {
    id: 'source',
    desktop: {
      title: '点圆圈跳原文，划字记笔记',
      body: '点数字角标高亮讲义原句；划选任意字可一键记进左栏。',
    },
    mobile: {
      title: '点数字看原句，长按记笔记',
      body: '点角标直跳原文高亮；长按划字可记笔记，点底部随时翻。',
    },
    targets: (mobile) =>
      mobile
        ? [
            '[data-coach-page] .cite:not([data-cite-invalid])',
            '.qa-turn .cite:not([data-cite-invalid])',
            '[data-coach-source]',
            '[data-coach-step-tools]',
          ]
        : [
            '[data-coach-page] .cite:not([data-cite-invalid])',
            '.qa-turn .cite:not([data-cite-invalid])',
            '[data-coach-left]',
            '[data-coach-source]',
            '[data-coach-step-tools]',
          ],
    prefer: ['bottom', 'right', 'top', 'left'],
    fallbackHint: '在讲解屏点数字角标即可直跳原文。',
  },
  {
    id: 'ask',
    desktop: {
      title: '右栏随时问，顶栏可重看',
      body: '卡壳在右栏追问；想用闪卡点复习工具，点「…」随时重看引导。',
    },
    mobile: {
      title: '点「问一句」，顶栏随时重看',
      body: '卡壳点底栏「问一句」；点右上「…」随时换课或重看引导。',
    },
    targets: (mobile, vw) =>
      mobile || vw < 870
        ? ['[data-coach-ask]', '[data-top-more="true"]']
        : vw < 1100
          ? ['[data-coach-right]', '[data-coach-desk-toggle="right"]', '[data-top-more="true"]']
          : ['[data-coach-right]', '[data-coach-rail="right"]', '[data-top-more="true"]'],
    prefer: ['left', 'bottom', 'top'],
    fallbackHint: '随时点右上角「…」可重看本导览。',
  },
];

export const DEFAULT_TOUR_RECORD: TourRecord = {
  v: 1,
  status: 'idle',
  step: 0,
  updatedAt: 0,
};

function clampStep(step: unknown): number {
  const n = typeof step === 'number' && Number.isFinite(step) ? Math.trunc(step) : 0;
  return Math.max(0, Math.min(GUIDED_TOUR_STEPS.length - 1, n));
}

export function parseTourRecord(raw: string | null | undefined): TourRecord {
  if (!raw || typeof raw !== 'string') return { ...DEFAULT_TOUR_RECORD };
  try {
    const parsed = JSON.parse(raw) as Partial<TourRecord> | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_TOUR_RECORD };
    const status = parsed.status;
    if (status !== 'idle' && status !== 'active' && status !== 'done' && status !== 'skipped') {
      return { ...DEFAULT_TOUR_RECORD };
    }
    const updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : 0;
    return {
      v: 1,
      status,
      step: clampStep(parsed.step),
      updatedAt,
    };
  } catch {
    return { ...DEFAULT_TOUR_RECORD };
  }
}

export function readTourRecord(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): TourRecord {
  if (!storage) return { ...DEFAULT_TOUR_RECORD };
  try {
    return parseTourRecord(storage.getItem(GUIDED_TOUR_KEY));
  } catch {
    return { ...DEFAULT_TOUR_RECORD };
  }
}

export function writeTourRecord(
  record: TourRecord,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): TourRecord {
  const normalized: TourRecord = {
    v: 1,
    status: record.status,
    step: clampStep(record.step),
    updatedAt: record.updatedAt,
  };
  if (storage) {
    try {
      storage.setItem(GUIDED_TOUR_KEY, JSON.stringify(normalized));
    } catch {
      // 忽略隐私模式或配额满，退化为内存态继续运行
    }
  }
  return normalized;
}

export type TourEvent =
  | { type: 'start'; step?: number; now?: number }
  | { type: 'next'; now?: number }
  | { type: 'prev'; now?: number }
  | { type: 'goto'; step: number; now?: number }
  | { type: 'finish'; now?: number }
  | { type: 'skip'; now?: number };

export function transitionTour(record: TourRecord, event: TourEvent): TourRecord {
  const now = event.now ?? Date.now();
  const maxStep = GUIDED_TOUR_STEPS.length - 1;
  switch (event.type) {
    case 'start':
      return {
        v: 1,
        status: 'active',
        step: clampStep(event.step ?? 0),
        updatedAt: now,
      };
    case 'next':
      if (record.status !== 'active') return record;
      if (record.step >= maxStep) {
        return { v: 1, status: 'done', step: maxStep, updatedAt: now };
      }
      return { v: 1, status: 'active', step: record.step + 1, updatedAt: now };
    case 'prev':
      if (record.status !== 'active') return record;
      return { v: 1, status: 'active', step: Math.max(0, record.step - 1), updatedAt: now };
    case 'goto':
      if (record.status !== 'active') return record;
      return { v: 1, status: 'active', step: clampStep(event.step), updatedAt: now };
    case 'finish':
      return { v: 1, status: 'done', step: maxStep, updatedAt: now };
    case 'skip':
      return { v: 1, status: 'skipped', step: clampStep(record.step), updatedAt: now };
  }
}

export function shouldAutoShowTour(
  firstVisit: boolean,
  record: TourRecord,
  browser: Pick<Navigator, 'webdriver' | 'userAgent'> = typeof navigator !== 'undefined'
    ? navigator
    : { webdriver: false, userAgent: '' },
  search: string = typeof location !== 'undefined' ? location.search : '',
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): boolean {
  if (record.status !== 'idle') return false;
  const params = new URLSearchParams(search);
  if (params.get('tour') === '0') return false;
  if (params.get('tour') === '1') return true;
  try {
    if (storage?.getItem(GUIDED_TOUR_FORCE_KEY) === '1') return true;
  } catch {
    /* ignore */
  }
  const automated = Boolean(browser.webdriver || /\bHeadlessChrome\//.test(browser.userAgent));
  if (automated) return false;
  return Boolean(firstVisit);
}

export function inferReplayStartStep(ctx: {
  cleanHome?: boolean;
  onRouteCard?: boolean;
  onCoachStep?: boolean;
}): number {
  if (ctx.cleanHome) return 0;
  if (ctx.onRouteCard) return 1;
  if (ctx.onCoachStep) return 2;
  return 3;
}

export function requestGuidedTourStart(step?: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(GUIDED_TOUR_START_EVENT, {
      detail: typeof step === 'number' ? { step } : {},
    }),
  );
}

export function requestGuidedTourDismiss(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(GUIDED_TOUR_DISMISS_EVENT));
}
