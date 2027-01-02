# 贡献指南（CONTRIBUTING）

欢迎给艾老师（`ai-laoshi`）贡献课程包、修复界面问题、补充校验规则或完善文档。

这份文档只写仓库里真正跑得通的规范和命令。

## 一、如何新增一门课程包

课程包是一份纯数据 JSON 文件，遵循 `ai-laoshi-pack` v2 格式。合格标准只有一条：换一位老师照着这份包，能把这门课完整上下来。

### 1. 文件放哪里

1. 在 `packs/` 目录下新增一个单文件 JSON，例如：
   ```text
   packs/<course-id>.ptpack.json
   ```
   `packs/` 目录只接受 `.json` 文件，且不允许不同课包的 `meta.id` 重复。
2. 已有示例可以直接参考：
   - 完整示范课：`packs/prob-ch01-events-probability.ptpack.json`
   - 最小合成样例：`tests/public/fixtures/gallery-cost.ptpack.json`
3. 改完或新增之后，运行 `npm run build`（或 `npm run dev`），构建脚本 `scripts/build-ptpacks.mjs` 会自动把 `packs/` 下的 v2 源文件转换为静态课包并写入 `public/packs/<course-id>.ai-laoshi.json` 与 `public/packs/index.json`。
4. **更新或删除注意**：
   - 更新已有课包时，同 `meta.id` 必须提高 `meta.version`（正整数）。
   - 删除或重命名 `packs/` 里的文件后，如果构建器提示 `静态目录仍有未登记文件`，请手动删除 `public/packs/` 里对应的旧生成文件，再重新构建。

### 2. 必填结构与字段

顶层字段严格白名单校验（出现未知字段会直接报错），只允许以下 6 个键：

```json
{
  "format": "ai-laoshi-pack",
  "version": 2,
  "meta": {},
  "lecture": { "sections": [] },
  "coach": {},
  "items": []
}
```

#### `meta`（课程元数据）

- `id`：唯一标识，匹配 `^[a-z0-9][a-z0-9_.-]{0,90}$`
- `title`：课程名，不超过 60 字
- `version`：正整数，从 1 起
- `license`：见下方「许可门禁」
- `authors`：非空字符串数组（署名）
- `contributors`：字符串数组（可为空数组 `[]`）
- `kind`：`"concept"`（概念型）或 `"calculation"`（计算型）
- `course`：`{ school, code, textbook, assessment, term }`，其中 `assessment` 只能是 `"closed"`、`"open"`、`"calculator_banned"` 之一
- `audience`：`{ target_score, hours }`
- `syllabus`：`{ source, url, license, items: [{ id, title }] }`

#### `lecture`（左栏讲义，严禁出现对学生说话的口语）

- `sections`：1 到 50 节，每节包含 `id`、`title`、`syllabus_ref`、`blocks`。
- `syllabus_ref` 必须命中 `meta.syllabus.items` 中的某一条，且大纲每一条至少被一个 section 覆盖。
- `blocks` 只允许 8 种块类型：`chapter_header`、`section_header`、`key_point`、`definition`、`table`、`diagram`、`formula`、`example`。
- 每节至少包含 1 个 `example` 块；每个 `formula` 必须有 `meaning`（一句话说清它在干什么）；`table` 的每行单元格数必须和 `headers` 一致。

#### `coach`（中栏导师带练，按 section `id` 映射）

每个 section 对应一条对象，必填字段：

- `say`：导师开场口语，带原文依据（只允许出现在 `coach`，不会混进左栏 `lecture`）
- `misconceptions`：非空数组，每条含 `wrong_idea`、`detect`、`ask`、`mastered_when`、`evidence`（`"pending"` 或 `"blind"`；未经过真实学生盲做统计的必须填 `"pending"`）
- `pass_criteria`：必须严格为 `{ "closed_book": true, "no_hint": true, "transfer": true }`，不可放宽
- `must_know`：布尔值
- `prereq`：先修 section `id` 数组（不允许出现先修环路）
- `review_days`：正整数数组，例如 `[1, 3, 7]`

#### `items`（题目与变式）

每道题必须包含：`id`、`section`、`level`、`kind`、`stem`、`options`、`params`、`answers`、`solution`、`traps`、`hint`、`source_quote`、`verify`、`rubric`。

- `level`：`0`（母题）/ `1`（换个数）/ `2`（倒着问）/ `3`（合起来考）。
  - 每节至少 1 道 `level: 0` 母题和 1 道 `level >= 1` 变式。
  - 若 `meta.kind === "calculation"`，每节针对每道母题都必须补齐 `level` 1、2、3 三个层次的变式。
