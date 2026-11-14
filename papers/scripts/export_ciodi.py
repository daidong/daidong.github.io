#!/usr/bin/env python3
"""Export the data behind the CIODI-Bench report's interactive figures.

The camera-ready source of the paper ships its result figures as vector PDFs
made with matplotlib, but not the run logs behind them. This script reads the
marker positions out of those PDFs, converts them to data coordinates through
the axis tick labels, and writes one JSON file that every interactive figure
on the report page loads. It also renders the static PNG fallbacks from the
same PDFs, so the page's fallback images and its interactive figures come from
one source.

It then checks the extracted values against every number the paper's text
quotes and against each other (the per-type and per-difficulty results must
give the same weighted average over the 43 solvable tasks). The check table is
printed and saved to rp-artifacts/ciodi-audit/audit.json, which is not published.

    pip install pymupdf pillow
    python3 papers/scripts/export_ciodi.py ~/Downloads/SC26_COIDI_Camera_Ready_2

Precision: a marker centre is located to about 0.01 pt, and one axis unit
spans roughly 250 pt, so the read-out error is well below 0.001 on a 0–1
score. Values are stored with three decimals.
"""
import json
import os
import subprocess
import sys
import tempfile

import pymupdf
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "papers", "figs", "ciodi")

MARKER_EDGE = (0.2, 0.2, 0.2)          # matplotlib edgecolor shared by every data marker

# Configuration metadata, from Sections IV and V-A of the paper.
CONFIGS = [
    # id, family, variant, context, roles, models
    ("Direct", "direct", "plain", "curated", "one ReAct-style solver", "GPT-5 (high)"),
    ("Direct (O)", "direct", "online", "discovered online", "one ReAct-style solver", "GPT-5 (high)"),
    ("Direct (M)", "direct", "mini", "curated", "one ReAct-style solver", "GPT-5-mini"),
    ("Plan-Execute", "plan", "plain", "curated", "planner (whole plan up front) + executor",
     "GPT-5 planner (high), GPT-5 executor (medium)"),
    ("Plan-Execute (I)", "plan", "iterative", "curated", "planner (one step at a time) + executor",
     "GPT-5 planner (high), GPT-5 executor (medium)"),
    ("Plan-Execute (M-E)", "plan", "mini-exec", "curated", "planner + executor",
     "GPT-5 planner, GPT-5-mini executor"),
    ("Plan-Execute (M-P)", "plan", "mini-plan", "curated", "planner + executor",
     "GPT-5-mini planner, GPT-5 executor"),
    ("Plan-Execute-Review", "review", "plain", "curated",
     "planner + executor + reviewer that sees the trace", "GPT-5"),
    ("Plan-Execute-Review (PB)", "review", "blind", "curated",
     "planner + executor + reviewer that sees only the task and the answer", "GPT-5"),
    ("DS-Star", "dsstar", "plain", "curated",
     "DS-STAR multi-agent loop (Analyzer replaced by curated context)", "GPT-5"),
    ("DS-Star (O)", "dsstar", "online", "discovered online (DS-STAR Analyzer)",
     "DS-STAR multi-agent loop with its Analyzer", "GPT-5"),
]
TASK_TYPES = [  # key, file stem, label, number of tasks (Table III)
    ("extraction", "tag_data_extraction_comparison", "Data extraction", 10),
    ("analysis", "tag_data_analysis_comparison", "Data analysis", 16),
    ("insight", "tag_insight_generation_comparison", "Insight generation", 17),
    ("unsolvable", "tag_unsolvable_comparison", "Unsolvable", 6),
]
DIFFICULTY_COUNTS = {"Easy": 10, "Medium": 27, "Hard": 6}


def rgb(c):
    return tuple(round(v, 2) for v in c)


