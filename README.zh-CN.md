# dsh-harmonyos

中文说明 | [English](README.md)

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 HarmonyOS / ArkTS 开发能力，做成一个可安装的 DSH bundle。

装完之后，agent 就具备华为官方的 ArkTS 工作方法、官方文档知识库，以及在机器上有工具链时的构建、规范检查和设备工具。**安装本身和分析类能力都不需要 DevEco Studio。**

## 能力一览

| 能力 | 需要工具链吗 | 说明 |
|---|---|---|
| 6 个官方 skill | 否 | `intent-router`、`arkts-locator`、`arkts-explainer`、`arkts-modifier`、`arkts-debug`、`arkts-config`——华为 DevEco CodeGenie 内嵌的官方 skill 原文 |
| `harmonyos_docs_search` / `harmonyos_docs_read` | 否 | 查华为官方「鸿蒙开发者知识」MCP：开发指南、API 参考、最佳实践、UX 标准、审核规则 |
| `harmonyos_review` | 否 | 零安装审查：机械发现 + 358 条官方 CodeLinter 规则清单供逐条核验 |
| `harmonyos_env` | 否 | 报告本机工具链，或告诉你缺什么、去哪装 |
| `harmonyos_build` / `harmonyos_lint` / `harmonyos_devices` | 是 | 仅当检测到 DevEco Studio 或 Command Line Tools 时才注册 |
| `/harmonyos-setup` 命令 | 否 | 体检工具链，或安装用户已下载的 Command Line Tools |
| 提示词指导 | 否 | 插件自动注入「用官方工具链、定位先行」一段，收件人不用改 `AGENTS.md` |

## 安装

1. **本地目录**（内部分享最快）：插件页 → **Add plugin** → 选择本目录。
2. **压缩包**：`npm pack` 生成 `.tgz` 发给对方，用本地插件入口安装。
3. **npm**：`npm install -g @your-scope/dsh-harmonyos`，插件页填包名安装。

装完**重启 DeepSeek Harness**（或新开会话）生效。

## 斜杠命令

`/harmonyos-setup` —— 体检或安装鸿蒙工具链。

| 输入 | 行为 |
|---|---|
| `/harmonyos-setup` 或 `--check` | 打印本机 DevEco Studio / hvigorw / hdc / ohpm / codelinter / SDK 路径；都没有时给下载页和安装命令 |
| `/harmonyos-setup --from <zip>` | 把已下载的 **Command Line Tools**（`.zip`、`.tar.gz` 或已解压目录）解到 `~/.dsh/harmonyos/toolchain`，校验 `hvigorw`/`hdc`，把路径和 SDK 根写进 `~/.dsh/harmonyos/env.json`，提示重启 |
| `/harmonyos-setup --from <dir>` | 同上，直接用一个已解压的目录 |

**它不会自己下载**：华为下载页要开发者登录，所以由用户拿包，命令负责解压、校验和配置，不修改系统环境变量。

## 零安装 vs 工具链

| 模式 | 前提 | 可用能力 |
|---|---|---|
| `analysis`（默认） | 无 | 6 个 skill、官方文档检索、`harmonyos_review`、`harmonyos_env` |
| `toolchain` | 装 Command Line Tools | 以上全部 + `harmonyos_build`、`harmonyos_lint`、`harmonyos_devices` |
| `ide` | 装 DevEco Studio | 以上全部 + IDE 自带的 SDK |

`harmonyos_env` 会告诉你当前处于哪一档。**构建 HarmonyOS Next 应用无法脱离华为 SDK**：ArkTS 编译器和 SDK 只随 DevEco Studio / Command Line Tools 分发，`@ohos/hvigor` 也没有发布在公开 npm 上。

## 环境要求

- DeepSeek Harness `>=0.2.0-rc.1 <0.3.0-0`
- Node `>=20`
- 可选：DevEco Studio 或 HarmonyOS Command Line Tools。把 `DEVECO_SDK_HOME` 指向 SDK 目录，或在工程里写 `local.properties` 的 `sdk.dir`。

## 开发

```bash
node scripts/gen-skills.mjs   # 从 6 个 SKILL.md 重新生成 lib/skills.generated.js
node scripts/gen-rules.mjs    # 从本机 DevEco CodeLinter 重新生成 lib/rules.generated.js
node --check lib/index.js
```

`gen-skills.mjs` 默认读 `~/.dsh/harmonyos/skills/<name>/SKILL.md`（第一个参数可换目录）；`gen-rules.mjs` 读 `%DEVECO_STUDIO_DIR%`（默认 `C:\Program Files\Huawei\DevEco Studio`）。

## 出处与许可

6 个 skill 的文本和文档检索端点归华为所有，公开再分发前请看 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。插件代码为 MIT。
