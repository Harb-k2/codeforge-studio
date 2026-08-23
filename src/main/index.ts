import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { exec, execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import * as pty from 'node-pty'
import { LspSession, languageServerDefinitions } from './lsp'

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)
let mainWindow: BrowserWindow | null = null
let terminalSession: pty.IPty | null = null
const lspSessions = new Map<string, LspSession>()
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('disable-gpu-compositing')
app.disableHardwareAcceleration()

interface FileNode {
  name: string
  path: string
  type: 'file' | 'folder'
  children?: FileNode[]
}

interface SearchResult {
  filePath: string
  fileName: string
  lineNumber: number
  line: string
  column: number
}

const ignoredDirectories = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', '.cache'])

async function getTree(rootPath: string, depth = 0): Promise<FileNode[]> {
  if (depth > 4) return []
  const entries = await fs.readdir(rootPath, { withFileTypes: true })
  const sorted = entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  const nodes: FileNode[] = []
  for (const entry of sorted) {
    if (ignoredDirectories.has(entry.name)) continue
    const entryPath = path.join(rootPath, entry.name)
    if (entry.isDirectory()) {
      nodes.push({ name: entry.name, path: entryPath, type: 'folder', children: await getTree(entryPath, depth + 1) })
    } else {
      nodes.push({ name: entry.name, path: entryPath, type: 'file' })
    }
  }
  return nodes
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: '#080d1a',
    title: 'CodeForge Studio',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://127.0.0.1:5173' : '')
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'))
  }

  mainWindow.on('closed', () => { terminalSession?.kill(); terminalSession = null; for (const session of lspSessions.values()) session.stop(); lspSessions.clear(); mainWindow = null })
}

