/**
 * dsh-harmonyos — HarmonyOS / ArkTS development for DeepSeek Harness.
 *
 * Three contributions, all shipped inside this bundle so an install needs no
 * DevEco Studio and no AGENTS.md edit:
 *
 * 1. Six official DevEco CodeGenie skills, registered as in-memory runtime
 *    skills (they carry the official "locate first" method and ground rules).
 * 2. Official Huawei knowledge-base documentation search over the public
 *    developer-knowledge MCP endpoint (searchDocuments / getDocumentsById),
 *    flattened here so the model never has to guess the nested request object.
 * 3. DevEco Studio / Command Line Tools tooling (build, lint, devices) that is
 *    registered only when an installation is detected, so people without
 *    DevEco get skills and docs without dangling tools.
 *
 * Plus one ordered system-prompt section that tells the model which tool to
 * reach for instead of guessing Android/Gradle/npm workflows.
 */

import { spawn } from 'node:child_process'
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { SKILLS } from './skills.generated.js'
import { RULES } from './rules.generated.js'

export const name = 'harmonyos'
export const inject = ['tools', 'skills', 'systemPrompt']

const MCP_URL = 'https://connect-api.cloud.huawei.com/api/developerknowledge/mcp'
const MCP_PROTOCOL = '2025-11-25'
const CLI_TIMEOUT_MS = 15 * 60 * 1000
const OUTPUT_CAP = 200_000

/** Text-only tool result: every tool here answers with prose the model can act on. */
function textTool(definition) {
  return defineTool({
    ...definition,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : String(value) }],
    },
  })
}

/** Combine the caller's cancellation with our own deadline. */
function deadline(signal, ms) {
  const timeout = AbortSignal.timeout(ms)
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout])
}

function clip(text, limit = OUTPUT_CAP) {
  if (typeof text !== 'string') return ''
  return text.length <= limit ? text : `${text.slice(0, limit)}\n…[truncated ${text.length - limit} chars]`
}

function tail(text, lines = 40) {
  const all = String(text ?? '').trimEnd().split(/\r?\n/)
  return all.length <= lines ? all.join('\n') : `…[${all.length - lines} earlier lines omitted]\n${all.slice(-lines).join('\n')}`
}

/* ------------------------------------------------------------------ *
 * Huawei developer-knowledge MCP (streamable HTTP, no credentials)
 * ------------------------------------------------------------------ */

let sessionId
let sessionReady

function parseMcpResponse(contentType, body) {
  if ((contentType ?? '').includes('event-stream')) {
    for (const line of body.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue
      try {
        return JSON.parse(line.slice(5).trim())
      } catch {
        continue
      }
    }
    return undefined
  }
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}

async function mcpPost(payload, signal) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }
  if (sessionId !== undefined) headers['mcp-session-id'] = sessionId
  const response = await fetch(MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: deadline(signal, 30_000),
  })
  const nextSession = response.headers.get('mcp-session-id')
  if (nextSession !== null && nextSession.length > 0) sessionId = nextSession
  const parsed = parseMcpResponse(response.headers.get('content-type'), await response.text())
  return { status: response.status, parsed }
}

async function openSession(signal) {
  const { parsed } = await mcpPost({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: MCP_PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'dsh-harmonyos', version: '0.1.0' },
    },
  }, signal)
  if (parsed?.error !== undefined) {
    throw new Error(`HarmonyOS knowledge base rejected initialize: ${JSON.stringify(parsed.error).slice(0, 300)}`)
  }
  await mcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' }, signal)
}

async function mcpCall(method, params, signal) {
  if (sessionReady === undefined) {
    sessionReady = openSession(signal).catch((error) => {
      sessionReady = undefined
      sessionId = undefined
      throw error
    })
  }
  await sessionReady
  const { status, parsed } = await mcpPost({ jsonrpc: '2.0', id: 2, method, params }, signal)
  if (parsed === undefined) {
    sessionReady = undefined
    sessionId = undefined
    throw new Error(`HarmonyOS knowledge base returned HTTP ${status} with an unreadable body`)
  }
  if (parsed.error !== undefined) {
    sessionReady = undefined
    sessionId = undefined
    throw new Error(`HarmonyOS knowledge base error: ${JSON.stringify(parsed.error).slice(0, 300)}`)
  }
  const result = parsed.result
  if (result?.isError === true) {
    const text = (result.content ?? []).map((part) => part?.text ?? '').join('\n')
    throw new Error(`HarmonyOS knowledge base tool failed: ${clip(text, 400)}`)
  }
  const text = (result?.content ?? []).map((part) => part?.text ?? '').join('\n')
  return text
}

