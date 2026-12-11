"""Generate samples/partners.drawio: the '9家企业，8类场景' page in jxselab style."""
from pathlib import Path
from xml.sax.saxutils import escape

NAVY, TEAL, SOFT, CARD, INK, INK2, LINE = "#12324A", "#0F7C80", "#DCEFEF", "#EEF4F8", "#1A1A1A", "#4A4A4A", "#C9D6DF"
FONT = "fontFamily=Microsoft YaHei;"
W, M = 1200, 25
cells, n = [], [1]


def box(x, y, w, h, text, style):
    n[0] += 1
    cells.append(
        f'<mxCell id="c{n[0]}" value="{escape(text, {chr(34): "&quot;"})}" style="{FONT}html=1;whiteSpace=wrap;{style}" '
        f'vertex="1" parent="1"><mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')


def t(s, size, color, bold=False):
    b = "font-weight:bold;" if bold else ""
    return f'<span style="font-size:{size}px;color:{color};{b}">{s}</span>'


y = M
# header bar
box(M, y, W - 2 * M, 130, t("9家企业，8类场景，形成产业实践基础", 36, "#FFFFFF", True) +
    '<div style="margin-top:10px">' + t("应用证明、结题交付与正式应用，提供可核验的实践依据", 20, "#D5E3EC") + "</div>",
    f"rounded=1;arcSize=12;fillColor={NAVY};strokeColor=none;align=center;verticalAlign=middle;")
import base64
logo = base64.b64encode((Path(__file__).parent.parent / "jxselab-diagram/assets/logo-on-dark.png").read_bytes()).decode()
box(M + 22, y + 17, 96, 96, "", f"shape=image;image=data:image/png,{logo};aspect=fixed;imageAspect=1;")
y += 130 + 30

# KPI strip
kpis = [("9 家", "合作企业"), ("8 类", "应用场景"), ("6000 万元", "具身智能合作协议 2026—2036"), ("300 万元", "智慧水务技术开发合同")]
kw = (W - 2 * M - 3 * 20) / 4
for i, (num, lab) in enumerate(kpis):
    box(M + i * (kw + 20), y, kw, 120, t(num, 40, TEAL, True) + "<br>" + t(lab, 17, INK2),
        f"rounded=1;arcSize=8;fillColor={CARD};strokeColor=none;align=center;verticalAlign=middle;")
y += 120 + 30

# table
cols = [("场景", 150), ("合作企业", 310), ("合作内容", 290), ("进展", 190), ("合同金额", 210)]
rows = [
    ("01 智慧水务", "三川智慧科技股份有限公司", "水费异常分析<br>商业选址辅助", "取得企业应用证明", "300万元<br>" + t("另：三川国德 1.2万元", 15, INK2)),
    ("02 化工业务", "江西晶安高科技股份有限公司", "采购合同审核<br>招标数据汇总分析", "取得技术应用证明", "技术开发 30万元<br>专利许可 5万元"),
    ("03 工业质检", "中节能晶和照明（江西）有限公司", "量产产品质检 ADC 数据<br>离散性优化算法开发", "已结题，完成算法交付", "4.7万元"),
    ("04 教育资源", "江西电信信息产业有限公司", "人人通 APP 学习平台<br>课程资源推荐智能体", "已正式应用<br>取得应用证明", "5.7万元"),
    ("05 材料审核", "杭州学富五车汽车咨询服务有限公司", "材料审核提效<br>模型优化探研", "已结题", "10万元"),
    ("06 营销运营", "江西省众灿互动科技股份有限公司", "Zodiac 营销运营 AI 智能体<br>及相关技术成果转化", "专利实施许可", "许可 50万元<br>API 编排许可 4万元"),
    ("07 招投标", "江西润通信息技术有限公司", "AI 投标全流程智能体系统", "已签订委托研发合同", "3万元"),
    ("08 具身智能", "智元求索（江西）科技有限公司", "机器人技术研发<br>与成果转化", "研发合作，分步落实", "6000万元<br>" + t("2026—2036 合作协议", 15, INK2)),
]
hh, rh = 56, 84
x = M
for name, w in cols:
    al = "right;spacingRight=20" if name == "合同金额" else "left;spacingLeft=20"
    box(x, y, w, hh, t(name, 18, NAVY, True), f"rounded=0;fillColor={SOFT};strokeColor=none;align={al};verticalAlign=middle;")
    x += w
y += hh
for r, row in enumerate(rows):
    x = M
    fill = "#FFFFFF" if r % 2 == 0 else CARD
    for c, ((name, w), val) in enumerate(zip(cols, row)):
        st = f"rounded=0;fillColor={fill};strokeColor=none;verticalAlign=middle;"
        if c == 0:
            num, scene = val.split(" ", 1)
            box(x, y, w, rh, t(num, 18, TEAL, True) + "&nbsp;&nbsp;" + t(scene, 19, INK, True), st + "align=left;spacingLeft=20;")
        elif c == 3:
            box(x, y, w, rh, "", st)
            box(x + 14, y + 14, w - 28, rh - 28, t(val, 16, TEAL, True),
                f"rounded=1;arcSize=20;fillColor={SOFT};strokeColor=none;align=center;verticalAlign=middle;")
        elif c == 4:
            box(x, y, w, rh, t(val, 19, INK, True), st + "align=right;spacingRight=20;")
        else:
            box(x, y, w, rh, t(val, 17, INK), st + "align=left;spacingLeft=20;")
        x += w
    y += rh
y += 30

# closing bar
box(M, y, W - 2 * M, 170, t("产品化与展示拓展合作渠道", 28, "#FFFFFF", True) + "<br><br>" +
    t("“零幻觉AI算力盒子”获江西省第二届高层次人才创新创业大赛电子信息专题赛创客组三等奖；<br>"
      "平台成果在中国国际高新技术成果交易会展示。应用构建全过程的无人化成效，仍需通过后续评测进一步验证。", 17, "#D5E3EC"),
    f"rounded=1;arcSize=10;fillColor={NAVY};strokeColor=none;align=center;verticalAlign=middle;spacing=20;")
y += 170 + M

xml = ('<mxGraphModel dx="0" dy="0" grid="0" gridSize="10" guides="1" page="1" pageWidth="%d" pageHeight="%d" '
       'background="#FFFFFF"><root><mxCell id="0"/><mxCell id="1" parent="0"/>%s</root></mxGraphModel>') % (W, y, "".join(cells))
out = Path(__file__).parent.parent / "jxselab-diagram/references/styles/examples/promo-table-page.drawio"
out.write_text(xml, encoding="utf-8")
print(out, "height", y, "cells", len(cells))