function registerIpc() {
  ipcMain.handle('workspace:open', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'multiSelections', 'createDirectory'] })
    if (result.canceled || !result.filePaths[0]) return null
    const rootPaths = result.filePaths
    const rootPath = rootPaths[0]
    const tree = rootPaths.length === 1 ? await getTree(rootPath) : await Promise.all(rootPaths.map(async folder => ({ name: path.basename(folder), path: folder, type: 'folder' as const, children: await getTree(folder) })))
    return { rootPath, rootPaths, tree }
  })

  ipcMain.handle('workspace:tree', async (_event, rootPath: string, rootPaths?: string[]) => ({ rootPath, rootPaths: rootPaths ?? [rootPath], tree: rootPaths && rootPaths.length > 1 ? await Promise.all(rootPaths.map(async folder => ({ name: path.basename(folder), path: folder, type: 'folder' as const, children: await getTree(folder) }))) : await getTree(rootPath) }))

  ipcMain.handle('workspace:scripts', async (_event, rootPath: string) => {
    try {
      const packageJson = JSON.parse(await fs.readFile(path.join(rootPath, 'package.json'), 'utf8'))
      return Object.entries(packageJson.scripts ?? {}).map(([name, command]) => ({ name, command: String(command) }))
    } catch { return [] }
  })

  ipcMain.handle('workspace:search', async (_event, rootPath: string, query: string, rootPaths?: string[]) => {
    const results: SearchResult[] = []
    const normalizedQuery = query.trim().toLowerCase()
    if (!normalizedQuery) return results
    const visit = async (directory: string): Promise<void> => {
      if (results.length >= 500) return
      const entries = await fs.readdir(directory, { withFileTypes: true })
      for (const entry of entries) {
        if (results.length >= 500 || ignoredDirectories.has(entry.name)) continue
        const target = path.join(directory, entry.name)
        if (entry.isDirectory()) { await visit(target); continue }
        try {
          const stat = await fs.stat(target)
          if (stat.size > 1024 * 1024) continue
          const content = await fs.readFile(target, 'utf8')
          if (content.includes('\u0000')) continue
          content.split(/\r?\n/).forEach((line, index) => {
            if (results.length >= 500) return
            const column = line.toLowerCase().indexOf(normalizedQuery)
            if (column >= 0) results.push({ filePath: target, fileName: entry.name, lineNumber: index + 1, line: line.trim().slice(0, 240), column: column + 1 })
          })
        } catch { /* ملف ثنائي أو غير قابل للقراءة */ }
      }
    }
    for (const folder of rootPaths?.length ? rootPaths : [rootPath]) await visit(folder)
    return results
  })

  ipcMain.handle('git:status', async (_event, cwd: string) => {
    try {
      const [statusResult, branchResult] = await Promise.all([
        execAsync('git status --short', { cwd, timeout: 15000, windowsHide: true }),
        execAsync('git branch --show-current', { cwd, timeout: 15000, windowsHide: true }),
      ])
      return { isRepository: true, branch: branchResult.stdout.trim() || 'HEAD', status: statusResult.stdout.trim() }
    } catch { return { isRepository: false, branch: '', status: '' } }
  })

  ipcMain.handle('git:stage', async (_event, cwd: string, filePath: string, stage: boolean) => {
    try {
      const args = stage ? ['add', '--', filePath] : ['reset', 'HEAD', '--', filePath]
      const result = await execFileAsync('git', args, { cwd, timeout: 20000, windowsHide: true })
      return { ok: true, output: `${result.stdout}${result.stderr}` }
    } catch (error: any) { return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? error.message}` } }
  })

  ipcMain.handle('git:commit', async (_event, cwd: string, message: string) => {
    if (!message.trim()) return { ok: false, output: 'رسالة commit مطلوبة.' }
    try {
      const result = await execFileAsync('git', ['commit', '-m', message.trim()], { cwd, timeout: 30000, windowsHide: true })
      return { ok: true, output: `${result.stdout}${result.stderr}` }
    } catch (error: any) { return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? error.message}` } }
  })

  ipcMain.handle('marketplace:search', async (_event, query: string, page = 1) => {
    const params = new URLSearchParams({ query: query.trim(), size: '24', offset: String(Math.max(0, page - 1) * 24) })
    const response = await fetch(`https://open-vsx.org/api/-/search?${params.toString()}`, { headers: { 'User-Agent': 'CodeForge-Studio/0.4' }, signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error(`Open VSX HTTP ${response.status}`)
    const data: any = await response.json()
    return (data.extensions ?? []).map((item: any) => ({ namespace: item.namespace, name: item.name, displayName: item.displayName ?? item.name, version: item.version, description: item.description ?? '', publisher: item.namespace, downloadCount: item.downloadCount ?? 0, verified: Boolean(item.verified), iconUrl: item.files?.icon ?? '', downloadUrl: item.files?.download ?? '', checksumUrl: item.files?.sha256 ?? '' }))
  })

  ipcMain.handle('marketplace:installed', async () => {
    const root = path.join(app.getPath('userData'), 'extensions')
    try {
      const entries = await fs.readdir(root, { withFileTypes: true })
      const installed = []
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        try { const manifest = JSON.parse(await fs.readFile(path.join(root, entry.name, 'extension', 'package.json'), 'utf8')); installed.push({ id: String(manifest.publisher ? `${manifest.publisher}.${manifest.name}` : manifest.name), name: String(manifest.displayName ?? manifest.name), version: String(manifest.version ?? '0.0.0'), path: path.join(root, entry.name) }) } catch { /* مجلد غير مكتمل */ }
      }
      return installed
    } catch { return [] }
  })

  ipcMain.handle('marketplace:install', async (_event, extension: { namespace: string; name: string; version: string; downloadUrl: string; checksumUrl?: string }) => {
    if (!extension.downloadUrl.startsWith('https://open-vsx.org/')) throw new Error('مصدر الإضافة غير موثوق')
    const root = path.join(app.getPath('userData'), 'extensions')
    const tempRoot = path.join(app.getPath('temp'), `codeforge-extension-${Date.now()}`)
    const archive = `${tempRoot}.vsix`
    const target = path.join(root, `${extension.namespace}.${extension.name}-${extension.version}`)
    await fs.mkdir(root, { recursive: true }); await fs.mkdir(tempRoot, { recursive: true })
    try {
      const response = await fetch(extension.downloadUrl, { headers: { 'User-Agent': 'CodeForge-Studio/0.4' }, signal: AbortSignal.timeout(120000) })
      if (!response.ok) throw new Error(`فشل تنزيل الإضافة: HTTP ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > 100 * 1024 * 1024) throw new Error('حجم الإضافة يتجاوز 100MB')
      if (extension.checksumUrl) {
        const checksumResponse = await fetch(extension.checksumUrl, { headers: { 'User-Agent': 'CodeForge-Studio/0.4' }, signal: AbortSignal.timeout(15000) })
        if (checksumResponse.ok) { const expected = (await checksumResponse.text()).trim().split(/\s+/)[0].toLowerCase(); const actual = createHash('sha256').update(bytes).digest('hex'); if (/^[a-f0-9]{64}$/.test(expected) && expected !== actual) throw new Error('فشل التحقق من SHA-256') }
      }
      await fs.writeFile(archive, bytes)
      const listing = await execFileAsync('unzip', ['-Z1', archive], { timeout: 20000, windowsHide: true })
      for (const item of listing.stdout.split(/\r?\n/).filter(Boolean)) { const normalized = item.replaceAll('\\', '/'); if (normalized.startsWith('/') || normalized.split('/').includes('..')) throw new Error('الأرشيف يحتوي مساراً غير آمن') }
      const unpackRoot = path.join(tempRoot, 'extension')
      await fs.mkdir(unpackRoot, { recursive: true })
      await execFileAsync('unzip', ['-q', archive, '-d', unpackRoot], { timeout: 120000, windowsHide: true })
      const manifestPath = path.join(unpackRoot, 'extension', 'package.json')
      const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
      if (!manifest.name || !manifest.version) throw new Error('manifest.json غير صالح')
      await fs.rm(target, { recursive: true, force: true }); await fs.rename(path.join(unpackRoot, 'extension'), target)
      return { ok: true, id: `${extension.namespace}.${extension.name}`, path: target }
    } finally { await fs.rm(archive, { force: true }).catch(() => undefined); await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined) }
  })

  ipcMain.handle('marketplace:uninstall', async (_event, extensionPath: string) => { const root = path.join(app.getPath('userData'), 'extensions'); if (!path.resolve(extensionPath).startsWith(path.resolve(root) + path.sep)) throw new Error('مسار الإضافة غير آمن'); await fs.rm(extensionPath, { recursive: true, force: true }); return { ok: true } })

  ipcMain.handle('lsp:start', async (_event, rootPath: string, filePath: string, languageId: string, text: string) => {
    const definition = languageServerDefinitions.find(item => item.languageIds.includes(languageId) || item.extensions.includes(path.extname(filePath).toLowerCase()))
    if (!definition) return { ok: false, error: `لا يوجد خادم لغة مضبوط للغة ${languageId}.` }
    const key = `${rootPath}:${definition.id}`
    let session = lspSessions.get(key)
    if (!session) {
      try {
        session = new LspSession(definition, rootPath, (method, params) => mainWindow?.webContents.send('lsp:event', { rootPath, serverId: definition.id, method, params }))
        await session.initialize()
        lspSessions.set(key, session)
      } catch (error: any) { session?.stop(); return { ok: false, error: error.message } }
    }
    session.open(filePath, text, languageId)
    return { ok: true, serverId: definition.id }
  })

  ipcMain.on('lsp:change', (_event, rootPath: string, filePath: string, text: string, version: number) => {
    for (const [key, session] of lspSessions) if (key.startsWith(`${rootPath}:`)) session.change(filePath, text, version)
  })
  ipcMain.on('lsp:close', (_event, rootPath: string, filePath: string) => {
    for (const [key, session] of lspSessions) if (key.startsWith(`${rootPath}:`)) session.close(filePath)
  })
  ipcMain.handle('lsp:stopAll', async () => { for (const session of lspSessions.values()) session.stop(); lspSessions.clear(); return { ok: true } })

  ipcMain.handle('language:servers', async () => {
    const candidates = [
      { id: 'typescript', name: 'TypeScript / JavaScript', command: 'typescript-language-server' },
      { id: 'python', name: 'Python', command: 'pyright-langserver' },
      { id: 'rust', name: 'Rust', command: 'rust-analyzer' },
      { id: 'go', name: 'Go', command: 'gopls' },
      { id: 'cpp', name: 'C / C++', command: 'clangd' },
    ]
    const checker = process.platform === 'win32' ? 'where' : 'which'
    return Promise.all(candidates.map(async server => {
      const localName = process.platform === 'win32' ? `${server.command}.cmd` : server.command
      const localPaths = [path.resolve(__dirname, '../../node_modules/.bin', localName), path.resolve(process.resourcesPath ?? '', 'app.asar.unpacked/node_modules/.bin', localName)]
      if (localPaths.some(localPath => existsSync(localPath))) return { ...server, available: true }
      try { await execFileAsync(checker, [server.command], { timeout: 5000, windowsHide: true }); return { ...server, available: true } }
      catch { return { ...server, available: false } }
    }))
  })

  ipcMain.handle('extensions:list', async () => {
    const builtIns = [
      { id: 'codeforge.core', name: 'CodeForge Core', version: '0.2.0', description: 'المحرر الأساسي والإكمال المخصص', enabled: true },
      { id: 'codeforge.git', name: 'Git Integration', version: '0.1.0', description: 'حالة Git وstage وcommit وdiff', enabled: true },
      { id: 'codeforge.terminal', name: 'Terminal PTY', version: '0.1.0', description: 'طرفية تفاعلية مستمرة داخل المشروع', enabled: true },
    ]
    const extensionsDir = path.join(app.getPath('userData'), 'extensions')
    try {
      const entries = await fs.readdir(extensionsDir, { withFileTypes: true })
      const external = []
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        try {
          const manifest = JSON.parse(await fs.readFile(path.join(extensionsDir, entry.name, 'manifest.json'), 'utf8'))
          if (manifest.id && manifest.name) external.push({ id: String(manifest.id), name: String(manifest.name), version: String(manifest.version ?? '0.0.0'), description: String(manifest.description ?? ''), enabled: manifest.enabled !== false })
        } catch { /* manifest غير صالح */ }
      }
      return [...builtIns, ...external]
    } catch { return builtIns }
  })

  ipcMain.handle('git:diff', async (_event, cwd: string, filePath?: string) => {
    try {
      const args = filePath ? ['diff', '--', filePath] : ['diff']
      const result = await execFileAsync('git', args, { cwd, timeout: 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
      return { ok: true, output: result.stdout }
    } catch (error: any) { return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? error.message}` } }
  })

  ipcMain.handle('file:read', async (_event, filePath: string) => {
    const content = await fs.readFile(filePath, 'utf8')
    return { content, filePath }
  })

  ipcMain.handle('file:write', async (_event, filePath: string, content: string) => {
    await fs.writeFile(filePath, content, 'utf8')
    return { ok: true, filePath }
  })

  ipcMain.handle('file:create', async (_event, parentPath: string, name: string, type: 'file' | 'folder') => {
    const cleanName = name.trim()
    if (!cleanName || cleanName.includes('/') || cleanName.includes('\\')) throw new Error('اسم غير صالح')
    const target = path.join(parentPath, cleanName)
    if (type === 'folder') await fs.mkdir(target, { recursive: true })
    else await fs.writeFile(target, '', 'utf8')
    return { path: target, type }
  })

  ipcMain.handle('file:delete', async (_event, targetPath: string) => {
    await fs.rm(targetPath, { recursive: true, force: true })
    return { ok: true }
  })

  ipcMain.handle('file:reveal', async (_event, targetPath: string) => {
    const { shell } = await import('electron')
    shell.showItemInFolder(targetPath)
  })

  ipcMain.handle('code:run', async (_event, filePath: string, cwd: string) => {
    const extension = path.extname(filePath).toLowerCase()
    const commands: Record<string, { command: string; args: string[] }> = {
      '.js': { command: process.platform === 'win32' ? 'node.exe' : 'node', args: [filePath] },
      '.mjs': { command: process.platform === 'win32' ? 'node.exe' : 'node', args: [filePath] },
      '.ts': { command: process.platform === 'win32' ? 'npx.cmd' : 'npx', args: ['tsx', filePath] },
      '.py': { command: process.platform === 'win32' ? 'python' : 'python3', args: [filePath] },
      '.rb': { command: 'ruby', args: [filePath] },
      '.go': { command: 'go', args: ['run', filePath] },
      '.php': { command: 'php', args: [filePath] },
      '.sh': { command: 'bash', args: [filePath] },
      '.ps1': { command: 'powershell', args: ['-ExecutionPolicy', 'Bypass', '-File', filePath] },
    }
    const config = commands[extension]
    if (!config) return { ok: false, output: `لا يوجد مشغّل مدمج للامتداد ${extension || 'الحالي'}.` }

    return await new Promise<{ ok: boolean; output: string }>((resolve) => {
      const child = spawn(config.command, config.args, { cwd, shell: false, windowsHide: true })
      let output = `$ ${config.command} ${config.args.join(' ')}\n\n`
      child.stdout.on('data', (data) => { output += data.toString() })
      child.stderr.on('data', (data) => { output += data.toString() })
      child.on('error', (error) => resolve({ ok: false, output: `${output}${error.message}` }))
      child.on('close', (code) => resolve({ ok: code === 0, output: `${output}\n[انتهى التنفيذ برمز ${code ?? 0}]` }))
    })
  })

  ipcMain.handle('terminal:start', async (_event, cwd: string) => {
    terminalSession?.kill()
    const shell = process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/bash')
    const args = process.platform === 'win32' ? ['-NoLogo'] : []
    terminalSession = pty.spawn(shell, args, { name: 'xterm-color', cols: 120, rows: 28, cwd, env: { ...process.env } as Record<string, string>, useConpty: process.platform === 'win32' })
    terminalSession.onData(data => mainWindow?.webContents.send('terminal:data', data))
    terminalSession.onExit(() => { mainWindow?.webContents.send('terminal:exit'); terminalSession = null })
    return { ok: true }
  })

  ipcMain.on('terminal:write', (_event, data: string) => { terminalSession?.write(data) })
  ipcMain.on('terminal:resize', (_event, cols: number, rows: number) => { if (terminalSession && cols > 0 && rows > 0) terminalSession.resize(cols, rows) })
  ipcMain.handle('terminal:kill', async () => { terminalSession?.kill(); terminalSession = null; return { ok: true } })

  ipcMain.handle('terminal:exec', async (_event, command: string, cwd: string) => {
    if (!command.trim()) return { ok: true, stdout: '', stderr: '' }
    try {
      const result = await execAsync(command, { cwd, timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
      return { ok: true, stdout: result.stdout, stderr: result.stderr }
    } catch (error: any) {
      return { ok: false, stdout: error.stdout ?? '', stderr: error.stderr ?? error.message }
    }
  })
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  registerIpc()
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

process.on('uncaughtException', (error) => console.error('[CodeForge]', error))

void existsSync