async function searchDocs(query, topK, signal) {
  const raw = await mcpCall('tools/call', {
    name: 'searchDocuments',
    // The server's schema nests the request body one level; keep that here so callers never see it.
    arguments: { SearchDocumentsReq: { query, topK } },
  }, signal)
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    return clip(raw, 8000)
  }
  const hits = Array.isArray(payload?.resultList) ? payload.resultList : []
  if (hits.length === 0) return `No official HarmonyOS document matched "${query}". Try a shorter query or an API name.`
  const blocks = hits.map((hit, index) =>
    `## ${index + 1}. ${hit.parent ?? '(unknown document)'}\n${clip(String(hit.content ?? '').replace(/\s+/g, ' ').trim(), 900)}`)
  return [
    `Official HarmonyOS docs matching "${query}" (${hits.length} hits).`,
    'Call harmonyos_docs_read with the document ids above to read a full page.',
    '',
    ...blocks,
  ].join('\n')
}

async function readDocs(names, signal) {
  const raw = await mcpCall('tools/call', {
    name: 'getDocumentsById',
    arguments: { GetDocumentsByIdRequest: { names } },
  }, signal)
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    return clip(raw, 12_000)
  }
  const docs = Array.isArray(payload?.resultList) ? payload.resultList : (Array.isArray(payload) ? payload : [])
  if (docs.length === 0) return clip(raw, 12_000)
  return docs.map((doc) => {
    const id = doc?.parent ?? doc?.name ?? '(unknown document)'
    const body = String(doc?.content ?? '').replace(/\n{3,}/g, '\n\n').trim()
    return `# ${id}\n\n${clip(body, 8000)}`
  }).join('\n\n---\n\n')
}

/* ------------------------------------------------------------------ *
 * Local DevEco Studio / Command Line Tools discovery
 * ------------------------------------------------------------------ */

/** Where the setup command records a toolchain it installed for this user. */
const SETUP_DIR = join(homedir(), '.dsh', 'harmonyos')
const SETUP_STATE = join(SETUP_DIR, 'env.json')

/** Read the persisted setup state written by the /harmonyos-setup command. */
function readSetupState() {
  try {
    const state = JSON.parse(readFileSync(SETUP_STATE, 'utf8'))
    return {
      roots: Array.isArray(state.roots) ? state.roots.filter((root) => typeof root === 'string') : [],
      sdkHome: typeof state.sdkHome === 'string' ? state.sdkHome : undefined,
    }
  } catch {
    return { roots: [], sdkHome: undefined }
  }
}

/** Candidate installation roots, most specific first. */
function studioCandidates() {
  const roots = []
  for (const root of readSetupState().roots) roots.push(root)
  for (const key of ['DEVECO_STUDIO_HOME', 'DEVECO_HOME', 'HOS_SDK_HOME', 'DEVECO_SDK_HOME']) {
    const value = process.env[key]
    if (value !== undefined && value.trim().length > 0) roots.push(value.trim())
  }
  if (process.platform === 'win32') {
    roots.push(
      'C:\\Program Files\\Huawei\\DevEco Studio',
      'C:\\Program Files\\Huawei\\Command Line Tools',
      join(process.env.LOCALAPPDATA ?? '', 'Huawei', 'Sdk'),
    )
  } else if (process.platform === 'darwin') {
    roots.push(
      '/Applications/DevEco-Studio.app/Contents',
      '/Applications/DevEco Studio.app/Contents',
      join(process.env.HOME ?? '', 'Library', 'Huawei', 'Sdk'),
    )
  } else {
    roots.push(
      join(process.env.HOME ?? '', 'deveco-studio'),
      join(process.env.HOME ?? '', 'command-line-tools'),
      join(process.env.HOME ?? '', 'Huawei', 'Sdk'),
    )
  }
  return roots.filter((root) => root.length > 0)
}

