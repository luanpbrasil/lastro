# Changelog

Notable changes to Lastro. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Deploying these changes needs database migrations 0010 to 0012 (`pnpm --filter lastro-live run db:remote`).

### Added

- A daily limit on new X-post analyses per client, and a ceiling on the share of the daily model budget that posts can use. Results already saved are served as before. The extension says when the limit is reached.
- Video figures with no stated period are compared with the official data published by the day the video came out, and the card names that date.
- `pnpm stored-cards` prints SQL that applies newer card rules to cards saved before them, for review before it is run.
- `GET /api/version` returns the commit the app was built from and the build time, to tell which version is live.
- Continuous integration: every pull request and every push to `main` runs the typechecks, the app and extension builds, the unit, Worker and post tests, and the evals on recorded model replies.

### Changed

- "Recently analysed" lists only economics and politics videos with at least one card linked to the knowledge graph. An off-topic video can still be analysed ("Listen anyway" in the web app, "Analyse this video" in the extension), but it isn't listed.
- Cards, contexts and counterpoints are written in the video's language, read from the transcript; text in another language is dropped.
- BCB and IBGE responses are cached: 6 hours for Selic, the dollar and Focus, 24 hours for the rest.
- "Ouvir este vídeo" is offered only in desktop Chrome, where live listening works; other browsers show a short note instead.
- The Worker's logs are kept in the Cloudflare dashboard (Workers observability).
- The README links the extension's Chrome Web Store listing; building it from source is the development path.
- Dated review and run reports from before 0.1.0 moved to `docs/archive/`.

### Fixed

- `pnpm eval:web` replays the recorded runs on a fresh clone, without the transcripts that are kept only locally.
- The Worker and extension post tests time out per test, not per file, so the full suites run in CI.

## [0.1.0] - 2026-11-30

The first release, as deployed at [lastro.lovu.club](https://lastro.lovu.club).

### Added

- **Web app.** Paste a YouTube link and share the tab's audio: Chrome's speech recognition transcribes the video as it plays, and cards arrive about half a minute after each claim. "Recently analysed" opens any video analysed before, with its cards at once.
- **Chrome extension for YouTube** (version 0.4.0, prepared for the Chrome Web Store). The same overlay inside the player. Economics and politics videos are analysed from their captions, so cards are ready before their moment; without captions, listening starts from the toolbar.
- **Chrome extension for X.** A Lastro button on relevant public posts in Portuguese, English and Spanish opens their cards beside the post.
- **Context cards.** Each claim with its exact quote and speaker, the idea behind it from a curated knowledge graph (schools of thought, thinkers, institutions, Brazilian episodes), who disagrees and how that view would answer, and readings for both sides.
- **Official figures.** Numbers about Brazil (Selic, IPCA, unemployment, GDP, public debt, the dollar) are compared with BCB and IBGE data for the same period and shown as matching or differing. Theories and forecasts get no verdict.
- **Languages.** Cards are written in the language of the video or post; the knowledge graph's text is shown in Portuguese, English or Spanish.
- **Models.** Claude Haiku writes the cards, with Workers AI as the fallback, within daily spending caps.
- **Topic classifier.** Lastro offers itself only on videos and posts about economics or politics.
- **Neutral wording.** Lastro's own text never names a party or politician; the speaker's quote stays verbatim.
- A landing page (`/about`) and a privacy policy (`/privacy`).

[Unreleased]: https://github.com/luanpbrasil/lastro/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/luanpbrasil/lastro/releases/tag/v0.1.0
