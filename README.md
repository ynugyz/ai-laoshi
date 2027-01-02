# 艾老师（Teacher Ai）

**看懂了，一做就错？**

把一门课蒸馏成一位老师。桌面宽屏默认三栏（窄屏自动收成抽屉）：左边是讲义与笔记，中间是导师带练，右边是问答区（不填 Key 时提供本地原文检索，填入自有 Key 可随时问 AI）。

![艾老师 15 秒演示：答错后追问思路，再换一道验证](docs/assets/demo-15s.gif)

<p align="center">
  <a href="https://ailaoshi.org/">
    <img src="https://img.shields.io/badge/%E7%82%B9%E5%BC%80%E5%B0%B1%E8%83%BD%E7%94%A8-%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-2B62D0?style=for-the-badge" alt="点开就能用 · 在线体验" height="44" />
  </a>
</p>

> 在线入口：[https://ailaoshi.org/](https://ailaoshi.org/) ｜ [English README](./README.en.md)

## 它做什么

1. **例题导学与母题作答**。选完章节默认先过例题导学（第 3 屏「做题前先问自己」只列自查追问，不列错因名以避免做题前泄题）和公式总结卡，也可以在首屏点「这类我会，直接做」跳到母题，或在章节页选「只练题」目标直接开做（带练时桌面左栏讲义默认展开，翻看会记为借助资料；需要彻底遮挡讲义可使用独立的「闭卷自测」）。填空题接受预设等价写法，数值题接受分数、小数和百分数。
2. **答错先追问思路，重试期间不剧透错因答案**。在 3 次试错机会内填错不直接展开完整解法，也隐藏容易露答案的具体错因解析（只有 1 步题解的单选题在重试期间亦不开放「看第 1 步怎么列」），而是先弹出「你刚才是怎么想的？」反思框——命中 614 条预置陷阱时触发对应教案错因追问，未命中时给出通用追问，提交后回显并保存在本机。
3. **过关判定与换题验证**。母题独立答对即记本节已过；连错 3 次用完机会标为「今天不稳」；借助提示或题解才答对会提示「答对了 · 看着会 · 下次独立试试」，不会直接记为独立掌握。答对或用完机会后展示完整解法与「刚才踩中的错因」复盘，并可点「换一道验证」做变式题检验掌握情况。

这个项目开源的是「教室」（网页使用端与课程包造课工具链，MIT 许可），同时仓库自带 13 个基础课程包（CC-BY-4.0 许可）。经过反复精校的课程包可以闭源独立维护，两边共用同一套开放的 `ai-laoshi-pack` v2 课程包格式。

## 先把边界说清楚

- **每门课目前只做了 1 个核心章节（概率论做了两章）**。仓库里有 12 门课、13 个课程包：高等数学、线性代数、概率论（第一、二章）、数据结构（树与二叉树）、计算机网络（传输层）、操作系统（进程与线程）、微观经济学、会计学、公司金融、机器学习、离散数学、大学物理。合计 71 节、426 道题，且并非全为各科第一章，离完整一门课还有距离。
- **大纲是自编的，还没对照国内高校**。每门课的章节按学科通行内容自编，尚未按国内高校公开教学大纲和官方考试大纲校对过，所以覆盖范围可能和你们学校考的不完全一样。
- **错因还没有经过真实学生数据检验**。13 个课程包里的 163 条错因（配套 614 条陷阱）全部由 AI 批量编写（状态均为 `pending`），需要靠真实做题反馈去修订和淘汰。
- **测试范围有限**。目前只在桌面和手机模拟的 Chrome 上测过，实体手机和 Safari 尚未系统测试。
- **核心带练不用填模型 Key**。讲义阅读、做题、判分、错因反馈、追问和换题练手全部在浏览器本地运行。模型 Key 是可选项，用于右侧自由问答以及错因反思后可选的「让模型再问一句」（当前支持 DeepSeek 和 OpenAI，整段返回；不填 Key 时右侧提供本地原文检索）。
- **没有后端，数据只留在本机**。这是一个纯静态前端站点，不设账号，不采集数据（静态托管方仅接收加载页面所必需的请求）。你填写的 Key 和学习记录只保存在当前浏览器本地（不是加密保险库，建议不要在共享设备上保存 Key；清除浏览器数据会丢失本地进度）。在「设置 → 隐私」里可以随时清除密钥或导出当前课程的本地错题统计（导出文件会按原文包含已提交的反思自述，不含答题格原值、笔记或密钥）。

## 把你们学校这门课做成课程包，署你的名

一门课做进一份单文件 JSON，过掉校验就能直接拖进艾老师本地开练。课程包里保留 `authors` 和 `contributors` 元数据署名；目前导入预览与列表视图会展示 `authors`（首页卡片与 `contributors` 的前端展示仍在待办中）。

想把你学过的硬核课程做成开放课程包，或者帮忙修代码和补题，请直接看：

- [贡献指南（CONTRIBUTING.md）](./CONTRIBUTING.md)
- [新手可领任务](https://github.com/ynugyz/ai-laoshi/labels/good%20first%20issue)
- [课程包格式 v2 全文](./docs/pack-format-v2.md)

## 本地运行

需要 Node.js（推荐 Node 24 / npm 11）。运行浏览器测试需要本机安装 Chrome 或 Chromium。

```sh
git clone https://github.com/ynugyz/ai-laoshi.git
cd ai-laoshi
npm ci --ignore-scripts --no-audit --no-fund

# 校验 packs/ 下的课程包并启动开发服务器（默认监听 127.0.0.1）
npm run dev
```

构建静态产物并在本机预览（不要用 `file://` 直接双击打开 `dist/index.html`）：

```sh
npm run build
python3 -m http.server 8090 --bind 127.0.0.1 --directory dist
# 或者使用 Vite 预览
npm run preview
```

常用校验与测试命令：

```sh
# 只校验课程包格式、许可门禁和数值验算（不写文件）
npm run validate-pack

# TypeScript 类型检查
npm run typecheck

# 公开版单元测试（课程包转换、填空等价、隐私边界、错因追问、首用流程、做题页修复与重试期防剧透回归）
npm test

# 亮暗双主题配色对比度检查
npm run check:contrast

# 浏览器端到端回归（含根路径、子路径、填空等价）
npm run test:browser

# 串联构建、单测、浏览器回归、追问回归与首用回归
npm run verify
```

## 目录结构

```text
.
├── packs/                 # ai-laoshi-pack v2 课程包源 JSON（共 13 个课程包）
│   └── prob-ch01-events-probability.ptpack.json  # 示例，含其余 12 个课程包
├── public/packs/          # 构建脚本生成的静态课包（.ai-laoshi.json）与目录索引（index.json）
├── scripts/
│   ├── build-ptpacks.mjs  # 批量校验 packs/ 并输出到 public/packs/
│   └── ptpack2.mjs        # 单文件 v2 课程包转换与回读脚本
├── src/
│   ├── App.tsx            # 应用主入口与三栏布局编排
│   ├── components/        # 讲义阅读、导师带练、课程目录筛选、问答与笔记组件
│   ├── lib/               # 课程包校验/转换（ptpack.ts）、判分（numeric.ts/cloze.ts）、追问与隐私（reflect.ts/modelLocal.ts）
│   ├── state/             # 前端状态管理（XunyeContext.tsx）
│   └── styles/            # 样式与响应式规则（含 xunye-style.css）
├── tests/
│   ├── public/            # 公开版单元与浏览器回归测试（npm test / npm run test:browser）
│   └── check-contrast.mjs # 对比度检查脚本
├── index.html
├── package.json
└── vite.config.ts
```

## 许可证

- **课程包**：`packs/` 下全部 12 门课、共 13 个课程包采用 `CC-BY-4.0` 许可，大纲为自编通行章节，转载与修改须保留署名并说明改动。
- **社区课程包门禁**：合入本仓库的课程包仅接受允许再分发的开放许可（`MIT`、`CC-BY-4.0`、`CC0-1.0`、`Apache-2.0`），大纲来源同样不接受含 `NC` 或 `SA` 限制的内容。
- **项目源码**：MIT，见仓库根目录的 [LICENSE](./LICENSE)。
