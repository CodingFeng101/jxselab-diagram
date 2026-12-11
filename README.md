# jxselab-diagram

江西智能软件工程团队(JXSE Lab)的画图 skill。基于 CanvasAnvil 的 diagram-skill,只多加了一层**风格约束**
(配色、字体、形状与连线样式);排版、方向、版式都不限制,沿用原 skill 的流程和排版算法。

使用:把本仓库整个文件夹放进 Agent 的 skills 目录,需要 Node 20+。入口见 `SKILL.md`。

- `references/styles/jxselab.md`:团队风格
- `references/styles/examples/`:风格样例(只看风格,不当版式模板)
- `runtime/`:编辑器与排版算法(打包自 CanvasAnvil)
