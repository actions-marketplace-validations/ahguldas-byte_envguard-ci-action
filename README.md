# EnvGuard CI — PR Secret Leak Blocker & `.env` Guard

Block leaked API keys, cloud credentials, database passwords, and accidentally committed `.env` files directly inside Pull Requests in **under 1 second** — with **zero external dependencies**.

## Quick Start (Copy & Paste)

Create `.github/workflows/envguard.yml`:

```yaml
name: EnvGuard Secret Scan

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  secret-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ahguldas-byte/envguard-ci-action@v1.0.1
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          fail_on_leak: 'true'
          # Optional Pro ($19/mo) key for unlimited private repos, custom regex & SARIF:
          # license_key: ${{ secrets.ENVGUARD_LICENSE_KEY }}
```

## What It Catches Automatically
- **Cloud & Payment Keys:** AWS Access Keys (`AKIA`/`ASIA`), Stripe Live & Restricted Keys (`sk_live_`/`rk_live_`), Google Cloud / Gemini API keys, SendGrid, Twilio, Polar.sh, Shopify Admin tokens (`shpat_`)
- **AI & Dev Tokens:** OpenAI (`sk-proj-...`), Anthropic (`sk-ant-...`), GitHub PATs (`ghp_`/`github_pat_`), Slack tokens (`xoxb-`)
- **Infrastructure & Files:** Private Key PEM blocks (`-----BEGIN PRIVATE KEY-----`), PostgreSQL/MySQL/MongoDB/Redis URLs with embedded passwords, and real `.env` files accidentally committed to Git (while safely allowing `.env.example`)
- **Low False Positives:** Built-in placeholder filtering + inline `// envguard-ignore` suppression

## Free vs Pro ($19/mo Team)

| Feature | Free | Pro ($19/mo Team) |
|---|---|---|
| Public Repositories | Unlimited | Unlimited |
| Private Repositories | Up to 50 files / run | **Unlimited files & repos** |
| Inline PR Annotations & PR Comment Report | Included | Included |
| Custom Regex Rules (`custom_patterns`) | — | **Included** |
| SARIF 2.1.0 Output for GitHub Code Scanning | — | **Included** |

👉 **[Get EnvGuard CI Pro ($19/mo Team License)](https://buy.polar.sh/polar_cl_HbYqN5ioWnjlSCGHNtivFEDfvJyt1MuzUgdHS45oflQ)**

## Inputs

| Input | Default | Description |
|---|---|---|
| `path` | `.` | Directory to scan |
| `fail_on_leak` | `true` | Fail the check when secrets are found |
| `scan_diff_only` | `false` | Scan only files changed in `HEAD~1..HEAD` |
| `github_token` | `""` | Posts & updates a clean Markdown security table directly on PRs |
| `license_key` | `""` | Optional Polar.sh Pro key (`ENVCI-...`) |
| `custom_patterns` | `""` | Pro: Comma-separated custom regex patterns |
| `sarif_file` | `""` | Pro: Path to write SARIF 2.1.0 output |
| `ignore_paths` | `""` | Comma-separated path substrings to skip |

## Companion IDE Extension
Want real-time `.env` secret masking inside your editor during Zoom/Meet screen shares too?
👉 **[EnvGuard for VS Code](https://marketplace.visualstudio.com/items?itemName=ahguldas.envguard-secret-masker)** • **[EnvGuard for Cursor / Windsurf (Open VSX)](https://open-vsx.org/extension/ahguldas/envguard-secret-masker)**

## Privacy & Security
Runs **100% locally inside your own GitHub Actions runner**. Your source code and secrets are never uploaded to any third-party server.
