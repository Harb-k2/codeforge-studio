import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Editor, { OnMount } from '@monaco-editor/react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type * as Monaco from 'monaco-editor'
import {
  Activity, Braces, ChevronDown, ChevronRight, Circle, Code2, Command, File, FileCode2,
  FilePlus2, Folder, FolderOpen, FolderPlus, GitBranch, LayoutPanelLeft, MoreHorizontal,
  Play, RotateCcw, Save, Search, Settings, SquareTerminal, Terminal, Trash2, X, Zap
} from 'lucide-react'
import type { ExtensionManifest, FileNode, GitStatus, InstalledExtension, LanguageServerInfo, MarketplaceExtension, ProjectScript, SearchResult, WorkspaceResult } from './electron'
import './styles.css'

type OpenFile = { path: string; name: string; content: string; dirty: boolean; language: string }
type Panel = 'terminal' | 'output'
type SidebarView = 'explorer' | 'search' | 'git' | 'extensions' | 'marketplace'

const languageFromPath = (filePath: string) => {
  const ext = filePath.split('.').pop()?.toLowerCase()
  const languages: Record<string, string> = {
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', ts: 'typescript', tsx: 'typescript',
    json: 'json', css: 'css', scss: 'scss', html: 'html', htm: 'html', md: 'markdown',
    py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', php: 'php', sh: 'shell',
    bash: 'shell', yml: 'yaml', yaml: 'yaml', xml: 'xml', sql: 'sql', c: 'c', cpp: 'cpp',
    cs: 'csharp', ps1: 'powershell', vue: 'html', svelte: 'html'
  }
  return languages[ext ?? ''] ?? 'plaintext'
}

const fileIcon = (name: string) => {
  const language = languageFromPath(name)
  if (language === 'javascript' || language === 'typescript') return <FileCode2 size={15} className="icon-yellow" />
  if (language === 'python') return <FileCode2 size={15} className="icon-blue" />
  if (language === 'json') return <Braces size={15} className="icon-orange" />
  return <File size={15} className="icon-muted" />
}

function TreeItem({ node, depth, onOpen }: { node: FileNode; depth: number; onOpen: (node: FileNode) => void }) {
  const [expanded, setExpanded] = useState(depth < 1)
  const isFolder = node.type === 'folder'
  return <div className="tree-block">
    <button className="tree-row" style={{ paddingRight: `${12 + depth * 14}px` }} onClick={() => isFolder ? setExpanded(!expanded) : onOpen(node)}>
      {isFolder ? (expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <span className="tree-spacer" />}
      {isFolder ? <Folder size={15} className="icon-folder" /> : fileIcon(node.name)}
      <span className="tree-label">{node.name}</span>
    </button>
    {isFolder && expanded && node.children?.map(child => <TreeItem key={child.path} node={child} depth={depth + 1} onOpen={onOpen} />)}
  </div>
}

function ExplorerPanel({ workspace, tree, filter, setFilter, openFilesCount, onOpen, onRefresh, onCreate, onReveal }: { workspace: WorkspaceResult; tree: FileNode[]; filter: string; setFilter: (value: string) => void; openFilesCount: number; onOpen: (node: FileNode) => void; onRefresh: () => void; onCreate: (type: 'file' | 'folder') => void; onReveal: () => void }) {
  return <>
    <div className="panel-heading"><span>المستكشف</span><div className="heading-actions"><button onClick={() => onCreate('file')} title="ملف جديد"><FilePlus2 size={15} /></button><button onClick={() => onCreate('folder')} title="مجلد جديد"><FolderPlus size={15} /></button><button onClick={onRefresh} title="تحديث"><RotateCcw size={14} /></button></div></div>
    <div className="project-heading"><ChevronDown size={14} /><Folder size={15} className="icon-folder" /><span>{workspace.rootPaths.length > 1 ? 'مساحة عمل متعددة الجذور' : workspace.rootPath.split(/[\\/]/).pop()}</span></div>
    <div className="file-filter"><Search size={14} /><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="تصفية الملفات..." /></div>
    <div className="tree-scroll">{tree.map(node => <TreeItem key={node.path} node={node} depth={0} onOpen={onOpen} />)}</div>
    <div className="explorer-footer"><span>{openFilesCount} ملف مفتوح</span><button onClick={onReveal}><MoreHorizontal size={15} /></button></div>
  </>
}

function SearchPanel({ query, setQuery, onSearch, results, searching, onOpen, inputRef }: { query: string; setQuery: (value: string) => void; onSearch: () => void; results: SearchResult[]; searching: boolean; onOpen: (result: SearchResult) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  return <div className="sidebar-content search-panel-content">
    <div className="panel-heading"><span>البحث في المشروع</span><Search size={15} className="panel-heading-icon" /></div>
    <div className="search-box"><Search size={15} /><input ref={inputRef} autoFocus value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void onSearch() }} placeholder="ابحث في كل الملفات..." /><kbd>Enter</kbd></div>
    <button className="search-submit" onClick={onSearch} disabled={searching || !query.trim()}>{searching ? 'جارٍ البحث...' : 'بحث شامل'}</button>
    <div className="search-summary">{query.trim() ? `${results.length} نتيجة${results.length === 500 ? ' (الحد الأقصى)' : ''}` : 'اكتب كلمة أو عبارة للبحث'}</div>
    <div className="search-results">{results.map((result, index) => <button className="search-result" key={`${result.filePath}-${result.lineNumber}-${index}`} onClick={() => onOpen(result)}><div className="result-file"><FileCode2 size={14} className="icon-blue" /><strong>{result.fileName}</strong><span>:{result.lineNumber}</span></div><div className="result-path">{result.filePath}</div><div className="result-line">{result.line || '(سطر فارغ)'}</div></button>)}</div>
  </div>
}

