#!/usr/bin/env python3
"""Export the data behind the ZOCheck report's interactive figures.

Same approach as export_ciodi.py: the camera-ready source ships its result
figures as matplotlib vector PDFs but not the measurements behind them, so this
script reads bar heights, line vertices and markers out of those PDFs, converts
them to data units through the axis ticks, and writes one JSON file for the
report page. It also renders the static PNG fallbacks from the same PDFs, then
checks the extracted values against the numbers quoted in the paper's text.

    pip install pymupdf pillow
    python3 papers/scripts/export_zocheck.py ~/Downloads/ZOCheck/SC_26_ZO_Checkpoint_Camera_Ready

Figures read: recovery_time.pdf, checkpoint_overhead.pdf (log y),
e2e_waste_Qwen3-8B.pdf (stacked bars, hatched segments are clip regions),
Qwen3-8B_replot.pdf (thread scan), loss_curve.pdf (four loss curves).
"""
import json
import math
import os
import re
import sys

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export_ciodi  # noqa: E402  (shared PDF-rendering helpers)
from export_ciodi import render, hstack, save_png  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "papers", "figs", "zocheck")
export_ciodi.OUT = OUT          # save_png writes into the module's OUT

rgb = lambda c: tuple(round(v, 2) for v in c) if c else None

# Bar colour -> strategy, from the figures' legends (same palette in all three).
STRATEGIES = [
    ((0.17, 0.63, 0.17), "log", "MeZO (log only)"),
    ((0.42, 0.68, 0.84), "sync7", "Sync anchor, K = 7"),
    ((0.13, 0.44, 0.71), "sync300", "Sync anchor, K = 300"),
    ((0.03, 0.19, 0.42), "sync1000", "Sync anchor, K = 1000"),
    ((0.58, 0.4, 0.74), "async7", "Async anchor, K = 7"),
    ((0.33, 0.15, 0.56), "async300", "Async anchor, K = 300"),
    ((0.74, 0.74, 0.86), "async1000", "Async anchor, K = 1000"),
    ((1.0, 0.5, 0.05), "zoDisk", "ZOCheck, from disk"),
    ((0.84, 0.15, 0.16), "zoCpu", "ZOCheck, from CPU"),
]
COLOR = {c: k for c, k, _ in STRATEGIES}
MODELS = ["Qwen3-1.7B", "Qwen3-4B", "Qwen3-8B", "OPT-6.7B", "Llama3.2-3B", "Llama3.1-8B"]


def y_ticks(page):
    """Major y ticks (length 3.5) as page-y -> label value."""
    ys = sorted(round(d["items"][0][1].y, 2) for d in page.get_drawings()
                if len(d["items"]) == 1 and d["items"][0][0] == "l"
                and abs(d["items"][0][1].y - d["items"][0][2].y) < 0.01
                and abs(abs(d["items"][0][1].x - d["items"][0][2].x) - 3.5) < 0.05)
    return ys


def log_axis(page):
    """Matplotlib log axes label ticks '10^k' as text '10k'. Fit y -> log10(value)."""
    labels = []
    for w in page.get_text("words"):
        if w[0] < 60 and re.fullmatch(r"10-?\d", w[4]):
            labels.append(((w[1] + w[3]) / 2, int(w[4][2:])))
    labels.sort()
    ticks = y_ticks(page)
    pairs = [(min(ticks, key=lambda t: abs(t - c)), e) for c, e in labels]
    (a, ea), (b, eb) = pairs[0], pairs[-1]
    f = lambda y: 10 ** (ea + (y - a) * (eb - ea) / (b - a))
    for y, e in pairs:
        assert abs(math.log10(f(y)) - e) < 1e-3
    return f


def lin_axis(pairs):
    pairs = sorted(pairs)
    (a, va), (b, vb) = pairs[0], pairs[-1]
    f = lambda c: va + (c - a) * (vb - va) / (b - a)
    assert max(abs(f(c) - v) for c, v in pairs) < 1e-3 * abs(vb - va)
    return f