function whichSync(command) {
  const exts = process.platform === 'win32' ? ['.exe', '.bat', '.cmd', ''] : ['']
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir.length === 0) continue
    for (const ext of exts) {
      const candidate = join(dir, command + ext)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

function firstExisting(paths) {
  for (const path of paths) if (path !== undefined && existsSync(path)) return path
  return undefined
}

/** Locate the four CLI entry points DevEco ships, plus an SDK root when one is configured. */
function detectEnvironment() {
  const cli = {}
  for (const root of studioCandidates()) {
    cli.studio = cli.studio ?? (existsSync(join(root, 'bin')) ? root : undefined)
    cli.hvigorw = cli.hvigorw ?? firstExisting([
      join(root, 'tools', 'hvigor', 'bin', 'hvigorw.bat'),
      join(root, 'tools', 'hvigor', 'bin', 'hvigorw'),
      join(root, 'hvigor', 'bin', 'hvigorw'),
      join(root, 'bin', 'hvigorw'),
    ])
    cli.hdc = cli.hdc ?? firstExisting([
      join(root, 'sdk', 'default', 'openharmony', 'toolchains', 'hdc.exe'),
      join(root, 'sdk', 'default', 'openharmony', 'toolchains', 'hdc'),
      join(root, 'sdk', 'default', 'hms', 'toolchains', 'hdc'),
      join(root, 'toolchains', 'hdc.exe'),
      join(root, 'toolchains', 'hdc'),
    ])
    cli.ohpm = cli.ohpm ?? firstExisting([
      join(root, 'tools', 'ohpm', 'bin', 'ohpm.bat'),
      join(root, 'tools', 'ohpm', 'bin', 'ohpm'),
      join(root, 'bin', 'ohpm'),
    ])
    cli.codelinter = cli.codelinter ?? firstExisting([
      join(root, 'plugins', 'codelinter', 'run', 'index.js'),
      join(root, 'tools', 'codelinter', 'run', 'index.js'),
    ])
    cli.node = cli.node ?? firstExisting([join(root, 'tools', 'node', 'node.exe'), join(root, 'tools', 'node', 'node')])
    cli.sdk = cli.sdk ?? firstExisting([join(root, 'sdk', 'default'), join(root, 'sdk')])
  }
  for (const [key, command] of [['hvigorw', 'hvigorw'], ['hdc', 'hdc'], ['ohpm', 'ohpm']]) {
    cli[key] = cli[key] ?? whichSync(command)
  }
  const persisted = readSetupState()
  const sdkHome = process.env.DEVECO_SDK_HOME ?? process.env.HOS_SDK_HOME ?? persisted.sdkHome ?? cli.sdk
  const buildCapable = cli.hvigorw !== undefined
  const lintCapable = cli.codelinter !== undefined
  const deviceCapable = cli.hdc !== undefined
  return { cli, sdkHome, buildCapable, lintCapable, deviceCapable, any: buildCapable || lintCapable || deviceCapable }
}

const environment = detectEnvironment()

function environmentReport() {
  const { cli, sdkHome } = environment
  const lines = ['## HarmonyOS toolchain on this machine', '']
  lines.push(environment.any
    ? 'Status: DevEco Studio or Command Line Tools detected. Build, lint and device tools are available.'
    : 'Status: no DevEco Studio / Command Line Tools detected. Skills and official documentation search still work; build, lint and device tools are unavailable until the toolchain is installed.')
  lines.push('')
  for (const [label, value] of [
    ['DevEco Studio', cli.studio],
    ['hvigorw (build)', cli.hvigorw],
    ['hdc (devices)', cli.hdc],
    ['ohpm (dependencies)', cli.ohpm],
    ['codelinter (official checks)', cli.codelinter],
    ['bundled node', cli.node],
    ['SDK root', sdkHome],
  ]) lines.push(`- ${label}: ${value ?? 'not found'}`)
  if (!environment.any) {
    lines.push(
      '',
      'To enable them, install one of:',
      '- DevEco Studio (IDE, includes SDK and tools): https://developer.huawei.com/consumer/cn/deveco-studio/',
      '- Command Line Tools (headless SDK + hvigorw/hdc/ohpm): https://developer.huawei.com/consumer/cn/download/',
      'Then set DEVECO_SDK_HOME to the SDK directory (or add sdk.dir to the project local.properties) and reopen DSH.',
    )
  }
  return lines.join('\n')
}

/* ------------------------------------------------------------------ *
 * Process execution
 * ------------------------------------------------------------------ */

function runProcess(command, args, options = {}) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...(options.env ?? {}) },
      windowsHide: true,
      shell: process.platform === 'win32' && /\.(bat|cmd)$/i.test(command),
    })
    const finish = (code, error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: code ?? 1, stdout, stderr, error })
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(124, `timed out after ${options.timeoutMs ?? CLI_TIMEOUT_MS} ms`)
    }, options.timeoutMs ?? CLI_TIMEOUT_MS)
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString('utf8') })
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString('utf8') })
    child.on('error', (error) => finish(1, error.message))
    child.on('close', (code) => finish(code))
    options.signal?.addEventListener('abort', () => {
      child.kill('SIGKILL')
      finish(130, 'aborted')
    }, { once: true })
  })
}

