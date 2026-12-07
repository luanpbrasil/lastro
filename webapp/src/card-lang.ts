import type { KgLang } from "../../shared/kg-text";

/**
 * The language a card's own text is written in, so the map's names and notes around it match (shared/kg-text.ts).
 * Post cards are written in the post's language, which the caller passes. Video cards are written by the model and
 * their language is not stored, so it is read off the headline, paraphrase and context: the language with the most
 * of its own short words wins, and the interface language breaks a tie.
 * The Worker uses the same reading to tell the model which language to write a video's cards in, and to drop cards
 * written in another (src/worker/factcheck.ts).
 */
const MARKERS: Record<KgLang, Set<string>> = {
  pt: new Set("não o os do da dos das na nas nos um uma é ao aos pelo pela com mais seu sua isso falante afirma também".split(" ")),
  es: new Set("el los las del la al un una es con más su lo y según orador sostiene también".split(" ")),
  en: new Set("the of and to is that in for with on by its it as are speaker argues says from".split(" ")),
};

function scores(text: string): Record<KgLang, number> {
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const score: Record<KgLang, number> = { pt: 0, es: 0, en: 0 };
  for (const w of words) for (const lang of ["pt", "es", "en"] as const) if (MARKERS[lang].has(w)) score[lang]++;
  // Letters only one of the two Iberian languages uses.
  score.pt += (text.match(/[ãõç]/gi) ?? []).length;
  score.es += (text.match(/ñ|ción\b/gi) ?? []).length;
  return score;
}

export function textLang(text: string, fallback: KgLang): KgLang {
  const score = scores(text);
  const best = (["pt", "es", "en"] as const).reduce((a, b) => (score[b] > score[a] ? b : a), fallback);
  return score[best] > score[fallback] ? best : fallback;
}

/**
 * The language of a long text (a stretch of transcript) when it clearly is Portuguese, English or Spanish: enough of
 * its own short words, and twice as many as any other of the three. Null otherwise (another language, or too little).
 */
export function clearLang(text: string): KgLang | null {
  const score = scores(text);
  const [best, second] = (["pt", "es", "en"] as const).slice().sort((a, b) => score[b] - score[a]);
  return score[best] >= 8 && score[best] >= 2 * score[second] ? best : null;
}

export function cardLang(card: { headline?: string; paraphrase: string; context?: string | null }, fallback: KgLang): KgLang {
  return textLang([card.headline ?? "", card.paraphrase, card.context ?? ""].join(" "), fallback);
}