def markers(page):
    """Every filled data marker: centre, fill colour, and a shape signature."""
    out = []
    for d in page.get_drawings():
        if d.get("fill") is None or d.get("color") is None or rgb(d["color"]) != MARKER_EDGE:
            continue
        r = d["rect"]
        shape = "%d%s" % (len(d["items"]), "".join(i[0] for i in d["items"]))
        out.append({"x": (r.x0 + r.x1) / 2, "y": (r.y0 + r.y1) / 2,
                    "key": (rgb(d["fill"]), shape)})
    return out


def label_right_of(words, x, y, gap=8):
    """The legend text that starts just right of a legend marker."""
    row = sorted((w for w in words if abs((w[1] + w[3]) / 2 - y) < 4 and w[0] > x),
                 key=lambda w: w[0])
    label, last = [], None
    for w in row:
        if last is not None and w[0] - last > gap:
            break
        label.append(w[4])
        last = w[2]
    return " ".join(label)


def numeric_labels(words, pred):
    out = []
    for w in words:
        try:
            v = float(w[4])
        except ValueError:
            continue
        if pred(w):
            out.append(((w[0] + w[2]) / 2, (w[1] + w[3]) / 2, v))
    return out


def axis(pairs):
    """Linear map from page coordinate to data value, checked on every tick."""
    pairs = sorted(pairs, key=lambda p: p[1])
    (a, va), (b, vb) = pairs[0], pairs[-1]
    f = lambda c: va + (c - a) * (vb - va) / (b - a)
    worst = max(abs(f(c) - v) for c, v in pairs)
    assert worst < 2e-3 * abs(vb - va), "axis is not linear (max tick error %.4f)" % worst
    return f


def legend_keys(src):
    page = pymupdf.open(os.path.join(src, "figures", "tag_comparison_legend.pdf"))[0]
    words = page.get_text("words")
    return {m["key"]: label_right_of(words, m["x"], m["y"]) for m in markers(page)}


def read_scatter(path, legend):
    page = pymupdf.open(path)[0]
    words = page.get_text("words")
    nums = numeric_labels(words, lambda w: True)
    bottom = max(n[1] for n in nums)
    fx = axis([(x, v) for x, y, v in nums if abs(y - bottom) < 3])
    fy = axis([(y, v) for x, y, v in nums if abs(y - bottom) >= 3 and x < 60])
    out = {}
    for m in markers(page):
        label = legend.get(m["key"])
        if label:
            out[label] = [round(fx(m["x"]), 3), round(fy(m["y"]), 3)]
    return out


def read_trend(path):
    page = pymupdf.open(path)[0]
    words = page.get_text("words")
    ticks = numeric_labels(words, lambda w: w[0] < 60)
    fy = axis([(y, v) for x, y, v in ticks])
    top = min(y for x, y, v in ticks) - 5          # the legend sits above the top tick
    cats = [((w[0] + w[2]) / 2, w[4]) for w in words if w[4] in DIFFICULTY_COUNTS]
    legend, data = {}, {}
    for m in markers(page):
        if m["y"] < top:
            legend[m["key"]] = label_right_of(words, m["x"], m["y"])
        else:
            cat = min(cats, key=lambda c: abs(c[0] - m["x"]))[1]
            data.setdefault(m["key"], {})[cat] = round(fy(m["y"]), 3)
    return {legend[k]: [v["Easy"], v["Medium"], v["Hard"]] for k, v in data.items()}


def read_tokens(path):
    page = pymupdf.open(path)[0]
    words = page.get_text("words")
    tok = [((w[0] + w[2]) / 2, float(w[4][:-1]) * 1000) for w in words if w[4].endswith("k")]
    score = numeric_labels(words, lambda w: w[1] < 50)
    ft = axis(tok)
    fs = axis([(x, v) for x, y, v in score])
    rows = sorted(((w[1] + w[3]) / 2, w) for w in words if w[2] <= 182 and w[1] > 60)
    labels = []
    for y, w in rows:                               # y-axis labels, possibly two words
        if labels and abs(labels[-1][0] - y) < 2:
            labels[-1][1].append(w[4])
        else:
            labels.append([y, [w[4]]])
    labels = [(y, " ".join(ws)) for y, ws in labels]
    bars, dots = {}, {}
    navy = (0.17, 0.24, 0.31)
    for d in page.get_drawings():
        f, r = d.get("fill"), d["rect"]
        if f is None or r.width < 5 or r.height < 5:
            continue
        lab = min(labels, key=lambda l: abs(l[0] - (r.y0 + r.y1) / 2))
        if abs(lab[0] - (r.y0 + r.y1) / 2) > 3:
            continue
        if rgb(f) == navy:
            dots[lab[1]] = round(fs((r.x0 + r.x1) / 2), 3)
        elif r.height > 15:
            bars[lab[1]] = round(ft(r.x1) / 1000, 1)
    return {k: [bars[k], dots[k]] for k in bars}


