import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

// "Recently analysed" lists a video only when its title (and description) read as economics or politics and one of its
// cards is linked to the knowledge graph; a session started with "analyse anyway" never lists it.
const quote = "os juros altos seguram a inflação mas travam o investimento";
const linked = { quote, headline: "Juros altos seguram a inflação", paraphrase: "O falante afirma que juros altos seguram a inflação e travam o investimento.", kind: "theory", nodes: [{ id: "s_novoconsenso", role: "relies_on" }], indicator: null, claimed_value: null, period: null };
const bundle = await build({ entryPoints: ["tests/post-worker-entry.ts"], bundle: true, write: false, format: "esm", platform: "browser", loader: { ".json": "json" } });

async function harness(title, units) {
  const youtube = (req) => req.url.includes("youtube.com/oembed") ? Response.json({ title, author_name: "Canal" }) : new Response("no fixture", { status: 503 });
  const model = () => Response.json({ response: { units }, usage: { neurons: 10 } });
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"], serviceBindings: { MODEL: model }, outboundService: youtube }));
  const db = await mf.getD1Database("DB");
  for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = await readFile(`migrations/${name}`, "utf8");
    for (const statement of sql.replace(/--[^\n]*/g, "").split(";").filter((s) => s.trim())) await db.prepare(statement).run();
  }
  const send = (path, body) => mf.dispatchFetch(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const analyse = async (id, session = {}) => {
    const opened = await send(`/api/videos/${id}/sessions`, session);
    assert.equal(opened.status, 201);
    const { session: token } = await opened.json();
    const reply = await send(`/api/videos/${id}/transcript`, { session: token, lang: "pt-BR", segments: [{ s: 0, d: 6000, t: `bom dia ${quote}` }] });
    assert.equal(reply.status, 202);
  };
  const listed = async () => (await (await mf.dispatchFetch("http://localhost/api/videos")).json()).videos.map((v) => v.id);
  return { mf, db, analyse, listed };
}

test("an economics video with a card linked to the map is listed", async () => {
  const { mf, db, analyse, listed } = await harness("Juros altos e inflação: o que o Banco Central vai fazer com a Selic", [linked]);
  try {
    await analyse("abcDEF12345");
    assert.deepEqual(await listed(), ["abcDEF12345"]);
    assert.equal((await db.prepare("SELECT topic, listed FROM videos").first()).topic, 1);
  } finally { await mf.dispose(); }
});

test("an off-topic video gets its cards but is not listed", async () => {
  const { mf, db, analyse, listed } = await harness("Como dar xeque-mate com rei e torre", [linked]);
  try {
    await analyse("abcDEF12345");
    assert.deepEqual(await listed(), []);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM cards").first()).n, 1);
  } finally { await mf.dispose(); }
});

test("a video whose cards have no link to the map is not listed", async () => {
  const { mf, analyse, listed } = await harness("Juros altos e inflação: o que o Banco Central vai fazer com a Selic", [{ ...linked, nodes: [] }]);
  try {
    await analyse("abcDEF12345");
    assert.deepEqual(await listed(), []);
  } finally { await mf.dispose(); }
});

test("a session started with 'analyse anyway' never lists the video", async () => {
  const { mf, analyse, listed } = await harness("Juros altos e inflação: o que o Banco Central vai fazer com a Selic", [linked]);
  try {
    await analyse("abcDEF12345", { unlisted: true });
    assert.deepEqual(await listed(), []);
  } finally { await mf.dispose(); }
});

test("the description the extension sends counts in the topic check", async () => {
  const { mf, analyse, listed } = await harness("Conversa de domingo", [linked]);
  try {
    await analyse("abcDEF12345", { source: "captions", description: "Juros, inflação, Selic e dívida pública: o Banco Central, a política monetária e a política fiscal do Brasil." });
    assert.deepEqual(await listed(), ["abcDEF12345"]);
  } finally { await mf.dispose(); }
});