function GitPanel({ gitStatus, message, setMessage, busy, onRefresh, onStage, onCommit, onDiff }: { gitStatus: GitStatus | null; message: string; setMessage: (value: string) => void; busy: boolean; onRefresh: () => void; onStage: (filePath: string, stage: boolean) => void; onCommit: () => void; onDiff: (filePath?: string) => void }) {
  const entries = gitStatus?.status.split('\n').filter(Boolean).map(line => ({ code: line.slice(0, 2), filePath: line.slice(3) })) ?? []
  return <div className="sidebar-content git-panel-content"><div className="panel-heading"><span>التحكم بالإصدارات</span><button onClick={onRefresh} title="تحديث"><RotateCcw size={14} /></button></div>{gitStatus?.isRepository ? <><div className="git-branch"><GitBranch size={15} /><span>{gitStatus.branch}</span></div><div className="git-commit-box"><input value={message} onChange={event => setMessage(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') onCommit() }} placeholder="رسالة commit..." /><button onClick={onCommit} disabled={busy || !message.trim()}>Commit</button></div><div className="git-summary">{entries.length ? `${entries.length} ملف متغير` : 'شجرة العمل نظيفة'}</div><div className="git-file-list">{entries.length ? entries.map((entry, index) => <div className="git-file-row" key={`${entry.filePath}-${index}`}><button className="git-file-name" title={entry.filePath} onClick={() => onDiff(entry.filePath)}><span className="git-code">{entry.code.trim() || '?'}</span><span>{entry.filePath}</span></button><button className="git-stage" onClick={() => onStage(entry.filePath, entry.code[0] === ' ')} disabled={busy}>{entry.code[0] === ' ' ? 'إلغاء' : 'stage'}</button></div>) : <div className="git-clean">لا توجد تغييرات حالية</div>}</div><button className="git-diff-all" onClick={() => onDiff()}>عرض كل الفروقات</button></> : <div className="git-empty"><GitBranch size={25} /><p>هذا المجلد ليس مستودع Git</p><span>نفّذ git init من الطرفية للبدء.</span></div>}</div>
}

function ExtensionsPanel({ extensions, languageServers, onRefresh, onRefreshLanguages, onMarketplace }: { extensions: ExtensionManifest[]; languageServers: LanguageServerInfo[]; onRefresh: () => void; onRefreshLanguages: () => void; onMarketplace: () => void }) {
  return <div className="sidebar-content extensions-panel"><div className="panel-heading"><span>الإضافات</span><div className="heading-actions"><button onClick={onMarketplace} title="فتح متجر الإضافات">متجر</button><button onClick={onRefresh} title="تحديث"><RotateCcw size={14} /></button></div></div><div className="extension-intro">أضف قدرات جديدة للمحرر عبر ملفات `manifest.json` داخل مجلد الإضافات.</div><div className="extension-list">{extensions.map(extension => <div className="extension-card" key={extension.id}><div className="extension-icon"><Zap size={15} /></div><div className="extension-info"><strong>{extension.name}</strong><span>{extension.description}</span><small>{extension.version} · {extension.enabled ? 'مفعّلة' : 'متوقفة'}</small></div><button className="extension-toggle" title="تفعيل الإضافة" disabled>{extension.enabled ? 'ON' : 'OFF'}</button></div>)}</div><div className="language-services-heading"><span>خدمات اللغة LSP</span><button onClick={onRefreshLanguages} title="فحص الخوادم"><RotateCcw size={12} /></button></div><div className="language-services">{languageServers.map(server => <div className="language-service" key={server.id}><span className={server.available ? 'server-dot ready' : 'server-dot'} /><span>{server.name}</span><code>{server.available ? 'جاهز' : 'غير مثبت'}</code></div>)}</div></div>
}

function MarketplacePanel({ query, setQuery, results, installed, loading, installing, onSearch, onInstall, onUninstall, onBack }: { query: string; setQuery: (value: string) => void; results: MarketplaceExtension[]; installed: InstalledExtension[]; loading: boolean; installing: string | null; onSearch: () => void; onInstall: (extension: MarketplaceExtension) => void; onUninstall: (extension: InstalledExtension) => void; onBack: () => void }) {
  return <div className="sidebar-content marketplace-panel"><div className="panel-heading"><button onClick={onBack} title="العودة">‹</button><span>متجر Open VSX</span><button onClick={onSearch} title="تحديث"><RotateCcw size={14} /></button></div><div className="marketplace-search"><input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') onSearch() }} placeholder="ابحث عن إضافة..." /><button onClick={onSearch} disabled={loading || !query.trim()}><Search size={14} /></button></div>{installed.length > 0 && <div className="installed-extensions"><div className="installed-heading">المثبتة على الجهاز</div>{installed.map(extension => <div className="installed-extension" key={extension.id}><span>{extension.name}<small>{extension.version}</small></span><button onClick={() => onUninstall(extension)}>إزالة</button></div>)}</div>}{loading && <div className="marketplace-state">جارٍ البحث...</div>}<div className="marketplace-results">{results.map(extension => { const isInstalled = installed.some(item => item.id === `${extension.namespace}.${extension.name}`); return <div className="marketplace-card" key={`${extension.namespace}.${extension.name}`}><div className="marketplace-icon">{extension.iconUrl ? <img src={extension.iconUrl} alt="" /> : <BlocksIcon />}</div><div className="marketplace-info"><strong>{extension.displayName}</strong><span>{extension.namespace} · v{extension.version}</span><p>{extension.description}</p><small>{extension.verified ? 'موثّق · ' : ''}{extension.downloadCount.toLocaleString()} تنزيل</small></div><button className="marketplace-install" disabled={isInstalled || installing === `${extension.namespace}.${extension.name}`} onClick={() => onInstall(extension)}>{isInstalled ? 'مثبت' : installing === `${extension.namespace}.${extension.name}` ? '...' : 'تثبيت'}</button></div>})}</div>{!loading && !results.length && <div className="marketplace-state">اكتب كلمة للبحث عن إضافات متوافقة.</div>}</div>
}

function RunPanel({ scripts, onRun, onClose }: { scripts: ProjectScript[]; onRun: (script: ProjectScript) => void; onClose: () => void }) {
  return <div className="run-popover"><div className="run-popover-header"><div><p className="eyebrow">PROJECT TASKS</p><strong>تشغيل سكربت المشروع</strong></div><button onClick={onClose}><X size={15} /></button></div>{scripts.length ? <div className="run-script-list">{scripts.map(script => <button className="run-script" key={script.name} onClick={() => onRun(script)}><span><Play size={13} fill="currentColor" />{script.name}</span><code>{script.command}</code></button>)}</div> : <div className="run-empty">لم يتم العثور على scripts في package.json.</div>}</div>
}

function Welcome({ onOpen }: { onOpen: () => void }) {
  return <div className="welcome-screen"><div className="welcome-orbit orbit-one" /><div className="welcome-orbit orbit-two" /><div className="welcome-content"><div className="brand-mark large"><Code2 size={38} strokeWidth={1.8} /></div><p className="eyebrow">CODEFORGE STUDIO <span>0.3</span></p><h1>ابنِ أفكارك<br /><em>بسرعة أكبر.</em></h1><p className="welcome-copy">بيئة تطوير هادئة وذكية تجمع محرر الأكواد، إدارة المشاريع، البحث، التشغيل، والطرفية في مساحة واحدة.</p><button className="primary-button welcome-button" onClick={onOpen}><FolderOpen size={17} /> فتح مجلد مشروع</button><div className="shortcut-hints"><span><kbd>Ctrl</kbd><kbd>P</kbd> بحث شامل</span><span><kbd>Ctrl</kbd><kbd>S</kbd> حفظ الملف</span><span><kbd>F5</kbd> تشغيل</span></div></div></div>
}

function App() {
  const [workspace, setWorkspace] = useState<WorkspaceResult | null>(null)
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([])
  const [activePath, setActivePath] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('terminal')
  const [panelOpen, setPanelOpen] = useState(true)
  const [sidebarView, setSidebarView] = useState<SidebarView>('explorer')
  const [terminalLines, setTerminalLines] = useState<string[]>(['CodeForge Studio Terminal', 'اكتب أمراً للبدء. الأوامر تعمل داخل مجلد المشروع الحالي.'])
  const [terminalInput, setTerminalInput] = useState('')
  const [terminalHistory, setTerminalHistory] = useState<string[]>([])
  const [terminalHistoryIndex, setTerminalHistoryIndex] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('جاهز')
  const [filter, setFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null)
  const [gitMessage, setGitMessage] = useState('')
  const [gitBusy, setGitBusy] = useState(false)
  const [projectScripts, setProjectScripts] = useState<ProjectScript[]>([])
  const [runPanelOpen, setRunPanelOpen] = useState(false)
  const [extensions, setExtensions] = useState<ExtensionManifest[]>([])
  const [marketplaceQuery, setMarketplaceQuery] = useState('')
  const [marketplaceResults, setMarketplaceResults] = useState<MarketplaceExtension[]>([])
  const [installedExtensions, setInstalledExtensions] = useState<InstalledExtension[]>([])
  const [marketplaceLoading, setMarketplaceLoading] = useState(false)
  const [marketplaceInstalling, setMarketplaceInstalling] = useState<string | null>(null)
  const [languageServers, setLanguageServers] = useState<LanguageServerInfo[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem('codeforge-font-size') ?? '14'))
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const monacoRef = useRef<typeof import('monaco-editor') | null>(null)
  const lspVersionRef = useRef(new Map<string, number>())
  const terminalRef = useRef<HTMLInputElement | null>(null)
  const terminalHostRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const activeFile = openFiles.find(file => file.path === activePath) ?? null
  const filteredTree = useMemo(() => {
    if (!workspace) return []
    if (!filter.trim()) return workspace.tree
    const term = filter.toLowerCase()
    const walk = (nodes: FileNode[]): FileNode[] => nodes.flatMap(node => {
      if (node.type === 'file') return node.name.toLowerCase().includes(term) ? [node] : []
      const children = walk(node.children ?? [])
      return node.name.toLowerCase().includes(term) || children.length ? [{ ...node, children }] : []
    })
    return walk(workspace.tree)
  }, [workspace, filter])

  const refreshTree = useCallback(async () => {
    if (!workspace) return
    setWorkspace(await window.codeforge.getWorkspaceTree(workspace.rootPath, workspace.rootPaths))
  }, [workspace])

  const loadGitStatus = useCallback(async () => {
    if (!workspace) return
    setGitStatus(await window.codeforge.getGitStatus(workspace.rootPath))
  }, [workspace])

  const searchMarketplace = async () => {
    if (!marketplaceQuery.trim()) return
    setMarketplaceLoading(true)
    try { setMarketplaceResults(await window.codeforge.searchMarketplace(marketplaceQuery.trim(), 1)) } catch (error) { setStatus(`تعذر الوصول إلى المتجر: ${String(error)}`) }
    setMarketplaceLoading(false)
  }

  const installMarketplace = async (extension: MarketplaceExtension) => {
    const id = `${extension.namespace}.${extension.name}`
    setMarketplaceInstalling(id)
    try { await window.codeforge.installMarketplaceExtension(extension); setInstalledExtensions(await window.codeforge.listInstalledExtensions()); setStatus(`تم تثبيت ${extension.displayName}`) } catch (error) { setStatus(`فشل تثبيت الإضافة: ${String(error)}`) }
    setMarketplaceInstalling(null)
  }

  const uninstallMarketplace = async (extension: InstalledExtension) => {
    if (!window.confirm(`إزالة الإضافة ${extension.name}؟`)) return
    try { await window.codeforge.uninstallMarketplaceExtension(extension.path); setInstalledExtensions(await window.codeforge.listInstalledExtensions()); setStatus(`تمت إزالة ${extension.name}`) } catch (error) { setStatus(`فشل إزالة الإضافة: ${String(error)}`) }
  }

  const loadProjectScripts = useCallback(async () => {
    if (!workspace) return
    setProjectScripts(await window.codeforge.getWorkspaceScripts(workspace.rootPath))
  }, [workspace])

  const openWorkspace = useCallback(async () => {
    const next = await window.codeforge.openWorkspace()
    if (next) { setWorkspace(next); setOpenFiles([]); setActivePath(null); setSearchResults([]); setGitStatus(null); setStatus('تم فتح المشروع') }
  }, [])

  const openFile = useCallback(async (node: FileNode) => {
    const existing = openFiles.find(file => file.path === node.path)
    if (existing) { setActivePath(node.path); return }
    try {
      const result = await window.codeforge.readFile(node.path)
      setOpenFiles(current => [...current, { path: node.path, name: node.name, content: result.content, dirty: false, language: languageFromPath(node.name) }])
      setActivePath(node.path)
      setStatus(`تم فتح ${node.name}`)
    } catch (error) { setStatus(`تعذر فتح الملف: ${String(error)}`) }
  }, [openFiles])

  const openSearchResult = useCallback(async (result: SearchResult) => {
    await openFile({ name: result.fileName, path: result.filePath, type: 'file' })
    setSidebarView('explorer')
    setStatus(`${result.fileName} · السطر ${result.lineNumber}`)
  }, [openFile])

  const closeFile = useCallback((filePath: string) => {
    const target = openFiles.find(file => file.path === filePath)
    if (!target || (target.dirty && !window.confirm(`الملف ${target.name} غير محفوظ. إغلاقه؟`))) return
    setOpenFiles(current => {
      const index = current.findIndex(file => file.path === filePath)
      const next = current.filter(file => file.path !== filePath)
      if (activePath === filePath) setActivePath(next[Math.min(index, next.length - 1)]?.path ?? null)
      return next
    })
  }, [activePath, openFiles])

  const closeAllFiles = useCallback(() => {
    if (openFiles.some(file => file.dirty) && !window.confirm('توجد ملفات غير محفوظة. إغلاق جميع التبويبات؟')) return
    setOpenFiles([])
    setActivePath(null)
  }, [openFiles])

  const stageGitFile = async (filePath: string, stage: boolean) => {
    if (!workspace) return
    setGitBusy(true)
    const result = await window.codeforge.gitStage(workspace.rootPath, filePath, stage)
    setStatus(result.ok ? (stage ? 'تمت إضافة الملف إلى stage' : 'تمت إزالة الملف من stage') : result.output)
    await loadGitStatus()
    setGitBusy(false)
  }

  const commitGit = async () => {
    if (!workspace || !gitMessage.trim()) return
    setGitBusy(true)
    const result = await window.codeforge.gitCommit(workspace.rootPath, gitMessage)
    setStatus(result.ok ? 'تم إنشاء commit' : result.output)
    if (result.ok) setGitMessage('')
    await loadGitStatus()
    setGitBusy(false)
  }

  const showGitDiff = async (filePath?: string) => {
    if (!workspace) return
    const result = await window.codeforge.gitDiff(workspace.rootPath, filePath)
    setTerminalLines((result.output || 'لا توجد فروقات لعرضها.').split('\n'))
    setPanel('output')
    setPanelOpen(true)
  }

  const performSearch = useCallback(async () => {
    if (!workspace || !searchQuery.trim()) return
    setSearching(true)
    setSearchResults(await window.codeforge.searchWorkspace(workspace.rootPath, searchQuery, workspace.rootPaths))
    setSearching(false)
  }, [workspace, searchQuery])

  const saveFile = useCallback(async () => {
    if (!activeFile) return
    await window.codeforge.writeFile(activeFile.path, activeFile.content)
    setOpenFiles(current => current.map(file => file.path === activeFile.path ? { ...file, dirty: false } : file))
    setStatus(`تم حفظ ${activeFile.name}`)
  }, [activeFile])

  const runProjectScript = async (script: ProjectScript) => {
    if (!workspace) return
    setRunPanelOpen(false); setPanel('output'); setPanelOpen(true); setStatus(`تشغيل npm run ${script.name}...`)
    const result = await window.codeforge.execTerminal(`npm run ${script.name}`, workspace.rootPath)
    setTerminalLines([`$ npm run ${script.name}`, '', `${result.stdout}${result.stderr}`, result.ok ? '[انتهى بنجاح]' : '[انتهى مع أخطاء]'])
    setStatus(result.ok ? 'اكتمل سكربت المشروع' : 'فشل سكربت المشروع')
  }

  const runFile = useCallback(async () => {
    if (!activeFile || !workspace) return
    setBusy(true); setPanel('output'); setPanelOpen(true); setStatus(`تشغيل ${activeFile.name}...`)
    if (activeFile.dirty) await window.codeforge.writeFile(activeFile.path, activeFile.content)
    const result = await window.codeforge.runFile(activeFile.path, workspace.rootPath)
    setTerminalLines(result.output.split('\n')); setStatus(result.ok ? 'اكتمل التنفيذ' : 'انتهى التنفيذ مع أخطاء'); setBusy(false)
  }, [activeFile, workspace])

  const createItem = async (type: 'file' | 'folder') => {
    if (!workspace) return
    const name = window.prompt(type === 'file' ? 'اسم الملف الجديد' : 'اسم المجلد الجديد')
    if (!name) return
    try { await window.codeforge.createItem(workspace.rootPath, name, type); await refreshTree(); setStatus(`تم إنشاء ${name}`) } catch (error) { setStatus(`تعذر الإنشاء: ${String(error)}`) }
  }

  const deleteActive = async () => {
    if (!activeFile || !window.confirm(`حذف ${activeFile.name}؟`)) return
    await window.codeforge.deleteItem(activeFile.path); setOpenFiles(current => current.filter(file => file.path !== activeFile.path)); setActivePath(null); await refreshTree(); setStatus('تم حذف الملف')
  }

  const executeTerminal = async () => {
    if (!workspace || !terminalInput.trim()) return
    const command = terminalInput.trim(); setTerminalLines(lines => [...lines, `> ${command}`]); setTerminalInput(''); setTerminalHistory(history => [command, ...history.filter(item => item !== command)].slice(0, 50)); setTerminalHistoryIndex(-1)
    const result = await window.codeforge.execTerminal(command, workspace.rootPath)
    const output = `${result.stdout}${result.stderr}`.trim()
    setTerminalLines(lines => [...lines, ...(output ? output.split('\n') : ['تم التنفيذ دون مخرجات.']), 'codeforge@project $'])
  }

  const onEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco
    monaco.languages.registerCompletionItemProvider(['javascript', 'typescript', 'python'], {
      triggerCharacters: ['.', ' ', '('],
      provideCompletionItems: (model: Monaco.editor.ITextModel, position: Monaco.Position) => {
        const word = model.getWordUntilPosition(position)
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn }
        const snippets = [
          { label: 'cf-log', detail: 'CodeForge · console output', insertText: 'console.log(${1:value});', kind: monaco.languages.CompletionItemKind.Snippet },
          { label: 'cf-function', detail: 'CodeForge · function template', insertText: 'function ${1:name}(${2:params}) {\n\t$0\n}', kind: monaco.languages.CompletionItemKind.Snippet },
          { label: 'cf-arrow', detail: 'CodeForge · arrow function', insertText: 'const ${1:name} = (${2:params}) => {\n\t$0\n}', kind: monaco.languages.CompletionItemKind.Snippet },
          { label: 'cf-try', detail: 'CodeForge · try/catch template', insertText: 'try {\n\t$0\n} catch (error) {\n\tconsole.error(error);\n}', kind: monaco.languages.CompletionItemKind.Snippet },
        ]
        return { suggestions: snippets.map(item => ({ ...item, range, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet })) }
      }
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => { void saveFile() })
    editor.addCommand(monaco.KeyCode.F5, () => { void runFile() })
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void saveFile() }
      if (event.key === 'F5') { event.preventDefault(); void runFile() }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') { event.preventDefault(); setSidebarView('search'); setTimeout(() => searchInputRef.current?.focus(), 0) }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); setSidebarView('search'); setTimeout(() => searchInputRef.current?.focus(), 0) }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'w') { event.preventDefault(); if (event.shiftKey) closeAllFiles(); else if (activePath) closeFile(activePath) }
      if (event.ctrlKey && event.key === '`') { event.preventDefault(); setPanelOpen(value => !value) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [activePath, closeAllFiles, closeFile, runFile, saveFile])

  useEffect(() => { if (sidebarView === 'git') void loadGitStatus() }, [sidebarView, loadGitStatus])
  useEffect(() => { void loadProjectScripts() }, [loadProjectScripts])
  useEffect(() => { if (sidebarView === 'extensions') { void window.codeforge.listExtensions().then(setExtensions); void window.codeforge.listLanguageServers().then(setLanguageServers) } if (sidebarView === 'marketplace') void window.codeforge.listInstalledExtensions().then(setInstalledExtensions) }, [sidebarView])
  useEffect(() => { localStorage.setItem('codeforge-font-size', String(fontSize)) }, [fontSize])

  useEffect(() => {
    if (!workspace || !activeFile) return
    const rootPath = workspace.rootPath
    const filePath = activeFile.path
    const currentFile = activeFile
    const version = (lspVersionRef.current.get(filePath) ?? 0) + 1
    lspVersionRef.current.set(filePath, version)
    void window.codeforge.startLsp(rootPath, filePath, currentFile.language, currentFile.content).then(result => { if (!result.ok && result.error) setStatus(`LSP: ${result.error}`); else if (result.ok) setStatus(`LSP جاهز · ${result.serverId}`) })
    return () => { window.codeforge.closeLsp(rootPath, filePath) }
  }, [workspace?.rootPath, activeFile?.path])

  useEffect(() => {
    const off = window.codeforge.onLspEvent(event => {
      if (event.method !== 'textDocument/publishDiagnostics' || !editorRef.current || !monacoRef.current) return
      const model = editorRef.current.getModel()
      const diagnostics = event.params?.diagnostics ?? []
      if (!model || event.params?.uri !== model.uri.toString()) return
      const severityMap: Record<number, Monaco.MarkerSeverity> = { 1: monacoRef.current.MarkerSeverity.Error, 2: monacoRef.current.MarkerSeverity.Warning, 3: monacoRef.current.MarkerSeverity.Info, 4: monacoRef.current.MarkerSeverity.Hint }
      monacoRef.current.editor.setModelMarkers(model, 'codeforge-lsp', diagnostics.map((diagnostic: any) => ({ startLineNumber: diagnostic.range.start.line + 1, startColumn: diagnostic.range.start.character + 1, endLineNumber: diagnostic.range.end.line + 1, endColumn: Math.max(diagnostic.range.end.character + 1, diagnostic.range.start.character + 2), message: diagnostic.message, severity: severityMap[diagnostic.severity ?? 1] ?? monacoRef.current!.MarkerSeverity.Error, source: diagnostic.source ?? event.serverId })))
    })
    return off
  }, [])

  useEffect(() => {
    if (!workspace || !panelOpen || panel !== 'terminal' || !terminalHostRef.current) return
    const terminal = new XTerm({ cursorBlink: true, fontSize: 12, fontFamily: "'JetBrains Mono', monospace", convertEol: true, theme: { background: '#080d18', foreground: '#aab7d0', cursor: '#8d9dff', selectionBackground: '#27386a' } })
    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(terminalHostRef.current)
    const fit = () => { fitAddon.fit(); window.codeforge.resizeTerminal(terminal.cols, terminal.rows) }
    const offData = window.codeforge.onTerminalData(data => terminal.write(data))
    const offExit = window.codeforge.onTerminalExit(() => terminal.write('\\r\\n[انتهت جلسة الطرفية]\\r\\n'))
    const input = terminal.onData(data => window.codeforge.writeTerminal(data))
    const resizeObserver = new ResizeObserver(fit)
    resizeObserver.observe(terminalHostRef.current)
    window.addEventListener('resize', fit)
    void window.codeforge.startTerminal(workspace.rootPath).then(fit)
    return () => { input.dispose(); offData(); offExit(); resizeObserver.disconnect(); window.removeEventListener('resize', fit); void window.codeforge.killTerminal(); terminal.dispose() }
  }, [workspace, panel, panelOpen])

  if (!workspace) return <><TopBar onOpen={openWorkspace} onSettings={() => setSettingsOpen(true)} workspace={null} /><Welcome onOpen={openWorkspace} /></>

  return <div className="app-shell">
    <TopBar onOpen={openWorkspace} onSettings={() => setSettingsOpen(true)} workspace={workspace} />
    <div className="workspace-layout">
      <aside className="activity-bar"><div className="activity-top">
        <button className={`activity-button ${sidebarView === 'explorer' ? 'active' : ''}`} title="المستكشف" onClick={() => setSidebarView('explorer')}><LayoutPanelLeft size={20} /></button>
        <button className={`activity-button ${sidebarView === 'search' ? 'active' : ''}`} title="البحث الشامل" onClick={() => { setSidebarView('search'); setTimeout(() => searchInputRef.current?.focus(), 0) }}><Search size={20} /></button>
        <button className={`activity-button ${sidebarView === 'git' ? 'active' : ''}`} title="التحكم بالإصدارات" onClick={() => setSidebarView('git')}><GitBranch size={20} /><span className="badge">{gitStatus?.status ? gitStatus.status.split('\n').filter(Boolean).length : 0}</span></button>
        <button className={`activity-button ${sidebarView === 'extensions' ? 'active' : ''}`} title="الإضافات" onClick={() => setSidebarView('extensions')}><BlocksIcon /></button>
      </div><div className="activity-bottom"><button className="activity-button" title="الحساب"><Circle size={18} /></button><button className="activity-button" title="الإعدادات" onClick={() => setSettingsOpen(true)}><Settings size={19} /></button></div></aside>
      <aside className="explorer-panel">{sidebarView === 'explorer' ? <ExplorerPanel workspace={workspace} tree={filteredTree} filter={filter} setFilter={setFilter} openFilesCount={openFiles.length} onOpen={openFile} onRefresh={() => void refreshTree()} onCreate={type => void createItem(type)} onReveal={() => void window.codeforge.revealItem(workspace.rootPath)} /> : sidebarView === 'search' ? <SearchPanel query={searchQuery} setQuery={setSearchQuery} onSearch={() => void performSearch()} results={searchResults} searching={searching} onOpen={openSearchResult} inputRef={searchInputRef} /> : sidebarView === 'extensions' ? <ExtensionsPanel extensions={extensions} languageServers={languageServers} onRefresh={() => void window.codeforge.listExtensions().then(setExtensions)} onRefreshLanguages={() => void window.codeforge.listLanguageServers().then(setLanguageServers)} onMarketplace={() => setSidebarView('marketplace')} /> : sidebarView === 'marketplace' ? <MarketplacePanel query={marketplaceQuery} setQuery={setMarketplaceQuery} results={marketplaceResults} installed={installedExtensions} loading={marketplaceLoading} installing={marketplaceInstalling} onSearch={() => void searchMarketplace()} onInstall={installMarketplace} onUninstall={uninstallMarketplace} onBack={() => setSidebarView('extensions')} /> : <GitPanel gitStatus={gitStatus} message={gitMessage} setMessage={setGitMessage} busy={gitBusy} onRefresh={() => void loadGitStatus()} onStage={stageGitFile} onCommit={() => void commitGit()} onDiff={showGitDiff} />}</aside>
      <main className="editor-area"><div className="tabs-bar"><div className="tabs-scroll">{openFiles.map(file => <button key={file.path} className={`editor-tab ${activePath === file.path ? 'active' : ''}`} onClick={() => setActivePath(file.path)}>{fileIcon(file.name)}<span>{file.name}</span>{file.dirty ? <Circle size={8} fill="currentColor" /> : <X size={13} className="tab-close" onClick={event => { event.stopPropagation(); closeFile(file.path) }} />}</button>)}</div><div className="editor-actions"><button title="تشغيل سكربت المشروع" onClick={() => setRunPanelOpen(true)}><Play size={14} /></button><button title="إظهار الطرفية" onClick={() => setPanelOpen(true)}><Terminal size={15} /></button><button title="حفظ" onClick={() => void saveFile()} disabled={!activeFile}><Save size={15} /></button><button title="تشغيل F5" className="run-icon" onClick={() => void runFile()} disabled={!activeFile || busy}><Play size={15} fill="currentColor" /></button><button title="إغلاق جميع التبويبات" onClick={() => closeAllFiles()}><MoreHorizontal size={16} /></button></div></div>
        {activeFile ? <><div className="breadcrumb"><span>{workspace.rootPaths.length > 1 ? 'مساحة عمل متعددة الجذور' : workspace.rootPath.split(/[\\/]/).pop()}</span><ChevronRight size={13} /><span>{activeFile.name}</span><span className="breadcrumb-language">{activeFile.language}</span></div><div className="editor-container"><Editor key={activeFile.path} height="100%" theme="vs-dark" language={activeFile.language} value={activeFile.content} onMount={onEditorMount} onChange={value => { const nextContent = value ?? ''; setOpenFiles(current => current.map(file => file.path === activeFile.path ? { ...file, content: nextContent, dirty: true } : file)); const version = (lspVersionRef.current.get(activeFile.path) ?? 0) + 1; lspVersionRef.current.set(activeFile.path, version); window.codeforge.changeLsp(workspace.rootPath, activeFile.path, nextContent, version) }} options={{ automaticLayout: true, minimap: { enabled: true, scale: 0.75 }, fontSize, fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace", fontLigatures: true, padding: { top: 16 }, smoothScrolling: true, cursorBlinking: 'smooth', suggest: { showMethods: true, showFunctions: true, showSnippets: true }, wordWrap: 'off', tabSize: 2, scrollBeyondLastLine: false }} /></div></> : <div className="empty-editor"><Code2 size={38} /><p>اختر ملفاً من المستكشف للبدء</p><span>الإكمال التلقائي جاهز لمساعدتك في الكتابة</span></div>}
        {panelOpen && <BottomPanel panel={panel} setPanel={setPanel} lines={terminalLines} terminalHostRef={terminalHostRef} onClear={() => setTerminalLines(['CodeForge Studio Terminal', 'تم مسح المخرجات.'])} busy={busy} onDelete={deleteActive} onClose={() => setPanelOpen(false)} />}
        <div className="status-bar"><span><Circle size={8} fill="currentColor" /> {status}</span><span>{activeFile?.language ?? 'لا يوجد ملف'} · UTF-8 · LF</span><span className="status-spacer" /><span><Zap size={12} /> CodeForge Assist</span><span>Ln {editorRef.current?.getPosition()?.lineNumber ?? 1}, Col {editorRef.current?.getPosition()?.column ?? 1}</span></div>
      </main>
    </div>
    {runPanelOpen && <RunPanel scripts={projectScripts} onRun={runProjectScript} onClose={() => setRunPanelOpen(false)} />}{settingsOpen && <SettingsModal fontSize={fontSize} setFontSize={setFontSize} onClose={() => setSettingsOpen(false)} />}
  </div>
}

function TopBar({ onOpen, onSettings, workspace }: { onOpen: () => void; onSettings: () => void; workspace: WorkspaceResult | null }) {
  return <header className="top-bar"><div className="top-brand"><div className="brand-mark"><Code2 size={19} /></div><span>CodeForge <strong>Studio</strong></span></div><div className="top-menu"><button onClick={onOpen}>ملف</button><button>تحرير</button><button>عرض</button><button>تشغيل</button><button>مساعدة</button></div><button className="command-search" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }))}><Command size={14} /><span>بحث عن أمر أو ملف...</span><kbd>Ctrl P</kbd></button><div className="top-actions"><button title="فتح مشروع" onClick={onOpen}><FolderOpen size={16} /></button><button title="المزامنة"><Activity size={16} /></button><button title="الإعدادات" onClick={onSettings}><Settings size={16} /></button><div className="avatar">CF</div></div>{workspace && <span className="workspace-chip">{workspace.rootPath.split(/[\\/]/).pop()}</span>}</header>
}