function toolchainEnv() {
  const env = {}
  if (environment.sdkHome !== undefined) env.DEVECO_SDK_HOME = environment.sdkHome
  if (environment.cli.studio !== undefined) env.DEVECO_STUDIO_HOME = environment.cli.studio
  return env
}

function requireCapability(capable, tool, installHint) {
  if (capable) return undefined
  throw new Error(`${tool} needs DevEco Studio or the HarmonyOS Command Line Tools, which were not found on this machine. Run harmonyos_env for the detected paths, or install them from ${installHint}. Skills and harmonyos_docs_search work without them.`)
}

/* ------------------------------------------------------------------ *
 * Plugin
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * Zero-install review: no SDK required, uses the official rule index
 * ------------------------------------------------------------------ */

const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'oh_modules', '.hvigor', '.idea', '.preview', 'dist', 'build-profile.json5'])
const REVIEW_MAX_FILES = 60
const REVIEW_MAX_BYTES = 200_000

function collectSourceFiles(root) {
  const found = []
  const stack = [root]
  let bytes = 0
  while (stack.length > 0 && found.length < REVIEW_MAX_FILES && bytes < REVIEW_MAX_BYTES) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (found.length >= REVIEW_MAX_FILES || bytes >= REVIEW_MAX_BYTES) break
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name)) stack.push(full)
        continue
      }
      if (!/\.(ets|ts)$/.test(entry.name)) continue
      let size = 0
      try {
        size = statSync(full).size
      } catch {
        continue
      }
      bytes += size
      found.push(full)
    }
  }
  return found
}

/** Mechanical checks only: each one has an unambiguous textual signature. */
const REVIEW_CHECKS = [
  { id: '@typescript-eslint/no-explicit-any', pattern: /(?::\s*any\b|<any>)/, note: 'explicit any — ArkTS forbids any; use a concrete type or unknown plus narrowing' },
  { id: 'arkts-no-var', pattern: /\bvar\s+[A-Za-z_$]/, note: 'var declaration — ArkTS requires const or let' },
  { id: '@typescript-eslint/no-explicit-any', pattern: /@ts-(?:ignore|nocheck)\b/, note: 'compiler suppression — hides ArkTS/TypeScript errors instead of fixing them' },
  { id: 'arkts-structural-typing', etsOnly: true, pattern: /\bas\s+[A-Z][A-Za-z0-9_<>, ]*/, note: 'type assertion — ArkTS does not allow TypeScript structural typing casts; verify the target type is a declared interface or class' },
  { id: '@performance/high-frequency-log-check', etsOnly: true, pattern: /console\.(?:log|debug|info)\s*\(/, note: 'console logging left in source — high-frequency logs cost performance; use hilog with the right level and keep them out of hot paths' },
]

function quickFindings(files) {
  const findings = []
  for (const file of files) {
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    const lines = text.split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      if (line.length > 400) continue
      for (const check of REVIEW_CHECKS) {
        if (!check.pattern.test(line)) continue
        if (check.etsOnly === true && !file.endsWith('.ets')) continue
        findings.push(`${file}:${index + 1} [${check.id}] ${check.note}`)
      }
      if (findings.length >= 120) return findings
    }
  }
  return findings
}

function reviewChecklist(categories) {
  const wanted = new Set(categories)
  const byCategory = new Map()
  for (const rule of RULES) {
    if (wanted.size > 0 && !wanted.has(rule.category)) continue
    const list = byCategory.get(rule.category) ?? []
    list.push(rule)
    byCategory.set(rule.category, list)
  }
  const lines = []
  for (const [category, rules] of [...byCategory.entries()].sort((left, right) => right[1].length - left[1].length)) {
    const ids = rules.slice(0, 12).map((rule) => rule.id).join(', ')
    lines.push(`- ${category} (${rules.length} rules): ${ids}${rules.length > 12 ? ', …' : ''}`)
  }
  return lines
}

/* ------------------------------------------------------------------ *
 * /harmonyos-setup — install a toolchain the user already downloaded
 * ------------------------------------------------------------------ */

function findBelow(root, predicate, depth = 5) {
  const stack = [[root, 0]]
  while (stack.length > 0) {
    const [dir, level] = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isFile() && predicate(entry.name, full)) return full
      if (entry.isDirectory() && level < depth) stack.push([full, level + 1])
    }
  }
  return undefined
}

