# dsh-harmonyos

[中文说明](README.zh-CN.md) | English

HarmonyOS / ArkTS development for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), shipped as one installable DSH bundle.

Install it and the agent gains Huawei's own ArkTS working method, the official documentation knowledge base, and — when a toolchain exists on the machine — build, lint and device tools. **DevEco Studio is not required to install or to use the analysis half.**

## What you get

| Capability | Needs a toolchain? | Notes |
|---|---|---|
| 6 official skills | No | `intent-router`, `arkts-locator`, `arkts-explainer`, `arkts-modifier`, `arkts-debug`, `arkts-config` — Huawei's dev-time skill texts, embedded in DevEco CodeGenie |
| `harmonyos_docs_search` / `harmonyos_docs_read` | No | Queries Huawei's public developer-knowledge MCP endpoint: guides, API reference, best practices, UX standards, review rules |
| `harmonyos_review` | No | Zero-install review: mechanical findings plus the official CodeLinter rule checklist (358 rules) to verify against |
| `harmonyos_env` | No | Reports the local toolchain, or how to install it |
| `harmonyos_build` / `harmonyos_lint` / `harmonyos_devices` | Yes | Registered **only** when DevEco Studio or Command Line Tools is detected |
| `/harmonyos-setup` command | No | Inspect the toolchain, or install Command Line Tools the user already downloaded |
| Prompt guidance | No | The bundle injects a short "official toolchain, locate first" section — no `AGENTS.md` edit needed |

## Install

1. **Local directory** (fastest for internal sharing): **Plugins → Add plugin** → select this directory.
2. **Tarball**: `npm pack`, send the `.tgz`, install it as a local plugin.
3. **npm**: `npm install -g @your-scope/dsh-harmonyos`, then install by package name.

Restart DeepSeek Harness (or open a new session) afterwards.

## Slash commands

`/harmonyos-setup` — inspect or install the HarmonyOS toolchain.

| Input | Effect |
|---|---|
| `/harmonyos-setup` or `--check` | Prints detected DevEco Studio / hvigorw / hdc / ohpm / codelinter / SDK paths; when nothing exists, prints the download page and the install command |
| `/harmonyos-setup --from <zip>` | Unpacks HarmonyOS **Command Line Tools** (`.zip`, `.tar.gz`, or an extracted directory) into `~/.dsh/harmonyos/toolchain`, verifies `hvigorw`/`hdc`, records paths and SDK root in `~/.dsh/harmonyos/env.json`, then asks for a restart |
| `/harmonyos-setup --from <dir>` | Same, from an already extracted directory |

It never downloads by itself: Huawei's download page requires a developer sign-in, so the user fetches the archive and the command does unpacking, verification and configuration. No system environment variables are modified.

## Zero-install vs toolchain

| Mode | Prerequisite | Available |
|---|---|---|
| `analysis` (default) | nothing | 6 skills, official doc search, `harmonyos_review`, `harmonyos_env` |
| `toolchain` | Command Line Tools | the above plus `harmonyos_build`, `harmonyos_lint`, `harmonyos_devices` |
| `ide` | DevEco Studio | the above plus the SDK bundled with the IDE |

`harmonyos_env` tells you which mode the machine is in. Building HarmonyOS Next packages cannot be done without the Huawei SDK: the ArkTS compiler and SDK are distributed only through DevEco Studio / Command Line Tools, and `@ohos/hvigor` is not on public npm.

## Requirements

- DeepSeek Harness `>=0.2.0-rc.1 <0.3.0-0`
- Node `>=20`
- Optional: DevEco Studio or HarmonyOS Command Line Tools. Point `DEVECO_SDK_HOME` at the SDK, or set `sdk.dir` in the project's `local.properties`.

## Development

```bash
node scripts/gen-skills.mjs   # rebuild lib/skills.generated.js from the six SKILL.md files
node scripts/gen-rules.mjs    # rebuild lib/rules.generated.js from a local DevEco CodeLinter install
node --check lib/index.js
```

`gen-skills.mjs` reads `~/.dsh/harmonyos/skills/<name>/SKILL.md` by default (pass another directory as the first argument). `gen-rules.mjs` reads `%DEVECO_STUDIO_DIR%` (default `C:\Program Files\Huawei\DevEco Studio`).

## Provenance and licensing

The six skill texts and the documentation endpoint belong to Huawei; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before redistributing this package publicly. The plugin code is MIT.
