# Paper reports

Long-form, plain-language write-ups of our papers, in the style of an academic
project page. Metadata in JSON, body in Markdown, rendered into static HTML by
`build.py` at the repo root so that search engines and LLM retrieval bots can
read the whole report without running JavaScript.

```
papers/
  papers.json          index metadata for every report
  <id>.md              the report body for one paper   ← you edit
  <id>/index.html      the rendered report             ← generated
  figs/<id>/*.png      that paper's figures
  index.html           the listing page          →  /papers/
  report.css           styles for the generated report pages
  report.html          redirect stub for the old ?id= URLs
```

## Adding a report

1. **Put the figures in `figs/<id>/`.** Downscale first — 1500 px wide is plenty:

   ```python
   from PIL import Image
   im = Image.open(src)
   im.thumbnail((1500, 10000), Image.LANCZOS)
   im.convert('P', palette=Image.ADAPTIVE, colors=256).save(dst, optimize=True)
   ```

   Flatten transparency onto white so the figures read the same in both themes.

2. **Write `<id>.md`.** Only `##` headings become the Contents list, so use them
   for the report's main sections. An image on a line by itself becomes a
   `<figure>`, and its alt text becomes the caption:

   ```markdown
   ![Figure 3. What the reader should notice.](figs/stellar/decision.png)
   ```

   Tables, code blocks, and blockquotes all work. Every number in the report
   must come from the paper.

3. **Add an entry to `papers.json`:**

   | Field | What it does |
   | --- | --- |
   | `id` | URL slug; must match the `.md` filename |
   | `short` | Short name used in the browser tab title |
   | `title`, `venue`, `venueFull`, `year` | Hero and listing |
   | `tagline` | One sentence under the title |
   | `authors` | `{name, affil: [1], mark: "*", corresponding: true}` |
   | `affiliations` | Ordered list; `affil` indexes into it (1-based) |
   | `links` | Buttons: `{label, href, primary}`. Icons are picked from the label |
   | `teaser`, `teaserCaption` | Figure under the hero; also the listing thumbnail |
   | `tldr` | 2–3 bullets, shown in the TL;DR card and the homepage hover card |
   | `highlights` | `{value, label}` stat cards; keep values short |
   | `abstract` | Verbatim from the paper |
   | `definition` | One self-contained sentence of the form "X is a …". It becomes the page's meta description and the `description` in the JSON-LD, so write it to stand alone when an assistant quotes it out of context |
   | `keywords` | Terms for the JSON-LD; the vocabulary someone would search with |
   | `bibtex` | Shown with a copy button |

   `tldr`, `definition`, `abstract`, `bibtex` and the `links` are what make the
   page useful to an LLM assistant that finds it. Give every report a `code`
   link once the code is public — it is the single most asked-for thing that a
   report page can answer and a PDF cannot.

4. **Link it from the homepage.** In `index.html`, add `data-report="<id>"` to
   the publication's `<li>` and a badge link inside `.pub-links`:

   ```html
   <li data-report="stellar">
     ...
     <span class="pub-links">
       <a class="pub-report" href="papers/stellar/"> … Read the report</a>
     </span>
   </li>
   ```

   The badge is a plain link and works on its own. A script on the homepage
   reads `papers.json` and adds the hover preview on top of it.

5. **Run the build.** `python3 build.py` from the repo root writes
   `papers/<id>/index.html`, refreshes the listing, and updates `sitemap.xml`
   and `llms.txt`. Commit the generated files along with the sources.

## Interactive figures (optional)

A report can replace some static figures with small interactive ones, as
`ciodi` does. The pattern stays static-site friendly:

- **Data** is exported offline to `figs/<id>/*.json` by a script in `scripts/`
  (for example `scripts/export_ciodi.py`). The same script renders the static
  PNGs, so the fallback image and the interactive version come from one source.
  The script also checks the extracted numbers against the paper's text; keep
  its audit output out of the published tree.
- **Markup** goes straight into `<id>.md` as raw HTML: a
  `<figure class="ifig fig-…" data-src="/papers/figs/<id>/….json">` holding a
  `.ifig-fallback` image (or, for a step-through diagram, a plain `<ol>`) and a
  `<figcaption>`. Without JavaScript, when printing, or if the JSON fails to
  load, the reader sees the fallback.
- **Code**: `js/figs/figkit.js` is shared (fetch once, build on first view,
  redraw on width change, axes, tabs, marker shapes); each report adds its own
  file, such as `js/figs/ciodi.js`. List both in the report's `scripts` field
  in `papers.json`; `build.py` adds them with `defer`.
- **Style**: `report.css` has the `.ifig` rules. Colours come from theme
  variables, so both themes work. Respect `prefers-reduced-motion`, give every
  control a keyboard path, and only animate while the figure is on screen.

To open the report with an interactive figure instead of the static teaser,
put the figure's HTML in `papers/<id>.teaser.html` (see `ciodi.teaser.html`).
The `teaser` image in `papers.json` is still used for the listing thumbnail,
the homepage hover card and `og:image`.

The `##` headings form a contents rail: fixed in the left margin on screens
1300 px and wider, a floating "Contents" button on narrower ones. The section
being read is highlighted.

`sourceNote` in `papers.json` overrides the closing source note, which by
default says the figures are reproduced from the paper.

## Local preview

```
python3 build.py
python3 -m http.server 8000     # then open http://localhost:8000/papers/
```
