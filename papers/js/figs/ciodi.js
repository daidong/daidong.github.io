/* Interactive figures for the CIODI-Bench report (papers/ciodi.md).
 * Data: /papers/figs/ciodi/results.json, written by papers/scripts/export_ciodi.py
 * from the paper's own vector figures. Needs figkit.js. */
(() => {
  "use strict";
  const { svg, html, defs, shapePath, scale, axes, tabs, mountAll, reducedMotion, pct } = FigKit;

  const SHAPE = { plain: "diamond", online: "circle", mini: "plus", iterative: "triangle",
    "mini-exec": "pentagon", "mini-plan": "plus", blind: "triangle" };
  const FAMILY = [
    ["direct", "Direct-Solver"], ["plan", "Plan-and-Execute"],
    ["review", "Plan-Execute-Review"], ["dsstar", "DS-STAR"],
  ];
  const pts = (a, b) => (100 * (a - b)).toFixed(1);

  /* ── Generic scatter with hover, roving keyboard focus and annotations ── */
  function scatter(el, o) {
    const wrap = html("div", { class: "ifig-built" }, el, null);
    el.insertBefore(wrap, el.querySelector("figcaption"));
    const controls = html("div", { class: "ifig-toolbar" }, wrap);
    const root = svg("svg", { class: "ifig-svg", role: "group", "aria-label": o.ariaLabel }, wrap);
    const readout = html("div", { class: "ifig-readout", "aria-live": "polite" }, wrap);
    const legend = html("div", { class: "ifig-legend" }, wrap);
    if (o.hint) html("div", { class: "ifig-hint" }, wrap, o.hint);

    let state = { points: [], notes: [], xDomain: [0, 1], yDomain: [0, 1] };
    let focus = null, famFocus = null, X, Y, layers, nodes = new Map();

    function setReadout() {
      const p = state.points.find((q) => q.id === focus);
      readout.innerHTML = p ? o.describe(p, state.points) : state.summary || "";
    }
    function styleFocus() {
      for (const [id, g] of nodes) {
        const p = state.points.find((q) => q.id === id);
        g.classList.toggle("is-focus", id === focus);
        g.classList.toggle("dim", !!famFocus && p && p.family !== famFocus);
        g.tabIndex = id === (focus || state.points[0]?.id) ? 0 : -1;
      }
    }
    function setFocus(id, moveFocus) {
      focus = id;
      styleFocus();
      setReadout();
      if (moveFocus && id) nodes.get(id).focus();
    }

    function geometry() {
      const W = Math.max(300, el.clientWidth - 34);
      const narrow = W < 520;
      const H = Math.round(W * (narrow ? 0.85 : o.aspect || 0.62));
      const m = { l: 54, r: narrow ? 14 : 24, t: 14, b: 44 };
      root.setAttribute("viewBox", `0 0 ${W} ${H}`);
      X = scale(state.xDomain[0], state.xDomain[1], m.l, W - m.r);
      Y = scale(state.yDomain[0], state.yDomain[1], H - m.b, m.t);
      return { W, H, narrow };
    }

    function drawStatic() {
      const narrow = el.clientWidth < 560;
      layers.axes.replaceChildren();
      layers.notes.replaceChildren();
      axes(layers.axes, X, Y, { xDomain: state.xDomain, yDomain: state.yDomain, ...o.axes(state) });
      if (o.decorate) o.decorate(layers.axes, X, Y, state);
      for (const n of state.notes) {
        const a = state.points.find((p) => p.id === n.from), b = state.points.find((p) => p.id === n.to);
        if (a && b) {
          // Draw the annotated markers on top so overlapping neighbours cannot hide them.
          layers.pts.appendChild(nodes.get(a.id));
          layers.pts.appendChild(nodes.get(b.id));
          const [x1, y1, x2, y2] = [X(a.x), Y(a.y), X(b.x), Y(b.y)];
          // Optional bend (px, positive = below the straight line) so the arrow can
          // go around a marker that sits on the straight path.
          const len = Math.hypot(x2 - x1, y2 - y1) || 1, bend = n.bend || 0;
          const cx = (x1 + x2) / 2 - ((y2 - y1) / len) * -bend, cy = (y1 + y2) / 2 + ((x2 - x1) / len) * bend;
          const trim = (px, py, qx, qy) => { const l = Math.hypot(qx - px, qy - py) || 1; return [px + (qx - px) * 9 / l, py + (qy - py) * 9 / l]; };
          const [sx, sy] = trim(x1, y1, cx, cy), [ex, ey] = trim(x2, y2, cx, cy);
          svg("path", { class: "note-line", d: `M${sx},${sy}Q${cx},${cy} ${ex},${ey}` }, layers.notes);
          svg("text", { class: "note-text", x: (x1 + x2) / 2 + (n.dx || 0), y: (y1 + y2) / 2 + bend / 2 + (n.dy || -8), "text-anchor": n.anchor || "middle" }, layers.notes).textContent = n.text;
        }
      }
      for (const p of state.points) {
        if (!p.label || (p.wideOnly && narrow)) continue;
        const right = p.side ? p.side === "right"
          : p.x < state.xDomain[0] + 0.62 * (state.xDomain[1] - state.xDomain[0]);
        svg("text", { class: "pt-label", x: X(p.x) + (right ? 10 : -10) + (p.ldx || 0), y: Y(p.y) + 4 + (p.ldy || 0),
          "text-anchor": right ? "start" : "end" }, layers.notes).textContent = p.label;
      }
    }

    function place() {
      for (const p of state.points) {
        const g = nodes.get(p.id);
        g.style.transform = `translate(${X(p.x)}px,${Y(p.y)}px)`;
      }
    }

    function draw() {
      root.replaceChildren();
      defs(root);
      geometry();
      layers = { axes: svg("g", {}, root), pts: svg("g", {}, root), notes: svg("g", {}, root) };
      nodes = new Map();
      // Draw in a stable order so a point keeps its DOM node across tab changes.
      for (const c of o.configs) {
        const g = svg("g", { class: `pt fam-${c.family}`, role: "img", "aria-label": c.id }, layers.pts);
        svg("path", { d: shapePath(SHAPE[c.variant], c.variant === "plain" ? 8 : 6.5) }, g);
        g.addEventListener("focus", () => setFocus(c.id));
        g.addEventListener("keydown", keys);
        nodes.set(c.id, g);
      }
      for (const g of nodes.values()) g.style.transition = "none";   // no slide on (re)draw
      place();
      drawStatic();
      root.getBoundingClientRect();
      for (const g of nodes.values()) g.style.transition = reducedMotion() ? "none" : "";
      styleFocus();
      setReadout();
    }

    function update(next) {
      state = next;
      if (!layers) return draw();
      geometry();
      place();
      drawStatic();
      if (focus && !state.points.some((p) => p.id === focus)) focus = null;
      styleFocus();
      setReadout();
    }

    function keys(e) {
      const order = [...state.points].sort((a, b) => a.x - b.x || b.y - a.y).map((p) => p.id);
      const i = order.indexOf(focus);
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); setFocus(order[(i + 1) % order.length], true); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); setFocus(order[(i - 1 + order.length) % order.length], true); }
      else if (e.key === "Escape") { setFocus(null); root.blur(); }
    }

    // Pointer: the nearest point within reach, so overlapping markers stay reachable.
    root.addEventListener("pointermove", (e) => {
      const r = root.getBoundingClientRect(), k = root.viewBox.baseVal.width / r.width;
      const mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
      let best = null, bd = 26 * k;
      for (const p of state.points) {
        const d = Math.hypot(X(p.x) - mx, Y(p.y) - my);
        if (d < bd) { bd = d; best = p.id; }
      }
      if (best !== focus) setFocus(best);
    });
    root.addEventListener("pointerleave", () => setFocus(null));

    // Family legend doubles as a highlight filter.
    for (const [fam, name] of FAMILY) {
      const b = html("button", { type: "button", class: `fam-${fam}`, "aria-pressed": "false" }, legend);
      b.innerHTML = `<span class="sw"></span><span class="lbl">${name}</span>`;
      b.addEventListener("click", () => {
        famFocus = famFocus === fam ? null : fam;
        legend.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b && !!famFocus)));
        styleFocus();
      });
    }
    return { controls, update, draw };
  }

  const describeConfig = (c) => `${c.roles}; ${c.models}; ${c.context === "curated" ? "curated schema and domain context" : "schema " + c.context}.`;

  /* ── Figure: results by task type ── */
  mountAll(".fig-types", (el, data) => {
    const configs = data.configs;
    const byId = Object.fromEntries(configs.map((c) => [c.id, c]));
    const T = data.byType;
    const keys = ["extraction", "analysis", "insight", "unsolvable"];
    const a = (k, id) => T[k].points[id][0];

    const story = {
      extraction: {
        summary: () => `<b>Context decides extraction.</b> With the curated schema and domain notes, Direct averages ${pct(a("extraction", "Direct"))}. The same agent left to work out the schema by itself, Direct (O), averages ${pct(a("extraction", "Direct (O)"))}, ${pts(a("extraction", "Direct"), a("extraction", "Direct (O)"))} points lower. DS-STAR's own schema analyzer, DS-Star (O), reaches ${pct(a("extraction", "DS-Star (O)"))}.`,
        notes: [{ from: "Direct (O)", to: "Direct", text: `+${pts(a("extraction", "Direct"), a("extraction", "Direct (O)"))} pts`, dy: 4, bend: 80 }],
        labels: { "Direct (O)": {}, "DS-Star (O)": { wideOnly: true }, Direct: { ldy: 20, side: "right" } },
      },
      analysis: {
        summary: () => `<b>Review pays off when the answer is one of a few labels.</b> Plan-Execute-Review averages ${pct(a("analysis", "Plan-Execute-Review"))}, against ${pct(a("analysis", "Direct"))} for Direct (+${pts(a("analysis", "Plan-Execute-Review"), a("analysis", "Direct"))} points). A reviewer that sees only the task and the final answer (PB) reaches ${pct(a("analysis", "Plan-Execute-Review (PB)"))}.`,
        notes: [{ from: "Direct", to: "Plan-Execute-Review", text: `+${pts(a("analysis", "Plan-Execute-Review"), a("analysis", "Direct"))} pts`, dy: 18, dx: 8 }],
        labels: { Direct: { ldy: 12 }, "Plan-Execute-Review": {}, "Plan-Execute-Review (PB)": { ldy: -4, wideOnly: true } },
      },
      insight: {
        summary: () => `<b>Open-ended questions defeat every setup.</b> The best is plain Direct at ${pct(a("insight", "Direct"))}. Plan-Execute-Review, the winner on analysis tasks, scores ${pct(a("insight", "Plan-Execute-Review"))}. The two configurations that mix GPT-5 and GPT-5-mini across planner and executor score lowest.`,
        notes: [],
        labels: { Direct: {}, "Plan-Execute-Review": { ldy: 16, side: "right" }, "Plan-Execute (M-E)": { ldy: 12 }, "Plan-Execute (M-P)": { ldy: -10, wideOnly: true } },
      },
      unsolvable: {
        summary: () => `<b>Saying “this cannot be answered” depends on the model that makes the call.</b> Configurations that decide with GPT-5 reject most or all of the six questions. Direct (M) and Plan-Execute (M-P) make that call with GPT-5-mini and drop to ${pct(a("unsolvable", "Direct (M)"))} and ${pct(a("unsolvable", "Plan-Execute (M-P)"))}. Plan-Execute (M-E) uses GPT-5-mini only to execute and still scores ${pct(a("unsolvable", "Plan-Execute (M-E)"), 0)}.`,
        notes: [],
        labels: { "Direct (M)": { ldy: -8 }, "Plan-Execute (M-P)": { ldy: 10 } },
      },
    };

    let tab = 0, zoom = false;
    const plot = scatter(el, {
      configs,
      ariaLabel: "Average-of-3 against best-of-3 for eleven agent configurations",
      hint: "Point at a marker, or tab to the chart and use the arrow keys. The dashed diagonal is where all three runs scored the same; the higher a point sits above it, the less repeatable that configuration is.",
      axes: (s) => ({ xStep: zoom ? 0.05 : 0.1, yStep: zoom ? 0.05 : 0.1, xFmt: (v) => v.toFixed(zoom ? 2 : 1), yFmt: (v) => v.toFixed(zoom ? 2 : 1),
        xTitle: "average-of-3 (typical run)", yTitle: "best-of-3 (best of three runs)" }),
      decorate: (g, X, Y, s) => {
        const lo = Math.max(s.xDomain[0], s.yDomain[0]), hi = Math.min(s.xDomain[1], s.yDomain[1]);
        svg("line", { class: "diag", x1: X(lo), y1: Y(lo), x2: X(hi), y2: Y(hi) }, g);
      },
      describe: (p, all) => {
        const c = byId[p.id];
        const same = all.filter((q) => q.id !== p.id && Math.abs(q.x - p.x) < 0.002 && Math.abs(q.y - p.y) < 0.002).map((q) => q.id);
        const gap = Math.abs(p.y - p.x) < 0.0005 ? "all three runs scored the same" : `a ${pts(p.y, p.x)}-point gap`;
        return `<b>${p.id}</b>: average-of-3 ${pct(p.x)}, best-of-3 ${pct(p.y)} (${gap}).` +
          (same.length ? ` Same point as ${same.join(", ")}.` : "") + `<br>${describeConfig(c)}`;
      },
    });

    function state() {
      const k = keys[tab], s = story[k];
      const points = configs.map((c) => ({ id: c.id, family: c.family, x: T[k].points[c.id][0], y: T[k].points[c.id][1],
        ...(s.labels[c.id] ? { label: c.id, ...s.labels[c.id] } : {}) }));
      let xDomain = [0.3, 1.0], yDomain = [0.4, 1.0];
      if (zoom) {
        const pad = 0.03;
        const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
        xDomain = [Math.floor((Math.min(...xs) - pad) * 20) / 20, Math.min(1.0, Math.ceil((Math.max(...xs) + pad) * 20) / 20)];
        yDomain = [Math.floor((Math.min(...ys) - pad) * 20) / 20, Math.min(1.0, Math.ceil((Math.max(...ys) + pad) * 20) / 20)];
        if (xDomain[1] <= Math.max(...xs)) xDomain[1] = Math.max(...xs) + 0.01;
        if (yDomain[1] <= Math.max(...ys)) yDomain[1] = Math.max(...ys) + 0.01;
      }
      return { points, notes: s.notes, xDomain, yDomain, summary: s.summary() };
    }

    tabs(plot.controls, keys.map((k) => ({ html: `${T[k].label}<span class="n">${T[k].n} tasks</span>` })), 0,
      (i) => { tab = i; plot.update(state()); }, { label: "Task type" });
    const zb = html("button", { type: "button", "aria-pressed": "false", title: "Fit the axes to this panel's points" }, plot.controls, "Zoom to points");
    zb.addEventListener("click", () => { zoom = !zoom; zb.setAttribute("aria-pressed", String(zoom)); plot.update(state()); });
    return { draw: () => plot.draw() };
  });

  /* ── Figure: cost against reliability ── */
  mountAll(".fig-cost", (el, data) => {
    const configs = data.configs, K = data.cost, base = K.Direct[0];
    const byId = Object.fromEntries(configs.map((c) => [c.id, c]));
    const labels = { Direct: { ldy: -8 }, "Direct (O)": { ldy: 12 }, "Plan-Execute-Review": {}, "Plan-Execute-Review (PB)": { ldy: 12, wideOnly: true },
      "DS-Star": {}, "DS-Star (O)": {} };
    // Configurations that no other configuration beats on both cost and score.
    const sorted = [...configs].sort((p, q) => K[p.id][0] - K[q.id][0]);
    let bestSoFar = -1;
    const frontier = sorted.filter((c) => (K[c.id][1] > bestSoFar ? ((bestSoFar = K[c.id][1]), true) : false));
    const plot = scatter(el, {
      configs, aspect: 0.55,
      ariaLabel: "Mean output tokens per task against average-of-3 over all 49 tasks",
      hint: "Point at a marker, or tab to the chart and use the arrow keys. The dotted line joins the configurations that no other configuration beats on both cost and score.",
      axes: () => ({ xStep: 20, yStep: 0.05, xFmt: (v) => v + "k", yFmt: (v) => v.toFixed(2),
        xTitle: "mean output tokens per task", yTitle: "average-of-3, all 49 tasks" }),
      decorate: (g, X, Y) => {
        svg("path", { class: "frontier", d: "M" + frontier.map((c) => `${X(K[c.id][0])},${Y(K[c.id][1])}`).join("L") }, g);
      },
      describe: (p) => `<b>${p.id}</b>: ${p.x.toFixed(1)}k output tokens per task (${(p.x / base).toFixed(1)}× Direct), average-of-3 ${pct(p.y)} over all 49 tasks.<br>${describeConfig(byId[p.id])}`,
    });
    plot.update({
      points: configs.map((c) => ({ id: c.id, family: c.family, x: K[c.id][0], y: K[c.id][1], ...(labels[c.id] ? { label: c.id, ...labels[c.id] } : {}) })),
      notes: [], xDomain: [0, 160], yDomain: [0.5, 0.7],
      summary: `<b>Reliability is not free.</b> Plan-Execute-Review scores highest over all tasks (${pct(K["Plan-Execute-Review"][1])}) at ${(K["Plan-Execute-Review"][0] / base).toFixed(1)}× Direct's output tokens. DS-STAR spends ${(K["DS-Star"][0] / base).toFixed(1)}× (${(K["DS-Star (O)"][0] / base).toFixed(1)}× when it also explores the schema) and scores below Direct.`,
    });
    plot.controls.remove();
    return { draw: () => plot.draw() };
  });

  /* ── Figure: average-of-3 by difficulty ── */
  mountAll(".fig-difficulty", (el, data) => {
    const D = data.byDifficulty, levels = D.levels;
    const byId = Object.fromEntries(data.configs.map((c) => [c.id, c]));
    const pretty = (n) => n.replace(/GPT-5-4/, "GPT-5.4");
    const NEW_STYLE = { "Direct (GPT-5)": ["direct", "plain"], "Direct (GPT-5-mini)": ["direct", "mini"],
      "Direct (GPT-5-4)": ["review", "plain"], "Direct (GPT-5-4-mini)": ["review", "mini"], "Direct (GLM-5)": ["other", "plain"] };
    const modes = [
      { label: "All 11 configurations", series: () => {
          const s = data.configs.map((c) => ({ id: c.id, family: c.family, variant: c.variant, v: D.baseline[c.id] }));
          const mean = levels.map((_, i) => s.reduce((t, q) => t + q.v[i], 0) / s.length);
          return [...s, { id: "Mean of the 11", family: "mean", variant: "plain", v: mean, mean: true }];
        },
        summary: (S) => { const m = S.find((q) => q.mean).v;
          return `<b>Every configuration falls as tasks get longer.</b> The mean of the 11 drops from about ${pct(m[0], 0)} on easy tasks to ${pct(m[1], 0)} on medium and ${pct(m[2], 0)} on hard. The best on hard tasks, Plan-Execute-Review, reaches ${pct(D.baseline["Plan-Execute-Review"][2])}.`; } },
      { label: "Direct with newer models", series: () => Object.entries(D.newModels).map(([id, v]) =>
          ({ id: pretty(id), family: NEW_STYLE[id][0], variant: NEW_STYLE[id][1], v })),
        summary: () => `<b>Newer models do not fix hard tasks.</b> With the Direct agent, GPT-5.4 reaches ${pct(D.newModels["Direct (GPT-5-4)"][2])} and GLM-5 ${pct(D.newModels["Direct (GLM-5)"][2])} on hard tasks, against ${pct(D.newModels["Direct (GPT-5)"][2])} for GPT-5, and GPT-5.4 mini falls to ${pct(D.newModels["Direct (GPT-5-4-mini)"][2])}.` },
    ];

    const wrap = html("div", { class: "ifig-built" }, el);
    el.insertBefore(wrap, el.querySelector("figcaption"));
    const controls = html("div", {}, wrap);
    const root = svg("svg", { class: "ifig-svg", tabindex: 0, role: "group",
      "aria-label": "Average-of-3 by task difficulty; use the arrow keys to step through the lines" }, wrap);
    const readout = html("div", { class: "ifig-readout", "aria-live": "polite" }, wrap);
    html("div", { class: "ifig-hint" }, wrap, "Point at a line, or focus the chart and use the arrow keys. Easy = 10 tasks, medium = 27, hard = 6.");

    let mode = 0, S = [], focus = null, X, Y;
    function draw() {
      S = modes[mode].series();
      const W = Math.max(300, el.clientWidth - 34), narrow = W < 520;
      const H = Math.round(W * (narrow ? 0.9 : 0.56)), m = { l: 54, r: narrow ? 20 : 150, t: 12, b: 44 };
      root.setAttribute("viewBox", `0 0 ${W} ${H}`);
      root.replaceChildren();
      X = scale(-0.3, 2.3, m.l, W - m.r);
      Y = scale(0, 1, H - m.b, m.t);
      const ag = svg("g", {}, root);
      axes(ag, X, Y, { xDomain: [-0.3, 2.3], yDomain: [0, 1], xStep: 1, yStep: 0.2, xFmt: () => "", yFmt: (v) => pct(v, 0), yTitle: "average-of-3" });
      levels.forEach((lv, i) => svg("text", { x: X(i), y: H - m.b + 18, "text-anchor": "middle", class: "tick" }, root)
        .textContent = `${lv} (${D.counts[lv]})`);
      const order = [...S].sort((p, q) => (p.id === focus) - (q.id === focus));
      for (const s of order) {
        const on = s.id === focus || (!focus && s.mean);
        const g = svg("g", { class: `series fam-${s.family}${s.mean ? " mean" : ""}${on ? " is-focus" : ""}` }, root);
        svg("path", { class: "line", d: "M" + s.v.map((v, i) => `${X(i)},${Y(v)}`).join("L") }, g);
        if (on) s.v.forEach((v, i) => {
          if (!s.mean) svg("path", { class: "dot", transform: `translate(${X(i)},${Y(v)})`, d: shapePath(SHAPE[s.variant], s.variant === "plain" ? 7 : 6) }, g);
          const side = i === 2 ? (narrow ? -12 : 12) : 0;
          svg("text", { class: "val", x: X(i) + side, y: Y(v) + (i === 2 ? 4 : -11),
            "text-anchor": side > 0 ? "start" : side < 0 ? "end" : "middle" }, g).textContent = pct(v, s.mean ? 0 : 1);
        });
        if (on && !narrow) svg("text", { class: "val", x: X(2) + 12, y: Y(s.v[2]) + 20 }, g).textContent = s.id;
      }
      const s = S.find((q) => q.id === focus);
      readout.innerHTML = s && !s.mean
        ? `<b>${s.id}</b>: easy ${pct(s.v[0])} → medium ${pct(s.v[1])} → hard ${pct(s.v[2])}.` + (byId[s.id] ? `<br>${describeConfig(byId[s.id])}` : "")
        : modes[mode].summary(S);
    }
    const setFocus = (id) => { if (id !== focus) { focus = id; draw(); } };
    function nearest(mx, my) {
      let best = null, bd = 20;
      for (const s of S) for (let i = 0; i < 2; i++) {
        const [x1, y1, x2, y2] = [X(i), Y(s.v[i]), X(i + 1), Y(s.v[i + 1])];
        const t = Math.max(0, Math.min(1, ((mx - x1) * (x2 - x1) + (my - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)));
        const d = Math.hypot(mx - (x1 + t * (x2 - x1)), my - (y1 + t * (y2 - y1)));
        if (d < bd) { bd = d; best = s.id; }
      }
      return best;
    }
    root.addEventListener("pointermove", (e) => {
      const r = root.getBoundingClientRect(), k = root.viewBox.baseVal.width / r.width;
      setFocus(nearest((e.clientX - r.left) * k, (e.clientY - r.top) * k));
    });
    root.addEventListener("pointerleave", () => setFocus(null));
    root.addEventListener("keydown", (e) => {
      const ids = [...S].sort((p, q) => q.v[2] - p.v[2]).map((s) => s.id), i = ids.indexOf(focus);
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); setFocus(ids[(i + d + ids.length) % ids.length]); }
      if (e.key === "Escape") setFocus(null);
    });
    tabs(controls, modes.map((m) => ({ label: m.label })), 0, (i) => { mode = i; focus = null; draw(); }, { label: "Which runs" });
    return { draw };
  });

  /* ── Figure: step-through of the orchestration ladder ──
     The steps are plain HTML lists inside the figure (the fallback). Each <li>
     names the diagram nodes and edges it lights up in data-on / data-edges. */
  const NODES = {
    task: ["Task prompt", "goal + output format"], ctx: ["Curated context", "schema + domain notes"],
    agent: ["Planner", ""], exec: ["Executor", "follows the plan"], rev: ["Reviewer", "independent re-check"],
    sql: ["SQL tool", "read-only, 10-row preview"], py: ["Python sandbox", "persistent kernel"], sub: ["Submit CSV", "graded vs. reference"],
  };
  // Two layouts: four columns on wide screens; three columns, no subtitles, on phones.
  const LAYOUT = {
    wide: { W: 736, H: 276, w: 164, h: 52, subs: true,
      at: { task: [6, 72], agent: [192, 72], exec: [378, 72], rev: [566, 72], ctx: [6, 210], sql: [192, 210], py: [378, 210], sub: [566, 210] } },
    narrow: { W: 360, H: 300, w: 108, h: 44, subs: false, bend: { "task-rev": 0, "agent-rev": -60 },
      at: { task: [4, 8], ctx: [126, 8], agent: [4, 124], exec: [126, 124], rev: [248, 124], sql: [4, 244], py: [126, 244], sub: [248, 244] } },
  };
  const EDGES = { // from, to, bend
    "task-agent": ["task", "agent"], "ctx-agent": ["ctx", "agent"], "agent-sql": ["agent", "sql"], "agent-py": ["agent", "py"],
    "agent-sub": ["agent", "sub", -30], "agent-exec": ["agent", "exec", 10], "exec-agent": ["exec", "agent", 10],
    "exec-sql": ["exec", "sql"], "exec-py": ["exec", "py"], "task-rev": ["task", "rev", -62], "agent-rev": ["agent", "rev", -34],
    "exec-rev": ["exec", "rev"], "rev-sql": ["rev", "sql", 20], "rev-py": ["rev", "py"], "rev-sub": ["rev", "sub"],
  };

  mountAll(".fig-ladder", (el) => {
    const rungs = [...el.querySelectorAll(".rung")];
    const wrap = html("div", { class: "ifig-built" }, el);
    el.insertBefore(wrap, el.firstChild);
    const controls = html("div", { class: "ifig-toolbar" }, wrap);
    const root = svg("svg", { class: "ifig-svg", role: "img", "aria-label": "Diagram of the agent roles and tools; the highlighted step matches the list below" }, wrap);
    const hint = html("div", { class: "ifig-hint ifig-built" }, el, "Plays once when it scrolls into view. Point at the figure to pause; click a step or use the arrow keys on the list to move.");
    el.insertBefore(hint, el.querySelector("figcaption"));

    let r = 0, i = 0, timer = null, visible = false, held = false, playing = !reducedMotion();
    const items = () => [...rungs[r].querySelectorAll(".steps li")];
    const stop = () => { clearTimeout(timer); timer = null; };

    function anchor(b, tx, ty, L) {     // point on box b's border toward (tx, ty)
      const cx = b[0] + L.w / 2, cy = b[1] + L.h / 2, dx = tx - cx, dy = ty - cy;
      const s = Math.min(Math.abs((L.w / 2) / (dx || 1e-9)), Math.abs((L.h / 2) / (dy || 1e-9)));
      return [cx + dx * s, cy + dy * s];
    }
    function draw() {
      const L = el.clientWidth < 560 ? LAYOUT.narrow : LAYOUT.wide;
      root.setAttribute("viewBox", `0 0 ${L.W} ${L.H}`);
      root.replaceChildren();
      defs(root);
      const list = items(), rung = rungs[r];
      const usedN = new Set(), usedE = new Set();
      list.forEach((li) => { (li.dataset.on || "").split(" ").forEach((n) => n && usedN.add(n));
        (li.dataset.edges || "").split(" ").forEach((e) => e && usedE.add(e)); });
      const cur = list[i];
      const onN = new Set(cur ? (cur.dataset.on || "").split(" ") : []), onE = new Set(cur ? (cur.dataset.edges || "").split(" ") : []);
      for (const [id, [a, b, bend0 = 0]] of Object.entries(EDGES)) {
        if (!usedE.has(id)) continue;
        const bend = L.bend && id in L.bend ? L.bend[id] : bend0;
        const A = L.at[a], B = L.at[b];
        const ac = [A[0] + L.w / 2, A[1] + L.h / 2], bc = [B[0] + L.w / 2, B[1] + L.h / 2];
        const nx = -(bc[1] - ac[1]), ny = bc[0] - ac[0], nl = Math.hypot(nx, ny) || 1;
        const mid = [(ac[0] + bc[0]) / 2 + (nx / nl) * bend, (ac[1] + bc[1]) / 2 + (ny / nl) * bend];
        const p1 = anchor(A, mid[0], mid[1], L), p2 = anchor(B, mid[0], mid[1], L);
        const q = [2 * mid[0] - (p1[0] + p2[0]) / 2, 2 * mid[1] - (p1[1] + p2[1]) / 2];
        svg("path", { class: "edge " + (onE.has(id) ? "on" : "used"), d: `M${p1[0]},${p1[1]}Q${q[0]},${q[1]} ${p2[0]},${p2[1]}` }, root);
      }
      for (const [id, [x, y]] of Object.entries(L.at)) {
        const [title, sub] = NODES[id];
        const g = svg("g", { class: "node " + (onN.has(id) ? "on" : usedN.has(id) ? "used" : "off") }, root);
        svg("rect", { x, y, width: L.w, height: L.h, rx: 8 }, g);
        const t = id === "agent" ? rung.dataset.agent || title : title;
        const s = !L.subs ? "" : id === "agent" ? rung.dataset.agentSub || sub : id === "rev" ? rung.dataset.revSub || sub : sub;
        svg("text", { x: x + L.w / 2, y: y + (s ? 21 : L.h / 2 + 4), "text-anchor": "middle" }, g).textContent = t;
        if (s) svg("text", { class: "sub", x: x + L.w / 2, y: y + 37, "text-anchor": "middle" }, g).textContent = s;
      }
      list.forEach((li, j) => li.classList.toggle("is-on", j === i));
    }
    function tick() {
      draw();
      stop();
      if (!playing || !visible || held) return;
      if (i < items().length - 1) timer = setTimeout(() => { i++; tick(); }, 3400);
      else { playing = false; playBtn.textContent = "Replay"; }
    }
    function go(j) { held = true; stop(); i = Math.max(0, Math.min(items().length - 1, j)); draw(); }

    const t = tabs(controls, rungs.map((x) => ({ label: x.dataset.title })), 0, (k, user) => {
      r = k; i = reducedMotion() ? -1 : 0;   // reduced motion: no autoplay, show every role the rung uses
      rungs.forEach((x, j) => (x.hidden = j !== k));
      if (user) { playing = !reducedMotion(); held = false; if (playBtn) playBtn.textContent = playing ? "Pause" : "Play"; }
      tick();
    }, { label: "Orchestration" });
    const playBtn = html("button", { type: "button" }, controls, playing ? "Pause" : "Play");
    playBtn.addEventListener("click", () => {
      if (playing) { playing = false; stop(); playBtn.textContent = "Play"; return; }
      if (i >= items().length - 1) i = 0;
      playing = true; held = false; playBtn.textContent = "Pause"; tick();
    });

    for (const rung of rungs) {
      const ol = rung.querySelector(".steps");
      ol.tabIndex = 0;
      ol.setAttribute("aria-label", "Steps; use the arrow keys to move");
      ol.addEventListener("keydown", (e) => {
        const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (d) { e.preventDefault(); go(i + d); }
      });
      [...ol.children].forEach((li, j) => li.addEventListener("click", () => go(j)));
    }
    el.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { held = true; stop(); } });
    el.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { held = false; tick(); } });
    return {
      draw,
      onVisible(v) { visible = v; if (v && !timer) tick(); else if (!v) stop(); },
    };
  });
})();
