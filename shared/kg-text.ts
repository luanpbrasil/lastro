import { KG, type KgEdge, type KgNode } from "./kg";
import i18n from "./kg-i18n.json";

/**
 * The map's names, summaries and edge notes in the language of the card that shows them, so an English or Spanish
 * card has no Portuguese around the model's text. shared/kg.json stays Portuguese because it is also the prompt
 * (kgPromptText); the English and Spanish texts live in kg-i18n.json. Only what a card shows is there: node names and
 * summaries, and the notes on `opposes` and `tested_in` edges. A missing text falls back to the Portuguese one.
 */
export type KgLang = "pt" | "en" | "es";

interface Texts {
  nodes: Record<string, { name: string; summary: string }>;
  notes: Record<string, string>;
}
const TEXTS = i18n as unknown as Record<"en" | "es", Texts>;

export const edgeKey = (e: Pick<KgEdge, "from" | "type" | "to">) => `${e.from} ${e.type} ${e.to}`;

// stance.ts hands notes to the card as text, so they are looked up by their Portuguese wording.
const notesByPt: Record<"en" | "es", Map<string, string>> = { en: new Map(), es: new Map() };
for (const e of KG.edges) {
  if (!e.note) continue;
  for (const lang of ["en", "es"] as const) {
    const text = TEXTS[lang].notes[edgeKey(e)];
    if (text) notesByPt[lang].set(e.note, text);
  }
}

export function nodeName(n: KgNode, lang: KgLang): string {
  return lang === "pt" ? n.name : (TEXTS[lang].nodes[n.id]?.name ?? n.name);
}

export function nodeSummary(n: KgNode, lang: KgLang): string {
  return lang === "pt" ? n.summary : (TEXTS[lang].nodes[n.id]?.summary ?? n.summary);
}

export function edgeNote(note: string | undefined, lang: KgLang): string | undefined {
  if (!note || lang === "pt") return note;
  return notesByPt[lang].get(note) ?? note;
}

/** For tests: the translated texts. */
export const KG_TEXTS = TEXTS;
