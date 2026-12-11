# jxselab-diagram

江西智能软件工程团队(JXSE Lab)的画图 skill:draw.io 实时编辑器 + 团队统一风格。
流程图、架构图、宣传长图、表格都按同一套风格出图;画新图前先问横向还是纵向。

使用:把本仓库整个文件夹放进 Agent 的 skills 目录,需要 Node 20+。入口见 `SKILL.md`。

- `references/styles/jxselab.md`:团队风格(配色、字号、节点/连线、页面组件、规则)
- `references/styles/examples/`:样例(宣传页、流程图)
- `assets/`:团队 logo(标准版 / 深色底版)
- `runtime/`:编辑器与排版算法(打包自 CanvasAnvil)
