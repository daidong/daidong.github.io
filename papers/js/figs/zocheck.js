/* Interactive figures for the ZOCheck report (papers/zocheck.md).
 * Data: /papers/figs/zocheck/results.json, written by papers/scripts/export_zocheck.py
 * from the paper's own vector figures. Needs figkit.js. */
(() => {
  "use strict";
  const { svg, html, defs, shapePath, scale, axes, tabs, mountAll, reducedMotion } = FigKit;

  // Strategy -> colour family (theme variables in report.css) and marker shape.
  const STYLE = {
    log: ["plan", "circle"], sync7: ["direct", "triangle"], sync300: ["direct", "square"], sync1000: ["direct", "diamond"],
    async7: ["other", "triangle"], async300: ["other", "square"], async1000: ["other", "diamond"],
    zoDisk: ["review", "pentagon"], zoCpu: ["dsstar", "pentagon"],
  };
  const SHORT = { log: "Log only", sync7: "Sync K=7", sync300: "Sync K=300", sync1000: "Sync K=1000",
    async7: "Async K=7", async300: "Async K=300", async1000: "Async K=1000", zoDisk: "ZOCheck (disk)", zoCpu: "ZOCheck (CPU)" };
  const num = (v, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
  const secs = (v) => v >= 100 ? `${num(v)} s` : v >= 10 ? `${num(v, 1)} s` : `${num(v, 2)} s`;
  const human = (v) => v >= 3600 ? ` (${num(v / 3600, 1)} h)` : v >= 120 ? ` (${num(v / 60, 0)} min)` : "";
  const pow = (e) => e < 0 ? String(10 ** e) : e <= 3 ? num(10 ** e) : "10" + String(e).split("").map((c) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c]).join("");
  const width = (el) => Math.max(300, el.clientWidth - 34);

  function frame(el, { before } = {}) {
    const wrap = html("div", { class: "ifig-built" }, null);
    el.insertBefore(wrap, before || el.querySelector("figcaption"));
    const controls = html("div", { class: "ifig-toolbar" }, wrap);
    return { wrap, controls };
  }
  const nearest = (root, items, e, reach = 26) => {
    const r = root.getBoundingClientRect(), k = root.viewBox.baseVal.width / r.width;
    const mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
    let best = null, bd = reach * k;
    for (const it of items) { const d = Math.hypot(it.px - mx, it.py - my); if (d < bd) { bd = d; best = it.id; } }
    return best;
  };

  /* ── Trade-off: checkpoint overhead vs recovery time, per model ── */
  mountAll(".fig-tradeoff", (el, data) => {
    const { wrap, controls } = frame(el);
    const root = svg("svg", { class: "ifig-svg", role: "group", tabindex: 0,
      "aria-label": "Checkpoint overhead against recovery time for each checkpointing strategy; arrow keys step through the strategies" }, wrap);
    const readout = html("div", { class: "ifig-readout", "aria-live": "polite" }, wrap);
    const legend = html("div", { class: "ifig-legend" }, wrap);
    for (const [fam, name] of [["plan", "MeZO, log only"], ["direct", "Synchronous anchors"], ["other", "Asynchronous anchors"], ["review", "ZOCheck, host failure (from disk)"], ["dsstar", "ZOCheck, software failure (from CPU)"]])
      html("span", { class: `fam-${fam}` }, legend).innerHTML = `<span class="sw" style="background:currentColor"></span><span style="color:var(--sys-text-secondary)">${name}</span>`;
    html("div", { class: "ifig-hint" }, wrap, "Lower left is better on both counts. Point at a marker, or focus the chart and use the arrow keys. Sync and async anchors at the same K recover equally fast, so their markers share a row; lines join K = 7, 300 and 1000.");

    const ids = data.strategies.map((s) => s.id), label = Object.fromEntries(data.strategies.map((s) => [s.id, s.label]));
    let model = data.models.indexOf("Qwen3-8B"), focus = null, items = [];
    function summary(m) {
      const R = data.recovery[m], O = data.overhead[m];
      return `<b>${m}.</b> The anchor baselines move along a trade-off: checkpointing every 7 steps recovers in ${secs(R.async7)} but stalls training for ${secs(O.async7)}${human(O.async7)} even with asynchronous writes; every 1,000 steps cuts the stalls to ${secs(O.async1000)} but recovery takes ${secs(R.async1000)}. ZOCheck adds ${secs(O.zoCpu)} of logging and recovers in ${secs(R.zoCpu)} after a software failure, or ${secs(R.zoDisk)} from disk after a host failure.`;
    }
    function draw() {
      const m = data.models[model], R = data.recovery[m], O = data.overhead[m];
      const W = width(el), narrow = W < 520, H = Math.round(W * (narrow ? 0.9 : 0.58));
      const mg = { l: 62, r: narrow ? 14 : 110, t: 14, b: 46 };
      root.setAttribute("viewBox", `0 0 ${W} ${H}`);
      root.replaceChildren();
      defs(root);
      const X = scale(-1, 5, mg.l, W - mg.r), Y = scale(0.5, 4.5, H - mg.b, mg.t);   // log10 seconds
      axes(svg("g", {}, root), X, Y, { xDomain: [-1, 5], yDomain: [0.5, 4.5], xStep: 1, yStep: 1,
        xFmt: (e) => pow(e), yFmt: (e) => pow(e),
        xTitle: narrow ? "checkpoint overhead (s, log)" : "checkpoint overhead over the failure-free run (s, log)",
        yTitle: narrow ? "recovery time (s, log)" : "recovery time after a failure (s, log)" });
      // "Better" corner cue.
      svg("text", { class: "diag-label", x: X(-1) + 8, y: Y(0.5) - 8 }, root).textContent = "← better on both";
      const P = (id) => ({ id, px: X(Math.log10(O[id])), py: Y(Math.log10(R[id])) });
      items = ids.map(P);
      const at = Object.fromEntries(items.map((p) => [p.id, p]));
      for (const [fam, ks] of [["direct", ["sync7", "sync300", "sync1000"]], ["other", ["async7", "async300", "async1000"]]]) {
        const g = svg("g", { class: `series fam-${fam}` }, root);
        svg("path", { class: "line", style: "stroke:currentColor;opacity:.55", d: "M" + ks.map((k) => `${at[k].px},${at[k].py}`).join("L") }, g);
      }
      const order = [...ids].sort((a, b) => (a === focus) - (b === focus));
      for (const id of order) {
        const [fam, shape] = STYLE[id], p = at[id];
        const g = svg("g", { class: `pt fam-${fam}${id === focus ? " is-focus" : ""}${focus && id !== focus ? " dim" : ""}`,
          transform: `translate(${p.px},${p.py})` }, root);
        svg("path", { d: shapePath(shape, id.startsWith("zo") ? 9 : 7) }, g);
      }
      // Labels: ZOCheck always; anchors only on wide screens.
      const lab = (id, dx, dy, anchor) => svg("text", { class: "pt-label", x: at[id].px + dx, y: at[id].py + dy, "text-anchor": anchor }, root).textContent = SHORT[id];
      lab("zoCpu", 13, 4, "start"); lab("zoDisk", 13, 4, "start");
      if (!narrow) { lab("log", 12, 4, "start"); lab("async7", -12, 18, "end"); lab("sync7", 12, 18, "start"); lab("async1000", -12, -10, "end"); lab("sync1000", 12, -10, "start"); }
      const f = focus;
      readout.innerHTML = f
        ? `<b>${label[f]}</b> on ${m}: ${secs(O[f])}${human(O[f])} of checkpoint overhead over the run; ${secs(R[f])} to recover after a failure.` +
          (f === "zoDisk" ? " Recovery starts from the latest durable snapshot (host failure)." : f === "zoCpu" ? " The training process crashed but the CPU shadow survived (software failure)." :
           f.startsWith("sync") || f.startsWith("async") ? " Synchronous and asynchronous anchors at the same K have the same recovery point, so the same recovery time." : "")
        : summary(m);
    }
    const setFocus = (id) => { if (id !== focus) { focus = id; draw(); } };
    root.addEventListener("pointermove", (e) => setFocus(nearest(root, items, e)));
    root.addEventListener("pointerleave", () => setFocus(null));
    root.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); const i = ids.indexOf(focus); setFocus(ids[(i + d + ids.length) % ids.length]); }
      if (e.key === "Escape") setFocus(null);
    });
    tabs(controls, data.models.map((m) => ({ label: m })), model, (i) => { model = i; draw(); }, { label: "Model" });
    return { draw };
  });

  /* ── End-to-end wasted time on Qwen3-8B, by MTBF ── */
  mountAll(".fig-e2e", (el, data) => {
    const { wrap, controls } = frame(el);
    const root = svg("svg", { class: "ifig-svg", role: "group", tabindex: 0,
      "aria-label": "End-to-end wasted time per strategy; arrow keys step through the strategies" }, wrap);
    const readout = html("div", { class: "ifig-readout", "aria-live": "polite" }, wrap);
    const key = html("div", { class: "ifig-legend" }, wrap);
    key.innerHTML = `<span><span class="sw" style="background:var(--sys-text-secondary)"></span>checkpoint stalls</span>` +
      `<span><span class="sw" style="background:var(--sys-text-secondary);opacity:.5"></span>loading the checkpoint</span>` +
      `<span><span class="sw" style="background:var(--sys-text-secondary);opacity:.22"></span>replaying the log</span>`;
    html("div", { class: "ifig-hint" }, wrap, "Point at a bar, or focus the chart and use the arrow keys. The log scale makes ZOCheck's bars visible; on the linear scale they are thinner than a pixel.");

    const mtbfs = ["3h", "9h", "15h"], ids = data.strategies.map((s) => s.id);
    const label = Object.fromEntries(data.strategies.map((s) => [s.id, s.label]));
    let t = 2, log = false, focus = null, rows = [];
    const tot = (m, id) => data.e2e[m][id].reduce((a, b) => a + b, 0);
    function summary(m) {
      const asy = ["async7", "async300", "async1000"].sort((a, b) => tot(m, a) - tot(m, b))[0];
      return `<b>MTBF ${m.replace("h", " h")}.</b> The least wasteful anchor baseline, the asynchronous anchor at K = ${asy.slice(5)}, loses ${num(tot(m, asy), 1)} min. ZOCheck loses ${num(tot(m, "zoCpu"), 2)} min after a software failure (${num(tot(m, asy) / tot(m, "zoCpu"), 1)}× less) and ${num(tot(m, "zoDisk"), 2)} min after a host failure (${num(tot(m, asy) / tot(m, "zoDisk"), 1)}× less). Checkpointing every 7 steps synchronously loses ${num(tot(m, "sync7"))} min.`;
    }
    function draw() {
      const m = mtbfs[t], W = width(el), narrow = W < 520;
      const rowH = narrow ? 24 : 26, mg = { l: narrow ? 98 : 168, r: 72, t: 6, b: 40 };
      const H = mg.t + mg.b + rowH * ids.length;
      root.setAttribute("viewBox", `0 0 ${W} ${H}`);
      root.replaceChildren();
      const max = Math.max(...ids.map((id) => tot(m, id)));
      const lo = -2, hi = Math.ceil(Math.log10(max));
      const X = log ? scale(lo, hi, mg.l, W - mg.r) : scale(0, Math.ceil(max / 50) * 50, mg.l, W - mg.r);
      const Y = scale(0, ids.length, mg.t, mg.t + rowH * ids.length);
      const g = svg("g", { class: "grid" }, root);
      const ticks = log ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : X.ticks(max > 200 ? 100 : 20);
      for (const v of ticks) {
        svg("line", { x1: X(v), x2: X(v), y1: mg.t, y2: H - mg.b }, g);
        svg("text", { class: "tick", x: X(v), y: H - mg.b + 15, "text-anchor": "middle" }, root).textContent = log ? num(10 ** v, v < 0 ? -v : 0) : num(v);
      }
      svg("text", { class: "axis-title", x: (mg.l + W - mg.r) / 2, y: H - 6, "text-anchor": "middle" }, root).textContent = `end-to-end wasted time (minutes${log ? ", log scale" : ""})`;
      const x0 = log ? X(lo) : X(0);
      rows = [];
      ids.forEach((id, i) => {
        const [fam] = STYLE[id], y = Y(i) + 4, h = rowH - 8, seg = data.e2e[m][id], total = tot(m, id);
        const gg = svg("g", { class: `fam-${fam}`, style: focus && focus !== id ? "opacity:.35" : "" }, root);
        svg("text", { class: "tick", x: mg.l - 8, y: y + h / 2 + 4, "text-anchor": "end",
          style: `fill:var(--sys-text-${focus === id ? "primary" : "secondary"});font-weight:${id.startsWith("zo") || focus === id ? 700 : 400}` }, gg).textContent = SHORT[id];
        // Segments: on a log axis a stack is drawn by cumulative position.
        let acc = 0;
        const pos = (v) => log ? X(Math.max(lo, Math.log10(Math.max(v, 1e-9)))) : X(v);
        seg.forEach((v, k) => {
          const a = pos(acc), b = pos(acc + v);
          acc += v;
          if (b - a > 0.2) svg("rect", { x: a, y, width: b - a, height: h, rx: 2, style: `fill:currentColor;opacity:${[1, 0.5, 0.22][k]}` }, gg);
        });
        const end = Math.max(pos(total), x0 + 1);
        if (!log && pos(total) - x0 < 2) svg("rect", { x: x0, y, width: 2, height: h, style: "fill:currentColor" }, gg);
        svg("text", { class: "val", x: end + 6, y: y + h / 2 + 4, style: "fill:var(--sys-text-primary);font-size:11.5px;font-weight:600" }, gg)
          .textContent = total < 1 ? `${num(total, 2)} min` : `${num(total, total < 10 ? 1 : 0)} min`;
        rows.push({ id, px: (x0 + end) / 2, py: y + h / 2, y0: y - 4, y1: y + h + 4 });
      });
      const f = focus;
      if (f) {
        const [c, l, r] = data.e2e[m][f];
        readout.innerHTML = `<b>${label[f]}</b>, MTBF ${m.replace("h", " h")}: ${num(c + l + r, 2)} min in total = ${num(c, 2)} min of checkpoint stalls + ${num(l, 2)} min loading + ${num(r, 2)} min of replay.`;
      } else readout.innerHTML = summary(m);
    }
    const setFocus = (id) => { if (id !== focus) { focus = id; draw(); } };
    root.addEventListener("pointermove", (e) => {
      const r = root.getBoundingClientRect(), k = root.viewBox.baseVal.height / r.height, y = (e.clientY - r.top) * k;
      const row = rows.find((q) => y >= q.y0 && y < q.y1);
      setFocus(row ? row.id : null);
    });
    root.addEventListener("pointerleave", () => setFocus(null));
    root.addEventListener("keydown", (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); const i = ids.indexOf(focus); setFocus(ids[(i + d + ids.length) % ids.length]); }
      if (e.key === "Escape") setFocus(null);
    });
    tabs(controls, mtbfs.map((m) => ({ label: `MTBF ${m.replace("h", " h")}` })), t, (i) => { t = i; draw(); }, { label: "Mean time between failures" });
    const lb = html("button", { type: "button", "aria-pressed": "false" }, controls, "Log scale");
    lb.addEventListener("click", () => { log = !log; lb.setAttribute("aria-pressed", String(log)); draw(); });
    return { draw };
  });

  /* ── Thread split scan on Qwen3-8B ── */
  mountAll(".fig-threads", (el, data) => {
    const { wrap } = frame(el);
    const root = svg("svg", { class: "ifig-svg", role: "group", tabindex: 0,
      "aria-label": "CPU replay time for each consumer-thread count; arrow keys step through the measurements" }, wrap);
    const readout = html("div", { class: "ifig-readout", "aria-live": "polite" }, wrap);
    html("div", { class: "ifig-hint" }, wrap, "Point along the curve, or focus the chart and use the arrow keys. Above the dashed line the shadow is slower than the GPU and falls behind.");
    const S = data.threadScan, pts = S.points, gpu = S.gpuStep;
    const best = pts.reduce((a, b) => (b[1] < a[1] ? b : a));
    let focus = -1, items = [];
    function draw() {
      const W = width(el), narrow = W < 520, H = Math.round(W * (narrow ? 0.75 : 0.48));
      const mg = { l: 50, r: 16, t: 12, b: 44 };
      root.setAttribute("viewBox", `0 0 ${W} ${H}`);
      root.replaceChildren();
      const X = scale(48, 107, mg.l, W - mg.r), Y = scale(6, 19, H - mg.b, mg.t);
      axes(svg("g", {}, root), X, Y, { xDomain: [48, 107], yDomain: [6, 19], xStep: 10, yStep: 2, xFmt: String, yFmt: String,
        xTitle: "consumer threads", yTitle: "CPU replay time per step (s)" });
      svg("rect", { x: X(48), y: Y(19), width: X(107) - X(48), height: Y(gpu) - Y(19), style: "fill:var(--fam-dsstar);opacity:.07" }, root);
      svg("line", { class: "diag", x1: X(48), x2: X(107), y1: Y(gpu), y2: Y(gpu), style: "stroke:var(--fam-dsstar);stroke-dasharray:6 4;stroke-width:1.5" }, root);
      svg("text", { class: "diag-label", x: X(48) + 6, y: Y(gpu) - 6 }, root).textContent = `GPU step ${gpu.toFixed(2)} s: above this line the shadow falls behind`;
      const g = svg("g", { class: "series fam-direct is-focus" }, root);
      svg("path", { class: "line", d: "M" + pts.map((p) => `${X(p[0])},${Y(p[1])}`).join("L") }, g);
      items = pts.map((p, i) => ({ id: i, px: X(p[0]), py: Y(p[1]) }));
      pts.forEach((p, i) => svg("circle", { class: "dot", cx: X(p[0]), cy: Y(p[1]), r: i === focus ? 6 : 3.5 }, g));
      const bp = svg("g", { class: "pt fam-review is-focus", transform: `translate(${X(best[0])},${Y(best[1])})` }, root);
      svg("path", { d: shapePath("pentagon", 9) }, bp);
      svg("text", { class: "pt-label", x: X(best[0]), y: Y(best[1]) - 16, "text-anchor": "middle" }, root).textContent = `chosen: ${best[0]} consumers, ${best[1].toFixed(3)} s`;
      const p = pts[focus];
      readout.innerHTML = p
        ? `<b>${p[0]} consumer threads</b>: ${p[1].toFixed(2)} s per replayed step, ${p[1] < gpu ? `${(gpu - p[1]).toFixed(2)} s inside` : `${(p[1] - gpu).toFixed(2)} s over`} the ${gpu.toFixed(2)} s GPU step.`
        : `The startup scan picks <b>${best[0]} consumer threads</b> (the remaining threads generate perturbations), replaying a step in ${best[1].toFixed(3)} s against an ${gpu.toFixed(2)} s GPU step. Every split from ${pts[0][0]} to ${pts.filter((q) => q[1] < gpu).at(-1)[0]} consumers keeps pace; past that, replay time jumps above the GPU budget.`;
    }
    const setFocus = (i) => { if (i !== focus) { focus = i; draw(); } };
    root.addEventListener("pointermove", (e) => { const n = nearest(root, items, e, 40); setFocus(n == null ? -1 : n); });
    root.addEventListener("pointerleave", () => setFocus(-1));
    root.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (d) { e.preventDefault(); setFocus(focus < 0 ? (d > 0 ? 0 : pts.length - 1) : (focus + d + pts.length) % pts.length); }
      if (e.key === "Escape") setFocus(-1);
    });
    void reducedMotion;
    draw();
    return { draw };
  });
})();
