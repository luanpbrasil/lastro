import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

// A figure said in a video with no period of its own is checked against the official data as published by the day the
// video came out, not today's. IPCA over 12 months, by reference month; each comes out about 40 days after the month starts.
const ipca = [["01/03/2023", "4.65"], ["01/04/2023", "4.18"], ["01/05/2023", "3.94"], ["01/06/2023", "3.16"]].map(([data, valor]) => ({ data, valor }));
const quote = "a inflação em doze meses está em quatro vírgula dois por cento";
const fact = (claimed) => ({ quote, headline: "Inflação em 12 meses", paraphrase: "O falante afirma que a inflação acumulada em doze meses está em torno de quatro por cento.", kind: "fact", nodes: [], indicator: "ipca_12m", claimed_value: claimed, period: null });
const bundle = await build({ entryPoints: ["tests/post-worker-entry.ts"], bundle: true, write: false, format: "esm", platform: "browser", loader: { ".json": "json" } });

async function card(claimed, publishedAt) {
  const outbound = (req) => {
    if (req.url.includes("youtube.com/oembed")) return Response.json({ title: "Inflação e juros no Brasil", author_name: "Canal" });
    if (req.url.includes("bcdata.sgs.13522")) return Response.json(ipca);
    return new Response("no fixture", { status: 503 });
  };
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"], serviceBindings: { MODEL: () => Response.json({ response: { units: [fact(claimed)] }, usage: { neurons: 10 } }) }, outboundService: outbound }));
  try {
    const db = await mf.getD1Database("DB");
    for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort()) {
      const sql = await readFile(`migrations/${name}`, "utf8");
      for (const statement of sql.replace(/--[^\n]*/g, "").split(";").filter((s) => s.trim())) await db.prepare(statement).run();
    }
    const send = (path, body) => mf.dispatchFetch(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const { session } = await (await send("/api/videos/abcDEF12345/sessions", { source: "captions", ...(publishedAt ? { publishedAt } : {}) })).json();
    assert.equal((await send("/api/videos/abcDEF12345/transcript", { session, lang: "pt", segments: [{ s: 0, d: 8000, t: `bom dia ${quote}` }] })).status, 202);
    const { cards } = await (await mf.dispatchFetch("http://localhost/api/videos/abcDEF12345/cards?after=0")).json();
    assert.equal(cards.length, 1);
    return cards[0].check;
  } finally { await mf.dispose(); }
}

test("as of the publish day: the latest figure out by then, not a later one", async () => {
  // Published 5 June 2023: May's figure isn't out yet (about 10 June), April's is.
  const check = await card(4.2, "2023-06-05T08:00:00-07:00");
  assert.equal(check.verdict, "confere");
  assert.equal(check.official.value, 4.18);
  assert.equal(check.official.date, "2023-04-01");
  assert.equal(check.official.asOf, "2023-06-05");
  assert.ok(check.official.series.every((p) => p.date <= "2023-04-01"), "the chart stops at that figure");
});

test("the release before also counts, and today's figure doesn't match an old video", async () => {
  const previous = await card(4.6, "2023-06-05");
  assert.equal(previous.verdict, "confere");
  assert.equal(previous.official.date, "2023-03-01");
  assert.equal((await card(3.16, "2023-06-05")).verdict, "diferente");
});

test("with no publish date, the latest figure, as before", async () => {
  const check = await card(3.16, undefined);
  assert.equal(check.verdict, "confere");
  assert.equal(check.official.date, "2023-06-01");
  assert.equal(check.official.asOf, undefined);
});

test("a publish date that isn't a real past day is ignored", async () => {
  assert.equal((await card(3.16, "2099-01-01")).official.asOf, undefined);
  assert.equal((await card(3.16, "2023-02-30")).official.asOf, undefined);
});

test("official responses are cached: a second video with the same figure doesn't call BCB again", async () => {
  let bcb = 0;
  const outbound = (req) => {
    if (req.url.includes("youtube.com/oembed")) return Response.json({ title: "Inflação e juros no Brasil", author_name: "Canal" });
    if (req.url.includes("bcdata.sgs.13522")) { bcb++; return Response.json(ipca); }
    return new Response("no fixture", { status: 503 });
  };
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"], serviceBindings: { MODEL: () => Response.json({ response: { units: [fact(4.2)] }, usage: { neurons: 10 } }) }, outboundService: outbound }));
  try {
    const db = await mf.getD1Database("DB");
    for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort()) {
      const sql = await readFile(`migrations/${name}`, "utf8");
      for (const statement of sql.replace(/--[^\n]*/g, "").split(";").filter((s) => s.trim())) await db.prepare(statement).run();
    }
    const send = (path, body) => mf.dispatchFetch(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    for (const id of ["abcDEF12345", "abcDEF12346"]) {
      const { session } = await (await send(`/api/videos/${id}/sessions`, { source: "captions", publishedAt: "2023-06-05" })).json();
      assert.equal((await send(`/api/videos/${id}/transcript`, { session, lang: "pt", segments: [{ s: 0, d: 8000, t: `bom dia ${quote}` }] })).status, 202);
    }
    assert.equal(bcb, 1);
    const { cards } = await (await mf.dispatchFetch("http://localhost/api/videos/abcDEF12346/cards?after=0")).json();
    assert.equal(cards[0].check.official.value, 4.18, "the second video's card was checked, from the cache");
  } finally { await mf.dispose(); }
});
