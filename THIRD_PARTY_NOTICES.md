# Third-party notices

## HarmonyOS ArkTS skills (`lib/skills.generated.js`)

The six skill texts (`intent-router`, `arkts-locator`, `arkts-explainer`,
`arkts-modifier`, `arkts-debug`, `arkts-config`) are reproduced verbatim from
**Huawei DevEco Studio 26.0.0.865**, where they ship embedded in the CodeGenie
plugin (`plugins/codegenie-plugin/codebase_feature_ask/bin/fuxi-websocket.cjs`,
the `EMBEDDED_SKILLS` array; Huawei's agent materializes them as `SKILL.md`
files at runtime). Huawei authors this text; it is not covered by this
package's MIT license.

- Source product: DevEco Studio, Copyright Huawei Technologies Co., Ltd.
- Extraction: `scripts/gen-skills.mjs` reads an exported copy from a local
  DevEco installation; no modification is made to the text beyond YAML
  frontmatter parsing.
- **Before publishing this package to a public registry, confirm that Huawei's
  DevEco Studio license permits redistributing these instructions.** For
  private/internal sharing the risk is lower but the text is still Huawei's.

## HarmonyOS developer knowledge MCP endpoint

`https://connect-api.cloud.huawei.com/api/developerknowledge/mcp` is a public
Huawei service used at runtime. This package contains no Huawei documentation
text; `harmonyos_docs_search` and `harmonyos_docs_read` only forward queries to
that endpoint. Availability, rate limits, and terms are Huawei's.

## DeepSeek Harness packages

`@deepseek-ai/dsh-tools`, `@deepseek-ai/dsh-skill`, and
`@deepseek-ai/dsh-system-prompt` are declared as peer dependencies and provided
by the host installation. They remain under their own licenses.
