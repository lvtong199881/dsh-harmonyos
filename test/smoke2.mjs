// Second smoke test: zero-install review tool and the /harmonyos-setup command.
import { apply } from '../lib/index.js'

const skills = []
const tools = []
const commands = []
const ctx = {
  logger: { warn: (...args) => console.log('[warn]', ...args) },
  skills: { register: (skill) => { skills.push(skill); return () => {} } },
  systemPrompt: { section: () => () => {} },
  tools: { register: (definition) => { tools.push(definition); return () => {} } },
  inject: (_deps, callback) => callback(ctx),
  commands: { register: (definition) => { commands.push(definition); return () => {} } },
}

apply(ctx)
console.log('tools:', tools.map((tool) => tool.name).join(', '))
console.log('commands:', commands.map((command) => `${command.name} (${command.input?.hint ?? ''})`).join(', '))

const review = tools.find((tool) => tool.name === 'harmonyos_review')
if (review !== undefined) {
  console.log('\n=== harmonyos_review on D:\\ChatGPT\\Huixing ===')
  try {
    const out = await review.execute({ projectPath: 'D:\\ChatGPT\\Huixing', maxFindings: 8 }, {})
    console.log(out.split('\n').slice(0, 18).join('\n'))
  } catch (error) {
    console.log('FAILED:', error.message)
  }
}

const setup = commands.find((command) => command.name === 'harmonyos-setup')
if (setup !== undefined) {
  console.log('\n=== /harmonyos-setup --check ===')
  const result = await setup.handler({ rawInput: '--check' })
  console.log(`kind=${result.kind}`)
  console.log(result.text.split('\n').slice(0, 10).join('\n'))
  console.log('\n=== /harmonyos-setup --from <missing> ===')
  console.log(JSON.stringify(await setup.handler({ rawInput: '--from C:\\nope.zip' })).slice(0, 200))
}
