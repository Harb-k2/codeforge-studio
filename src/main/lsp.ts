import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

export type LanguageServerDefinition = {
  id: string
  languageIds: string[]
  extensions: string[]
  command: string
  args: string[]
}

export type Diagnostic = {
  range: { start: { line: number; character: number }; end: { line: number; character: number } }
  message: string
  severity?: number
  source?: string
}

export const languageServerDefinitions: LanguageServerDefinition[] = [
  { id: 'typescript', languageIds: ['javascript', 'javascriptreact', 'typescript', 'typescriptreact'], extensions: ['.js', '.jsx', '.ts', '.tsx'], command: process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server', args: ['--stdio'] },
  { id: 'python', languageIds: ['python'], extensions: ['.py'], command: process.platform === 'win32' ? 'pyright-langserver.cmd' : 'pyright-langserver', args: ['--stdio'] },
  { id: 'rust', languageIds: ['rust'], extensions: ['.rs'], command: process.platform === 'win32' ? 'rust-analyzer.exe' : 'rust-analyzer', args: [] },
  { id: 'go', languageIds: ['go'], extensions: ['.go'], command: process.platform === 'win32' ? 'gopls.exe' : 'gopls', args: [] },
  { id: 'cpp', languageIds: ['c', 'cpp'], extensions: ['.c', '.h', '.cpp', '.hpp'], command: process.platform === 'win32' ? 'clangd.exe' : 'clangd', args: [] },
]

type MessageHandler = (method: string, params: any) => void

type PendingRequest = { resolve: (value: any) => void; reject: (reason: Error) => void; timer: NodeJS.Timeout }

export class LspSession {
  private readonly process: ChildProcessWithoutNullStreams
  private readonly pending = new Map<number, PendingRequest>()
  private buffer = Buffer.alloc(0)
  private nextId = 1
  private initialized = false
  private readonly onMessage: MessageHandler

  constructor(private readonly definition: LanguageServerDefinition, private readonly rootPath: string, onMessage: MessageHandler) {
    this.onMessage = onMessage
    const localCandidates = [path.resolve(__dirname, '../../node_modules/.bin', definition.command), path.resolve(process.resourcesPath ?? '', 'app.asar.unpacked/node_modules/.bin', definition.command)]
    const localCommand = localCandidates.find(candidate => existsSync(candidate))
    const command = localCommand && process.platform !== 'win32' ? localCommand : definition.command
    this.process = spawn(command, definition.args, { cwd: rootPath, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.process.stdout.on('data', data => this.consume(data))
    this.process.stderr.on('data', data => this.onMessage('serverLog', data.toString()))
    this.process.on('exit', () => {
      for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Language server exited')) }
      this.pending.clear()
    })
  }

  async initialize(): Promise<void> {
    await this.request('initialize', {
      processId: process.pid,
      clientInfo: { name: 'CodeForge Studio', version: '0.4.0' },
      rootUri: pathToFileURL(this.rootPath).toString(),
      workspaceFolders: [{ uri: pathToFileURL(this.rootPath).toString(), name: path.basename(this.rootPath) }],
      capabilities: { textDocument: { publishDiagnostics: { relatedInformation: true }, completion: { completionItem: { snippetSupport: true } } } },
    })
    this.notify('initialized', {})
    this.initialized = true
  }

  open(uriPath: string, text: string, languageId: string): void {
    if (!this.initialized) return
    this.notify('textDocument/didOpen', { textDocument: { uri: pathToFileURL(uriPath).toString(), languageId, version: 1, text } })
  }

  change(uriPath: string, text: string, version: number): void {
    if (!this.initialized) return
    this.notify('textDocument/didChange', { textDocument: { uri: pathToFileURL(uriPath).toString(), version }, contentChanges: [{ text }] })
  }

  close(uriPath: string): void {
    if (!this.initialized) return
    this.notify('textDocument/didClose', { textDocument: { uri: pathToFileURL(uriPath).toString() } })
  }

  request(method: string, params: any): Promise<any> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`LSP request timed out: ${method}`)) }, 15000)
      this.pending.set(id, { resolve, reject, timer })
      this.write({ jsonrpc: '2.0', id, method, params })
    })
  }

  notify(method: string, params: any): void { this.write({ jsonrpc: '2.0', method, params }) }

  stop(): void {
    if (!this.process.killed) this.process.kill()
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Language server stopped')) }
    this.pending.clear()
  }

  private write(message: object): void {
    const payload = Buffer.from(JSON.stringify(message), 'utf8')
    this.process.stdin.write(`Content-Length: ${payload.length}\r\n\r\n`)
    this.process.stdin.write(payload)
  }

  private consume(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data])
    while (true) {
      const separator = this.buffer.indexOf('\r\n\r\n')
      if (separator < 0) return
      const header = this.buffer.subarray(0, separator).toString('ascii')
      const match = /Content-Length:\s*(\d+)/i.exec(header)
      if (!match) { this.buffer = this.buffer.subarray(separator + 4); continue }
      const length = Number(match[1])
      const start = separator + 4
      if (this.buffer.length < start + length) return
      const message = JSON.parse(this.buffer.subarray(start, start + length).toString('utf8'))
      this.buffer = this.buffer.subarray(start + length)
      if (typeof message.id === 'number' && message.method) {
        this.write({ jsonrpc: '2.0', id: message.id, result: null })
      } else if (typeof message.id === 'number' && (message.result !== undefined || message.error !== undefined)) {
        const pending = this.pending.get(message.id)
        if (!pending) continue
        clearTimeout(pending.timer); this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(message.error.message ?? 'LSP error'))
        else pending.resolve(message.result)
      } else if (message.method) this.onMessage(message.method, message.params)
    }
  }
}
