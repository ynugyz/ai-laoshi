import type { Drill } from './drill.ts';
import type { GuideNode } from './guide.ts';

export const HOME_TITLE = '挑一门课，直接开练';
export const HOME_SUBTITLE = '先做一道，卡在哪一步就补哪一步。';
export const RECALL_HANDS_HINT = '写下来更好，一句就够。';
export const CARD_HANDS_HINT = '把式子抄一遍，自己做一道。';
export const CARD_RULE_HANDS_HINT = '把判据记一下，自己做一道。';
export const LADDER_NEXT_HINT = '照着列完，接着算第 2 步。';

export type CoachCardScreen = {
  kind: 'card';
  page: 'card';
  title: string;
  primaryLabel: string;
};

export type CoachBoardScreen = {
  kind: 'board';
  page: 1 | 2 | 3;
  title: string;
  parts: readonly string[];
  primaryLabel: string;
};

export type CoachScreen = CoachCardScreen | CoachBoardScreen;

const FIRST_LOOK_SCREEN: CoachCardScreen = {
  kind: 'card',
  page: 'card',
  title: '先懂这点',
  primaryLabel: '看例题怎么用',
};

const CARD_AFTER_SCREEN: CoachCardScreen = {
  kind: 'card',
  page: 'card',
  title: '收成一张卡',
  primaryLabel: '换我来做',
};

export const EXAMPLE_SCREENS: readonly CoachBoardScreen[] = [
  { kind: 'board', page: 1, title: '从哪下手', parts: ['', '题眼'], primaryLabel: '看步骤' },
  { kind: 'board', page: 2, title: '分步解法', parts: ['步'], primaryLabel: '看易错点' },
  { kind: 'board', page: 3, title: '避坑与答案', parts: ['易错', '答案'], primaryLabel: '换我做一道' },
];

const WIDGET_FIRST_SCREENS: readonly CoachScreen[] = [FIRST_LOOK_SCREEN, ...EXAMPLE_SCREENS];

const EXAMPLE_CARD_SCREENS: readonly CoachScreen[] = [
  EXAMPLE_SCREENS[0],
  EXAMPLE_SCREENS[1],
  { ...EXAMPLE_SCREENS[2], primaryLabel: '收成一张卡' },
  CARD_AFTER_SCREEN,
];

export function hasFirstLookWidget(_packId?:string,_nodeId?:string,_card?:boolean){return false}

export function coachScreensFor({
  hasCard,
  hasWidget,
  hasPitfalls=true,
  redoDue = false,
}: {
  hasCard: boolean;
  hasWidget: boolean;
  hasPitfalls?:boolean;
  redoDue?: boolean;
}): readonly CoachScreen[] {
  if(!hasPitfalls){
    const withCard=hasCard&&!redoDue
    return [EXAMPLE_SCREENS[0],{...EXAMPLE_SCREENS[1],primaryLabel:withCard?'收成一张卡':'换我做一道'},
      ...(withCard?[CARD_AFTER_SCREEN]:[])]
  }
  if (!hasCard || redoDue) return EXAMPLE_SCREENS;
  return hasWidget ? WIDGET_FIRST_SCREENS : EXAMPLE_CARD_SCREENS;
}

// 例题第 1、2 屏可展开的「本节公式」，只取总结卡里的公式与字母说明。
// 重做时第 1 屏要求先合上例题再做，所以不给；只有文字判据或没有卡片时也不给。
export function exampleFormulaFor(
  card: { core: { tex: readonly string[]; where: string } | { rule: string } } | undefined,
  screen: CoachScreen,
  redoDue = false,
): { tex: readonly string[]; where: string } | undefined {
  if (!card || !('tex' in card.core) || !card.core.tex.length || screen.kind !== 'board') return undefined;
  if (screen.page === 1 ? redoDue : screen.page !== 2) return undefined;
  return card.core;
}

export function cardHandsHint(card: { core: { tex: readonly string[] } | { rule: string } }): string {
  return 'tex' in card.core ? CARD_HANDS_HINT : CARD_RULE_HANDS_HINT;
}

export function hasNumericAnswer(drill: Drill | undefined): boolean {
  return Boolean(drill?.answer?.trim());
}

export function exampleLastButtonLabel(drill: Drill): string {
  return hasNumericAnswer(drill) ? '换我亲手算一道' : '换我亲手写一道';
}

export function practicePromptLabel(drill: Drill): string {
  return hasNumericAnswer(drill) ? '先在纸上列式，再填答案。' : '先在纸上写两句，再对答案。';
}

export function drillInputPlaceholder(drill: Drill | undefined): string {
  return hasNumericAnswer(drill) ? '填得数，可写分数或百分数' : '写答案，或在纸上写完直接对';
}

export function draftDropDesktopHint(drill: Drill | undefined): string {
  return hasNumericAnswer(drill)
    ? '在纸上算好，把照片拖到这里，或按 Ctrl+V'
    : '在纸上写好，把照片拖到这里，或按 Ctrl+V';
}

export function routeHandsHint(
  nodes: readonly GuideNode[],
  hands: (node: GuideNode) => boolean = (n) => Boolean(n.lesson?.drill),
): string | null {
  const drills = nodes.filter(hands);
  if (!drills.length) return null;
  const hasNonNumeric = drills.some((node) => !hasNumericAnswer(node.lesson?.drill));
  return hasNonNumeric
    ? `备好纸笔，今天有 ${drills.length} 道要亲手做。`
    : `备好纸笔，今天有 ${drills.length} 道要亲手算。`;
}

export function doneHandsHint(
  todayNodes: readonly GuideNode[],
  hands: (node: GuideNode) => boolean = (n) => Boolean(n.lesson?.drill),
): string | null {
  const doneDrills = todayNodes.filter(
    (node) => hands(node) && (node.mark === 'passed' || node.mark === 'shaky'),
  );
  if (!doneDrills.length) return null;
  const hasNonNumeric = doneDrills.some((node) => !hasNumericAnswer(node.lesson?.drill));
  return hasNonNumeric
    ? `今天亲手做了 ${doneDrills.length} 道。`
    : `今天亲手算了 ${doneDrills.length} 道。`;
}
