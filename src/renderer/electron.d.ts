export interface FileNode {
  name: string
  path: string
  type: 'file' | 'folder'
  children?: FileNode[]
}

export interface WorkspaceResult {
  rootPath: string
  rootPaths: string[]
  tree: FileNode[]
}

export interface ProjectScript {
  name: string
  command: string
}

export interface SearchResult {
  filePath: string
  fileName: string
  lineNumber: number
  line: string
  column: number
}

export interface GitStatus {
  isRepository: boolean
  branch: string
  status: string
}

export interface ExtensionManifest {
  id: string
  name: string
  version: string
  description: string
  enabled: boolean
}

export interface LanguageServerInfo {
  id: string
  name: string
  command: string
  available: boolean
}

export interface LspEvent {
  rootPath: string
  serverId: string
  method: string
  params: any
}

export interface MarketplaceExtension {
  namespace: string
  name: string
  displayName: string
  version: string
  description: string
  publisher: string
  downloadCount: number
  verified: boolean
  iconUrl: string
  downloadUrl: string
  checksumUrl: string
}

export interface InstalledExtension {
  id: string
  name: string
  version: string
  path: string
}

export interface CodeForgeAPI {
  openWorkspace: () => Promise<WorkspaceResult | null>
  getWorkspaceTree: (rootPath: string, rootPaths?: string[]) => Promise<WorkspaceResult>
  getWorkspaceScripts: (rootPath: string) => Promise<ProjectScript[]>
  searchWorkspace: (rootPath: string, query: string, rootPaths?: string[]) => Promise<SearchResult[]>
  getGitStatus: (cwd: string) => Promise<GitStatus>
  gitStage: (cwd: string, filePath: string, stage: boolean) => Promise<{ ok: boolean; output: string }>
  gitCommit: (cwd: string, message: string) => Promise<{ ok: boolean; output: string }>
  gitDiff: (cwd: string, filePath?: string) => Promise<{ ok: boolean; output: string }>
  listExtensions: () => Promise<ExtensionManifest[]>
  searchMarketplace: (query: string, page?: number) => Promise<MarketplaceExtension[]>
  listInstalledExtensions: () => Promise<InstalledExtension[]>
  installMarketplaceExtension: (extension: Pick<MarketplaceExtension, 'namespace' | 'name' | 'version' | 'downloadUrl' | 'checksumUrl'>) => Promise<{ ok: boolean; id: string; path: string }>
  uninstallMarketplaceExtension: (extensionPath: string) => Promise<{ ok: boolean }>
  listLanguageServers: () => Promise<LanguageServerInfo[]>
  startLsp: (rootPath: string, filePath: string, languageId: string, text: string) => Promise<{ ok: boolean; serverId?: string; error?: string }>
  changeLsp: (rootPath: string, filePath: string, text: string, version: number) => void
  closeLsp: (rootPath: string, filePath: string) => void
  stopLsp: () => Promise<{ ok: boolean }>
  onLspEvent: (listener: (event: LspEvent) => void) => () => void
  readFile: (filePath: string) => Promise<{ content: string; filePath: string }>
  writeFile: (filePath: string, content: string) => Promise<{ ok: boolean; filePath: string }>
  createItem: (parentPath: string, name: string, type: 'file' | 'folder') => Promise<{ path: string; type: string }>
  deleteItem: (targetPath: string) => Promise<{ ok: boolean }>
  revealItem: (targetPath: string) => Promise<void>
  runFile: (filePath: string, cwd: string) => Promise<{ ok: boolean; output: string }>
  execTerminal: (command: string, cwd: string) => Promise<{ ok: boolean; stdout: string; stderr: string }>
  startTerminal: (cwd: string) => Promise<{ ok: boolean }>
  writeTerminal: (data: string) => void
  resizeTerminal: (cols: number, rows: number) => void
  killTerminal: () => Promise<{ ok: boolean }>
  onTerminalData: (listener: (data: string) => void) => () => void
  onTerminalExit: (listener: () => void) => () => void
}

declare global {
  interface Window {
    codeforge: CodeForgeAPI
  }
}

export {}
