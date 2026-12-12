// Smoke test: run the plugin's apply() against a fake context, then exercise tools.
import { apply, inject } from '../lib/index.js'

const skills = []
const tools = []
const sections = []
const ctx = {
  logger: { warn: (...args) => console.log('[warn]', ...args) },
  skills: { register: (skill) => { skills.push(skill); return () => {} } },
  systemPrompt: { section: (section) => { sections.push(section); return () => {} } },
  tools: { register: (definition, options) => { tools.push({ definition, options }); return () => {} } },
}

const dispose = apply(ctx)
console.log('inject:', inject.join(', '))
console.log('skills:', skills.length, '->', skills.map((s) => s.name).join(', '))
console.log('sections:', sections.map((s) => `${s.name}@${s.order}`).join(', '))
console.log('tools registered:', tools.length)
for (const entry of tools) {
  let active
  try {
    active = entry.options?.when === undefined ? true : Boolean(entry.options.when())
  } catch (error) {
    active = `THREW ${error}`
  }
  console.log(`  - ${entry.definition.name}: when=${active}  params=${Object.keys(entry.definition.parameters ?? {}).join('|') || '(none)'}`)
  if (typeof entry.definition.output?.render !== 'function') console.log('    !! missing output.render')
}

const envTool = tools.find((entry) => entry.definition.name === 'harmonyos_env')?.definition
if (envTool !== undefined) {
  console.log('\n=== harmonyos_env ===')
  console.log((await envTool.execute({}, {})).split('\n').slice(0, 12).join('\n'))
}

const searchTool = tools.find((entry) => entry.definition.name === 'harmonyos_docs_search')?.definition
if (searchTool !== undefined) {
  console.log('\n=== harmonyos_docs_search ===')
  try {
    const out = await searchTool.execute({ query: 'ArkTS 编程规范 命名', topK: 2 }, {})
    console.log(out.split('\n').slice(0, 10).join('\n'))
  } catch (error) {
    console.log('FAILED:', error.message)
  }
}

const readTool = tools.find((entry) => entry.definition.name === 'harmonyos_docs_read')?.definition
if (readTool !== undefined) {
  console.log('\n=== harmonyos_docs_read ===')
  try {
    const out = await readTool.execute({ names: ['alliance/document/cn/harmonyos-guides/arkts-coding-style-guide'] }, {})
    console.log(`length=${out.length}`)
    console.log(out.slice(0, 300))
  } catch (error) {
    console.log('FAILED:', error.message)
  }
}

const devices = tools.find((entry) => entry.definition.name === 'harmonyos_devices')?.definition
if (devices !== undefined) {
  console.log('\n=== harmonyos_devices ===')
  try {
    console.log((await devices.execute({}, {})).slice(0, 600))
  } catch (error) {
    console.log('FAILED:', error.message)
  }
}

console.log('\ndispose() returned:', typeof dispose)
dispose()