async function installToolchainFrom(sourcePath) {
  if (!existsSync(sourcePath)) throw new Error(`no such path: ${sourcePath}`)
  const target = join(SETUP_DIR, 'toolchain')
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  const stats = statSync(sourcePath)
  if (stats.isDirectory()) {
    cpSync(sourcePath, target, { recursive: true })
  } else if (/\.(zip|tar|tar\.gz|tgz)$/i.test(sourcePath)) {
    const result = sourcePath.toLowerCase().endsWith('.zip')
      ? await runProcess(process.platform === 'win32' ? 'powershell' : 'unzip', process.platform === 'win32'
        ? ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${sourcePath}' -DestinationPath '${target}' -Force`]
        : ['-q', '-o', sourcePath, '-d', target], { timeoutMs: 10 * 60 * 1000 })
      : await runProcess('tar', ['-xf', sourcePath, '-C', target], { timeoutMs: 10 * 60 * 1000 })
    if (result.code !== 0) throw new Error(`could not extract ${sourcePath}: ${clip(tail(`${result.stdout}\n${result.stderr}`, 12), 1200)}`)
  } else {
    throw new Error('--from expects a directory or an archive (.zip, .tar.gz, .tgz)')
  }
  const hvigorw = findBelow(target, (entry) => /^hvigorw(\.bat)?$/.test(entry))
  const hdc = findBelow(target, (entry) => /^hdc(\.exe)?$/.test(entry))
  const sdk = findBelow(target, (_entry, full) => existsSync(join(full, 'oh-uni-package.json'))) ??
    (existsSync(join(target, 'sdk', 'default')) ? join(target, 'sdk', 'default') : undefined)
  if (hvigorw === undefined && hdc === undefined) {
    throw new Error('the archive did not contain hvigorw or hdc; it does not look like HarmonyOS Command Line Tools')
  }
  mkdirSync(SETUP_DIR, { recursive: true })
  writeFileSync(SETUP_STATE, JSON.stringify({
    roots: [target],
    ...(sdk === undefined ? {} : { sdkHome: sdk }),
    installedAt: new Date().toISOString(),
    source: sourcePath,
  }, null, 2), 'utf8')
  return [
    'Toolchain installed for dsh-harmonyos.',
    `Location: ${target}`,
    `hvigorw: ${hvigorw ?? 'not found'}`,
    `hdc: ${hdc ?? 'not found'}`,
    `SDK: ${sdk ?? 'not found (set DEVECO_SDK_HOME later if builds need it)'}`,
    '',
    'Restart DeepSeek Harness so the plugin re-detects the toolchain; harmonyos_build, harmonyos_lint and harmonyos_devices then become available.',
  ].join('\n')
}

const GUIDE = `## HarmonyOS / ArkTS work

Use the official toolchain instead of Android, Gradle or npm habits. The \`harmonyos-*\` skills carry the official DevEco method; load the matching one before changing ArkTS code.

- Locate first: for explanation, change, defect or configuration questions, find the implementing files and the call chain before answering. Skip that only when the user already gave a path and line.
- Nothing is assumed: every claim must come from files actually read in this workspace.
- Documentation gap: call \`harmonyos_docs_search\` (then \`harmonyos_docs_read\`) against Huawei's official knowledge base instead of recalling API details; it is the same corpus as the official developer site.
- Toolchain: call \`harmonyos_env\` first when you need to build, lint or reach a device. \`hvigorw\` builds, \`hdc\` talks to devices, \`ohpm\` manages dependencies, and \`codelinter\` is the executable form of the official ArkTS coding standard. Do not substitute gradle, adb, npm or eslint.
- ArkTS is not TypeScript: no \`any\`, no untyped object literals, no structural cross-module typing. The official coding standard and the codelinter rule sets are the source of truth.`

