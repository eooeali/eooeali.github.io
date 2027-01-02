// content/articles/*.json → articles/*.html(記事ページ)・articles/index.html(一覧)・sitemap.xml・robots.txt
// 最初から文字が入った、ふつうのHTMLページを作ります(AdSenseの審査の巡回にも見える形)。
import { readdir, readFile, writeFile, mkdir, unlink } from "node:fs/promises";

const SITE = process.env.SITE_URL || "https://eooeali.github.io";
const NAME = "ありりあ闇鍋眉唾質問箱";
const ADS = `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6363626681284311" crossorigin="anonymous"></script>`;

// ★ 運営者情報・お問い合わせの内容は、ここだけ書き換えれば、全ページに反映されます
const OPERATOR = "ありりあ";
const X_ID = "ariria_f";
const ENACTED = "2026年12月26日";
const ASK_URL = "https://x.com/ariria_f?s=11";

// 管理者ログイン中だけ「削除」ボタンを出すために、index.html からSupabaseの設定を読む
let SB = null;
try {
  const h = await readFile("index.html", "utf-8");
  const u = h.match(/const SUPABASE_URL = "([^"]+)"/), k = h.match(/const SUPABASE_ANON_KEY = "([^"]+)"/);
  if (u && k && !u[1].includes("YOUR-PROJECT")) SB = { url: u[1], key: k[1] };
} catch {}

const ADMIN_JS = SB ? `<script>
(function () {
  if (!Object.keys(localStorage).some(function (k) { return /^sb-.*-auth-token$/.test(k); })) return;
  var s = document.createElement("script");
  s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
  s.onload = function () {
    var sb = supabase.createClient(${JSON.stringify(SB.url)}, ${JSON.stringify(SB.key)});
    sb.auth.getSession().then(function (r) {
      if (!r.data.session) return;
      document.querySelectorAll("[data-edit-article]").forEach(function (a) { a.hidden = false; });
      document.querySelectorAll("[data-del-article]").forEach(function (b) {
        b.hidden = false;
        b.addEventListener("click", function () {
          if (!b.dataset.armed) {
            b.dataset.armed = "1"; b.dataset.label = b.textContent; b.textContent = "もう一度タップで削除";
            setTimeout(function () { delete b.dataset.armed; b.textContent = b.dataset.label; }, 4000);
            return;
          }
          b.textContent = "削除中...";
          sb.functions.invoke("SAVE-ANSWER", { body: { action: "delete_article", slug: b.dataset.delArticle } }).then(function (res) {
            if (res.error || !(res.data && res.data.ok)) { b.textContent = "失敗しました"; return; }
            var li = b.closest("li");
            if (li) { li.remove(); } else { b.textContent = "削除しました（1〜3分で消えます）"; setTimeout(function () { location.href = "/articles/"; }, 2500); }
          });
        });
      });
    });
  };
  document.head.appendChild(s);
})();
</script>` : "";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const br = s => esc(s).replace(/\n/g, "<br>");

// 本文の書き方:
//   空行で段落 / 「## 」「### 」で見出し / 「- 」で箇条書き / **太字**
//   「L: セリフ」=左の吹き出し(管理人)、「R: セリフ」=右の吹き出し
//   「:::q」〜「:::」=質問カード(中の「---」の下は、ありりあのコメント)
const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

// 質問カード(質問箱の一覧と同じ見た目): コーラルの枠 + 白いカード + ジャンル・タグ
function qcard({ title, text, answer, tag, category, createdAt } = {}) {
  const top = (answer || createdAt)
    ? `<div class="qc-top">${answer ? `<span class="qc-badge"><img src="/admin-icon.png" alt="" />回答済み</span>` : ""}${createdAt ? `<span class="qc-date">${esc(createdAt)}</span>` : ""}</div>`
    : "";
  const ans = answer
    ? `<div class="qc-ans"><div class="qc-ans-h"><img src="/admin-icon.png" alt="" />ありりあからのコメント</div>${br(answer)}</div>`
    : "";
  const chips = [category ? `<span class="qc-chip">${esc(category)}</span>` : "", tag ? `<span class="qc-chip${String(tag).startsWith("ありりあ答えて") ? " ask" : ""}">${esc(tag)}</span>` : ""].join("");
  return `<div class="qcard">${top}<div class="qc-white">${title ? `<p class="qc-title">${esc(title)}</p>` : ""}<p class="qc-text">${br(text)}</p>${ans}</div>${chips ? `<div class="qc-foot">${chips}</div>` : ""}</div>`;
}