def read_grouped_bars(path):
    """{model: {strategy: value}} for the two log-scale grouped bar charts."""
    page = pymupdf.open(path)[0]
    f = log_axis(page)
    legend_bottom = 100
    bars = []
    for d in page.get_drawings():
        r, c = d["rect"], rgb(d.get("fill"))
        if c in COLOR and 5 < r.width < 12 and r.y0 > legend_bottom - 60 and r.y1 > 300:
            bars.append((r.x0, COLOR[c], r.y0))
    bars.sort()
    assert len(bars) == 54, len(bars)
    out = {}
    for i, m in enumerate(MODELS):
        group = bars[i * 9:(i + 1) * 9]
        assert [k for _, k, _ in group] == [k for _, k, _ in STRATEGIES], group
        out[m] = {k: round(f(y0), 4 if f(y0) < 10 else 2) for _, k, y0 in group}
    return out


def read_e2e(path):
    """{mtbf: {strategy: [checkpoint, load, replay]}} in minutes."""
    page = pymupdf.open(path)[0]
    words = page.get_text("words")
    ticks = y_ticks(page)
    labels = [((w[1] + w[3]) / 2, float(w[4])) for w in words if w[0] < 65 and w[4].isdigit()]
    fy = lin_axis([(min(ticks, key=lambda t: abs(t - c)), v) for c, v in labels])
    base = None
    solid, clips = {}, {}
    ds = page.get_drawings(extended=True)
    for i, d in enumerate(ds):
        r = d.get("scissor") or d["rect"]
        if not 15 < r.width < 19:
            continue
        if d["type"] == "clip":
            nxt = ds[i + 1]
            key = (round(r.x0, 1), COLOR.get(rgb(nxt.get("fill"))))
            clips.setdefault(key, []).append((r.y0, r.y1))
        elif d["type"] == "f" and rgb(d.get("fill")) in COLOR and r.y1 > 300:
            solid[(round(r.x0, 1), COLOR[rgb(d["fill"])])] = (r.y0, r.y1)
            base = r.y1
    mt = sorted((((w[0] + w[2]) / 2), w[4]) for w in words if re.fullmatch(r"\d+h", w[4]))
    out = {}
    groups = [m for _, m in mt]
    bars = sorted(solid.items())
    assert len(bars) == 9 * len(groups), len(bars)
    for i, ((x, k), (y0, y1)) in enumerate(bars):
        mtbf = groups[i // 9]
        # Stack order (legend): solid checkpoint part, then the dotted "load"
        # clip region, then the hatched "replay" clip region, in drawing order.
        segs = clips.get((x, k), [])
        assert len(segs) == 2, (x, k, segs)
        (la, lb), (ra, rb) = segs
        assert abs(lb - y0) < 0.02 and abs(rb - la) < 0.02, (x, k)
        out.setdefault(mtbf, {})[k] = [round(fy(y0) - fy(y1), 3), round(fy(la) - fy(lb), 3),
                                      round(fy(ra) - fy(rb), 3)]
    # ZOCheck's bars are a fraction of a point tall; the figure prints their totals.
    boxes = sorted(((w[0], float(w[4])) for w in words if re.fullmatch(r"0\.\d\d", w[4])))
    for i, m in enumerate(sorted(out, key=lambda s: int(s[:-1]))):
        out[m]["labels"] = {"zoDisk": boxes[2 * i][1], "zoCpu": boxes[2 * i + 1][1]}
    return out


def read_thread_scan(path):
    page = pymupdf.open(path)[0]
    words = page.get_text("words")
    xs = [((w[0] + w[2]) / 2, float(w[4])) for w in words if w[1] > 385 and w[4].isdigit()]
    ys = [((w[1] + w[3]) / 2, float(w[4])) for w in words if w[0] < 55 and w[4].isdigit()]
    xt = sorted({round(d["items"][0][1].x, 2) for d in page.get_drawings()
                 if len(d["items"]) == 1 and d["items"][0][0] == "l"
                 and abs(d["items"][0][1].x - d["items"][0][2].x) < 0.01
                 and abs(abs(d["items"][0][1].y - d["items"][0][2].y) - 3.5) < 0.05})
    yt = y_ticks(page)
    fx = lin_axis([(min(xt, key=lambda t: abs(t - c)), v) for c, v in xs])
    fy = lin_axis([(min(yt, key=lambda t: abs(t - c)), v) for c, v in ys])
    line = [d for d in page.get_drawings() if d["type"] == "s" and len(d["items"]) > 8
            and rgb(d["color"]) == (0.12, 0.47, 0.71)][0]
    pts = [line["items"][0][1]] + [i[-1] for i in line["items"]]
    plabels = [((w[0] + w[2]) / 2, (w[1] + w[3]) / 2, int(w[4][2:])) for w in words if w[4].startswith("P=")]
    out = []
    for p in pts:
        lab = min(plabels, key=lambda l: (l[0] - p.x) ** 2 + (l[1] - p.y) ** 2)
        out.append([round(fx(p.x)), round(fy(p.y), 3), lab[2]])
    gpu = [d for d in page.get_drawings() if d["type"] == "s" and rgb(d.get("color")) == (1.0, 0.0, 0.0)
           or (d["type"] == "s" and rgb(d.get("color")) == (0.84, 0.15, 0.16))]
    gpu_y = fy(gpu[0]["items"][0][1].y) if gpu else None
    return {"points": out, "gpuStep": round(gpu_y, 3) if gpu_y else None}


def read_loss(path):
    """The loss figure's tick labels are outlined glyphs, not text, so the tick
    values are taken from the rendered figure: x 0..1000 step 200, y 0.4..1.2
    step 0.1. Only three curves are drawn: the uninterrupted ZO-SGD run ("No
    failure", blue in the legend) has no line in the PDF."""
    page = pymupdf.open(path)[0]
    tick = lambda vertical, length: sorted({round(d["items"][0][1].x if vertical else d["items"][0][1].y, 2)
        for d in page.get_drawings() if len(d["items"]) == 1 and d["items"][0][0] == "l"
        and (abs(d["items"][0][1].x - d["items"][0][2].x) < 0.01) == vertical
        and abs(abs(d["items"][0][1].y - d["items"][0][2].y if vertical else
                    d["items"][0][1].x - d["items"][0][2].x) - length) < 0.05})
    xt, yt = tick(True, 3.03), tick(False, 3.03)
    xt = [x for x in xt if x < 600][:6]
    yt = sorted(yt, reverse=True)[:9]
    fx = lin_axis(list(zip(xt, range(0, 1001, 200))))
    fy = lin_axis(list(zip(yt, [round(0.4 + 0.1 * i, 1) for i in range(9)])))
    names = {(0.12, 0.47, 0.71): "sgd", (1.0, 0.5, 0.05): "sgdFail",
             (0.17, 0.63, 0.17): "sparse", (0.84, 0.15, 0.16): "sparseFail"}
    out = {}
    for d in page.get_drawings():
        c = rgb(d.get("color"))
        if d["type"] == "s" and c in names and len(d["items"]) > 50:
            pts = [d["items"][0][1]] + [i[-1] for i in d["items"]]
            out[names[c]] = [[round(fx(p.x)), round(fy(p.y), 4)] for p in pts]
    return out


def audit(d):
    rows = []

    def check(where, claim, stated, measured, tol, note=""):
        rows.append({"where": where, "claim": claim, "stated": stated, "measured": round(measured, 4),
                     "ok": abs(stated - measured) <= tol, "note": note})

    rec, ovh, e2e = d["recovery"], d["overhead"], d["e2e"]
    mean = lambda xs: sum(xs) / len(xs)
    # The text says "across the evaluated models and failure modes"; both numbers
    # are reproduced only by the software-failure (From CPU) bars.
    ratio = lambda base, z: mean([rec[m][base] / rec[m][z] for m in MODELS])
    check("V-B", "Recovery: 1.55x vs async K=7, from-CPU recovery", 1.55, ratio("async7", "zoCpu"), 0.02)
    check("V-B", "Recovery: 1.55x vs async K=7, both failure modes", 1.55,
          mean([ratio("async7", "zoCpu"), ratio("async7", "zoDisk")]), 0.02,
          "from disk ZOCheck is slower than K=7 on every model (mean ratio 0.90)")
    check("V-B", "Recovery: 586.38x vs log-only, from-CPU recovery", 586.38, ratio("log", "zoCpu"), 2)
    check("V-B", "Recovery: 586.38x vs log-only, both failure modes", 586.38,
          mean([ratio("log", "zoCpu"), ratio("log", "zoDisk")]), 2, "from disk alone: 335x")
    r_ovh = max(ovh[m]["async1000"] / ovh[m]["zoCpu"] for m in MODELS)
    check("V-B", "Overhead: up to 219.7x lower than async K=1000", 219.7, r_ovh, 3,
          "the figure gives at most 164.8x (Qwen3-8B, 79.1 s vs 0.48 s); 219.7x would need 0.36 s")
    check("V-B", "ZOCheck cumulative logging overhead 0.48 s", 0.48, mean([ovh[m]["zoCpu"] for m in MODELS]), 0.02)
    tot = lambda m, k: sum(e2e[m][k])
    asyncs = ("async7", "async300", "async1000")
    for m in ("3h", "9h", "15h"):
        for z in ("zoCpu", "zoDisk"):
            check("Fig. 6", "%s %s: bar total matches its boxed label" % (m, z), e2e[m]["labels"][z], tot(m, z), 0.006)
    cpu = [min(tot(m, k) for k in asyncs) / tot(m, "zoCpu") for m in ("3h", "9h", "15h")]
    disk = [min(tot(m, k) for k in asyncs) / tot(m, "zoDisk") for m in ("3h", "9h", "15h")]
    check("V-B", "E2E: 14.0x at the low end (software failure)", 14.0, min(cpu), 0.4)
    check("V-B", "E2E: 21.3x at the high end (software failure)", 21.3, max(cpu), 0.4)
    check("V-B", "E2E host failure: 6.5x at the low end", 6.5, min(disk), 0.3)
    check("V-B", "E2E host failure: 10.0x at the high end", 10.0, max(disk), 0.3)
    ts = d["threadScan"]
    best = min(ts["points"], key=lambda p: p[1])
    check("IV-D", "Thread scan: best consumer threads = 59", 59, best[0], 0)
    check("IV-D", "Thread scan: best t_cpu = 6.586 s", 6.586, best[1], 0.01)
    check("IV-D", "Thread scan: GPU step 8.650 s", 8.65, ts["gpuStep"], 0.02)
    L = d["loss"]
    check("V-C", "ZO-SGD uninterrupted curve present in the loss figure", 1, int("sgd" in L), 0,
          "the legend lists it, but the PDF draws no line for it")
    if "sgd" in L:
        check("V-C", "ZO-SGD: failure run equals uninterrupted run (max |diff| of plotted loss)", 0.0,
              max(abs(a[1] - b[1]) for a, b in zip(L["sgd"], L["sgdFail"])), 1e-4)
    check("V-C", "Sparse-MeZO: failure run equals uninterrupted run (max |diff|)", 0.0,
          max(abs(a[1] - b[1]) for a, b in zip(L["sparse"], L["sparseFail"])), 1e-4)
    return rows


def main():
    src = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1
                             else "~/Downloads/ZOCheck/SC_26_ZO_Checkpoint_Camera_Ready")
    fig = lambda n: os.path.join(src, n + ".pdf")
    os.makedirs(OUT, exist_ok=True)
    data = {
        "source": "Read from the vector figures of the SC '26 camera-ready paper by "
                  "papers/scripts/export_zocheck.py.",
        "strategies": [{"id": k, "label": l} for _, k, l in STRATEGIES],
        "models": MODELS,
        "recovery": read_grouped_bars(fig("recovery_time")),       # seconds
        "overhead": read_grouped_bars(fig("checkpoint_overhead")),  # seconds
        "e2e": read_e2e(fig("e2e_waste_Qwen3-8B")),                 # minutes: checkpoint, load, replay
        "threadScan": read_thread_scan(fig("Qwen3-8B_replot")),     # [consumer threads, t_cpu s, P]
    }
    loss = read_loss(fig("loss_curve"))                             # audit only
    rows = audit({**data, "loss": loss})
    with open(os.path.join(OUT, "results.json"), "w") as fh:
        json.dump(data, fh, separators=(",", ":"))
    adir = os.path.join(ROOT, "rp-artifacts", "zocheck-audit")
    os.makedirs(adir, exist_ok=True)
    with open(os.path.join(adir, "audit.json"), "w") as fh:
        json.dump(rows, fh, indent=1)
    save_png(hstack([render(fig("recovery_time")), render(fig("checkpoint_overhead"))]), "tradeoff.png")
    print("%d checks, %d mismatches" % (len(rows), sum(not r["ok"] for r in rows)))
    for r in rows:
        print("  %-4s %-6s %-72s stated %-8s read %-9s %s" % ("ok" if r["ok"] else "DIFF", r["where"],
              r["claim"], r["stated"], r["measured"], r["note"]))


if __name__ == "__main__":
    main()