def read_clarification(path):
    page = pymupdf.open(path)[0]
    words = page.get_text("words")
    nums = numeric_labels(words, lambda w: True)
    bottom = max(n[1] for n in nums)
    fx = axis([(x, v) for x, y, v in nums if abs(y - bottom) < 3])
    fy = axis([(y, v) for x, y, v in nums if abs(y - bottom) >= 3 and x < 60])
    ms = markers(page)
    legend_box = [d["rect"] for d in page.get_drawings()
                  if d.get("fill") and rgb(d["fill"]) == (1.0, 1.0, 1.0) and d.get("color")
                  and rgb(d["color"]) == (0.87, 0.87, 0.87)][0]
    legend, data = {}, {}
    for m in ms:
        if legend_box.contains(pymupdf.Point(m["x"], m["y"])):
            legend[m["key"]] = label_right_of(words, m["x"], m["y"], gap=6)
        else:
            data[m["key"]] = [round(fx(m["x"]), 3), round(fy(m["y"]), 3)]
    return {legend[k]: v for k, v in data.items()}


def read_bar_labels(path):
    page = pymupdf.open(path)[0]
    return [float(w[4].rstrip("%")) for w in page.get_text("words") if w[4].endswith("%")]


# ── static fallbacks ─────────────────────────────────────────────────────────

def render(pdf, dpi=220):
    with tempfile.TemporaryDirectory() as tmp:
        stem = os.path.join(tmp, "p")
        subprocess.run(["pdftoppm", "-png", "-r", str(dpi), "-singlefile", pdf, stem], check=True)
        im = Image.open(stem + ".png").convert("RGB")
        im.load()
        return im


def hstack(images, pad=24):
    h = max(i.height for i in images)
    images = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in images]
    out = Image.new("RGB", (sum(i.width for i in images) + pad * (len(images) - 1), h), "white")
    x = 0
    for i in images:
        out.paste(i, (x, 0))
        x += i.width + pad
    return out


