# Jarvis — meaningful AI for PR review

Jarvis is a codebase-aware PR review copilot built around a simple split of
responsibility:

- **A deterministic engine does the work that does not need a model.** It parses a
  git diff, classifies every file, scores explainable risk signals, derives a review
  checklist, and finds test gaps.
- **AI is optional, narrow and never authoritative.** With a key configured, a model
  summarises the diff and drafts reviewer questions. Its output is schema-validated,
  capped in size, filtered against the real file list, and labelled as a summary —
  never a verdict.
- **A human decides.** Jarvis does not approve, block or certify anything.

The point is not "AI reviews code". It is using AI only where it measurably helps
(compressing a large diff, drafting questions) and using deterministic rules where
they are more reliable, cheaper and auditable (blast radius, missing tests, secrets,
schema changes).

## What it reports

Given a diff, Jarvis returns:

| Output | How it is derived |
| --- | --- |
| Risk score + tier | Sum of weighted signals, capped at 100 |
| Risk signals with evidence | Rule matches on paths and added lines |
| Review checklist | Generated from the signals, grouped must / should / nice |
| Test gaps | Source files with no matching test change |
| File table | Parser output: status, language, line counts, flags |
| AI briefing (optional) | Model summary + questions, validated server-side |

Signals include: auth/payment surface, possible committed credentials (reported
without reproducing the value), dynamic execution, schema migrations, infra and
deploy-pipeline changes, dependency and lockfile churn, binary assets, large or
broad diffs, missing tests, deleted tests, and new TODO markers.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

No key is required. The UI ships with six fixture diffs; pick one and analyze it.

To enable the optional AI pass, set server-side variables (see `.env.example`):

```bash
OPENAI_API_KEY=...            # any OpenAI-compatible provider
JARVIS_AI_BASE_URL=https://api.openai.com/v1
JARVIS_AI_MODEL=gpt-4o-mini
JARVIS_AI_MAX_DIFF_CHARS=12000
```

The key is read only in route handlers. It is never sent to the browser, logged, or
stored with a diff.

## Use it from your phone

Jarvis is a web app, not a native one: there is no app-store build. The deployed
site is a proper installable web app — manifest, icons and a service worker — so it
opens full screen from a home-screen icon.

**Hosted (works from anywhere):** <https://jarvis-pr-review-intelligence-vrdalb-preview.freebuff.site>

- **iPhone/iPad:** open the URL in Safari, Share → Add to Home Screen.
- **Android:** open it in Chrome, menu → Install app (or Add to Home screen).

It then launches without browser chrome, using the dark theme and the Jarvis icon.
There is deliberately no offline mode: the app needs the API, and the service worker
caches nothing, so a deploy is visible on the next launch.

The key lives in the host's server-side environment (here, the Sites secrets), never
in the browser.

**Same Wi-Fi (no hosting).** `npm run dev` binds `0.0.0.0`; open
`http://<your-lan-address>:3000` on the phone (`hostname -I` on Linux,
`ipconfig getifaddr en0` on macOS). If pages load unstyled, Next.js is rejecting the
LAN host — start it with `JARVIS_ALLOWED_DEV_ORIGINS=<address>:3000 npm run dev`.

## Gate a diff in CI

`npm run review` runs the deterministic engine with no key, no network and no
browser, and exits non-zero when the risk tier reaches a threshold:

```bash
git diff origin/main...HEAD > change.diff
npm run review -- --fail-on high < change.diff   # exit 1 blocks the step
npm run review -- --json < change.diff           # full report as JSON
```

Threshold tiers are `low`, `moderate`, `high` (default) and `critical`. Exit codes:
`0` passed the gate, `1` threshold met, `2` unreadable or empty diff. This is the
same rules engine the UI uses; the optional AI pass is not part of the CLI.

## API

All responses are `no-store`.

`POST /api/analyze` — `{ "diff": "<git diff>" }`

- `200` `{ report }`
- `400` invalid JSON · `413` payload too large · `415` wrong content type
- `422` `empty_diff` / `not_a_diff` / `no_hunks`
- `429` rate limited (30/min per IP) · `500` internal error

`POST /api/review` — `{ "diff": "<git diff>" }` → `{ review, model, truncated, droppedCallouts }`

- `503` `ai_not_configured` when no key is set
- `502` provider/JSON/schema failure — the deterministic report is unaffected
- `504` model timeout (25s, one retry on 429/5xx)
- `429` rate limited (5/min per IP)

`GET /api/eval` — runs the fixture harness and returns metrics.
`GET /api/health` — engine version, AI configuration, limits.

Limits: 300,000 characters per diff, 12,000 characters of diff sent to the model.
Diffs live in memory for the duration of a request only.

## Verification

```bash
npm test        # parser, signals, AI hygiene, API validation
npm run eval    # fixtures must all pass
npm run typecheck
npm run build
```

The evaluation harness in `lib/eval.ts` runs six authored fixtures, each declaring
acceptable tiers, required signals and forbidden signals. It is a regression guard
for the rules — it is **not** a benchmark of review quality, and every fixture shares
its author's blind spots.

## Project layout

```
app/page.tsx            review + evaluation UI
app/api/*/route.ts      analyze, review, eval, health
app/manifest.ts         web app manifest (installable on a phone)
components/             ReportPanel, AiPanel, EvalPanel, Pwa
lib/diff.ts             git/unified diff parser and file classification
lib/analyze.ts          signals, scoring, checklist, test gaps
lib/ai.ts               optional model call, validation, retries
lib/cli.ts              gate threshold and text report for the CLI
lib/samples.ts          fixtures (demo + evaluation)
lib/eval.ts             fixture harness
scripts/jarvis.ts       `npm run review` entry point
public/sw.js            no-cache service worker (installability only)
tests/                  node:test suite
```

## Honest limits

- Rules judge the **shape** of a change, not its correctness. A clean-looking diff can
  be wrong; a scary-looking one can be fine.
- Path classification is heuristic. Unusual project layouts will under- or over-flag.
- Test gaps are inferred from filenames and directories, not coverage data.
- Secret detection covers common signatures only; a determined leak can evade it. It
  never reproduces the matched value.
- The AI layer sees only the diff (truncated) and the report digest. It cannot run
  tests, read the rest of the repo, or observe runtime behaviour.
- Rate limiting is per process, so it is a speed bump, not a billing control.
- No diff is persisted. There is no history, auth or multi-user support.
