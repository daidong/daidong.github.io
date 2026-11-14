/* FigKit: shared plumbing for the interactive figures in the paper reports.
 *
 * A figure is a container with data-src pointing at a JSON file. The JSON is
 * fetched (once per URL) when the container first comes near the screen, the
 * figure is built, and it is redrawn when the container's width changes.
 * The container's original content is the static fallback; it is hidden only
 * after the build succeeds, and restored if the build throws.
 *
 *   FigKit.mountAll(".my-fig", (el, data) => ({ draw() {}, onVisible(v) {} }));
 */
window.FigKit = (() => {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const cache = new Map();

  const svg = (tag, attrs = {}, parent) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
    if (parent) parent.appendChild(el);
    return el;
  };
  const html = (tag, attrs = {}, parent, text) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  };
  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const load = (url) => {
    if (!cache.has(url)) {
      cache.set(url, fetch(url).then((r) => {
        if (!r.ok) throw new Error(url + ": " + r.status);
        return r.json();
      }));
    }
    return cache.get(url);
  };

  /* Arrow markers, defined once per SVG. */
  function defs(root) {
    const d = svg("defs", {}, root);
    for (const id of ["ifig-arrow", "ifig-arrow-accent"]) {
      const m = svg("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7,
        markerHeight: 7, orient: "auto-start-reverse" }, d);
      svg("path", { d: "M0,0 L10,5 L0,10 z" }, m);
    }
    return d;
  }

  /* Marker shapes, centred on 0,0 with radius r. */
  function shapePath(kind, r) {
    const poly = (n, rot) => {
      const p = [];
      for (let i = 0; i < n; i++) {
        const a = rot + (i * 2 * Math.PI) / n;
        p.push((r * Math.cos(a)).toFixed(2) + "," + (r * Math.sin(a)).toFixed(2));
      }
      return "M" + p.join("L") + "Z";
    };
    switch (kind) {
      case "diamond": return poly(4, -Math.PI / 2);
      case "triangle": return poly(3, -Math.PI / 2);
      case "pentagon": return poly(5, -Math.PI / 2);
      case "square": { const s = r * 0.8; return `M${-s},${-s}H${s}V${s}H${-s}Z`; }
      case "plus": { const a = r * 0.36, b = r * 0.95;
        return `M${-a},${-b}H${a}V${-a}H${b}V${a}H${a}V${b}H${-a}V${a}H${-b}V${-a}H${-a}Z`; }
      default: return `M${r},0A${r},${r} 0 1,1 ${-r},0A${r},${r} 0 1,1 ${r},0Z`;
    }
  }

  /* Linear scale with nice ticks. */
  function scale(d0, d1, r0, r1) {
    const f = (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
    f.invert = (p) => d0 + ((p - r0) / (r1 - r0 || 1)) * (d1 - d0);
    f.ticks = (step) => {
      const out = [];
      for (let v = Math.ceil(d0 / step - 1e-9) * step; v <= d1 + 1e-9; v += step) out.push(+v.toFixed(6));
      return out;
    };
    return f;
  }

  /* Gridlines, tick labels and axis titles for an x/y plot area. */
  function axes(root, X, Y, o) {
    const g = svg("g", { class: "grid" }, root);
    const [x0, x1] = [X(o.xDomain[0]), X(o.xDomain[1])];
    const [y0, y1] = [Y(o.yDomain[0]), Y(o.yDomain[1])];
    for (const v of X.ticks(o.xStep)) {
      svg("line", { x1: X(v), x2: X(v), y1: y0, y2: y1 }, g);
      svg("text", { x: X(v), y: y0 + 16, "text-anchor": "middle", class: "tick" }, root).textContent = o.xFmt(v);
    }
    for (const v of Y.ticks(o.yStep)) {
      svg("line", { x1: x0, x2: x1, y1: Y(v), y2: Y(v) }, g);
      svg("text", { x: x0 - 6, y: Y(v) + 4, "text-anchor": "end", class: "tick" }, root).textContent = o.yFmt(v);
    }
    if (o.xTitle) svg("text", { x: (x0 + x1) / 2, y: y0 + 34, "text-anchor": "middle", class: "axis-title" }, root).textContent = o.xTitle;
    if (o.yTitle) svg("text", { transform: `translate(${x0 - 40},${(y0 + y1) / 2}) rotate(-90)`, "text-anchor": "middle", class: "axis-title" }, root).textContent = o.yTitle;
  }

  /* Tabs (or any button group) with roving focus and arrow-key movement. */
  function tabs(parent, items, current, onPick, { label, role = "tab" } = {}) {
    const bar = html("div", { class: "ifig-controls", role: role === "tab" ? "tablist" : "group", "aria-label": label }, parent);
    const btns = items.map((it, i) => {
      const b = html("button", { type: "button", role: role === "tab" ? "tab" : null }, bar);
      b.innerHTML = it.html || "";
      if (!it.html) b.textContent = it.label;
      b.addEventListener("click", () => pick(i, true));
      b.addEventListener("keydown", (e) => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault();
        pick((i + d + items.length) % items.length, true, true);
      });
      return b;
    });
    function pick(i, user, focus) {
      btns.forEach((b, j) => {
        b.setAttribute(role === "tab" ? "aria-selected" : "aria-pressed", String(i === j));
        b.tabIndex = i === j ? 0 : -1;
      });
      if (focus) btns[i].focus();
      onPick(i, user);
    }
    pick(current, false);
    return { bar, pick };
  }

  /* Width-driven redraw: only when the width really changes. */
  function onWidth(el, fn) {
    let w = el.clientWidth, raf = 0;
    new ResizeObserver(() => {
      if (el.clientWidth === w) return;
      w = el.clientWidth;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fn);
    }).observe(el);
  }

  function mountAll(selector, build) {
    document.querySelectorAll(selector).forEach((el) => {
      let fig = null, state = "idle";
      const io = new IntersectionObserver(async (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        if (visible && state === "idle") {
          state = "loading";
          try {
            const data = el.dataset.src ? await load(el.dataset.src) : null;
            fig = build(el, data);
            el.classList.add("is-live");
            onWidth(el, () => fig.draw && fig.draw());
            state = "live";
          } catch (err) {
            // Keep (or restore) the static fallback; drop anything half-built.
            el.querySelectorAll(".ifig-built").forEach((n) => n.remove());
            el.classList.remove("is-live");
            state = "failed";
            console.warn("figure failed, showing the static version:", err);
          }
        }
        if (state === "live" && fig.onVisible) fig.onVisible(visible);
      }, { rootMargin: "150px 0px", threshold: 0 });
      io.observe(el);
    });
  }

  const pct = (v, d = 1) => (100 * v).toFixed(d) + "%";
  return { svg, html, defs, shapePath, scale, axes, tabs, mountAll, reducedMotion, pct };
})();
