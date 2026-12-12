# 鸿蒙开发（dsh-harmonyos）

给 DeepSeek Harness 装上 HarmonyOS / ArkTS 开发能力。**装完重启即可用，不需要先安装 DevEco Studio，也不需要改任何 AGENTS.md。**

## 装了什么

| 能力 | 需要 DevEco 吗 | 说明 |
|---|---|---|
| 6 个官方 skill | 否 | 华为 DevEco CodeGenie 内嵌的官方 ArkTS skill：`intent-router`、`arkts-locator`、`arkts-explainer`、`arkts-modifier`、`arkts-debug`、`arkts-config` |
| `harmonyos_docs_search` / `harmonyos_docs_read` | 否 | 查询华为官方「鸿蒙开发者知识」知识库（开发指南、API、最佳实践、UX 标准、审核规则） |
| `harmonyos_env` | 否 | 报告本机 DevEco / 命令行工具的位置与缺失时的安装方式 |
| `harmonyos_build` / `harmonyos_lint` / `harmonyos_devices` | **是** | 装好 DevEco Studio 或 HarmonyOS Command Line Tools 后自动出现；没装时不会出现在工具列表里 |

另外插件会往系统提示里注入一小段「鸿蒙开发用官方工具链、定位先行」的指导，收件人不用自己写规则。

## 安装

三种方式，任选一种：

1. **本地目录**（最快，适合内部分享）：插件页 → **Add plugin** → 选择解压后的目录。
2. **打包分发**：`npm pack` 生成 `dsh-harmonyos-0.1.0.tgz` 发给对方，对方用插件页的本地安装入口选这个 tgz。
3. **npm 发布**：`npm publish` 后，插件页填包名 `dsh-harmonyos` 安装。

装完**重启 DSH**（或新开一个会话）生效。

## 没有 DevEco 时是什么体验

- 6 个 skill 照常出现在技能目录里，能做代码定位、解释、改造建议、缺陷诊断、配置排查。
- 官方文档检索照常可用，回答 API 细节时模型会先查官方知识库而不是凭记忆。
- `harmonyos_env` 会告诉你差什么、去哪装（DevEco Studio 或 Command Line Tools），以及 `DEVECO_SDK_HOME` 怎么设。
- 构建、规范检查、设备工具**不注册**，避免出现一调就报环境错误的假能力。

## 安装 DevEco 后

把 `DEVECO_SDK_HOME` 指向 SDK 目录（或在工程里写 `local.properties` 的 `sdk.dir`），重启 DSH，`harmonyos_build` / `harmonyos_lint` / `harmonyos_devices` 就会出现。

- `harmonyos_build`：跑 `hvigorw`（默认 `assembleHap`），失败时给出 SDK 路径、依赖未装、ArkTS 语法等常见原因提示。
- `harmonyos_lint`：跑华为 CodeLinter（官方 ArkTS 编码规范的可执行版），按规则聚合报错，规格说明在 DevEco 安装目录的 `plugins/codelinter/**/docs`。
- `harmonyos_devices`：跑 `hdc list targets -v`，列出真机/模拟器。

## 斜杠命令 `/harmonyos-setup`

- `/harmonyos-setup` 或 `--check`：体检，打印本机 DevEco / hvigorw / hdc / ohpm / codelinter / SDK 的位置；都没有时给下载页和安装命令。
- `/harmonyos-setup --from <zip>`：把已下载的 **Command Line Tools** 解到 `~/.dsh/harmonyos/toolchain`，校验 `hvigorw`/`hdc` 是否存在，把路径和 SDK 根写进 `~/.dsh/harmonyos/env.json`，提示重启 DSH。
- `/harmonyos-setup --from <dir>`：同上，直接用一个已解压的目录。
- **命令不会自己下载**：华为下载页要开发者登录，所以由用户拿包、命令负责解压配置。不修改系统环境变量。

## 零安装审查 `harmonyos_review`

不装任何工具链也能用：扫 ArkTS/TypeScript 源码，只报文本上能证实的违规（显式 `any`、`var`、编译器抑制、ArkTS 类型断言、遗留 console 日志），并给出**官方 CodeLinter 规则清单**（358 条，覆盖 arkts / performance / security / correctness / typescript-eslint / hw-stylistic / compatibility / cross-device-app-dev / previewer / private），让模型逐条对照官方规则原文判断。它是线索生成器而非判决器；装了 codelinter 时以 `harmonyos_lint` 为准。

## 限制

- 文档检索走华为公网接口，无鉴权但可能限流；接口协议版本变化时需要更新插件。
- 该接口语料是官方指南与最佳实践，不含 SDK 里每个 API 的签名细节——那部分请直接读本机 SDK 的 `.d.ts`。
- 构建/检查工具依赖本机安装路径探测（Windows 默认 `C:\Program Files\Huawei\DevEco Studio`），自定义安装位置可通过环境变量 `DEVECO_STUDIO_HOME` / `DEVECO_SDK_HOME` 指定。
- 插件内的 6 个 skill 文本来自华为官方 DevEco Studio 26 安装包，**对外再分发前请自行确认许可**，见仓库根目录 `THIRD_PARTY_NOTICES.md`。
