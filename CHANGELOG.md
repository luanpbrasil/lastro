# Changelog

Notable changes to Lastro. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `GET /api/version` returns the commit the app was built from and the build time, to tell which version is live.
- Continuous integration: every pull request and every push to `main` runs the typechecks, the app and extension builds, the unit and post tests, and the evals on recorded model replies.

### Changed

- The Worker's logs are kept in the Cloudflare dashboard (Workers observability).
- The README links the extension's Chrome Web Store listing; building it from source is the development path.
- Dated review and run reports from before 0.1.0 moved to `docs/archive/`.

### Fixed

- `pnpm eval:web` replays the recorded runs on a fresh clone, without the transcripts that are kept only locally.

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
