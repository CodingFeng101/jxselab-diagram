"""Measure draw.io text and connectors in the local CanvasAnvil viewer."""
import json
import sys

from playwright.sync_api import sync_playwright

viewer = sys.argv[1]
measure = r"""
xml => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const {graph} = new GraphViewer(host, mxUtils.parseXml(xml).documentElement,
    {border: 12, zoom: 1, resize: true, highlight: 'none'});
  const states = Object.values(graph.model.cells).map(c => graph.view.getState(c)).filter(Boolean);
  const heights = Object.create(null), widths = Object.create(null), orphans = [], clipped = [], crossings = [];
  const labels = [], bounds = Object.create(null);
  let rows = 0;
  for (const s of states) {
    const b = s.text?.boundingBox;
    if (!s.cell.vertex || !b) continue;
    const id = s.cell.id;
    heights[id] = Math.ceil(b.height);
    if (b.x < s.x-2 || b.y < s.y-2 || b.x+b.width > s.x+s.width+2 || b.y+b.height > s.y+s.height+2) clipped.push(id);
    const tops = new Set();
    let left = Infinity, right = -Infinity;
    const walker = document.createTreeWalker(s.text.node, NodeFilter.SHOW_TEXT);
    const range = new Range();
    for (let node; (node = walker.nextNode());) {
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter(r => r.width);
      for (const r of rects) {
        labels.push({id, r});
        tops.add(Math.round(r.top));
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
      }
      // Only a soft wrap inside one text run counts. A separate subtitle is intentional.
      if (rects.length < 2 || !/[一-鿿]/.test(node.data)) continue;
      const last = rects.at(-1);
      const fs = parseFloat(getComputedStyle(node.parentElement).fontSize);
      if (last.top > rects[0].top + fs/2 && last.width <= fs * (/[。，、；！？]$/.test(node.data) ? 3 : 2) + 0.5) {
        orphans.push([id, node.data]);
      }
    }
    if (right > left) {
      widths[id] = Math.ceil(right - left);
      bounds[id] = {left: left - s.x, right: right - s.x, bottom: b.y + b.height - s.y};
    }
    rows += tops.size;
  }
  for (const s of states.filter(s => s.cell.edge)) {
    const points = s.absolutePoints || [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i-1], b = points[i];
      if (!a || !b) continue;
      for (const {id, r} of labels) {
        // Clip the segment to the actual run, including diagonal connectors.
        let lo = 0, hi = 1;
        for (const [x, y, left, right] of [[a.x,b.x,r.left,r.right],[a.y,b.y,r.top,r.bottom]]) {
          if (x === y) {
            if (x <= left || x >= right) hi = -1;
          } else {
            const u = (left-x)/(y-x), v = (right-x)/(y-x);
            lo = Math.max(lo, Math.min(u,v));
            hi = Math.min(hi, Math.max(u,v));
          }
        }
        if (lo < hi) crossings.push([s.cell.id, id]);
      }
    }
  }
  graph.destroy();
  return {heights, widths, bounds, rows, orphans, clipped, crossings};
}
"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page()
    page.route("**/*", lambda route: route.abort())
    page.set_content('<body style="margin:0"></body>')
    page.add_script_tag(path=viewer)
    for line in sys.stdin:
        result = [page.evaluate(measure, xml) for xml in json.loads(line)]
        print(json.dumps(result), flush=True)
    browser.close()
