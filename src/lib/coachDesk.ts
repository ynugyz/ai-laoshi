// V2.6.1 第三批：导师步骤态桌面三区（左笔记 / 中导师 / 右随时问 AI）独立布局与状态记忆。
// 严格独立于工作台 BREAKPOINT_THREE = 1150 与 ws.panels，不写入学习本，不同步云端。

export const COACH_DESK_KEY = 'xunye:coach-desk:v1';
/** 单一开关：设为 false 即可立刻关闭三区退回单栏，不影响前置批次与工作台。 */
export const COACH_DESK_ENABLED = true;

export const COACH_DESK_THREE = 1100;
export const COACH_DESK_TWO = 870;
export const COACH_CENTER_MIN = 480;
export const COACH_LEFT_MIN = 280;
export const COACH_LEFT_MAX = 400;
export const COACH_LEFT_VW = 0.24;
export const COACH_RIGHT_MIN = 292;
export const COACH_RIGHT_MAX = 400;
export const COACH_RIGHT_VW = 0.24;
export const COACH_RAIL_W = 40;
export const COACH_OUTER = 8;
export const COACH_GAP = 8;

export const COACH_LEFT_FLASH_EVENT = 'xunye:coach-left-flash';

export type CoachDeskBand = 'three' | 'two' | 'one';
export type CoachDeskSide = 'left' | 'right';
export type CoachLeftTab = 'notes' | 'source';

export interface CoachDeskPrefs {
  left: boolean;
  right: boolean;
  enabled: boolean;
}

export interface CoachDeskLayout {
  band: CoachDeskBand;
  enabled: boolean;
  showLeft: boolean;
  showRight: boolean;
  showLeftRail: boolean;
  showRightRail: boolean;
  leftW: number;
  rightW: number;
  centerW: number;
  gridTemplateColumns?: string;
}

export interface CoachDeskController {
  active: boolean;
  band: CoachDeskBand;
  showLeft: boolean;
  showRight: boolean;
  leftTab: CoachLeftTab;
  askHost: HTMLDivElement | null;
  toggleSide: (side: CoachDeskSide) => void;
  openLeftTab: (tab: CoachLeftTab) => void;
  selectSources: () => void;
}