def vstack(images, pad=16):
    w = max(i.width for i in images)
    images = [i.resize((w, round(i.height * w / i.width)), Image.LANCZOS) if i.width > w else i
              for i in images]
    out = Image.new("RGB", (w, sum(i.height for i in images) + pad * (len(images) - 1)), "white")
    y = 0
    for i in images:
        out.paste(i, ((w - i.width) // 2, y))
        y += i.height + pad
    return out


def save_png(im, name, width=1500):
    im = im.copy()
    im.thumbnail((width, 10000), Image.LANCZOS)
    im.convert("P", palette=Image.ADAPTIVE, colors=256).save(os.path.join(OUT, name), optimize=True)


def fallbacks(src):
    fig = lambda n: os.path.join(src, "figures", n + ".pdf")
    panels = hstack([render(fig(stem)) for _, stem, _, _ in TASK_TYPES])
    legend = render(fig("tag_comparison_legend"))
    legend.thumbnail((panels.width * 0.95, 10000), Image.LANCZOS)
    save_png(vstack([legend, panels]), "task-types.png")
    save_png(hstack([render(fig("difficulty_score_progression_trend")),
                     render(fig("difficulty_score_progression_trend_new_models"))]), "difficulty.png")
    save_png(hstack([render(fig("expert_prompts_comparison")),
                     render(fig("performance_gain_per_decision_log_easy_hard"))]), "clarification.png")
    save_png(render(fig("tokens_per_task_comparison")), "tokens.png", width=1100)
    for name, out in (("task_types.png", "task-examples.png"), ("CIODIBench-design.png", "overview.png")):
        im = Image.open(os.path.join(src, "figures", name)).convert("RGB")
        save_png(im, out)


# ── audit ────────────────────────────────────────────────────────────────────

def audit(data):
    T, D, K = data["byType"], data["byDifficulty"]["baseline"], data["cost"]
    avg = lambda key, cfg: T[key]["points"][cfg][0]
    mean = lambda xs: sum(xs) / len(xs)
    names = [c["id"] for c in data["configs"]]
    rows = []

    def check(where, claim, stated, measured, tol, note=""):
        ok = abs(stated - measured) <= tol
        rows.append({"where": where, "claim": claim, "stated": stated,
                     "measured": round(measured, 4), "ok": ok, "note": note})

    check("Abstract, V-B", "Direct, extraction avg@3", 0.935, avg("extraction", "Direct"), 0.002)
    check("Abstract, V-B", "Direct (O), extraction avg@3", 0.730, avg("extraction", "Direct (O)"), 0.002)
    check("V-B", "Direct, analysis avg@3", 0.515, avg("analysis", "Direct"), 0.002)
    check("V-B", "Plan-Execute, analysis avg@3", 0.569, avg("analysis", "Plan-Execute"), 0.002)
    check("V-B", "Plan-Execute-Review, analysis avg@3", 0.647, avg("analysis", "Plan-Execute-Review"), 0.002)
    check("Abstract", "Review gain over Direct on analysis (points)", 13.2,
          100 * (avg("analysis", "Plan-Execute-Review") - avg("analysis", "Direct")), 0.3)
    check("V-B", "Process-blind review, analysis avg@3", 0.532, avg("analysis", "Plan-Execute-Review (PB)"), 0.002)
    check("V-B", "Best insight avg@3 (Direct)", 0.457,
          max(T["insight"]["points"][n][0] for n in names), 0.002)
    check("V-B", "Plan-Execute-Review, insight avg@3", 0.437, avg("insight", "Plan-Execute-Review"), 0.002)
    check("V-B", "Mean over configurations, extraction", 0.874,
          mean([avg("extraction", n) for n in names]), 0.002)
    check("V-B", "Mean over configurations, insight", 0.385,
          mean([avg("insight", n) for n in names]), 0.002)
    check("V-C", "Mean over configurations, easy", 0.874, mean([D[n][0] for n in names]), 0.002)
    check("V-C", "Mean over configurations, hard", 0.226, mean([D[n][2] for n in names]), 0.002)
    clar = data["clarification"]["hard"]
    check("V-C", "Post-Hoc-Clarification, hard avg@3", 0.807, clar["Direct (Post-Hoc-Clarification)"][0], 0.002)
    check("V-C", "Direct baseline, hard avg@3 (clarification text)", 0.247,
          clar["Direct"][0], 0.002, "Fig. 4a and Fig. 3a both plot Direct at 0.269 on hard tasks")
    ratio = lambda n: K[n][0] / K["Direct"][0]
    check("Abstract", "Output cost of the added orchestration (x Direct), 'almost 3x'", 3.0,
          ratio("Plan-Execute-Review"), 0.35,
          "process-aware review is 2.3x; the process-blind reviewer is 2.8x")
    check("V-D", "Process-aware review, 2-3x Direct tokens", 2.5, ratio("Plan-Execute-Review"), 0.5)
    check("V-D", "DS-STAR 'upward of 6.5x' Direct tokens", 6.5, ratio("DS-Star"), 0.5,
          "DS-Star is 5.4x and DS-Star (O) is 8.1x")
    check("Intro", "Heavier orchestration 'more than 8x' cost", 8.0, ratio("DS-Star (O)"), 0.2,
          "only DS-Star (O), which also explores the schema online, exceeds 8x")
    check("V-D", "Direct (O) about 32k output tokens", 32.0, K["Direct (O)"][0], 1.0)
    check("V-D", "Reviewer methods 40-55k tokens", 47.5,
          mean([K["Plan-Execute-Review"][0], K["Plan-Execute-Review (PB)"][0]]), 7.5)
    check("V-D", "DS-STAR over 100k tokens", 100.0, min(K["DS-Star"][0], K["DS-Star (O)"][0]), 1.0)
    # internal consistency: one task-weighted average, three ways
    for n in names:
        by_type = sum(T[k]["n"] * T[k]["points"][n][0] for k in ("extraction", "analysis", "insight")) / 43
        by_diff = sum(c * D[n][i] for i, c in enumerate(DIFFICULTY_COUNTS.values())) / 43
        all49 = sum(T[k]["n"] * T[k]["points"][n][0] for k in T) / 49
        check("Fig. 2 vs 3a", "%s: solvable mean by type = by difficulty" % n,
              round(by_type, 4), by_diff, 0.003)
        check("Fig. 2 vs 5", "%s: 49-task mean = score dot in Fig. 5" % n,
              round(all49, 4), K[n][1], 0.003)
    return rows


def main():
    src = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Downloads/SC26_COIDI_Camera_Ready_2")
    os.makedirs(OUT, exist_ok=True)
    fig = lambda n: os.path.join(src, "figures", n + ".pdf")
    legend = legend_keys(src)

    by_type = {}
    for key, stem, label, n in TASK_TYPES:
        pts = read_scatter(fig(stem), legend)
        assert len(pts) == 11, (stem, sorted(pts))
        by_type[key] = {"label": label, "n": n, "points": pts}
    baseline = read_trend(fig("difficulty_score_progression_trend"))
    newer = read_trend(fig("difficulty_score_progression_trend_new_models"))
    tokens = read_tokens(fig("tokens_per_task_comparison"))
    clar = read_clarification(fig("expert_prompts_comparison"))
    gain = read_bar_labels(fig("performance_gain_per_decision_log_easy_hard"))

    data = {
        "source": "Read from the vector figures of the SC '26 camera-ready paper "
                  "(Figs. 2-5) by papers/scripts/export_ciodi.py; scores are on a 0-1 scale.",
        "configs": [{"id": c[0], "family": c[1], "variant": c[2], "context": c[3],
                     "roles": c[4], "models": c[5]} for c in CONFIGS],
        "byType": by_type,
        "byDifficulty": {"levels": ["Easy", "Medium", "Hard"], "counts": DIFFICULTY_COUNTS,
                         "baseline": baseline, "newModels": newer},
        "cost": tokens,  # id -> [mean output tokens per task (thousands), avg@3 over all 49 tasks]
        "clarification": {"hard": clar, "gainPerDecisionPct": {"Easy": gain[0], "Hard": gain[1]}},
    }
    rows = audit(data)
    with open(os.path.join(OUT, "results.json"), "w") as fh:
        json.dump(data, fh, separators=(",", ":"), ensure_ascii=False)
    audit_dir = os.path.join(ROOT, "rp-artifacts", "ciodi-audit")   # kept out of the published site
    os.makedirs(audit_dir, exist_ok=True)
    with open(os.path.join(audit_dir, "audit.json"), "w") as fh:
        json.dump(rows, fh, indent=1, ensure_ascii=False)
    fallbacks(src)

    bad = [r for r in rows if not r["ok"]]
    print("%d checks, %d mismatches" % (len(rows), len(bad)))
    for r in rows:
        if not r["ok"] or not r["claim"].endswith(("= by difficulty", "= score dot in Fig. 5")):
            print("  %-4s %-14s %-62s stated %-7s read %-7s %s" % (
                "ok" if r["ok"] else "DIFF", r["where"], r["claim"], r["stated"], r["measured"], r["note"]))


if __name__ == "__main__":
    main()