export function apply(ctx) {
  const disposers = []

  // 1. Official skills, shipped in this package.
  for (const skill of SKILLS) {
    try {
      disposers.push(ctx.skills.register({
        name: skill.name,
        description: skill.description,
        content: skill.content,
        source: 'bundled',
        ...(skill.whenToUse === undefined ? {} : { whenToUse: skill.whenToUse }),
        invocation: { modelInvocable: true, userInvocable: true },
      }))
    } catch (error) {
      ctx.logger?.warn?.(`dsh-harmonyos: skill "${skill.name}" not registered: ${error}`)
    }
  }

  // 2. Prompt guidance, so recipients never have to edit their AGENTS.md.
  try {
    disposers.push(ctx.systemPrompt.section({ name: 'harmonyos:guide', order: 900, text: GUIDE }))
  } catch (error) {
    ctx.logger?.warn?.(`dsh-harmonyos: prompt section not registered: ${error}`)
  }

  // 3. Tools. DSH 0.2.3-alpha.2 removed ctx.tools.register(definition, { when }),
  // so optional tools are skipped locally instead of using conditional registration.
  const register = (definition) => {
    try {
      disposers.push(ctx.tools.register(textTool(definition)))
    } catch (error) {
      ctx.logger?.warn?.(`dsh-harmonyos: tool "${definition.name}" not registered: ${error}`)
    }
  }

  register({
    name: 'harmonyos_env',
    description: 'Report the HarmonyOS toolchain found on this machine (DevEco Studio, hvigorw, hdc, ohpm, codelinter, SDK root) and how to install it when missing. Call this before any build, lint or device work.',
    parameters: {},
    async execute() {
      return environmentReport()
    },
  })

  register({
    name: 'harmonyos_docs_search',
    description: 'Search Huawei\'s official HarmonyOS documentation knowledge base (guides, API reference, best practices, UX standards, release and review rules). Use it instead of recalling API details. Returns matching snippets plus document ids.',
    parameters: {
      query: { type: 'string', required: true, description: 'Search terms, for example an API name, a Kit name, or a question in Chinese or English.' },
      topK: { type: 'integer', description: 'How many documents to return. Defaults to 5.' },
    },
    async execute(args, exec) {
      const topK = Number.isInteger(args.topK) && args.topK > 0 ? Math.min(args.topK, 10) : 5
      return searchDocs(String(args.query), topK, exec?.signal)
    },
  })

  register({
    name: 'harmonyos_docs_read',
    description: 'Read full text of one or more official HarmonyOS documents by the ids returned from harmonyos_docs_search.',
    parameters: {
      names: {
        type: 'array',
        required: true,
        description: 'Document ids from harmonyos_docs_search (the parent field). At most 10 per call.',
        items: { type: 'string' },
      },
    },
    async execute(args, exec) {
      const names = (Array.isArray(args.names) ? args.names : []).filter((entry) => typeof entry === 'string' && entry.length > 0).slice(0, 10)
      if (names.length === 0) throw new Error('names must contain at least one document id from harmonyos_docs_search')
      return readDocs(names, exec?.signal)
    },
  })

  register({
    name: 'harmonyos_review',
    description: 'Review ArkTS / HarmonyOS sources against Huawei\'s official CodeLinter rule index with no local toolchain installed. Returns mechanically spotted violations plus the official rule checklist to verify by reading rule documentation. Use it when DevEco or codelinter is unavailable, or as a fast first pass before harmonyos_lint.',
    parameters: {
      projectPath: { type: 'string', required: true, description: 'Absolute path to the HarmonyOS project or any source directory.' },
      categories: {
        type: 'array',
        description: 'Rule categories to include: arkts, performance, security, correctness, typescript-eslint, hw-stylistic, compatibility, cross-device-app-dev, previewer, private. Omit for all.',
        items: { type: 'string' },
      },
      maxFindings: { type: 'integer', description: 'Cap on mechanically reported findings. Defaults to 40.' },
    },
    async execute(args) {
      const root = String(args.projectPath)
      if (!existsSync(root)) throw new Error(`projectPath does not exist: ${root}`)
      const files = collectSourceFiles(root)
      const findings = quickFindings(files)
      const limit = Number.isInteger(args.maxFindings) && args.maxFindings > 0 ? Math.min(args.maxFindings, 120) : 40
      const categories = (Array.isArray(args.categories) ? args.categories : [])
        .filter((category) => typeof category === 'string' && category.length > 0)
        .map((category) => category.replace(/^@/, ''))
      const checklist = reviewChecklist(categories)
      return [
        `Scanned ${files.length} ArkTS/TypeScript file(s) under ${root} (bounded sample, no SDK needed).`,
        '',
        `Mechanical findings (${Math.min(findings.length, limit)} of ${findings.length}):`,
        ...(findings.length === 0 ? ['- none matched the mechanical signatures'] : findings.slice(0, limit).map((line) => `- ${line}`)),
        '',
        'Official rule checklist — verify these by reading the rule (call harmonyos_docs_search with the rule id, or open the rule page in DevEco Studio) before reporting a violation:',
        ...checklist,
        '',
        'Method: read the surrounding code before judging, cite the rule id for every claim, and say when a rule cannot be decided from the source alone. Mechanical findings are leads, not verdicts — false positives are expected where the signature also appears in comments or strings.',
      ].join('\n')
    },
  })

  if (environment.lintCapable) register({
    name: 'harmonyos_lint',
    description: 'Run Huawei CodeLinter (the executable form of the official ArkTS coding standard) over a HarmonyOS project and return the violations grouped by rule, with the rule id so the official rule documentation can be consulted.',
    parameters: {
      projectPath: { type: 'string', required: true, description: 'Absolute path to the HarmonyOS project root (the directory containing build-profile.json5).' },
      configPath: { type: 'string', description: 'Absolute path to code-linter.json5. Defaults to <projectPath>/code-linter.json5.' },
      fix: { type: 'boolean', description: 'Apply automatic fixes. Defaults to false; fixes rewrite project sources.' },
    },
    async execute(args, exec) {
      requireCapability(environment.lintCapable, 'harmonyos_lint', 'https://developer.huawei.com/consumer/cn/deveco-studio/')
      const projectPath = String(args.projectPath)
      if (!existsSync(projectPath)) throw new Error(`projectPath does not exist: ${projectPath}`)
      const runner = environment.cli.node ?? process.execPath
      const configPath = typeof args.configPath === 'string' && args.configPath.length > 0
        ? args.configPath
        : join(projectPath, 'code-linter.json5')
      const reportDir = mkdtempSync(join(tmpdir(), 'dsh-harmonyos-'))
      const reportPath = join(reportDir, 'lint.json')
      try {
        const argv = []
        if (args.fix === true) argv.push('--fix')
        argv.push(environment.cli.codelinter, '-c', configPath, '-f', 'json', '-o', reportPath, '-e', 'error,warn', projectPath)
        const result = await runProcess(runner, argv, { cwd: projectPath, env: toolchainEnv(), signal: exec?.signal })
        let report
        try {
          report = JSON.parse(readFileSync(reportPath, 'utf8'))
        } catch {
          report = undefined
        }
        const files = Array.isArray(report) ? report : (Array.isArray(report?.results) ? report.results : [])
        if (files.length === 0) {
          return [
            `CodeLinter finished with exit code ${result.code}.`,
            clip(tail(result.stdout || result.stderr, 30), 3000),
            'No machine-readable violations were produced. Check that code-linter.json5 exists and that the project builds.',
          ].join('\n')
        }
        const counts = new Map()
        const samples = []
        for (const file of files) {
          const filePath = file?.filePath ?? file?.file ?? '(unknown file)'
          for (const message of (file?.messages ?? [])) {
            const rule = message?.ruleId ?? message?.rule ?? 'unknown-rule'
            counts.set(rule, (counts.get(rule) ?? 0) + 1)
            if (samples.length < 120) {
              samples.push(`${filePath}:${message?.line ?? 0}:${message?.column ?? 0} [${message?.severity === 2 ? 'error' : 'warn'}] ${rule} — ${String(message?.message ?? '').slice(0, 200)}`)
            }
          }
        }
        const ranking = [...counts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 15)
        return [
          `CodeLinter exit code ${result.code}; ${samples.length === 0 ? 'no' : String([...counts.values()].reduce((sum, value) => sum + value, 0))} violations.`,
          '',
          'Top rules:',
          ...ranking.map(([rule, count]) => `- ${rule}: ${count}`),
          '',
          'Violations (first 120):',
          ...samples,
          '',
          'Rule documentation ships with DevEco Studio under plugins/codelinter/**/docs (Chinese, one page per rule).',
        ].join('\n')
      } finally {
        rmSync(reportDir, { recursive: true, force: true })
      }
    },
  })

  if (environment.buildCapable) register({
    name: 'harmonyos_build',
    description: 'Build a HarmonyOS project with the official hvigor wrapper and return the outcome with the tail of the build log plus concrete guidance for the common failure classes.',
    parameters: {
      projectPath: { type: 'string', required: true, description: 'Absolute path to the project root (the directory containing hvigorfile.ts).' },
      task: { type: 'string', description: 'hvigor task to run: assembleHap (default), assembleApp, assembleHar, assembleHsp, clean, test.' },
      product: { type: 'string', description: 'Product name from build-profile.json5. Defaults to the file\'s default product.' },
    },
    async execute(args, exec) {
      requireCapability(environment.buildCapable, 'harmonyos_build', 'https://developer.huawei.com/consumer/cn/deveco-studio/')
      const projectPath = String(args.projectPath)
      if (!existsSync(projectPath)) throw new Error(`projectPath does not exist: ${projectPath}`)
      const task = typeof args.task === 'string' && args.task.length > 0 ? args.task : 'assembleHap'
      const argv = ['--no-daemon', task]
      if (typeof args.product === 'string' && args.product.length > 0) argv.push('-p', `product=${args.product}`)
      const result = await runProcess(environment.cli.hvigorw, argv, {
        cwd: projectPath,
        env: { ...toolchainEnv(), ...(environment.cli.node === undefined ? {} : { NODE_HOME: environment.cli.node.replace(/[\\/]node(?:\.exe)?$/, '') }) },
        signal: exec?.signal,
      })
      const log = `${result.stdout}\n${result.stderr}`.trim()
      const hints = []
      if (/DEVECO_SDK_HOME|Ensure that the .*SDK/i.test(log)) hints.push('Set DEVECO_SDK_HOME to the HarmonyOS SDK directory, or add sdk.dir to the project local.properties.')
      if (/Cannot find module|Cannot resolve/i.test(log)) hints.push('Dependencies look unresolved: run ohpm install in the project root (call harmonyos_build with a task after that, or use the ohpm CLI directly).')
      if (/(ArkTS|ets).*error|ERROR: ArkTS/i.test(log)) hints.push('ArkTS compiler errors are listed above; ArkTS rejects any, untyped object literals and structural typing that plain TypeScript allows.')
      if (result.code === 124) hints.push('The build timed out. Re-run a narrower task, for example assembleHar for one module.')
      return [
        `hvigor ${task} finished with exit code ${result.code}${result.error === undefined ? '' : ` (${result.error})`}.`,
        '',
        'Last log lines:',
        clip(tail(log, 60), 6000),
        ...(hints.length === 0 ? [] : ['', 'Hints:', ...hints.map((hint) => `- ${hint}`)]),
      ].join('\n')
    },
  })

  if (environment.deviceCapable) register({
    name: 'harmonyos_devices',
    description: 'List HarmonyOS devices and emulators connected to this machine through hdc, with transport and state.',
    parameters: {},
    async execute(_args, exec) {
      requireCapability(environment.deviceCapable, 'harmonyos_devices', 'https://developer.huawei.com/consumer/cn/deveco-studio/')
      const result = await runProcess(environment.cli.hdc, ['list', 'targets', '-v'], { env: toolchainEnv(), signal: exec?.signal, timeoutMs: 30_000 })
      const output = `${result.stdout}\n${result.stderr}`.trim()
      if (result.code !== 0) throw new Error(`hdc list targets failed with exit code ${result.code}: ${clip(tail(output, 20), 2000)}`)
      const targets = output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0 && !/^\[Empty\]/i.test(line))
      return targets.length === 0
        ? 'No HarmonyOS device or emulator is connected. Start one from DevEco Studio (Device Manager) and retry.'
        : ['Connected HarmonyOS targets:', ...targets.map((line) => `- ${line}`)].join('\n')
    },
  })

  // 4. Slash command: inspect or install the toolchain (registered only where a UI has commands).
  try {
    ctx.inject(['commands'], (scoped) => {
      try {
        disposers.push(scoped.commands.register({
          name: 'harmonyos-setup',
          description: 'Check the HarmonyOS toolchain, or install Command Line Tools you already downloaded.',
          input: { hint: '[--check | --from <zip|dir>]' },
          handler: async ({ rawInput }) => {
            const text = typeof rawInput === 'string' ? rawInput.trim() : ''
            try {
              if (text.startsWith('--from')) {
                const source = text.slice('--from'.length).trim().replace(/^["']|["']$/g, '')
                if (source.length === 0) return { kind: 'error', text: 'Usage: /harmonyos-setup --from <zip or extracted directory>' }
                return { kind: 'success', text: await installToolchainFrom(source) }
              }
              if (text === '' || text === '--check') {
                return {
                  kind: 'success',
                  text: `${environmentReport()}\n\nNo toolchain yet? Download Huawei Command Line Tools from https://developer.huawei.com/consumer/cn/download/ , then run:\n/harmonyos-setup --from <downloaded zip>\nIt unpacks them under ~/.dsh/harmonyos/toolchain, records the paths, and the build/lint/device tools appear after a DSH restart.`,
                }
              }
              return { kind: 'error', text: `Unknown argument "${text}". Use --check or --from <zip|dir>.` }
            } catch (error) {
              return { kind: 'error', text: `Setup failed: ${error?.message ?? error}` }
            }
          },
        }))
      } catch (error) {
        ctx.logger?.warn?.(`dsh-harmonyos: command not registered: ${error}`)
      }
    })
  } catch (error) {
    ctx.logger?.warn?.(`dsh-harmonyos: commands service unavailable: ${error}`)
  }

  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose()
      } catch {
        // Teardown of an already-removed registration is not an error.
      }
    }
  }
}
