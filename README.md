# Lastro

Context cards for economic and political claims in YouTube videos and X posts. While you watch or read, Lastro shows where an idea comes from (school of thought, thinkers, Brazilian episodes), who argues the opposite, what to read for and against, and what the official figures say. It never says who is right.

**Working on the code?** Start with the [codebase guide](docs/codebase-guide.md), the [glossary](GLOSSARY.md) and [Contributing](CONTRIBUTING.md). The app's full design and operations notes are in [`webapp/README.md`](webapp/README.md).

## Try it

- **Web app: [lastro.lovu.club](https://lastro.lovu.club).** Open a video from "Recently analysed" to see its cards at once. To analyse a new one, paste a YouTube link, press **Listen to this video**, choose **this tab** and turn on **Share tab audio** (desktop Chrome). The first cards arrive about half a minute after listening starts. [How it works](https://lastro.lovu.club/about) · [Privacy](https://lastro.lovu.club/privacy).
- **Chrome extension**, for youtube.com and x.com: [install it from the Chrome Web Store](https://chromewebstore.google.com/detail/lastro/hpgajbjlcffjhhcdmedjpnkkoakpkhfa). To work on it, build it from this repository instead (see [Run locally](#run-locally)); that build also talks to the hosted app by default. On YouTube it analyses economics and politics videos from their captions, so cards are ready before their moment. On X it adds a **Lastro** button to relevant Portuguese, English and Spanish posts.

## What a card shows

- **The claim**, attributed to its speaker or writer, with the exact quote. Videos get a card at the moment it is said; the list of every idea in the video jumps the player there.
- **The idea behind it**: the school of thought, thinker, institution or Brazilian episode it relies on or echoes, from a curated knowledge graph ([`shared/kg.json`](shared/kg.json)).
- **Who disagrees**, and how that view would answer, with readings for both sides.
- **Official figures** for numbers about Brazil (Selic, IPCA, unemployment, GDP, debt, the dollar): the value from BCB or IBGE for the same period (for a video, as published by the day it came out), and whether the claim **matches** or **differs**. Theories and forecasts get no verdict.

Cards are written in the language of the video or post. Lastro's own text never names a party, government or politician; the speaker's quote stays verbatim.

## How it works

```
YouTube page (web app)        tab audio → Chrome speech recognition → transcript uploads
YouTube (extension)           the player's own captions → transcript uploads
X (extension)                 a selected post's own text → one analysis request
        │
        ▼
Cloudflare Worker (webapp/src/worker)
        │  validates and cleans the text, enforces daily budgets and per-connection limits
        │  Claude Haiku 5.5 (fallback: Workers AI) extracts claims as structured output
        │  every quote must be found in the submitted text; ids and fields are checked
        │  fact cards are compared with BCB / IBGE data in code
        ▼
Cloudflare D1: video cards and coverage, post results
        ▲
        │  the page and the extension poll a video's cards; a post request returns its result
```

A video is analysed once and its cards are shared: the next viewer sees them at once, at no cost. The model never decides whether a claim is true; matches and differences come from official data in code.

## Repository layout

| Path | What |
| --- | --- |
| [`webapp/`](webapp/README.md) | The Worker (`lastro-live`), the web pages, the Chrome extension (`webapp/extension/`), D1 migrations and tests |
| [`shared/`](shared/) | Knowledge graph and its English and Spanish texts, card schema, stance logic, quote locator, name list, topic classifier and model, official-data indicators, transcript helpers |
| [`docs/`](docs/) | [Codebase guide](docs/codebase-guide.md), feature contracts ([X posts](docs/features/x/README.md)) and dated reports from before 0.1.0 ([`docs/archive/`](docs/archive/)) |
| [`scripts/`](scripts/) | Evals, the official-data check, the knowledge-graph coverage probe, topic-classifier training (`scripts/classifier/`) |
| [`eval/`](eval/) | Gold labels and transcripts, stance cases, classifier and eval reports |
| [`fixtures/web-streams/`](fixtures/web-streams/) | Recorded model replies, so the gold eval replays at $0 |
| [`data/classifier/`](data/classifier/) | Classifier dataset: video ids, split and labels only |

## Run locally

You need Node.js 22.12 or newer, pnpm (`corepack enable` picks the version pinned in `package.json`) and desktop Google Chrome. From the repository root:

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm --filter lastro-live run ext:build
```

This builds the extension into `webapp/extension/dist`, talking to the hosted app. In Chrome, open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose that folder.

Running the Worker and web app locally needs a Cloudflare account for Workers AI, and optionally an Anthropic API key in `webapp/.dev.vars` (never committed). The steps, the local extension build and deployment are in [`webapp/README.md`](webapp/README.md#run-locally).

## Checks

Run from the repository root. [Contributing](CONTRIBUTING.md#verification) says which ones fit which change.

```bash
pnpm --filter lastro-live run typecheck
pnpm --filter lastro-live run build
pnpm --filter lastro-live run ext:build
pnpm --filter lastro-live run test:posts    # Worker requests and isolated D1, then Chrome fixtures (needs desktop Chrome)
pnpm typecheck                              # shared code and scripts
pnpm eval                                   # stance logic, graph rules, transcript parsing ($0)
pnpm eval:web                               # gold labels on recorded model replies ($0)
```

`webapp/package.json` also has `test:notes`, `test:language`, `test:post-lang`, `test:kg-text`, `test:listing` and `test:fact-dates`.

## Topic classifier

Decides whether a video or post is about economics or politics, so Lastro offers itself only there. TF-IDF (word 1–2-grams and character 3–5-grams) with one logistic regression per topic, in [`shared/topics-model.json`](shared/topics-model.json) (about 580 KB). The same tokenizer ([`shared/topics.ts`](shared/topics.ts)) runs in training and in the extension; scoring takes about 0.2 ms in the browser.

- Data: 428 Brazilian videos from 66 channels, split by channel. Labels from Claude Haiku through the Batch API, 150 reviewed by hand. Only video ids and labels are committed ([`data/classifier/`](data/classifier/)).
- Inputs: title and description. Captions were blocked by YouTube during collection.
- Test, 101 videos from 17 unseen channels with human labels: with the economics-or-politics rule, economics recall is 0.96 and 79% of triggered videos are about economics or politics ([`eval/classifier/or_rule.md`](eval/classifier/or_rule.md), [`final.md`](eval/classifier/final.md)).
- X posts add a subject and assertion check on top of the model ([X feature contract](docs/features/x/README.md)).

Retrain with `pnpm topics:train`, then check with `pnpm topics:parity`.

## Known limits

- Listening in the web app needs desktop Chrome, and the video has to play in real time; accuracy depends on Chrome's speech recognition.
- The first transcript accepted for a stretch of video stands for every viewer.
- The X integration reads the rendered page. It can miss relevant posts, and its fixtures do not prove compatibility with X's live markup.
- The knowledge graph is curated and incomplete. A claim with no fitting node still gets a card, without the map's context.

More in [`webapp/README.md`](webapp/README.md#known-limits) and the [codebase guide](docs/codebase-guide.md#gaps-and-decisions-to-keep-visible).

## License

[MIT](LICENSE).
