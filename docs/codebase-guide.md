# Lastro codebase guide

This guide maps the app's code and its change boundaries. Verify the linked source when changing behavior. Feature contracts live under `docs/features/`; setup and verification are described in [Contributing](../CONTRIBUTING.md).

## What the product does

Lastro helps a viewer understand economic and political claims in a YouTube video. It places context cards on the playback timeline: the speaker's claim, its intellectual background, opposing views, relevant Brazilian episodes, readings, and comparisons with official figures. A theory or forecast has no truth verdict. Numerical comparisons use official data and say whether values match or differ.

The extension also contextualizes selected Portuguese, English and Spanish X posts across home, detail, search, and profile feeds. Its source isolation, presentation, reuse, comparison policy, and limitations are maintained in the [X feature document](features/x/README.md).

Read the [domain glossary](../GLOSSARY.md) for the product language. The app lives in `webapp/`; `shared/` holds the domain code it imports, which the root `scripts/` evals and classifier training also use.

| Area | Implementation |
| --- | --- |
| User surfaces | Web app, landing/privacy pages, and a Chrome extension for YouTube and X |
| Entry points | [`webapp/src/web/main.ts`](../webapp/src/web/main.ts), YouTube [`content.ts`](../webapp/extension/src/content.ts), X [`x-content.ts`](../webapp/extension/src/x-content.ts) |
| Backend | [`webapp/src/worker/index.ts`](../webapp/src/worker/index.ts) |
| Input | Live recognized speech, captions, or selected complete authored X post text |
| Analysis | Calls per video chunk or selected post; Claude first, Workers AI fallback |
| Persistence | Cloudflare D1: video coverage/cards and separate post results |
| Delivery | Video card polling; post request returns its completed result |
| Default local port | 8788 |

```mermaid
flowchart TB
  shared[Shared graph, schema, quote location, stance, official indicators, topic model]
  speech[Web app: tab audio to speech recognition] --> uploads[Transcript uploads]
  captions[Extension: captions or tab audio] --> uploads
  posts[Extension on X: selected written post] --> worker
  uploads --> worker[Worker: validate input and reserve budget]
  worker --> models[Claude or Workers AI]
  models --> d1[D1 video coverage/cards and post results]
  d1 --> polling[Page and extension poll video cards]
  d1 --> result[Post request returns completed result]
  shared -.-> worker
  shared -.-> captions
  shared -.-> posts
  shared -.-> polling
```

## Trace a video analysis

1. The page opens a video and polls stored cards. Language detection uses the video's original audio metadata, automatic captions, or title, with viewer/browser choices as fallbacks. See [`main.ts`](../webapp/src/web/main.ts), [`language.ts`](../webapp/src/worker/language.ts), and [`youtube.ts`](../webapp/src/web/youtube.ts).
2. Listening creates a video-bound session, captures tab audio, and uses Chrome speech recognition. [`transcriber.ts`](../webapp/src/web/transcriber.ts) maps recognized phrases to playback times. [`uploader.ts`](../webapp/src/web/uploader.ts) buffers final segments: first scheduled flush at 15 seconds, then every 30 seconds, or earlier at its character threshold.
3. The extension reuses the page's overlay, timeline, speech helpers, and uploader. It mounts into YouTube through a shadow root. Its page-world hook/panel readers obtain captions; [`captions.ts`](../webapp/extension/src/captions.ts) chunks uncovered captions and prioritizes the playhead. The background worker proxies requests to the configured backend. An offscreen document supports explicit tab-audio listening when captions are unavailable. See [`messages.ts`](../webapp/extension/src/messages.ts) for message contracts.
4. The Worker validates and cleans segments, checks session lifetime and pacing, and claims coverage in D1. Coverage uses **10-second buckets of segment start times**, with `(video_id, bucket)` unique. These are approximate coverage markers, rather than a precise union of every segment's duration.
5. For newly claimed text, the Worker reserves daily dollars or neurons, then calls [`factcheck.ts`](../webapp/src/worker/factcheck.ts). The model receives new speech, preceding context, and recent recorded ideas. Validation locates each quote in the new transcript and constrains card fields. Cards can survive without a graph node or official indicator.
6. Fact cards with supported Brazilian indicators are checked against BCB/IBGE data in the Worker. The saved result includes the comparison and a thinned series for charts. A theory, unmatched indicator, or failed lookup can have no verdict. Quote location uses a normalized word-overlap heuristic in [`locate.ts`](../shared/locate.ts); it is not proof of exact sequence or of what was actually spoken.
7. Claude cards are saved as completed units arrive. Workers AI cards are saved after its response is parsed. The transcript endpoint holds its response open while processing and also registers the work with `waitUntil`. Card delivery to clients remains polling: roughly 3 seconds while active, 30 seconds while idle. Hidden-tab behavior allows continued polling while listening.

