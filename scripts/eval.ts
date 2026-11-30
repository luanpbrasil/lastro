/**
 * Eval of the shared code, $0, no model call.
 * 1. Card stance logic (eval/stance-cases.json) against shared/stance.ts.
 * 2. Graph rules on shared/kg.json.
 * 3. Transcript panel parsing (shared/transcript.ts).
 * Model output against the gold labels is checked by `pnpm eval:web` (scripts/eval-web.ts).
 *
 *   pnpm eval
 */
import { readFileSync } from "node:fs";
import type { NodeRole } from "../shared/schema";
import { stanceView } from "../shared/stance";
import { KG, node, opponents, schoolsOf } from "../shared/kg";
import { looseNorm, parseClock, segmentsFromTranscriptResponse } from "../shared/transcript";

interface StanceCase {
  name: string;
  nodes: { id: string; role: NodeRole }[];
  expect: {
    lead?: { id: string; role: NodeRole };
    disagreeIncludes?: string[];
    /** true: no "Quem discorda" at all (e.g. an institution with no opposes edge). */
    disagreeEmpty?: boolean;
    disagreeExcludes?: string[];
    readOpposingIncludes?: string[];
    readOpposingExcludes?: string[];
    readSpeakerIncludes?: string[];
    readSpeakerExcludes?: string[];
  };
}

let pass = 0;
let fail = 0;
const check = (ok: boolean, what: string) => {
  if (ok) pass++;
  else {
    fail++;
    console.log(`    ✗ ${what}`);
  }
};

console.log("1. Card stance logic");
const stance = JSON.parse(readFileSync("eval/stance-cases.json", "utf8")).cases as StanceCase[];
for (const c of stance) {
  const before = fail;
  const v = stanceView({ nodes: c.nodes });
  const e = c.expect;
  const dis = v.disagree.map((d) => d.node.id);
  const opp = v.readOpposing.map((r) => r.title).join(" | ");
  const spk = v.readSpeaker.map((r) => r.title).join(" | ");
  if (e.lead) check(v.lead?.node.id === e.lead.id && v.lead?.role === e.lead.role, `lead ${v.lead?.node.id}/${v.lead?.role}, want ${e.lead.id}/${e.lead.role}`);
  for (const id of e.disagreeIncludes ?? []) check(dis.includes(id), `disagree should include ${id} (got ${dis.join(",")})`);
  for (const id of e.disagreeExcludes ?? []) check(!dis.includes(id), `disagree should exclude ${id} (got ${dis.join(",")})`);
  if (e.disagreeEmpty) check(dis.length === 0, `disagree should be empty (got ${dis.join(",")})`);
  for (const t of e.readOpposingIncludes ?? []) check(opp.includes(t), `opposing reading should include "${t}" (got ${opp})`);
  for (const t of e.readOpposingExcludes ?? []) check(!opp.includes(t), `opposing reading should exclude "${t}" (got ${opp})`);
  for (const t of e.readSpeakerIncludes ?? []) check(spk.includes(t), `speaker reading should include "${t}" (got ${spk})`);
  for (const t of e.readSpeakerExcludes ?? []) check(!spk.includes(t), `speaker reading should exclude "${t}" (got ${spk})`);
  console.log(`  ${fail === before ? "✓" : "✗"} ${c.name}`);
}

