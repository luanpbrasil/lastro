// Test-only: in-page language detection (extension) and the Worker's watch-page parsing share src/language-detect.ts.
export { cleanTracks, detectFrom, tracksFromPlayerResponse } from "../src/language-detect";
export { tracksFromSection } from "../src/worker/language";
export { descriptionFromSection, publishDateFromSection } from "../src/worker/language";
