# InfographicSkill

独立项目:在 draw.io 画图 skill(`infographic-skill/`,复制自 CanvasAnvil)之上,加入团队审美风格层,
用来生成风格统一的图解宣传图(横版 / 竖版均可)。

- `infographic-skill/`   复制自 CanvasAnvil/skill/diagram-skill,在此独立演进,不回写 CanvasAnvil
- `reference-images/` 风格标准:老师给的 docx 里的 5 张图(image7–11.png)

计划:`infographic-skill/references/styles/<风格名>.md` 一份风格一个文件(令牌 + 组件样式 + 规则 + 样例),
并新增 `scripts/check-style.mjs` 做风格检查。