### Interfaces and stored data

The contract types are in [`webapp/src/types.ts`](../webapp/src/types.ts); routing, validation, SQL, budgets, and chunk orchestration currently share [`webapp/src/worker/index.ts`](../webapp/src/worker/index.ts).

| Interface | Purpose |
| --- | --- |
| `GET /api/videos` | Public recent-analysis history, up to 24 videos |
| `POST /api/videos/:id/sessions` | Creates a 2-hour token for speech or captions ingestion |
| `POST /api/videos/:id/transcript` | Submits segments, processes newly claimed text, reports accepted/skipped counts |
| `GET /api/videos/:id/cards?after=<cursor>` | Up to 100 new stored cards per poll, cursor, recent chunk status, coverage estimate |
| `GET /api/videos/:id/coverage` | Merged bucket ranges, used to avoid resending captions |
| `GET /api/videos/:id/language` | Detects and caches spoken language (web page only; the extension detects it in the page, `src/language-detect.ts`) |
| `POST /api/posts/analyze` | Validates a complete public-post observation in a supported language (pt, en, es); reuses a compatible result or analyzes and saves `complete`/`empty`; competing requests receive 409 `in_progress` with Retry-After |
| `GET /api/posts/results/:id` | Retrieves one saved post result by its opaque result id; no public post-history listing |

Ordered [SQL migrations](../webapp/migrations/) define:

| Table | Responsibility |
| --- | --- |
| `videos` | Metadata, cached language, analysis counters, history timestamp |
| `chunks` | Accepted text, processing state, provider, recorded usage/error |
| `coverage` | First claimant for each video/time bucket |
| `cards` | JSON card payloads with video, chunk, start time, and increasing id |
| `sessions` | Hashed token, video, source, hashed connection, pacing counters |
| `daily_videos` | Tracks first analysis of each video on each UTC day and connection attribution |
| `usage_daily` | Daily reserved/settled dollars and neurons |
| `transcript_log` | Cleaned uploads and their outcomes for investigation |
| `post_results` | Migration [`0008_posts.sql`](../webapp/migrations/0008_posts.sql): authored source metadata/text, successful cards or explicit empty outcome, opaque result id and analysis time |
| `post_analysis_keys` | Migration [`0009_post_reuse.sql`](../webapp/migrations/0009_post_reuse.sql): post identity, server text/metadata fingerprints, contract version, successful result reference and temporary attempt lease |

Video ingestion is a shared-video system. There is no implemented user account or personal library. Sessions authorize ingestion for a video; they do not establish transcript provenance. The first accepted transcript for a covered bucket becomes the shared input even if another viewer would supply different text. Post requests create no video, session, coverage, transcript-log or public recent-history rows. Post reuse is shared across viewers, with no viewer identifier in its lookup key.

Cleanup for expired sessions, previous daily-video records, and old transcript-log rows runs when creating a session. `LOG_RETENTION_DAYS` applies to `transcript_log`; `chunks.segments` also retains accepted text, with no corresponding age-based deletion in this Worker. A retention change must account for both stores.

### Trace the X post interaction

1. [`x-content.ts`](../webapp/extension/src/x-content.ts) observes source articles,
   applies the local relevance/source gate, and re-reads the selected complete
   post when the viewer clicks Lastro.
2. The [background transport](../webapp/extension/src/background.ts) proxies
   `PostSource` to the [Worker](../webapp/src/worker/index.ts). Post contracts
   are separate from transcript sessions and video coverage.
3. [`post-cache.ts`](../webapp/src/worker/post-cache.ts) computes compatibility
   fingerprints and claims attempts in D1. [`posts.ts`](../webapp/src/worker/posts.ts)
   extracts and grounds authored claims; [`post-comparisons.ts`](../webapp/src/worker/post-comparisons.ts)
   applies supported historical official-data policy. Successful cards and empty
   results are reusable; failures remain retryable.