function BottomPanel({ panel, setPanel, lines, terminalHostRef, onClear, busy, onDelete, onClose }: { panel: Panel; setPanel: (panel: Panel) => void; lines: string[]; terminalHostRef: React.RefObject<HTMLDivElement | null>; onClear: () => void; busy: boolean; onDelete: () => void; onClose: () => void }) {
  return <section className="bottom-panel"><div className="bottom-tabs"><button className={panel === 'terminal' ? 'active' : ''} onClick={() => setPanel('terminal')}><Terminal size={14} /> الطرفية</button><button className={panel === 'output' ? 'active' : ''} onClick={() => setPanel('output')}><SquareTerminal size={14} /> المخرجات</button><span className="panel-spacer" /><button title="مسح المخرجات" onClick={onClear}><RotateCcw size={14} /></button><button title={busy ? 'جاري التشغيل' : 'حذف الملف الحالي'} onClick={onDelete} disabled={busy}><Trash2 size={14} /></button><button title="إغلاق اللوحة" onClick={onClose}><X size={14} /></button></div>{panel === 'terminal' ? <div ref={terminalHostRef} className="xterm-host" /> : <div className="terminal-view">{lines.map((line, index) => <div key={`${line}-${index}`} className={line.startsWith('>') ? 'terminal-command' : line.includes('انتهى') ? 'terminal-muted' : ''}>{line || ' '}</div>)}</div>}</section>
}

function SettingsModal({ fontSize, setFontSize, onClose }: { fontSize: number; setFontSize: (value: number) => void; onClose: () => void }) {
  return <div className="modal-backdrop" onClick={onClose}><div className="settings-modal" onClick={event => event.stopPropagation()}><div className="settings-header"><div><p className="eyebrow">CODEFORGE SETTINGS</p><h2>إعدادات المحرر</h2></div><button onClick={onClose}><X size={17} /></button></div><label className="setting-row"><span>حجم الخط <strong>{fontSize}px</strong></span><input type="range" min="11" max="22" value={fontSize} onChange={event => setFontSize(Number(event.target.value))} /></label><div className="setting-note">يتم حفظ الإعدادات محلياً لهذا التطبيق.</div><button className="primary-button settings-close" onClick={onClose}>حفظ وإغلاق</button></div></div>
}

function BlocksIcon() { return <div className="blocks-icon"><span /><span /><span /><span /></div> }

export default App
