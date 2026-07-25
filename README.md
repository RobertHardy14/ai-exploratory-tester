# AI Exploratory Tester

An AI agent that **autonomously explores a live web app through Playwright**, then
**generates and maintains a Playwright spec suite plus a bug report**.

Point it at a URL. Claude drives a real browser — perceiving each page as an
accessibility snapshot, deciding the next action, walking the main user
journeys — and writes out:

- `generated/specs/*.spec.ts` — replayable Playwright tests for the flows it found
- `generated/bug-report.md` — issues it (and passive listeners) observed

## Why this exists

It's the exploration-and-authoring front end to a self-healing suite. This repo
discovers flows and drafts specs; a self-healing wrapper (like the one in
[`ai-self-healing`](https://github.com/RobertHardy14/ai-self-healing)) keeps them
green as the app's DOM drifts. Together: AI writes the tests, AI keeps them alive.

## How it works

```
TARGET_URL ──▶ Playwright driver ──▶ accessibility snapshot ──▶ Claude (tool-use)
                     ▲                                               │
                     └──────────────  navigate / click / type  ◀─────┘
                                            │
                     record_flow ─┐   record_finding ─┐
                                  ▼                    ▼
                     generated/specs/*.spec.ts   generated/bug-report.md
```

- **Perception:** each page becomes a Playwright accessibility snapshot — every
  interactive element tagged with a `ref`. Token-efficient and stable across
  cosmetic DOM changes.
- **Actions are tools:** the model can only touch the browser through typed tools
  (`navigate`, `click`, `type_text`, `get_snapshot`, `record_flow`,
  `record_finding`, `finish`) — so the harness stays in control.
- **Resilient output:** generated specs use `getByRole` with accessible names —
  the same locators the live driver used, so a step that worked during
  exploration replays identically.
- **Passive bug capture:** console errors, uncaught page errors, and 4xx/5xx
  responses are logged automatically, even if the model doesn't call them out.

## Setup

```bash
npm install
npx playwright install chromium
cp .env.example .env      # then set ANTHROPIC_API_KEY
```

> **Node requirement:** Playwright ≥1.53 relies on Node's native TypeScript
> support to run `.spec.ts` files directly, which requires **Node 20+**
> (unflagged on Node 23.6+). This project targets latest Playwright — make
> sure `node --version` is 20 or newer.

## Run

```bash
npm run explore   # AI explores TARGET_URL, writes specs + bug report
npm test          # run the generated Playwright suite against the site
```

## Configuration (`.env`)

| Variable            | Default                     | Purpose                                    |
| ------------------- | --------------------------- | ------------------------------------------ |
| `ANTHROPIC_API_KEY` | —                           | Your Claude API key (required)             |
| `MODEL`             | `claude-opus-4-8`           | Model driving exploration                  |
| `TARGET_URL`        | `https://with-bugs.practicesoftwaretesting.com` | Site to explore (must be one you may automate) |
| `MAX_STEPS`         | `40`                        | Hard cap on browser actions                |
| `MAX_MINUTES`       | `8`                         | Wall-clock cap                             |
| `SAFE_MODE`         | `true`                      | Block signup/payment/deletion submits      |
| `DEMO_USERNAME` / `DEMO_PASSWORD` | Toolshop demo creds | Used only for the login flow               |

## Safety

The agent runs against a **live** site, so guardrails default on:

- **Same-origin only** — navigation off `TARGET_URL`'s origin is refused.
- **`SAFE_MODE`** — no signup, payment, or account-deletion submits; no real
  purchases. Turn it off only for a site you own (`SAFE_MODE=false`).
- **Budgets** — `MAX_STEPS` and `MAX_MINUTES` bound cost and runtime.
- Only use `TARGET_URL` values you are **authorized to automate**. The default,
  [with-bugs.practicesoftwaretesting.com](https://with-bugs.practicesoftwaretesting.com),
  is [Toolshop](https://github.com/testsmith-io/practice-software-testing), an
  open-source testing-practice app built with Playwright in its own stack —
  this variant seeds intentional bugs for exploratory testing to find. Default
  account credentials are documented at the
  [project docs](https://testsmith-io.github.io/practice-software-testing/).

## Layout

```
src/
  config.ts              env → typed config
  llm/anthropic.ts       Claude client + system prompt
  browser/driver.ts      Playwright wrapper + accessibility snapshot + listeners
  agent/tools.ts         the tools Claude drives the browser with
  agent/session.ts       shared flow/finding state
  agent/explorer.ts      the tool-runner loop (with step/time budgets)
  generate/spec-writer.ts  flows → *.spec.ts
  generate/reporter.ts     findings → bug-report.md
  index.ts               entrypoint
generated/               output (gitignored)
```
