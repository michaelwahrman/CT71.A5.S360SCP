#!/usr/bin/env python3
"""Minimal Markdown -> self-contained HTML (standard library only) for CT71.A1.36075 documents (copied from CT39.E2.Swarm).

Handles headings, paragraphs, bullet and numbered lists, tables, fenced code, bold, italic,
inline code and links. Usage: python3 tools/md2html.py FILE.md [FILE.md ...]  (writes FILE.html)
(c) 2026 Michael Wahrman. All rights reserved.
"""
import html, re, sys

CSS = """
:root{--bg:#fbfaf7;--fg:#1d1d1b;--mute:#5b5b57;--line:#d9d6cc;--code:#f0ede4;--accent:#8a5a00;--fail:#b3261e;--warn:#8a5a00;--rev:#1d4ed8}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#171715;--fg:#e9e7e1;--mute:#a9a69d;--line:#3a3934;--code:#24231f;--accent:#e0b25a;--fail:#ff8a80;--warn:#e0b25a;--rev:#93b4ff}}
body{background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;max-width:1100px;margin:0 auto;padding:24px 16px}
h1{font-size:1.6em}h2{font-size:1.3em;border-bottom:1px solid var(--line);padding-bottom:4px;margin-top:2em}h3{font-size:1.1em}
table{border-collapse:collapse;display:block;overflow-x:auto;margin:1em 0;font-size:.92em}
th,td{border:1px solid var(--line);padding:4px 8px;vertical-align:top;text-align:left}th{background:var(--code)}
pre{background:var(--code);padding:12px;overflow-x:auto;white-space:pre-wrap;border-radius:4px;font-size:.88em}
code{background:var(--code);padding:1px 4px;border-radius:3px;font-size:.92em}pre code{padding:0;background:none}
a{color:var(--accent)} .FAIL{color:var(--fail);font-weight:600}.WARN{color:var(--warn);font-weight:600}.REVIEW{color:var(--rev);font-weight:600}
.copy{float:right;font-size:.8em;cursor:pointer;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:3px;padding:2px 8px}
"""

JS = """
document.querySelectorAll('pre').forEach(function(p){var b=document.createElement('button');b.className='copy';b.textContent='Copy';
b.onclick=function(){var t=p.querySelector('code').innerText;try{navigator.clipboard.writeText(t);b.textContent='Copied';}catch(e){b.textContent='Select and copy';}};
p.insertBefore(b,p.firstChild);});
"""


def inline(s):
    s = html.escape(s, quote=False)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<![\w*])\*([^*\n]+)\*(?![\w*])", r"<em>\1</em>", s)
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: f'<a href="{m.group(2).replace(".md", ".html")}">{m.group(1)}</a>', s)
    s = re.sub(r"\b(FAIL|WARN|REVIEW)\b", r'<span class="\1">\1</span>', s)
    return s


def convert(md, title):
    out, lines, i = [], md.split("\n"), 0
    while i < len(lines):
        t = lines[i]
        if t.startswith("```"):
            lang = t[3:].strip()
            j = i + 1
            buf = []
            while j < len(lines) and not lines[j].startswith("```"):
                buf.append(lines[j]); j += 1
            out.append(f'<pre class="{html.escape(lang)}"><code>' + html.escape("\n".join(buf)) + "</code></pre>")
            i = j + 1; continue
        m = re.match(r"^(#{1,6})\s+(.*)$", t)
        if m:
            n = len(m.group(1)); out.append(f"<h{n}>{inline(m.group(2))}</h{n}>"); i += 1; continue
        if t.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(lines[i]); i += 1
            cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]
            h = ["<table><thead><tr>" + "".join(f"<th>{inline(c)}</th>" for c in cells[0]) + "</tr></thead><tbody>"]
            for r in cells[1:]:
                if all(set(c) <= set("-: ") for c in r):
                    continue
                h.append("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>")
            out.append("".join(h) + "</tbody></table>"); continue
        if re.match(r"^\s*[-*]\s+", t) or re.match(r"^\s*\d+\.\s+", t):
            ordered = bool(re.match(r"^\s*\d+\.\s+", t))
            tag = "ol" if ordered else "ul"
            items = []
            while i < len(lines) and (re.match(r"^\s*([-*]|\d+\.)\s+", lines[i]) or (lines[i].startswith("   ") and lines[i].strip())):
                if re.match(r"^\s*([-*]|\d+\.)\s+", lines[i]):
                    items.append(re.sub(r"^\s*([-*]|\d+\.)\s+", "", lines[i]))
                else:
                    items[-1] += " " + lines[i].strip()
                i += 1
            out.append(f"<{tag}>" + "".join(f"<li>{inline(x)}</li>" for x in items) + f"</{tag}>"); continue
        if t.startswith(">"):
            buf = []
            while i < len(lines) and lines[i].startswith(">"):
                buf.append(lines[i].lstrip("> ")); i += 1
            out.append("<blockquote>" + inline(" ".join(buf)) + "</blockquote>"); continue
        if not t.strip():
            i += 1; continue
        buf = []
        while i < len(lines) and lines[i].strip() and not re.match(r"^(#|```|\||\s*[-*]\s|\s*\d+\.\s|>)", lines[i]):
            buf.append(lines[i]); i += 1
        if not buf:
            buf.append(lines[i]); i += 1
        out.append("<p>" + inline(" ".join(buf)) + "</p>")
    return ("<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>{html.escape(title)}</title><style>{CSS}</style></head><body>" + "\n".join(out) + f"<script>{JS}</script></body></html>")


if __name__ == "__main__":
    for p in sys.argv[1:]:
        md = open(p, encoding="utf-8").read()
        m = re.search(r"^#\s+(.*)$", md, re.M)
        open(re.sub(r"\.md$", "", p) + ".html", "w", encoding="utf-8").write(convert(md, m.group(1) if m else p))
        print("wrote", re.sub(r"\.md$", "", p) + ".html")