4. [`x-panel.ts`](../webapp/extension/src/x-panel.ts), reached from the X content entry,
   positions a nonmodal popover beside the post or as a compact expandable bottom
   sheet on narrow windows. Shared [`cardview.ts`](../webapp/src/web/cardview.ts) renders
   attributed context without adding video seeking to post cards.

The [X feature contract](features/x/README.md) is the single source for accepted
behavior and decision rationale. DOM observation is not platform attestation;
post compatibility, presentation cleanup, and date policy each have their own
test cases linked there.

### Integration boundaries

| Dependency | Where it connects | What to verify before changing it |
| --- | --- | --- |
| YouTube | IFrame player, page hooks/panel readers, Worker oEmbed/watch-page fetches | Playback clock, navigation/ad handling, missing captions, language metadata failures |
| X rendered pages | [`x-content.ts`](../webapp/extension/src/x-content.ts), extension manifest/background transport | Selected-post identity, author/public/protected observations, own text/quote exclusion, truncation, DOM changes and inline placement |
| Chrome speech/capture | Web transcriber, extension background/offscreen document | User gesture and permissions, language, interruption/restart, time alignment |
| Anthropic | Video extraction in `factcheck.ts`, authored-post extraction in `posts.ts` | Structured output, streaming partial video results, quote validation, provider failure, usage settlement |
| Workers AI | `factcheck.ts` and `posts.ts` | Alternative response shapes, truncation, neuron reservation, fallback exhaustion |
| BCB and IBGE | [`shared/indicators.ts`](../shared/indicators.ts), post-only [`post-comparisons.ts`](../webapp/src/worker/post-comparisons.ts) | Indicator meaning/unit, period selection versus release/vintage, comparison tolerance, missing/slow data |
| Cloudflare D1 | Worker and migrations | Uniqueness, concurrency, failure recovery, ordering/cursors, data migration |

Provider/model names and pricing in source describe this checkout's configuration. Their current availability, limits, and commercial prices were not independently verified during onboarding.

## History

Before `webapp/`, Lastro was a root Chrome extension that sent a video's captions to a KV-backed Worker, which streamed cards as NDJSON, plus a demo site. That implementation, its prompt (`shared/prompt.ts`, version p9) and its recorded streams were removed before the 0.1.0 release; git history keeps them. Older eval reports under `eval/` and comments that mention "the first extension" or "the original Worker" refer to it. Dated reviews and run reports from before 0.1.0 are kept in [`docs/archive/`](archive/).

## Where changes belong

| Change | First files to read | Likely reach |
| --- | --- | --- |
| Add intellectual context or an opposing view | [`shared/kg.json`](../shared/kg.json), [`kg.ts`](../shared/kg.ts), [`stance.ts`](../shared/stance.ts), and the English and Spanish texts in [`kg-i18n.json`](../shared/kg-i18n.json) (`pnpm --filter lastro-live run test:kg-text` lists what is missing) | Model prompt context, rendered reading/opposition sections, `pnpm eval` graph rules |
| Change card kinds or supported indicators | [`shared/schema.ts`](../shared/schema.ts), [`indicators.ts`](../shared/indicators.ts), the video and post validators in [`factcheck.ts`](../webapp/src/worker/factcheck.ts) and [`posts.ts`](../webapp/src/worker/posts.ts) | Stored cards, output schemas, fixtures, gold eval |
| Improve video extraction or add another model | [`webapp/src/worker/factcheck.ts`](../webapp/src/worker/factcheck.ts), Worker budget/runner functions | Web app and extension |
| Change authored-post extraction or outcomes | [`webapp/src/worker/posts.ts`](../webapp/src/worker/posts.ts), [`post-cache.ts`](../webapp/src/worker/post-cache.ts), post routes in [`index.ts`](../webapp/src/worker/index.ts), [`types.ts`](../webapp/src/types.ts) | Post prompt/validation, analysis version, storage contract and Worker request/response tests |
| Change selected X post interaction | [`x-content.ts`](../webapp/extension/src/x-content.ts), shared [`cardview.ts`](../webapp/src/web/cardview.ts) | Local relevance/source observation, extraction, panel lifecycle and Chrome fixture checks |
| Change card UI or popup timing | [`webapp/src/web/overlay.ts`](../webapp/src/web/overlay.ts), [`cardview.ts`](../webapp/src/web/cardview.ts), [`timeline.ts`](../webapp/src/web/timeline.ts) | Page and extension |
| Change transcript ingestion/retries | [`uploader.ts`](../webapp/src/web/uploader.ts), extension [`captions.ts`](../webapp/extension/src/captions.ts), Worker | Different pacing and coverage expectations for speech/captions |
| Change topic gating | [`shared/topics.ts`](../shared/topics.ts), extension [`content.ts`](../webapp/extension/src/content.ts), X [`post-relevance.ts`](../webapp/src/post-relevance.ts), training in `scripts/classifier/` | Client gating in the extension for videos and posts; no topic gate in the transcript endpoint |
| Add persistent behavior | [`webapp/migrations/`](../webapp/migrations/), Worker, [`types.ts`](../webapp/src/types.ts) | D1 migration, contract, and client behavior |

