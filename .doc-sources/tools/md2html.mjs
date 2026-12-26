// Usage: node md2html.mjs <input.md> <output.html>
// Markdown -> styled HTML; ```mermaid blocks rendered by mermaid.js in the browser; .md links rewritten to .pdf.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

const [, , input, output, linkMapFile] = process.argv;
const linkMap = linkMapFile ? JSON.parse(readFileSync(linkMapFile, "utf8")) : null;
const here = dirname(fileURLToPath(import.meta.url));
const mermaidJs = "file://" + resolve(here, "node_modules/mermaid/dist/mermaid.min.js");

marked.use({
  gfm: true,
  renderer: {
    code(tok) {
      if (tok.lang === "mermaid") return `<pre class="mermaid">${tok.text}</pre>`;
      return false;
    },
    link(tok) {
      if (tok.href && !/^(https?:|mailto:|#)/.test(tok.href)) {
        if (linkMap) {
          const [path, frag] = tok.href.split("#");
          const abs = resolve(dirname(resolve(input)), path);
          const hit = linkMap[abs] ?? linkMap[abs.replace(/\/$/, "")];
          tok.href = hit ? hit + (frag ? "#" + frag : "") : tok.href.replace(/\.md(#|$)/, ".pdf$1");
        } else {
          tok.href = tok.href.replace(/\.md(#|$)/, ".pdf$1");
        }
      }
      return false;
    },
  },
});

const md = readFileSync(input, "utf8");
const titleMatch = md.match(/^# (.+)$/m);
const title = titleMatch ? titleMatch[1] : "Document";
const body = marked.parse(md);

const css = `
@page { size: A4; margin: 16mm 15mm 16mm 15mm; }
* { box-sizing: border-box; }
body { font-family: "Helvetica Neue", Helvetica, Arial, "Noto Sans", sans-serif; color: #1F2937; font-size: 10pt; line-height: 1.45; }
h1 { font-size: 21pt; color: #111827; margin: 6px 0 10px; line-height: 1.2; }
h2 { font-size: 14pt; color: #1D4ED8; margin: 20px 0 8px; padding-bottom: 3px; border-bottom: 1px solid #E5E7EB; break-after: avoid; }
h3 { font-size: 11.5pt; color: #111827; margin: 14px 0 6px; break-after: avoid; }
h4 { font-size: 10.5pt; margin: 12px 0 4px; break-after: avoid; }
p { margin: 5px 0 7px; }
a { color: #1D4ED8; text-decoration: none; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 8.8pt; break-inside: auto; }
tr { break-inside: avoid; }
th { background: #E8EEFB; text-align: left; font-weight: 600; }
th, td { border: 1px solid #CBD5E1; padding: 4px 6px; vertical-align: top; }
blockquote { margin: 10px 0; padding: 8px 12px; background: #F3F6FC; border-left: 3px solid #1D4ED8; }
blockquote p { margin: 2px 0; }
code { font-family: "DejaVu Sans Mono", Menlo, Consolas, monospace; font-size: 8.5pt; background: #F3F4F6; padding: 0 3px; border-radius: 3px; }
pre { background: #F8FAFC; border: 1px solid #E5E7EB; padding: 8px 10px; font-size: 8pt; line-height: 1.35; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; padding: 0; }
pre.mermaid { background: #FFFFFF; border: none; text-align: center; white-space: pre; }
ul, ol { margin: 4px 0 8px; padding-left: 20px; }
li { margin: 2px 0; }
hr { border: none; border-top: 1px solid #E5E7EB; margin: 14px 0; }
input[type=checkbox] { margin-right: 5px; }
/* first table (status header) compact */
body > table:first-child { width: auto; min-width: 45%; margin-bottom: 14px; }
body > table:first-child th { display: none; }
`;

const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>${css}</style></head><body>
${body}
<script src="${mermaidJs}"></script>
<script>
  mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "loose",
    flowchart: { useMaxWidth: true }, sequence: { useMaxWidth: true }, er: { useMaxWidth: true } });
  mermaid.run({ querySelector: "pre.mermaid" }).then(() => { document.title = "READY"; });
</script>
</body></html>`;
writeFileSync(output, html);
