// 艾老师演示资料：全部为原创合成文本与合成数据，仅用于演示功能
import { FIXED_SEED, mulberry32, seededShuffle } from './rng.ts';

const SAMPLING_NOTE_MD = `# 筛查规则复盘笔记

这份笔记只做一件事：把一次抽检里出现过的几种结果摆清楚，再用两个比例把它们说准。笔记里的数字都是原创合成的演示数据，不对应任何真实机构，也不取自任何现成课件。

## 一、先把四个格子摆清楚

一次抽检里，每条记录都会落进两个判断：规则有没有提醒，复核后是不是真的有问题。

**命中**：规则提醒了，复核也确认是真实问题。

**误报**：规则提醒了，但复核确认没有问题，只是虚惊一场。

**漏提醒**：复核确认是真实问题，规则却没有提醒。

**未提醒**：规则没有提醒的记录，里面既有漏提醒，也有本来就没问题的记录。

看百格图时，先别急着算比例，先把这几种结果分别有多少条数出来。

## 二、两个比例不要混着说

**命中率**：命中数除以全部被提醒的记录数。它回答的是“规则开口时，有多少次说对了”。

**召回率**：命中数除以全部真实问题记录数。它回答的是“真正有问题的记录里，有多少条被规则抓住了”。

两个比例的分母不一样：命中率的分母是提醒总数，召回率的分母是真实问题总数。只要分母为 0，这个比例就写成“条件未定义”，不能硬写成 0%。

## 三、改一个条件再算一遍

复盘不能停在原记录上。把规则的门槛调高或调低，重新数一遍百格图，就能看出命中率和召回率怎样此消彼长。

前提要固定：总记录数、批次分布、每条记录的风险分和真实情况都不变，只改“风险分达到多少才提醒”这一个条件。改完后的数字叫假设推演值，要单独存放，不能覆盖原始记录；想回到起点，按一下“复原”就行。

## 四、复盘三步法

**先定口径**：写清楚命中、误报、漏提醒各自怎么数，再动手。

**再看分布**：用百格图看各类结果落在哪些记录上，别只盯着总数。

**最后改条件**：一次只动一个条件，把推演值和原记录基准并排看，再决定要不要改规则。
`;

const REWORK_TXT = `错题复盘三步法

很多错题不是不会，而是当时没有把题目条件读完整。复盘的目的，是让下一次遇到同类题时有一套固定的动作。

第一步叫做还原现场。把题干里的已知条件、要求的问题、自己当时写下的第一步，原样记在一张纸上。不要急着看答案，先看自己卡在了哪一句。

第二步叫做对照依据。回到资料里找出与这道题直接相关的段落，用自己的话写出它和题目的对应关系。如果找不到对应段落，说明缺的不是计算，而是依据。

第三步叫做换一道题。遮住原题的答案，找一道条件不同的同类题，只用刚才写下的依据重新做一遍。做对了，才算真正读懂。

复盘记录里要保留三样东西：原来的错法、对应的原文出处、换题后的结果。三样齐全，这条记录才值得在下一次复习时翻开。
`;

export interface DemoSeed {
  key: string;
  title: string;
  type: 'md' | 'txt' | 'csv';
  text: string;
}

// 100 条合成抽检记录：风险分 5→1 对应 [真实问题数, 非问题数]
// 基线规则：风险分 ≥ 3 才提醒；不同阈值会改变命中率与召回率
export function buildDemoCsv(): string {
  const dist: Record<number, [number, number]> = {
    5: [8, 0],
    4: [5, 5],
    3: [4, 16],
    2: [4, 24],
    1: [3, 31],
  };
  const rng = mulberry32(FIXED_SEED);
  const entries: { score: number; isProblem: boolean }[] = [];
  for (const score of [5, 4, 3, 2, 1]) {
    const [yes, no] = dist[score];
    for (let i = 0; i < yes; i++) entries.push({ score, isProblem: true });
    for (let i = 0; i < no; i++) entries.push({ score, isProblem: false });
  }
  const shuffled = seededShuffle(entries, FIXED_SEED);
  const lines = ['编号,批次,风险分,真实问题,规则提醒'];
  shuffled.forEach((e, i) => {
    const batch = rng() < 0.5 ? '甲' : '乙';
    const id = i + 1;
    lines.push(
      `${id},${batch},${e.score},${e.isProblem ? '是' : '否'},${e.score >= 3 ? '是' : '否'}`,
    );
  });
  return lines.join('\n');
}

