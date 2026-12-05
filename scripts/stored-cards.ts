/**
 * Apply rules added after cards were saved to the cards already in D1, as SQL for a person to review and run.
 * It reads JSON dumps of the database and prints SQL; it never connects to the database itself.
 *
 *   names    Lastro's own card text never names a party or politician (shared/politics.ts). Cards saved before the
 *            Worker checked it get the same treatment now: a paraphrase that names one drops the card; a headline is
 *            cleared; a context is cleared with its counterpoint; a counterpoint is cleared. Video cards and X posts.
 *   listing  "Recently analysed" lists a video only when it reads as economics or politics and one of its cards is
 *            linked to the knowledge graph (migration 0011). Videos analysed before start unlisted; this lists those
 *            that qualify. Their topic comes from the title alone (the description isn't stored).
 *
 * Dumps, from webapp/ (wrangler's --json output, or a plain array of rows):
 *   pnpm wrangler d1 execute lastro-live --remote --json --command "SELECT id, video_id, card FROM cards" > cards.json
 *   pnpm wrangler d1 execute lastro-live --remote --json --command "SELECT id, cards FROM post_results" > posts.json
 *   pnpm wrangler d1 execute lastro-live --remote --json --command "SELECT id, title, topic, listed FROM videos" > videos.json
 * Then, from the repository root:
 *   pnpm stored-cards names cards.json posts.json > names.sql
 *   pnpm stored-cards listing videos.json cards.json > listing.sql
 * Read the SQL, then: pnpm wrangler d1 execute lastro-live --remote --file names.sql
 * A summary goes to stderr.
 */
import { readFileSync } from "node:fs";
import { namesPolitics } from "../shared/politics";
import { isTopical } from "../webapp/src/worker/topic";

export interface CardRow { id: number; video_id: string; card: string }
export interface PostRow { id: string; cards: string }
export interface VideoRow { id: string; title: string; topic: number | null; listed: number }

type StoredText = { paraphrase?: string; headline?: string; context?: string; counterpoint?: string; counterpointBy?: string; nodes?: unknown[]; check?: { official?: unknown } | null };

const named = (text: unknown) => typeof text === "string" && namesPolitics(text).length > 0;
const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** What the Worker's rules do to one card today: "drop" it, or the fields to remove (none: it passes). */
export function nameFix(card: StoredText): "drop" | string[] {
  if (named(card.paraphrase)) return "drop";
  const remove: string[] = [];
  if (named(card.headline)) remove.push("headline");
  if (named(card.context)) remove.push("context", "counterpoint", "counterpointBy");
  else if (named(card.counterpoint)) remove.push("counterpoint", "counterpointBy");
  return remove.filter((f) => f in card);
}

export function namesSql(cards: CardRow[], posts: PostRow[]): { sql: string[]; dropped: number; cleared: number; posts: number } {
  const sql: string[] = [];
  let dropped = 0;
  let cleared = 0;
  const touched = new Set<string>();
  for (const row of cards) {
    const fix = nameFix(JSON.parse(row.card) as StoredText);
    if (fix === "drop") {
      sql.push(`DELETE FROM cards WHERE id = ${Number(row.id)};`);
      touched.add(row.video_id);
      dropped++;
    } else if (fix.length) {
      sql.push(`UPDATE cards SET card = json_remove(card, ${fix.map((f) => sqlText(`$.${f}`)).join(", ")}) WHERE id = ${Number(row.id)};`);
      cleared++;
    }
  }
  if (touched.size) {
    // Keep the history's counters right after dropping cards.
    sql.push(
      `UPDATE videos SET card_count = (SELECT COUNT(*) FROM cards WHERE cards.video_id = videos.id), ` +
        `fact_count = (SELECT COUNT(*) FROM cards WHERE cards.video_id = videos.id AND json_extract(cards.card, '$.check.official') IS NOT NULL) ` +
        `WHERE id IN (${[...touched].map(sqlText).join(", ")});`,
    );
  }
  let postsChanged = 0;
  for (const row of posts) {
    const before = JSON.parse(row.cards) as StoredText[];
    let changed = false;
    const after = before.flatMap((card) => {
      const fix = nameFix(card);
      if (fix === "drop") {
        changed = true;
        dropped++;
        return [];
      }
      if (!fix.length) return [card];
      changed = true;
      cleared++;
      return [Object.fromEntries(Object.entries(card).filter(([k]) => !fix.includes(k)))];
    });
    if (!changed) continue;
    postsChanged++;
    sql.push(`UPDATE post_results SET cards = ${sqlText(JSON.stringify(after))}${after.length ? "" : ", status = 'empty'"} WHERE id = ${sqlText(row.id)};`);
  }
  return { sql, dropped, cleared, posts: postsChanged };
}

export function listingSql(videos: VideoRow[], cards: CardRow[]): { sql: string[]; listed: string[] } {
  const linked = new Set(cards.filter((r) => ((JSON.parse(r.card) as StoredText).nodes ?? []).length > 0).map((r) => r.video_id));
  const sql: string[] = [];
  const listed: string[] = [];
  for (const v of videos) {
    const topic = v.topic ?? (isTopical(v.title) ? 1 : 0);
    if (v.topic === null) sql.push(`UPDATE videos SET topic = ${topic} WHERE id = ${sqlText(v.id)} AND topic IS NULL;`);
    if (topic === 1 && linked.has(v.id) && v.listed !== 1) {
      sql.push(`UPDATE videos SET listed = 1 WHERE id = ${sqlText(v.id)};`);
      listed.push(v.id);
    }
  }
  return { sql, listed };
}

/** wrangler's `--json` output ([{ results: [...] }]) or a plain array of rows. */
function rows<T>(path: string): T[] {
  const data = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (Array.isArray(data) && data.length && typeof data[0] === "object" && data[0] !== null && "results" in data[0]) {
    return (data as { results: T[] }[]).flatMap((d) => d.results);
  }
  return data as T[];
}

const [mode, a, b] = process.argv.slice(2);
if (mode === "names" && a) {
  const r = namesSql(rows<CardRow>(a), b ? rows<PostRow>(b) : []);
  console.log(r.sql.join("\n"));
  console.error(`names: ${r.dropped} card(s) dropped, ${r.cleared} cleared, ${r.posts} post result(s) changed`);
} else if (mode === "listing" && a && b) {
  const r = listingSql(rows<VideoRow>(a), rows<CardRow>(b));
  console.log(r.sql.join("\n"));
  console.error(`listing: ${r.listed.length} video(s) listed${r.listed.length ? `: ${r.listed.join(", ")}` : ""}`);
} else if (mode) {
  console.error("usage: pnpm stored-cards names <cards.json> [<posts.json>] | listing <videos.json> <cards.json>");
  process.exit(2);
}