export const DEFAULT_COACH_DESK_PREFS: CoachDeskPrefs = {
  left: true,
  right: true,
  enabled: COACH_DESK_ENABLED,
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function coachDeskBand(width: number): CoachDeskBand {
  if (width >= COACH_DESK_THREE) return 'three';
  if (width >= COACH_DESK_TWO) return 'two';
  return 'one';
}

export function normalizeCoachDeskPrefs(input?: Partial<CoachDeskPrefs> | null): CoachDeskPrefs {
  return {
    left: input?.left !== false,
    right: input?.right !== false,
    enabled: COACH_DESK_ENABLED && input?.enabled !== false,
  };
}

export function toggleCoachDeskPrefs(
  current: CoachDeskPrefs,
  target: 'left' | 'right' | 'center',
): CoachDeskPrefs {
  const prefs = normalizeCoachDeskPrefs(current);
  if (target === 'left') return { ...prefs, left: !prefs.left };
  if (target === 'right') return { ...prefs, right: !prefs.right };
  const collapse = prefs.left || prefs.right;
  return { ...prefs, left: !collapse, right: !collapse };
}

export function toggleMediumSide(
  current: CoachDeskSide | null,
  target: 'left' | 'right' | 'center',
): CoachDeskSide | null {
  if (target === 'center') return null;
  return current === target ? null : target;
}

export function computeCoachDeskLayout(
  width: number,
  rawPrefs?: Partial<CoachDeskPrefs> | null,
  mediumSide: CoachDeskSide | null = null,
  deskEnabled = COACH_DESK_ENABLED,
): CoachDeskLayout {
  const prefs = normalizeCoachDeskPrefs(rawPrefs);
  const enabled = Boolean(deskEnabled && prefs.enabled);
  const band = coachDeskBand(width);
  const available = Math.max(0, width - 2 * COACH_OUTER);

  if (!enabled || band === 'one') {
    return {
      band,
      enabled,
      showLeft: false,
      showRight: false,
      showLeftRail: false,
      showRightRail: false,
      leftW: 0,
      rightW: 0,
      centerW: available,
      gridTemplateColumns: undefined,
    };
  }

  if (band === 'two') {
    const showLeft = mediumSide === 'left';
    const showRight = mediumSide === 'right';
    const leftW = showLeft ? clamp(Math.round(width * COACH_LEFT_VW), COACH_LEFT_MIN, COACH_LEFT_MAX) : 0;
    const rightW = showRight ? clamp(Math.round(width * COACH_RIGHT_VW), COACH_RIGHT_MIN, COACH_RIGHT_MAX) : 0;
    if (showLeft) {
      return {
        band,
        enabled,
        showLeft: true,
        showRight: false,
        showLeftRail: false,
        showRightRail: false,
        leftW,
        rightW: 0,
        centerW: Math.max(0, available - leftW - COACH_GAP),
        gridTemplateColumns: `minmax(0, ${leftW}px) minmax(0, 1fr)`,
      };
    }
    if (showRight) {
      return {
        band,
        enabled,
        showLeft: false,
        showRight: true,
        showLeftRail: false,
        showRightRail: false,
        leftW: 0,
        rightW,
        centerW: Math.max(0, available - rightW - COACH_GAP),
        gridTemplateColumns: `minmax(0, 1fr) minmax(0, ${rightW}px)`,
      };
    }
    return {
      band,
      enabled,
      showLeft: false,
      showRight: false,
      showLeftRail: false,
      showRightRail: false,
      leftW: 0,
      rightW: 0,
      centerW: available,
      gridTemplateColumns: 'minmax(0, 1fr)',
    };
  }

  // band === 'three' (>= 1100px)
  const showLeft = prefs.left;
  const showRight = prefs.right;
  const leftW = showLeft ? clamp(Math.round(width * COACH_LEFT_VW), COACH_LEFT_MIN, COACH_LEFT_MAX) : COACH_RAIL_W;
  const rightW = showRight ? clamp(Math.round(width * COACH_RIGHT_VW), COACH_RIGHT_MIN, COACH_RIGHT_MAX) : COACH_RAIL_W;
  const centerW = Math.max(0, available - leftW - rightW - 2 * COACH_GAP);
  const leftCol = showLeft ? `minmax(0, ${leftW}px)` : `${COACH_RAIL_W}px`;
  const rightCol = showRight ? `minmax(0, ${rightW}px)` : `${COACH_RAIL_W}px`;

  return {
    band,
    enabled,
    showLeft,
    showRight,
    showLeftRail: !showLeft,
    showRightRail: !showRight,
    leftW: showLeft ? leftW : 0,
    rightW: showRight ? rightW : 0,
    centerW,
    gridTemplateColumns: `${leftCol} minmax(0, 1fr) ${rightCol}`,
  };
}

let cachedRaw: string | null | undefined;
let cachedSnapshot: CoachDeskPrefs = DEFAULT_COACH_DESK_PREFS;
const listeners = new Set<() => void>();

export function readCoachDeskPrefs(): CoachDeskPrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(COACH_DESK_KEY) : null;
    if (raw === cachedRaw) return cachedSnapshot;
    cachedRaw = raw;
    if (!raw) {
      cachedSnapshot = DEFAULT_COACH_DESK_PREFS;
      return cachedSnapshot;
    }
    const parsed = JSON.parse(raw) as Partial<CoachDeskPrefs>;
    cachedSnapshot = normalizeCoachDeskPrefs(parsed);
    return cachedSnapshot;
  } catch {
    return cachedSnapshot;
  }
}

export function writeCoachDeskPrefs(next: Partial<CoachDeskPrefs>): CoachDeskPrefs {
  const normalized = normalizeCoachDeskPrefs(next);
  const raw = JSON.stringify(normalized);
  cachedRaw = raw;
  cachedSnapshot = normalized;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(COACH_DESK_KEY, raw);
  } catch {
    // 禁用本地存储时保留内存态
  }
  for (const listener of listeners) listener();
  return normalized;
}

export function subscribeCoachDesk(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === COACH_DESK_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

export function flashCoachLeftRail(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(COACH_LEFT_FLASH_EVENT));
}

export type SelectionBarActionKind = 'explain' | 'save' | 'ask';

export function selectionBarActions(
  coachStep: boolean,
  hasLeftPane: boolean,
  includeSave: boolean,
): { kind: SelectionBarActionKind; label: string }[] {
  if (coachStep) {
    return [
      { kind: 'explain', label: '展开讲讲' },
      ...(includeSave ? [{ kind: 'save' as const, label: hasLeftPane ? '记进左侧笔记' : '记进笔记' }] : []),
      { kind: 'ask', label: '加入提问' },
    ];
  }
  return [
    { kind: 'explain', label: '展开讲讲' },
    { kind: 'ask', label: '加入对话' },
    ...(includeSave ? [{ kind: 'save' as const, label: '记进笔记' }] : []),
  ];
}