Existing useful test seams include `stanceView`, transcript parsing/quote location, `TranscriptUploader`'s `Transport`, the timeline's `PlayerAdapter`, and the Worker's request/response interface. The Worker currently creates model/data dependencies internally and combines several responsibilities; introduce an interface only when the feature or a specific behavioral test needs it.

## Verification boundaries

Use [Contributing](../CONTRIBUTING.md#verification) for checks by change area and
record results in the relevant issue or PR. Builds, controlled tests, real
providers, and live browser checks establish different things.

- `pnpm eval` exercises stance, graph rules, and transcript-panel parsing.
  `pnpm eval:web` checks recorded model output of the video path against the
  gold labels. Neither reruns a model or live ingestion.
- [Worker checks](../webapp/tests/posts-worker.test.mjs) exercise requests,
  isolated D1, reuse/concurrency, validation, comparison policy, and budgets with
  controlled external inputs.
- [Extension checks](../webapp/tests/posts-extension.test.mjs) exercise fixture
  source extraction, UI/lifecycle, and YouTube saved-card display/seeking.
  Fixtures do not establish ongoing compatibility with live X markup, real
  playback/capture, or model quality. The small Portuguese sample is a
  development sanity check, not an independent accuracy benchmark.
- Deployed storage, provider fallback, billing behavior under load, public-data
  availability, and classifier retraining need their own runtime evidence.

## Gaps and decisions to keep visible

| Finding | Evidence and implication |
| --- | --- |
| Deployment configuration is incomplete in this checkout | The D1 id in `webapp/wrangler.toml` is a placeholder. It supports local development but does not describe the separately configured deployment. |
| Extension defaults to a hosted backend | [`webapp/extension/build.mjs`](../webapp/extension/build.mjs) defaults to `https://lastro.lovu.club`. A local backend requires an explicit build override. |
| Persisted video cards lack analysis-version identity in D1 | Video coverage/cards have no transcript-hash or prompt-version key, so a prompt change does not re-analyse covered videos. Post reuse includes text, metadata and analysis version. |
| Some runtime details contradict prose | The timeline constant is a 20-second popup gap although its comment/README mention 40; code polls at 3 seconds while an older costs paragraph says 5. Read current constants for behavior. |
| Trust and retention need explicit product policy | Video-bound public uploads, first-claim coverage, shared history, retained chunk text, and partial-result behavior affect integrations and moderation. Existing docs acknowledge invented-transcript risk. |
| Budget bookkeeping has limits | The Worker acknowledges that a failed Claude call with no saved cards can cost money while its reservation is refunded. A configured cap alone is not evidence of an absolute billing ceiling. |
| Training is not reproducible from tracked files alone | Classifier raw text is intentionally ignored; parity reads `data/classifier/raw/*`. `topics:train` also assumes a Unix-style virtualenv Python path. Runtime scoring uses the committed model. |
| X public-state assumptions need live evidence | The source gate requires complete recognized metadata and skips known protected markers, but this browser observation is not platform attestation. Deterministic fixtures do not verify real X markup or public status. |
| Post integration remains a POC | The four-surface post flow, compatible shared reuse and conservative historical official comparisons have controlled regression coverage. Full live surface/lifecycle and public-state acceptance require evidence beyond controlled fixtures. |

No roadmap or new architecture decision is implied by this list. It separates known implementation facts from choices that require a maintainer.
