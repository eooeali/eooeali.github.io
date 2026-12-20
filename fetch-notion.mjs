// Notion DB → data/questions.json
// 実行: NOTION_TOKEN=xxx NOTION_DATABASE_ID=yyy node scripts/fetch-notion.mjs
import { writeFile, mkdir, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname } from "node:path";

const TOKEN = process.env.NOTION_TOKEN;
const DB_ID = process.env.NOTION_DATABASE_ID;
if (!TOKEN || !DB_ID) {
  console.error("NOTION_TOKEN と NOTION_DATABASE_ID を設定してください");
  process.exit(1);
}

// ★ Notionの列名に合わせて、ここだけ書き換えてください
const PROP = {
  title: "タイトル",       // タイトル列
  images: "ファイル&メディア", // 見つからなければ、最初の「ファイル&メディア」型の列を自動で使います
  body: "質問本文",       // テキスト列
  tag: "回答希望",            // 選択: ありりあ答えて / 答えなくていいよ
  category: "ジャンル",   // 選択: 意見批判 など
  createdAt: "作成日時",  // 「作成日時」型 または 「日付」型
  answer: "コメント"      // テキスト列(管理人の回答として使う)
};

// 整理前の旧ジャンル名 → 新しい4種類(Notionの過去データは書き換えなくても、サイトでは新しい名前で表示されます)
const GENRE_MAP = {
  "意見批判": "意見批判・炎上事案",
  "炎上事案": "意見批判・炎上事案",
  "恋愛相談": "恋愛相談・惚気・幸せ報告",
  "惚気•幸せ報告": "恋愛相談・惚気・幸せ報告",
  "惚気・幸せ報告": "恋愛相談・惚気・幸せ報告",
  "悩み愚痴": "お悩み相談",
  "雑種": "その他・雑種",
  "注意喚起": "その他・雑種",
  "その他": "その他・雑種"
};

const plain = (arr = []) => arr.map(t => t.plain_text).join("");

function readProp(p) {
  if (!p) return "";
  switch (p.type) {
    case "title": return plain(p.title);
    case "rich_text": return plain(p.rich_text);
    case "select": return p.select ? p.select.name : "";
    case "created_time": return p.created_time;
    case "date": return p.date ? p.date.start : "";
    default: return "";
  }
}

// ISO → "2026/12/18 22:14"(日本時間)
function formatJST(iso) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).formatToParts(new Date(iso));
  const g = type => parts.find(p => p.type === type).value;
  return `${g("year")}/${g("month")}/${g("day")} ${g("hour")}:${g("minute")}`;
}

// Notionにアップロードした画像のURLは約1時間で失効するため、リポジトリの images/ に保存して使う
async function saveImage(file) {
  if (file.type === "external") return file.external.url;
  const url = file.file.url;
  const u = new URL(url);
  const ext = (extname(u.pathname).toLowerCase() || ".jpg").replace(/[^.a-z0-9]/g, "");
  const path = `images/${createHash("sha1").update(u.pathname).digest("hex").slice(0, 16)}${ext}`;
  try {
    await access(path);
  } catch {
    const res = await fetch(url);
    if (!res.ok) { console.warn(`画像を取得できませんでした (${res.status})`); return null; }
    await writeFile(path, Buffer.from(await res.arrayBuffer()));
  }
  return path;
}

async function fetchAll() {
  const pages = [];
  let cursor;
  do {
    const res = await fetch(`https://api.notion.com/v1/databases/${DB_ID}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ page_size: 100, start_cursor: cursor })
    });
    if (!res.ok) throw new Error(`Notion API ${res.status}: ${await res.text()}`);
    const data = await res.json();
    pages.push(...data.results);
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return pages;
}

const pages = await fetchAll();

await mkdir("data", { recursive: true });
await mkdir("images", { recursive: true });

const questions = [];
for (const page of pages) {
  const props = page.properties;
  const text = readProp(props[PROP.body]);
  if (!text) continue;
  const fileProp = props[PROP.images] || Object.values(props).find(p => p.type === "files");
  const files = (fileProp && fileProp.files) || [];
  const images = [];
  for (const f of files) {
    const path = await saveImage(f);
    if (path) images.push(path);
  }
  questions.push({
    id: page.id,
    title: readProp(props[PROP.title]),
    text,
    tag: readProp(props[PROP.tag]),
    category: (g => GENRE_MAP[g] || g)(readProp(props[PROP.category])),
    createdAt: formatJST(readProp(props[PROP.createdAt]) || page.created_time),
    answer: readProp(props[PROP.answer]),
    images
  });
}

await writeFile("data/questions.json", JSON.stringify(questions, null, 2) + "\n");
console.log(`${questions.length}件を data/questions.json に書き出しました`);
