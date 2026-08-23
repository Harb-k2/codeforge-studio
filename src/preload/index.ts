import { contextBridge, ipcRenderer } from 'electron'

const api = {
  openWorkspace: () => ipcRenderer.invoke('workspace:open'),
  getWorkspaceTree: (rootPath: string, rootPaths?: string[]) => ipcRenderer.invoke('workspace:tree', rootPath, rootPaths),
  getWorkspaceScripts: (rootPath: string) => ipcRenderer.invoke('workspace:scripts', rootPath),
  searchWorkspace: (rootPath: string, query: string, rootPaths?: string[]) => ipcRenderer.invoke('workspace:search', rootPath, query, rootPaths),
  getGitStatus: (cwd: string) => ipcRenderer.invoke('git:status', cwd),
  gitStage: (cwd: string, filePath: string, stage: boolean) => ipcRenderer.invoke('git:stage', cwd, filePath, stage),
  gitCommit: (cwd: string, message: string) => ipcRenderer.invoke('git:commit', cwd, message),
  gitDiff: (cwd: string, filePath?: string) => ipcRenderer.invoke('git:diff', cwd, filePath),
  listExtensions: () => ipcRenderer.invoke('extensions:list'),
  searchMarketplace: (query: string, page?: number) => ipcRenderer.invoke('marketplace:search', query, page),
  listInstalledExtensions: () => ipcRenderer.invoke('marketplace:installed'),
  installMarketplaceExtension: (extension: { namespace: string; name: string; version: string; downloadUrl: string; checksumUrl?: string }) => ipcRenderer.invoke('marketplace:install', extension),
  uninstallMarketplaceExtension: (extensionPath: string) => ipcRenderer.invoke('marketplace:uninstall', extensionPath),
  listLanguageServers: () => ipcRenderer.invoke('language:servers'),
  startLsp: (rootPath: string, filePath: string, languageId: string, text: string) => ipcRenderer.invoke('lsp:start', rootPath, filePath, languageId, text),
  changeLsp: (rootPath: string, filePath: string, text: string, version: number) => ipcRenderer.send('lsp:change', rootPath, filePath, text, version),
  closeLsp: (rootPath: string, filePath: string) => ipcRenderer.send('lsp:close', rootPath, filePath),
  stopLsp: () => ipcRenderer.invoke('lsp:stopAll'),
  onLspEvent: (listener: (event: { rootPath: string; serverId: string; method: string; params: any }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { rootPath: string; serverId: string; method: string; params: any }) => listener(payload)
    ipcRenderer.on('lsp:event', handler)
    return () => ipcRenderer.removeListener('lsp:event', handler)
  },
  readFile: (filePath: string) => ipcRenderer.invoke('file:read', filePath),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('file:write', filePath, content),
  createItem: (parentPath: string, name: string, type: 'file' | 'folder') => ipcRenderer.invoke('file:create', parentPath, name, type),
  deleteItem: (targetPath: string) => ipcRenderer.invoke('file:delete', targetPath),
  revealItem: (targetPath: string) => ipcRenderer.invoke('file:reveal', targetPath),
  runFile: (filePath: string, cwd: string) => ipcRenderer.invoke('code:run', filePath, cwd),
  execTerminal: (command: string, cwd: string) => ipcRenderer.invoke('terminal:exec', command, cwd),
  startTerminal: (cwd: string) => ipcRenderer.invoke('terminal:start', cwd),
  writeTerminal: (data: string) => ipcRenderer.send('terminal:write', data),
  resizeTerminal: (cols: number, rows: number) => ipcRenderer.send('terminal:resize', cols, rows),
  killTerminal: () => ipcRenderer.invoke('terminal:kill'),
  onTerminalData: (listener: (data: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: string) => listener(data)
    ipcRenderer.on('terminal:data', handler)
    return () => ipcRenderer.removeListener('terminal:data', handler)
  },
  onTerminalExit: (listener: () => void) => {
    const handler = () => listener()
    ipcRenderer.on('terminal:exit', handler)
    return () => ipcRenderer.removeListener('terminal:exit', handler)
  },
}

contextBridge.exposeInMainWorld('codeforge', api)
