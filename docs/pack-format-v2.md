# 艾老师课程包格式 v2（`format: "ai-laoshi-pack"`, `version: 2`）

2027-01-01 定稿。一份包 = 一位老师的教案。合格线只有一条：换个老师照着这个包，能把这门课上下来。

包是纯数据，与界面无关。网页版、DSH 插件、未来的别的宿主都读同一份。

## 0. 四个部分

| 部分 | 是什么 | 谁用 |
|---|---|---|
| `meta` | 这门课是谁、给谁、按什么大纲 | 目录筛选 |
| `lecture` | 左边讲义：查的时候看 | 左栏 |
| `coach` | 中间导师说的话和判定标准 | 中栏带练 |
| `items` | 题目：母题、变式、错因、题解 | 中栏做题 |

老师说的话只出现在 `coach`，`lecture` 里一句都不许有。

## 1. `meta`

```
id            包的唯一标识
title         课程名
version       整数，从 1 起
license       必须允许再分发（MIT / CC-BY-4.0 等）
authors       署名
contributors  贡献者署名列表
kind          "concept" | "calculation"   决定讲义用讲义式还是演算式
course        { school, code, textbook, assessment, term }
              assessment: "closed" | "open" | "calculator_banned"
audience      { target_score, hours }    目标分数档、可用复习时间
syllabus      { source, url, license, items: [ { id, title } ] }
```

`syllabus` 是合格线的尺子：包里每个 section 必须挂在大纲某一条上，大纲每一条至少有一个 section。

`syllabus.license` 只收 CC BY、CC0、公有领域、政府公开课程标准。**NC 和 SA 一律拒收**，因为公开包要和闭源精校包并存，来源链上不能有非商用或相同方式共享的约束。条目用自己的话写。

## 2. `lecture`

```
sections: [ { id, title, syllabus_ref, blocks: [ ... ] } ]
```

块类型只有八种，取自已封板的讲义样板（V5 讲义式，块定义见 `blocks.json`）：
`chapter_header`、`section_header`、`key_point`、`definition`、`table`、`diagram`、`formula`、`example`。

硬规矩：每段不超过三句；同一句话整页只出现一次；公式后面跟一句"它说的是什么事"；不用编号徽章、标签堆、说明段；每节强调色最多一处；不许有对着学生说话的语气。

## 3. `coach`

每个 section 一份：

```
say            导师开口讲的话，口语，带原文依据
misconceptions [ { wrong_idea, detect, ask, mastered_when, evidence } ]
               wrong_idea    学生心里的错误想法
               detect        从答卷上怎么认出这个想法
               ask           一句话问到他答不上来
               mastered_when 什么时候算他真懂了
               evidence      "blind"（盲做统计过）| "pending"（待验）
pass_criteria  { closed_book: true, no_hint: true, transfer: true }   真懂三条，缺一不算
must_know      true | false      划重点
prereq         [ section id ]    学这个之前得先会什么
review_days    [ 1, 3, 7 ]       隔几天复查
```

## 4. `items`

```
items: [ {
  id, section, level, kind,
  stem, options, params, answers, solution, traps, hint, source_quote, verify, rubric
} ]
```

- `level`：0 母题原题 / 1 换个数 / 2 倒着问 / 3 合起来考。
- `kind`：`single` | `cloze` | `numeric` | `multi` | `open`。
- `options`：`single` 必填，选项单独成数组，不许嵌在 `stem` 文本里。选项里不许带 "A." "B." 这类字母前缀，字母由界面加。`answers[0]` 必须是 `options` 里某一条的原文，不许只存字母。
- `answers`：数组。`multi` 每个空一个答案，不许只留末空。`cloze` 要列出所有可接受的等价写法（"公因子"和"公因数"这类），判分时命中任一条即算对；按判分归一化后不得有重复写法。
- `solution`：`[ { step, why } ]`，每步只写做了什么和为什么。同一句话只出现一次，引用只放最后一行。
- `traps`：`[ { value, wrong_idea, why } ]`（可选 `slot` 指定 1 起始空位号，省略时作用于所有空位），对应 `coach.misconceptions` 里的错误想法。同一作用空位内 `value` 不得重复（含数值等价），不同槽位可相同；本节 `coach.misconceptions` 非空（`length > 0`）时，非 `open` 的 `level: 0` 母题至少配置 1 条；本节 `misconceptions` 为空数组时允许不带 `traps`。
- `hint`：每题必有。小题也必须有 `solution` 或 `hint`。
- `verify`：数值题的自动验算式（Python/SymPy 可执行），每个数值答案都要能复算。
- `rubric`：`open` 题的评分要点，供用户自带的模型判分。
- `params`：参数化母题的参数定义，用于生成换数变式。

## 5. `validate-pack` 校验（硬门槛，不过不收）

1. 大纲覆盖：`syllabus.items` 每条至少一个 section；每个 section 的 `syllabus_ref` 必须存在。
2. 每 section 至少 1 道 level 0 母题、1 条例题、1 条 misconception。
3. 每道母题至少 1 道 level ≥ 1 的变式；`calculation` 课至少 3 道，覆盖 1、2、3 三层。
4. 每个数值答案必须过 `verify` 复算。
5. 许可门禁：`license` 允许再分发；`syllabus.license` 属 CC BY / CC0 / 公有领域 / 政府公开标准；`syllabus.source` 和 `source_quote` 不得指向闭源教材、各校原卷、付费题库。
6. `single` 题必须有 `options` 数组，选项不得嵌在 `stem` 里。
7. 零个人信息：邮箱、真实姓名（署名除外）、本地路径一律拒收。
8. `cloze` 的 `answers` 按判分归一化后不得重复。
9. 本节 `misconceptions` 非空（`length > 0`）时，非 `open` 的 `level: 0` 母题至少有 1 条 `traps`（本节 `misconceptions` 为空数组时豁免）；同一题同一作用空位内 `traps` 的 `value` 不得重复。

## 6. 与原《艾老师》网页版对接

- 转换器 `ptpack2 → xunye-course-pack v1`：`lecture` 渲染成 `sources[].text` 加 `blocks`，`coach.say` 进 `lesson.text`，`items` 进 `drill` 和 `checks`，`meta` 进 `study`。
- 引擎改造三处：变式和错因优先读包，包里没有才回落代码里的旧表；`courseIds` 私有白名单清空；先修表和核心节表改读 `coach.prereq` 和 `must_know`。
