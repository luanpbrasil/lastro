import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["tests/kg-text-entry.ts"], bundle: true, write: false, format: "esm", platform: "node" });
const { KG, KG_TEXTS, edgeKey, edgeNote, nodeName, nodeSummary, textLang, namesPolitics } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

// What a card shows from the map: node names and summaries, and the notes on these edges (shared/stance.ts).
const SHOWN = new Set(["opposes", "tested_in"]);

test("every node has an English and a Spanish name and summary", () => {
  for (const lang of ["en", "es"]) {
    for (const n of KG.nodes) {
      const tr = KG_TEXTS[lang].nodes[n.id];
      assert.ok(tr?.name?.trim() && tr?.summary?.trim(), `${lang} ${n.id}`);
    }
    for (const id of Object.keys(KG_TEXTS[lang].nodes)) assert.ok(KG.nodes.some((n) => n.id === id), `${lang} stale node ${id}`);
  }
});

test("every note a card shows has an English and a Spanish text, and none is stale", () => {
  const keys = new Set(KG.edges.filter((e) => e.note && SHOWN.has(e.type)).map(edgeKey));
  for (const lang of ["en", "es"]) {
    for (const k of keys) assert.ok(KG_TEXTS[lang].notes[k]?.trim(), `${lang} ${k}`);
    for (const k of Object.keys(KG_TEXTS[lang].notes)) assert.ok(keys.has(k), `${lang} stale note ${k}`);
  }
});

test("lookups: Portuguese stays as it is; English and Spanish come from kg-i18n.json", () => {
  const n = KG.nodes.find((x) => x.id === "s_dominancia");
  assert.equal(nodeName(n, "pt"), n.name);
  assert.equal(nodeName(n, "en"), "Fiscal dominance");
  assert.equal(nodeName(n, "es"), "Dominancia fiscal");
  assert.equal(nodeSummary(n, "pt"), n.summary);
  assert.match(nodeSummary(n, "en"), /^When debt is high/);
  const e = KG.edges.find((x) => edgeKey(x) === "s_mmt opposes s_dominancia");
  assert.equal(edgeNote(e.note, "pt"), e.note);
  assert.equal(edgeNote(e.note, "en"), "Can high debt in a country's own currency force inflation?");
  assert.equal(edgeNote(undefined, "en"), undefined);
});

test("translations name no party or politician", () => {
  for (const lang of ["en", "es"]) {
    const texts = [...Object.values(KG_TEXTS[lang].nodes).flatMap((x) => [x.name, x.summary]), ...Object.values(KG_TEXTS[lang].notes)];
    for (const s of texts) assert.deepEqual(namesPolitics(s), [], s);
  }
});

test("card language: read off the card's text, interface language on a tie", () => {
  const cases = [
    ["en", "The speaker argues the central bank's traditional remedy for containing inflation, high interest rates, is no longer the most modern tool."],
    ["en", "The author argues that Brazil's high-interest-rate approach to controlling inflation is itself driving up the public debt."],
    ["pt", "O falante afirma que a Selic do Brasil é mais alta que a da Ucrânia, um país em guerra."],
    ["pt", "Juro alto segura a inflação"],
    ["es", "El orador sostiene que la deuda pública ya supera el 80% del PIB y que el banco central debe actuar."],
    ["es", "La deuda pública ya supera el 80% del PIB"],
  ];
  for (const [want, text] of cases) for (const fallback of ["pt", "en"]) assert.equal(textLang(text, fallback), want, `${text} (${fallback})`);
  assert.equal(textLang("Selic 13,75%", "en"), "en");
  assert.equal(textLang("Selic 13,75%", "pt"), "pt");
});
