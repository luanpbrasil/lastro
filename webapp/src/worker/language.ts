import { detectFrom, type AudioTrack, type CaptionTrack, type DetectedLanguage, type PlayerTracks } from "../language-detect";

/**
 * Which language a YouTube video is spoken in, for the web page, so it can set Chrome's speech recognition before
 * listening. Chrome can't detect the language itself, and recognising in the wrong one returns almost nothing.
 * The order (original audio, automatic captions, title) is in src/language-detect.ts, shared with the extension,
 * which reads the same player data from the page the viewer has open and never calls this.
 * Only the video id goes to YouTube; nothing about the viewer.
 */

export type { DetectedLanguage, LanguageSource } from "../language-detect";

const FETCH_TIMEOUT_MS = 5000;
/** The player response sits ~0.8–0.9 MB into the page; stop reading once it has gone by. */
const MAX_PAGE_CHARS = 1_400_000;
const START_MARKER = "ytInitialPlayerResponse";
const DETAILS_MARKER = '"videoDetails"';
/** In videoDetails, the key right after shortDescription: once it is in, the tracks and the description are too. */
const END_MARKER = '"isCrawlable"';
/** videoDetails is short; if END_MARKER never shows up, stop this far past its start anyway. */
const MAX_DETAILS_CHARS = 24_000;
/** microformat, with the publish date, comes a little after videoDetails; stop this far past it if it never does. */
const PUBLISH_MARKER = '"publishDate":"';
const MAX_PUBLISH_CHARS = 250_000;
const MAX_DESCRIPTION_CHARS = 1500;

/** The JSON array that starts at `from` (an index just past `[`'s key), found by matching brackets outside strings. */
function arrayAt(text: string, from: number): unknown[] | null {
  const start = text.indexOf("[", from);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length && i < start + 200_000; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1)) as unknown[];
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Read the watch page only as far as the player response. Null if YouTube doesn't answer with the page. */
async function playerSection(videoId: string): Promise<string | null> {
  const r = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
      "accept-language": "en",
      // Skips the cookie-consent page YouTube shows to requests from some regions.
      cookie: "SOCS=CAI",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!r.ok || !r.body) return null;
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let start = -1;
  let details = -1;
  let detailsDone = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    // Search only the new part (plus a marker's length of overlap), so a long page isn't rescanned on every chunk:
    // the free plan allows 10 ms of CPU per request.
    const from = Math.max(0, text.length - 32);
    text += decoder.decode(value, { stream: true });
    if (start < 0) start = text.indexOf(START_MARKER, from);
    if (start >= 0 && details < 0) details = text.indexOf(DETAILS_MARKER, Math.max(start, from));
    if (details >= 0 && !detailsDone) detailsDone = text.indexOf(END_MARKER, Math.max(details, from)) >= 0 || text.length > details + MAX_DETAILS_CHARS;
    if (detailsDone) {
      const at = text.indexOf(PUBLISH_MARKER, Math.max(details, from));
      if ((at >= 0 && text.length >= at + PUBLISH_MARKER.length + 10) || text.length > details + MAX_PUBLISH_CHARS) break;
    }
    if (text.length > MAX_PAGE_CHARS) break;
  }
  void reader.cancel().catch(() => {});
  return start >= 0 ? text.slice(start) : null;
}

/** The tracks in the watch page's text, without parsing the whole player response (CPU budget). */
export function tracksFromSection(section: string): PlayerTracks {
  const audio: AudioTrack[] = [];
  for (const m of section.matchAll(/"audioTrack":(\{[^{}]*\})/g)) {
    try {
      audio.push(JSON.parse(m[1]) as AudioTrack);
    } catch {
      /* not JSON: skip */
    }
  }
  const at = section.indexOf('"captionTracks":');
  const captions = at >= 0 ? ((arrayAt(section, at) ?? []) as CaptionTrack[]) : [];
  return { audio, captions };
}

/** videoDetails.shortDescription from the watch page's text, for the topic check only (never stored). "" if absent. */
export function descriptionFromSection(section: string): string {
  const m = /"shortDescription":"((?:[^"\\]|\\.)*)"/.exec(section);
  if (!m) return "";
  try {
    return (JSON.parse(`"${m[1]}"`) as string).slice(0, MAX_DESCRIPTION_CHARS);
  } catch {
    return "";
  }
}

/** microformat.playerMicroformatRenderer.publishDate's day (YYYY-MM-DD), or null. */
export function publishDateFromSection(section: string): string | null {
  return /"publishDate":"(\d{4}-\d{2}-\d{2})/.exec(section)?.[1] ?? null;
}

/** The spoken language, the description and the publish date, from one read of the watch page. */
export async function readWatchPage(videoId: string, title: string): Promise<{ language: DetectedLanguage | null; description: string; published: string | null }> {
  let tracks: PlayerTracks | null = null;
  let description = "";
  let published: string | null = null;
  try {
    const section = await playerSection(videoId);
    tracks = section ? tracksFromSection(section) : null;
    description = section ? descriptionFromSection(section) : "";
    published = section ? publishDateFromSection(section) : null;
  } catch (err) {
    console.error("watch page lookup failed", videoId, err instanceof Error ? err.message : String(err));
  }
  return { language: detectFrom(tracks, title), description, published };
}
