const fs = require('node:fs')
const path = require('node:path')
const { LspSession, languageServerDefinitions } = require('./dist-electron/main/lsp.js')
const root = path.join('/tmp', 'codeforge-lsp-fixture')
fs.mkdirSync(root, { recursive: true })
const cases = [
  { id: 'typescript', file: 'index.ts', language: 'typescript', text: 'const answer: string = 42\n' },
  { id: 'python', file: 'main.py', language: 'python', text: 'def broken(:\n  pass\n' },
]
const run = async item => {
  const definition = languageServerDefinitions.find(server => server.id === item.id)
  const messages = []
  const session = new LspSession(definition, root, (method, params) => messages.push({ method, params }))
  await session.initialize()
  session.open(path.join(root, item.file), item.text, item.language)
  await new Promise(resolve => setTimeout(resolve, 3000))
  const diagnostic = messages.find(message => message.method === 'textDocument/publishDiagnostics')
  session.stop()
  return { id: item.id, hasDiagnostics: Boolean(diagnostic) }
}
Promise.all(cases.map(run)).then(results => { console.log(JSON.stringify({ ok: results.every(item => item.hasDiagnostics), results })); process.exit(results.every(item => item.hasDiagnostics) ? 0 : 1) }).catch(error => { console.error(error.message); process.exit(1) })