// 第四份原创演示样张：把原有三份资料的口径、动作与原始记录串成一条完整复盘示例
export function buildReviewSample(): string {
  type Row = { id: number; batch: string; score: number; problem: boolean; alert: boolean };
  const rows: Row[] = buildDemoCsv()
    .split('\n')
    .slice(1)
    .map((line) => {
      const [id, batch, score, problem, alert] = line.split(',');
      return {
        id: Number(id),
        batch,
        score: Number(score),
        problem: problem === '是',
        alert: alert === '是',
      };
    });
  const count = (predicate: (row: Row) => boolean) => rows.filter(predicate).length;
  const totalProblems = count((row) => row.problem);
  const baseAlerts = count((row) => row.alert);
  const baseHits = count((row) => row.alert && row.problem);
  const baseFalse = count((row) => row.alert && !row.problem);
  const baseMissed = count((row) => !row.alert && row.problem);
  const nextAlerts = count((row) => row.score >= 4);
  const nextHits = count((row) => row.score >= 4 && row.problem);
  const nextFalse = count((row) => row.score >= 4 && !row.problem);
  const nextMissed = count((row) => row.score < 4 && row.problem);
  const hitRow = rows.find((row) => row.alert && row.problem)!;
  const falseRow = rows.find((row) => row.alert && !row.problem)!;
  const missedRow = rows.find((row) => !row.alert && row.problem)!;
  return `# 复盘记录样张

这份样张把《筛查规则复盘笔记》的口径、《错题复盘三步法》的动作和《抽检记录_100条》里的原始记录放在一起，演示一条复盘记录怎样从写下来到复核。所有名称与数字均为原创合成的演示内容。

## 一、原始记录摘录

- 命中样例：编号 ${hitRow.id}（${hitRow.batch}批，风险分 ${hitRow.score}，真实问题 是，规则提醒 是）。规则先开口，复核确认确有真实问题。
- 误报样例：编号 ${falseRow.id}（${falseRow.batch}批，风险分 待核，真实问题 否，规则提醒 是）。提醒了，但复核确认没有问题，只记误报；待核处见随附勘误。
- 漏提醒样例：编号 ${missedRow.id}（${missedRow.batch}批，风险分 ${missedRow.score}，真实问题 是，规则提醒 否）。复核确认有问题，规则却没有开口。

原文出处：《抽检记录_100条》编号 ${hitRow.id}、编号 ${falseRow.id}、编号 ${missedRow.id} 行；口径定义见《筛查规则复盘笔记》第二节。

## 二、按三步法复盘一条记录

以编号 ${missedRow.id} 的漏提醒为例，按《错题复盘三步法》写下三栏：

1. 原来的错法：只看到风险分 ${missedRow.score}，默认它不是问题，没有回到记录本身核对。
2. 对应的原文出处：《筛查规则复盘笔记》把“漏提醒”定义为复核确认有真实问题、规则却没有提醒；《抽检记录_100条》编号 ${missedRow.id} 的真实问题为“是”、规则提醒为“否”。
3. 换一道题的结果：把条件改成“风险分达到 4 才提醒”，编号 ${missedRow.id} 仍不会被提醒，但需要重新核对门槛与批次分布，而不是只改这一个结论。

## 三、把基准值和推演值并排写清

原始记录基准（风险分 ≥ 3 才提醒）：提醒 ${baseAlerts} 条，命中 ${baseHits} 条，误报 ${baseFalse} 条，漏提醒 ${baseMissed} 条；命中率为 ${baseHits}/${baseAlerts}，召回率为 ${baseHits}/${totalProblems}。若真实问题总数为 0，召回率必须写成“条件未定义”，不能写成 0%。

假设推演值（只把门槛改成风险分 ≥ 4，其余记录不变）：提醒 ${nextAlerts} 条，命中 ${nextHits} 条，误报 ${nextFalse} 条，漏提醒 ${nextMissed} 条；命中率为 ${nextHits}/${nextAlerts}，召回率为 ${nextHits}/${totalProblems}。

推演值要单独存放，不能改写原始记录；想回到起点，按“复原”回到原记录基准。

## 四、留给下一次翻开的检查项

- 口径是否先写清：命中率的分母是提醒总数，召回率的分母是真实问题总数。
- 分布是否看过：别只记总数，要看漏提醒与误报分别落在哪些记录上。
- 变更是否只动一个条件：一次只改门槛，推演值与基准值并排核对。
`;
}

export function getDemoSeeds(): DemoSeed[] {
  return [
    { key: 'demo-note', title: '筛查规则复盘笔记', type: 'md', text: SAMPLING_NOTE_MD },
    { key: 'demo-rework', title: '错题复盘三步法', type: 'txt', text: REWORK_TXT },
    { key: 'demo-grid', title: '抽检记录_100条', type: 'csv', text: buildDemoCsv() },
    { key: 'demo-review', title: '复盘记录样张', type: 'md', text: buildReviewSample() },
  ];
}
