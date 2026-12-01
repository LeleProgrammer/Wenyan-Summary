# 文言研习

面向新高考全国Ⅰ卷的古诗文研习网站。背诵主目录收录必修文言文 10 篇、选择性必修文言文 10 篇和诗词曲 40 首。初中课文用于补充词义、通假和句式例证。

- **必背篇目**提供原文与译文分段对读。悬停、键盘聚焦或点击有下划线的词语，可对照译词或查阅释义。
- **虚词、实词、通假、句式**支持按词、义项或例句搜索。通假默认显示前四例，有更多实例时可展开。
- **复习**可选栏目、篇目、题型和题量。支持单选题、接上句、接下句与原创理解性默写。每题提交后显示参考答案、解释（如有）和出处。答题报告可下载为文本。

## 本地运行

```sh
python -m http.server 8000
node scripts/check.mjs
```

访问 `http://localhost:8000`。校验脚本需要 Node.js 22 或更新版本。网站为静态应用，运行时只读取同源资料。

## 数据和部署

| 路径 | 用途 |
| --- | --- |
| `data/corpus/passages.json` | 原文、作者和课标目录分组 |
| `data/reading/prose.txt`、`verse.txt` | 段首定位、原创译文与词语对照 |
| `data/reading/prompts.txt` | 原创理解性默写题及分空答案 |
| `data/knowledge/` | 按义项组织的解释和例证 |
| `.github/workflows/pages.yml` | 每次推送到 `main` 后校验并发布 GitHub Pages |

工作流使用 **GitHub Actions** 作为 GitHub Pages 发布源，也可以手动运行。

译注数据每段一行，格式为 `段首原文|译文|原词=译文片段~释义;下一词=译文片段`。释义省略时采用译文片段。知识数据以 `# 词条名称|总提示` 开头，下接 `义项|说明|例句@篇名|下一例句`。能在必背原文中定位的例句可省略篇名。理解性默写以 `篇目编号|题干|第一空|第二空` 录入。题库核对忽略空格及标点，保留字形差异。

篇目分组以课标附录和新高考 60 篇口径为依据。全国卷开放性默写也可能涉及其他符合题意的名句。字词和句式例句的目标数量按义项核对，较少见的用法目前保留已收录的例证。 [普通高中语文课程标准](https://www.pep.com.cn/xw/zt/rjwy/gzkb2020/202205/P020220517522412911080.pdf#page=62) · [新高考过渡时期语文学科背诵篇目说明](https://zh.wikisource.org/zh-hans/新高考过渡时期语文学科背诵篇目说明) · [常见 18 个虚词目录](https://www.xfjyzx.net/xfonline/portlet/dcdetailinfo.view?wf_ID=166&wt_ID=21785) · [常见 120 个实词目录](https://gaokao.eol.cn/zhidao/yw/201301/t20130125_897578.shtml)

## 许可证

本项目的代码与原创材料采用 [AGPL-3.0-only](./LICENSE)。

古代作品原文属于公版。本站使用的原文数据整理自 Clover Yan 的 `gaokao-poetry`，增加了目录分组、版本校订及部分序文，作为独立数据集沿用 CC BY-SA 4.0。 [上游版本](https://github.com/clover-tree/gaokao-poetry/tree/5cef6a07cdb125e6adf7e3cb1ef08012c1f85240) · [CC BY-SA 4.0 许可证](./data/corpus/LICENSE-CC-BY-SA-4.0)

随站点分发的 Wenyan Rare Han 字体取自 LXGW WenKai TC Regular 1.530，以 FontTools 截取 U+2AA58、U+2AB62、U+2B413 并重命名，包含 WOFF2 和 WOFF 格式。字形基于 The LXGW WenKai Project Authors 和 The Klee Project Authors 的作品，沿用 SIL OFL 1.1。 [字体来源](https://github.com/lxgw/LxgwWenkaiTC/tree/dd9464779864a7d3efa7626498b9a39fa880097a) · [字体许可证](./fonts/OFL.txt)
