// content/articles/*.json → articles/*.html(記事ページ)・articles/index.html(一覧)・sitemap.xml・robots.txt
// 最初から文字が入った、ふつうのHTMLページを作ります(AdSenseの審査の巡回にも見える形)。
import { readdir, readFile, writeFile, mkdir, unlink } from "node:fs/promises";

const SITE = process.env.SITE_URL || "https://eooeali.github.io";
const NAME = "ありりあ闇鍋眉唾質問箱";
const ADS = `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6363626681284311" crossorigin="anonymous"></script>`;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const br = s => esc(s).replace(/\n/g, "<br>");

// 本文: 空行で段落、「## 」「### 」で見出し、「- 」で箇条書き
function toHtml(text) {
  return String(text).replace(/\r\n/g, "\n")
    .replace(/^(#{2,3} .+)$/gm, "\n\n$1\n\n")
    .split(/\n{2,}/).map(raw => {
      const b = raw.trim();
      if (!b) return "";
      if (b.startsWith("### ")) return `<h3>${esc(b.slice(4))}</h3>`;
      if (b.startsWith("## ")) return `<h2>${esc(b.slice(3))}</h2>`;
      const lines = b.split("\n");
      if (lines.every(l => /^[-・] ?/.test(l))) return `<ul>${lines.map(l => `<li>${esc(l.replace(/^[-・] ?/, ""))}</li>`).join("")}</ul>`;
      return `<p>${br(b)}</p>`;
    }).join("\n");
}

const CSS = `
:root{--coral:#f27f6f;--coral-dark:#e06a59;--soft:#fff1ef;--text:#2b2220;--muted:#6b7280;--border:#ececec}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic",sans-serif;line-height:1.85}
.hd{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--border)}
.brand{font-weight:800;color:var(--coral-dark);text-decoration:none;font-size:15px}
.nav{font-size:12px;font-weight:700;color:#fff;background:var(--coral);padding:6px 12px;border-radius:999px;text-decoration:none}
main{max-width:720px;margin:0 auto;padding:20px 16px 40px}
h1{font-size:22px;line-height:1.45;margin:0 0 4px}
h2{font-size:18px;margin:32px 0 8px;padding-left:10px;border-left:4px solid var(--coral)}
h3{font-size:16px;margin:24px 0 6px}
p{margin:0 0 16px;word-break:break-word}
ul{margin:0 0 16px;padding-left:22px}
.date{font-size:12px;color:var(--muted);margin-bottom:16px}
.quote{background:var(--soft);border-left:4px solid var(--coral);border-radius:8px;padding:12px 14px;margin:0 0 24px}
.quote p{margin:0 0 8px;font-size:14px}
.qlabel{font-size:11px;font-weight:800;color:var(--coral-dark);margin-bottom:2px}
.list{list-style:none;margin:0;padding:0}
.list li{border-bottom:1px solid var(--border);padding:14px 0}
.list a{color:var(--text);font-weight:700;text-decoration:none;font-size:16px}
.list .ex{font-size:12.5px;color:var(--muted);margin:4px 0 0}
.back{margin-top:32px}
a{color:var(--coral-dark)}
.ft{text-align:center;font-size:12px;color:var(--muted);padding:20px 16px 32px;border-top:1px solid var(--border)}
`;

const page = ({ title, desc, path, main }) => `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} | ${NAME}</title>
<meta name="description" content="${esc(desc)}" />
<link rel="canonical" href="${SITE}${path}" />
<link rel="icon" href="/icon.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
${ADS}
<style>${CSS}</style>
</head>
<body>
<header class="hd"><a class="brand" href="/">${NAME}</a><a class="nav" href="/articles/">記事一覧</a></header>
<main>
${main}
</main>
<footer class="ft"><a href="/">質問箱にもどる</a> ・ <a href="/articles/">記事一覧</a></footer>
</body>
</html>
`;

// ---- 記事データを読む ----
let files = [];
try { files = (await readdir("content/articles")).filter(f => f.endsWith(".json")); } catch {}
const articles = [];
for (const f of files) {
  try {
    const a = JSON.parse(await readFile(`content/articles/${f}`, "utf-8"));
    if (a.title && a.body && /^[0-9A-Za-z_-]+$/.test(a.slug || "")) articles.push(a);
  } catch { console.warn("読み込めませんでした:", f); }
}
articles.sort((a, b) => (a.slug < b.slug ? 1 : -1));   // 新しい順

// ---- ページを書き出す ----
await mkdir("articles", { recursive: true });
const keep = new Set(["index.html"]);
for (const a of articles) {
  const q = a.quote || {};
  const quote = q.text
    ? `<section class="quote"><div class="qlabel">お題の質問</div><p>${br(q.text)}</p>${q.answer ? `<div class="qlabel">ありりあのコメント</div><p>${br(q.answer)}</p>` : ""}</section>`
    : "";
  const main = `<article><h1>${esc(a.title)}</h1><p class="date">${esc(a.date)}</p>${quote}${toHtml(a.body)}<p class="back"><a href="/articles/">← 記事一覧へ</a></p></article>`;
  const desc = String(a.body).replace(/[#\-・\s]+/g, " ").trim().slice(0, 100);
  await writeFile(`articles/${a.slug}.html`, page({ title: a.title, desc, path: `/articles/${a.slug}.html`, main }));
  keep.add(`${a.slug}.html`);
}
for (const f of await readdir("articles")) {
  if (f.endsWith(".html") && !keep.has(f)) await unlink(`articles/${f}`);   // 削除された記事のページを消す
}

const list = articles.length
  ? `<ul class="list">${articles.map(a => `<li><a href="/articles/${a.slug}.html">${esc(a.title)}</a><p class="ex">${esc(a.date)}　${esc(String(a.body).replace(/[#\-・\s]+/g, " ").trim().slice(0, 60))}…</p></li>`).join("")}</ul>`
  : `<p>記事は準備中です。</p>`;
await writeFile("articles/index.html", page({
  title: "記事一覧",
  desc: `${NAME}の記事一覧です。寄せられた質問をお題に、ありりあさんの回答や考えをまとめています。`,
  path: "/articles/",
  main: `<h1>記事一覧</h1><p class="date">質問をお題にした記事です。</p>${list}`
}));

// ---- サイトマップ・robots.txt ----
const urls = [["/", ""], ["/articles/", articles[0]?.date || ""], ...articles.map(a => [`/articles/${a.slug}.html`, a.date])];
await writeFile("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, d]) => `<url><loc>${SITE}${p}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`);
await writeFile("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);

console.log(`記事${articles.length}件のページを作りました`);