console.log("\n2. Graph rules");
{
  const before = fail;
  const DOMAINS = ["economia", "politica", "filosofia"];
  // Parties and active politicians must never be nodes or aliases: the graph maps ideas, not people in office.
  const FORBIDDEN = ["PT", "PL", "PSDB", "MDB", "PSOL", "Novo", "União Brasil", "Republicanos", "Lula", "Bolsonaro", "Haddad", "Tarcísio", "Alckmin", "Dilma", "Ciro Gomes", "Marina Silva", "Boulos", "Moro", "Lira", "Pacheco", "Motta", "Alcolumbre"];
  const forb = new Set(FORBIDDEN.map(looseNorm));
  for (const n of KG.nodes) {
    check(Array.isArray(n.domain) && n.domain.length > 0 && n.domain.every((d) => DOMAINS.includes(d)), `${n.id}: domain ${JSON.stringify(n.domain)}`);
    for (const a of [n.name, ...n.aliases]) check(!forb.has(looseNorm(a)), `${n.id}: alias "${a}" names a party or politician`);
    if (n.type === "school") check(opponents(n.id).length > 0, `${n.id}: school with no opposes edge (empty "Quem discorda")`);
    if (n.type === "thinker") check(opponents(n.id).length > 0 || schoolsOf(n.id).some((s) => opponents(s.id).length > 0), `${n.id}: thinker with no opponent, directly or via its schools`);
  }
  for (const e of KG.edges) check(!!node(e.from) && !!node(e.to), `edge ${e.from} ${e.type} ${e.to}: unknown node`);
  console.log(`  ${fail === before ? "✓" : "✗"} ${KG.nodes.length} nodes, ${KG.edges.length} edges: domains, opponents, no parties or politicians`);
}

console.log("\n3. Transcript panel parsing (synthetic get_transcript response)");
{
  const before = fail;
  const seg = (startMs: string, endMs: string, text: string) => ({
    transcriptSegmentRenderer: { startMs, endMs, snippet: { runs: [{ text }] }, targetId: `abcDEF12345.CgNhc3I.${startMs}.${endMs}` },
  });
  const resp = {
    actions: [{ updateEngagementPanelAction: { content: { transcriptRenderer: { content: { transcriptSearchPanelRenderer: { body: { transcriptSegmentListRenderer: {
      initialSegments: [seg("120", "2520", "Olá,  pessoal."), { transcriptSectionHeaderRenderer: { startMs: "2520" } }, seg("2520", "5000", " a Selic\nsubiu "), seg("5000", "5000", "")],
    } } } } } } } }],
  };
  const r = segmentsFromTranscriptResponse(resp);
  check(r.videoId === "abcDEF12345", `video id from targetId (got ${r.videoId})`);
  check(r.segments.length === 2, `2 segments: chapter headers and empty rows dropped (got ${r.segments.length})`);
  check(JSON.stringify(r.segments[0]) === JSON.stringify({ s: 120, d: 2400, t: "Olá, pessoal." }), `segment shape ${JSON.stringify(r.segments[0])}`);
  check(r.segments[1]?.t === "a Selic subiu", `whitespace collapsed (got ${JSON.stringify(r.segments[1]?.t)})`);
  check(segmentsFromTranscriptResponse({}).segments.length === 0, "empty response: no segments");
  // newer panel (get_panel): macro markers, whole seconds, videoId in the row's watchEndpoint
  const row = (sec: number, ts: string, text: string) => ({
    macroMarkersPanelItemViewModel: {
      item: { timelineItemViewModel: { timestamp: ts, contentItems: [{ transcriptSegmentViewModel: { simpleText: text } }] } },
      onTap: { innertubeCommand: { watchEndpoint: { videoId: "RYUUmoQlBIQ", startTimeSeconds: sec } } },
    },
  });
  const modern = segmentsFromTranscriptResponse({ contents: [{ itemSectionRenderer: { contents: [row(0, "0:00", "Então  vamos lá."), row(6, "0:06", "semana."), { macroMarkersPanelItemViewModel: { item: { timelineItemViewModel: { contentItems: [{ chapter: 1 }] } } } }] } }] });
  check(modern.videoId === "RYUUmoQlBIQ", `modern panel: video id (got ${modern.videoId})`);
  check(JSON.stringify(modern.segments) === JSON.stringify([{ s: 0, d: 6000, t: "Então vamos lá." }, { s: 6000, d: 0, t: "semana." }]), `modern panel: segments ${JSON.stringify(modern.segments)}`);
  check(parseClock("1:02:03") === 3_723_000 && parseClock("4:05") === 245_000 && parseClock("x") === null, "panel clock parsing");
  console.log(`  ${fail === before ? "✓" : "✗"} get_transcript → segments, video id, clock`);
}

console.log(`\n${pass} checks passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