function bubble(isLeft, text, cfg) {
  const icon = isLeft ? `<img src="/admin-icon.png" alt="" />` : esc(cfg.rightIcon);
  const name = isLeft ? cfg.leftName : cfg.rightName;
  return `<div class="row ${isLeft ? "l" : "r"}"><div class="av">${icon}</div><div class="bd"><div class="nm">${esc(name)}</div><div class="bb">${inline(text)}</div></div></div>`;
}

function mixed(lines, cfg) {
  const out = [];
  let para = [], chat = [];
  const flushP = () => { if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; };
  const flushC = () => { if (chat.length) out.push(`<div class="chat">${chat.join("")}</div>`); chat = []; };
  for (const l of lines) {
    const m = l.match(/^([LR])[:：] ?(.*)$/);
    if (m) { flushP(); chat.push(bubble(m[1] === "L", m[2], cfg)); }
    else { flushC(); para.push(l); }
  }
  flushP(); flushC();
  return out.join("");
}

function toHtml(text, sp = {}) {
  const cfg = { leftName: sp.leftName || "ありりあ", rightName: sp.rightName || "ゲスト", rightIcon: sp.rightIcon || "🙂" };
  const stash = [];
  const t = String(text).replace(/\r\n/g, "\n")
    .replace(/^:::q\n([\s\S]*?)\n:::[ \t]*$/gm, (_, inner) => {
      const [qt, ...rest] = inner.split(/\n---\n/);
      const ans = rest.join("\n---\n").trim();
      stash.push(qcard({ text: qt.trim(), answer: ans }));
      return `\n\n@@S${stash.length - 1}@@\n\n`;
    })
    .replace(/^(#{2,3} .+)$/gm, "\n\n$1\n\n");
  return t.split(/\n{2,}/).map(raw => {
    const b = raw.trim();
    if (!b) return "";
    const m = b.match(/^@@S(\d+)@@$/);
    if (m) return stash[+m[1]];
    if (b.startsWith("### ")) return `<h3>${inline(b.slice(4))}</h3>`;
    if (b.startsWith("## ")) return `<h2>${inline(b.slice(3))}</h2>`;
    const im = b.match(/^!\[(.*?)\]\((\/articles-img\/[\w.-]+)\)(?:\{(l|r)\})?$/);   // 画像: ![説明](パス){l|r}
    if (im) return `<figure class="pic ${im[3] === "l" ? "pl" : im[3] === "r" ? "pr" : ""}"><img src="${im[2]}" alt="${esc(im[1])}" loading="lazy" />${im[1] ? `<figcaption>${esc(im[1])}</figcaption>` : ""}</figure>`;
    const lines = b.split("\n");
    if (lines.every(l => /^[-・] ?/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^[-・] ?/, ""))}</li>`).join("")}</ul>`;
    return mixed(lines, cfg);
  }).join("\n");
}

const plain = t => String(t).replace(/\*\*|^[LR][:：] ?|^:::q?|^---$|^!\[.*?\]\(.*?\)(?:\{[lr]\})?$/gm, "").replace(/[#\-・\s]+/g, " ").trim();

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
strong{font-weight:800}
.del{border:1px solid #fecaca;background:#fef2f2;color:#dc2626;font-size:12px;font-weight:700;padding:6px 12px;border-radius:999px;cursor:pointer}
.adm{margin:16px 0 0}
.navs{display:flex;gap:6px}
.del{text-decoration:none}
.info{width:100%;border-collapse:collapse;margin:0 0 24px}
.info th,.info td{border-bottom:1px solid var(--border);padding:10px 8px;text-align:left;font-size:14px;vertical-align:top}
.info th{width:7em;color:var(--muted);font-weight:700}
.chat{margin:0 0 20px}
.row{display:flex;gap:8px;margin:0 0 12px;align-items:flex-start}
.row.r{flex-direction:row-reverse}
.av{width:40px;height:40px;border-radius:50%;background:var(--soft);display:grid;place-items:center;font-size:22px;overflow:hidden;flex-shrink:0}
.av img{width:100%;height:100%;object-fit:cover;display:block}
.bd{max-width:78%}
.row.r .bd{text-align:right}
.nm{font-size:11px;color:var(--muted);margin-bottom:2px}
.bb{display:inline-block;text-align:left;padding:9px 13px;border-radius:14px;background:var(--soft);font-size:14.5px;line-height:1.6;word-break:break-word}
.row.r .bb{background:#eef2f7}
.qcard{background:var(--coral);border-radius:18px;padding:10px 10px 9px;margin:0 0 24px}
.qc-top{display:flex;align-items:center;margin-bottom:7px;min-height:22px}
.qc-badge{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:800;padding:2px 9px 2px 3px;border-radius:999px;background:#fff;color:var(--coral-dark)}
.qc-badge img{width:18px;height:18px;border-radius:50%;object-fit:cover;display:block}
.qc-date{margin-left:auto;color:#fff;font-size:11.5px;font-weight:700}
.qc-white{background:#fff;border-radius:12px;padding:13px 13px 12px}
.qc-title{margin:0 0 4px;font-weight:800;font-size:14.5px;line-height:1.5;word-break:break-word}
.qc-text{margin:0;font-weight:600;font-size:14px;line-height:1.7;word-break:break-word}
.qc-ans{margin-top:12px;padding:10px 12px;background:var(--soft);border-left:3px solid var(--coral);border-radius:8px;font-size:13px;line-height:1.7;word-break:break-word}
.qc-ans-h{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;color:var(--coral-dark);margin-bottom:4px}
.qc-ans-h img{width:22px;height:22px;border-radius:50%;object-fit:cover;display:block}
.qc-foot{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;padding:0 2px}
.qc-chip{font-size:10.5px;font-weight:800;color:#fff;background:rgba(255,255,255,.24);padding:2px 9px;border-radius:999px}
.qc-chip.ask{background:#fff;color:var(--coral-dark)}
article{display:flow-root}
.pic{margin:0 0 20px;text-align:center}
.pic img{max-width:100%;height:auto;border-radius:10px}
.pic figcaption{font-size:12px;color:var(--muted);margin-top:4px}
.pl{float:left;width:46%;margin:4px 14px 10px 0}
.pr{float:right;width:46%;margin:4px 0 10px 14px}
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
<header class="hd"><a class="brand" href="/">${NAME}</a><span class="navs"><a class="nav" href="/articles/">記事</a><a class="nav" href="/archive/">過去記事</a></span></header>
<main>
${main}
</main>
<footer class="ft"><a href="/">質問箱にもどる</a> ・ <a href="/articles/">記事一覧</a> ・ <a href="/archive/">過去記事</a><br><a href="/about.html">運営者情報</a> ・ <a href="/privacy.html">プライバシーポリシー</a> ・ <a href="/contact.html">お問い合わせ</a></footer>
${ADMIN_JS}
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
  const quote = q.text ? qcard(q) : "";
  const main = `<article><h1>${esc(a.title)}</h1><p class="date">${esc(a.date)}</p>${quote}${toHtml(a.body, a.speakers)}<p class="back"><a href="${a.kind === "past" ? "/archive/" : "/articles/"}">← ${a.kind === "past" ? "過去記事" : "記事"}一覧へ</a></p><p class="adm"><a class="del" data-edit-article href="/#edit=${a.slug}" hidden>✎ 編集</a> <button class="del" data-del-article="${a.slug}" hidden>🗑 この記事を削除（管理者のみ）</button></p></article>`;
  const desc = plain(a.body).slice(0, 100);
  await writeFile(`articles/${a.slug}.html`, page({ title: a.title, desc, path: `/articles/${a.slug}.html`, main }));
  keep.add(`${a.slug}.html`);
}
for (const f of await readdir("articles")) {
  if (f.endsWith(".html") && !keep.has(f)) await unlink(`articles/${f}`);   // 削除された記事のページを消す
}

const listHtml = arr => arr.length
  ? `<ul class="list">${arr.map(a => `<li><a href="/articles/${a.slug}.html">${esc(a.title)}</a><p class="ex">${esc(a.date)}　${esc(plain(a.body).slice(0, 60))}…</p><p class="adm"><a class="del" data-edit-article href="/#edit=${a.slug}" hidden>✎ 編集</a> <button class="del" data-del-article="${a.slug}" hidden>🗑 削除</button></p></li>`).join("")}</ul>`
  : `<p>まだ記事はありません。</p>`;
const normal = articles.filter(a => a.kind !== "past");
const past = articles.filter(a => a.kind === "past").sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug < b.slug ? 1 : -1));   // 日付の新しい順
await mkdir("archive", { recursive: true });
await writeFile("articles/index.html", page({
  title: "記事一覧",
  desc: `${NAME}の記事一覧です。寄せられた質問をお題に、ありりあさんの回答や考えをまとめています。`,
  path: "/articles/",
  main: `<h1>記事一覧</h1><p class="date">ありりあの記事の一覧です。</p>${listHtml(normal)}<p class="back"><a href="/archive/">📚 過去記事一覧はこちら</a></p>`
}));
await writeFile("archive/index.html", page({
  title: "過去記事一覧",
  desc: `${NAME}の過去記事の一覧です。これまでに書いた記事を読めます。`,
  path: "/archive/",
  main: `<h1>過去記事一覧</h1><p class="date">これまでに書いた記事です。</p>${listHtml(past)}<p class="back"><a href="/articles/">← 記事一覧へ</a></p>`
}));

// ---- 運営者情報・プライバシーポリシー・お問い合わせ ----
const xLink = `<a href="https://x.com/${X_ID}" target="_blank" rel="noopener">@${X_ID}</a>`;
const aboutMain = `<h1>運営者情報</h1>
<table class="info">
<tr><th>サイト名</th><td>${NAME}</td></tr>
<tr><th>サイトのURL</th><td>${SITE}/</td></tr>
<tr><th>運営者</th><td>${esc(OPERATOR)}</td></tr>
<tr><th>連絡先</th><td>X（旧Twitter）${xLink}</td></tr>
</table>
<h2>このサイトについて</h2>
<p>「ありりあ質問箱」に寄せられた質問と、ありりあの回答・コメントを、読みやすくまとめたアーカイブサイトです。質問をお題にした記事も、掲載しています。</p>
<p>質問は、匿名で寄せられたものです。一部の言葉は、伏せ字にして表示しています。コメント欄では、どなたでも、ニックネームで感想を書けます。</p>
<h2>ご利用にあたって</h2>
<p>掲載している内容は、投稿者や運営者の個人的な意見です。内容の正確さや安全性を、保証するものではありません。個人情報の取り扱いは、<a href="/privacy.html">プライバシーポリシー</a>をご覧ください。ご連絡は、<a href="/contact.html">お問い合わせ</a>からお願いします。</p>`;

const contactMain = `<h1>お問い合わせ</h1>
<p>当サイトへのお問い合わせは、X（旧Twitter）の ${xLink} へ、DM またはリプライでお願いします。</p>
<h2>お問い合わせの例</h2>
<ul>
<li>サイトの内容や、表示の不具合について</li>
<li>コメントや質問の、削除のご依頼</li>
<li>個人情報の開示・削除のご依頼</li>
<li>その他、運営者への連絡</li>
</ul>
<p>お返事には、お時間をいただくことがあります。</p>
<h2>質問を送りたいとき</h2>
<p>ありりあへの質問は、<a href="${ASK_URL}" target="_blank" rel="noopener">質問箱</a>から送れます。</p>`;

const privacyMain = `<h1>プライバシーポリシー</h1>
<p class="date">制定日：${ENACTED}</p>
<p>${NAME}（以下「当サイト」）は、運営者（${esc(OPERATOR)}）が運営しています。当サイトでの、利用者の情報の取り扱いについて、次のとおり定めます。</p>
<h2>1. 取得する情報と、利用の目的</h2>
<ul>
<li>コメントを投稿するとき：ニックネーム、コメントの内容、投稿の日時、IPアドレス。コメントの表示のほか、荒らしや不正な利用の防止、連続投稿の制限のために使います。IPアドレスは公開せず、運営者だけが確認できます。</li>
<li>「いいね」「よくないね」：押した記録は、お使いの端末のブラウザ（ローカルストレージ）に保存されます。反応の合計の数は、サイトのデータベースに保存されます。</li>
<li>お問い合わせ：X（旧Twitter）でいただいた内容を、お返事のために使います。</li>
</ul>
<h2>2. 第三者への提供</h2>
<p>法令に基づく場合を除き、取得した情報を、本人の同意なく第三者に提供しません。</p>
<h2>3. 外部サービスの利用</h2>
<p>当サイトは、次の外部サービスを利用しています。</p>
<ul>
<li>Supabase：コメントなどのデータの保存</li>
<li>GitHub Pages：サイトの公開</li>
<li>Notion：質問の管理</li>
<li>Google AdSense：広告の配信（利用することがあります）</li>
</ul>
<h2>4. 広告について</h2>
<p>当サイトは、第三者配信の広告サービス「Google AdSense」を利用することがあります。広告配信事業者は、利用者の興味に応じた広告を表示するために、Cookieを使用することがあります。</p>
<p>Cookieを無効にする方法や、パーソナライズ広告を無効にする方法は、<a href="https://adssettings.google.com/" target="_blank" rel="noopener">Googleの広告設定</a>で確認できます。詳しくは、<a href="https://policies.google.com/technologies/ads?hl=ja" target="_blank" rel="noopener">Googleの広告に関するポリシー</a>をご覧ください。</p>
<h2>5. コメントの取り扱い</h2>
<p>コメントや質問の内容は、投稿者個人の意見です。法令や公序良俗に反するもの、他の人を傷つけるものなどは、運営者の判断で、予告なく削除することがあります。</p>
<h2>6. 情報の開示・訂正・削除</h2>
<p>ご自身が投稿したコメントなどの、開示や削除をご希望のときは、<a href="/contact.html">お問い合わせ</a>からご連絡ください。ご本人であることを確認できた場合に、対応します。</p>
<h2>7. 改定</h2>
<p>このポリシーは、必要に応じて、内容を改定することがあります。改定した場合は、このページでお知らせします。</p>`;

for (const [file, title, desc, main] of [
  ["about.html", "運営者情報", `${NAME}の運営者情報です。`, aboutMain],
  ["privacy.html", "プライバシーポリシー", `${NAME}のプライバシーポリシーです。取得する情報、広告、Cookieの取り扱いについて説明します。`, privacyMain],
  ["contact.html", "お問い合わせ", `${NAME}へのお問い合わせ方法です。`, contactMain],
]) await writeFile(file, page({ title, desc, path: `/${file}`, main }));

// ---- サイトマップ・robots.txt ----
const urls = [["/", ""], ["/articles/", articles[0]?.date || ""], ["/archive/", past[0]?.date || ""], ["/about.html", ""], ["/privacy.html", ""], ["/contact.html", ""], ...articles.map(a => [`/articles/${a.slug}.html`, a.date])];
await writeFile("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, d]) => `<url><loc>${SITE}${p}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`);
await writeFile("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);

console.log(`記事${articles.length}件のページを作りました`);