- `kind`：`"single"` | `"cloze"` | `"numeric"` | `"multi"` | `"open"`。
  - `single`：`options` 必填，2 到 8 项且不可重复，**不得带 `A.`/`B.` 等字母前缀**，**选项不得嵌在 `stem` 里**，`answers[0]` 必须是某一条选项的原文（不能只写字母）。
  - `cloze`：`answers` 列出所有可接受的等价写法（1 到 64 条），命中任一条即算对；按判分归一化（NFKC、去空白、去句末标点、转小写）后不得重复。
  - `multi`：至少 2 个空，每个空一个答案，不能只留最后一个空，答案中不得含 `|`。
  - `numeric`：单个明确数值，判分接受等价的小数、整分数、百分数。
  - `open`：`rubric` 必填，列出评分要点。
- `verify`：每个数值答案格（`numeric` 题或全数值 `multi` 题）必须有且只有一个验算式。校验器（`src/lib/ptpack.ts` 中的 `verifyNumber`）采用**受限算式解析器**（支持 `+ - * / **`、`comb(n, k)`、`Fraction(a, b)`、`Rational(a, b)` 和特定形式的 `range` 搜索），**绝不执行任意 Python 代码**。
- `traps`：每条含 `{ value, wrong_idea, why, slot? }`，`wrong_idea` 必须精确匹配本节 `coach.misconceptions` 中的某一条。同一作用空位内不允许重复的 `value`（含数值与 NFKC/空白等价；`slot` 省略时作用于所有空位），不同 `slot` 可共用 `value`。本节 `coach.misconceptions` 非空（`length > 0`）时，非 `open` 的 `level: 0` 母题至少有 1 条 `traps`；本节 `misconceptions` 为空数组时允许该节题目不带 `traps`。
- `source_quote`：必须能定位到本节 `lecture` 中的块编号（如 `[sec-1-1-f1]`）或正文原文。
- `solution`：数组，每步含 `{ step, why }`；`hint` 每题必填。

### 3. 许可与隐私门禁（硬门槛，不过不收）

1. **课程包许可**：`meta.license` 只能是 `MIT`、`CC-BY-4.0`、`CC0-1.0`、`Apache-2.0` 之一。
2. **大纲来源许可**：`meta.syllabus.license` 必须同样属于上述四种许可，或写 `"自编"` 且 `meta.syllabus.source` 以 `"自编"` 开头。
3. **严拒限制性协议与闭源素材**：
   - 任何含 `NC`（非商业性使用）或 `SA`（相同方式共享）约束的来源一律拒收，确保开放课包与精校课包可以并存。
   - `syllabus.source`、`syllabus.url`、`source_quote` 严禁指向闭源教材、各校原卷、付费题库、内部题库或保留所有权利的材料。
4. **零个人信息**：包内除 `meta.authors` / `meta.contributors` 署名外，严禁出现邮箱、手机号、身份证/学号、本地路径（如 `Users/`、`home/`、盘符）、API 密钥前缀（`sk-`）、HTML 脚本标签或 Base64 嵌入内容。正则无法代替人工核权，提交前请自行二次核查。

### 4. 校验与转换命令

```sh
# 1. 校验 packs/ 下全部课程包（不改动 public/packs/）
npm run validate-pack

# 2. 单独转换并回读某一份课包（目标文件若已存在不会覆盖）
node scripts/ptpack2.mjs packs/<course-id>.ptpack.json .tmp/<course-id>.ai-laoshi.json

# 3. 完整构建，生成 public/packs/ 产物与 dist/
npm run build
```

## 二、如何跑测试

安装依赖（Node 24 / npm 11）：

```sh
npm ci --ignore-scripts --no-audit --no-fund
```

按改动范围运行对应检查：

```sh
# TypeScript 类型检查
npm run typecheck

# 公开版单元测试（tests/public/*.test.mjs：pack / cloze / privacy / reflect）
npm test

# 亮暗双主题配色对比度检查（改样式或配色时必跑）
npm run check:contrast

# 浏览器端到端回归（需本机有 Chrome/Chromium，覆盖根路径、子路径与填空等价）
npm run test:browser

# 错因追问浏览器回归
npm run test:reflection

# 一次性跑完全套公开版验证
npm run verify
```

说明：浏览器测试会在 `.tmp/` 目录下产出截图与日志，`.tmp/` 不提交进版本库。

## 三、PR 规则

1. **24 小时内给第一次回应**：维护者会在收到 PR 后的 24 小时内给出首次反馈（确认范围、指出问题或给出审阅意见）。
2. **明确结论，不拖着不回**：所有外部 PR 只有两种结局，要么合入主干，要么给出明确的拒绝理由（例如许可不合规、大纲或算式核验不过、超出当前范围等）。
3. **一次只做一件事**：课程包内容改动和前端代码改动尽量拆成独立 PR，方便审阅和回滚。
4. **提交前自查**：
   - 使用仓库的 PR 模板（`PULL_REQUEST_TEMPLATE.md`）写清改动类型、影响的课包和运行过的命令。
   - 确认没有把 `.tmp/`、本地测试密钥或个人隐私信息带进提交。
   - 如果改动了 `packs/`，请同时确保 `npm run validate-pack`、`npm run build` 和 `npm test` 全绿。
