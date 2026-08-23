# دليل دمج خوادم LSP ومتجر الإضافات في CodeForge Studio

## 1. القرار المعماري

ينبغي فصل النظام إلى ثلاث طبقات. طبقة **المحرر** موجودة في renderer وتحتوي Monaco وواجهة المستخدم. طبقة **Language Host** موجودة في main وتدير عمليات خوادم اللغة المحلية مثل TypeScript وPython وRust. أما طبقة **Marketplace وExtension Host** فتتعامل مع اكتشاف الإضافات وتنزيلها وتفعيلها في عملية معزولة، ولا ينبغي أن تسمح لملفات الإضافات بالوصول المباشر إلى Node أو نظام الملفات من renderer.

يُعرّف LSP بروتوكولاً موحداً بين المحرر وخادم اللغة لتوفير الإكمال والانتقال إلى التعريف والعثور على المراجع والتوثيق والتشخيص، وتستخدم رسائله JSON-RPC؛ الإصدار المذكور في الصفحة الرسمية هو 3.18 [1]. هذا يجعل إضافة لغة جديدة معتمدة على تثبيت خادمها وربط قدراته، بدلاً من كتابة منطق اللغة داخل CodeForge.

> القاعدة العملية: **renderer يعرض ويطلب، main يشغّل ويعزل، وخادم اللغة لا يحصل على صلاحيات أكثر من مجلد مساحة العمل.**

## 2. دمج LSP فعلياً

### المكونات المقترحة

| المكوّن | الوظيفة |
|---|---|
| `monaco-editor` | تحرير النص وعرض markers وcompletion وhover |
| `monaco-languageclient` | تحويل قدرات Monaco إلى عميل LSP |
| `vscode-ws-jsonrpc` | نقل رسائل JSON-RPC عند استخدام WebSocket بين renderer وmain |
| `node:child_process.spawn` | تشغيل خادم اللغة المحلي عبر `stdio` |
| Registry داخلي | ربط امتداد الملف بالأمر والـ language id وخصائص الخادم |

يوفر مشروع monaco-languageclient حزم ربط Monaco بخوادم اللغة، وحزمة vscode-ws-jsonrpc، وتكامل React وأمثلة جاهزة [2]. يجب تثبيت نسخ متوافقة من Monaco وmonaco-languageclient وعدم تحديث أحدهما منفرداً دون اختبار.

### سجل خوادم اللغة

أنشئ ملفاً مثل `src/main/language-registry.ts`:

```ts
export type LanguageServerDefinition = {
  id: string
  languageIds: string[]
  fileExtensions: string[]
  command: string
  args: string[]
}

export const languageServers: LanguageServerDefinition[] = [
  {
    id: 'typescript-language-server',
    languageIds: ['javascript', 'javascriptreact', 'typescript', 'typescriptreact'],
    fileExtensions: ['.js', '.jsx', '.ts', '.tsx'],
    command: process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server',
    args: ['--stdio'],
  },
  {
    id: 'pyright',
    languageIds: ['python'],
    fileExtensions: ['.py'],
    command: process.platform === 'win32' ? 'pyright-langserver.cmd' : 'pyright-langserver',
    args: ['--stdio'],
  },
  {
    id: 'rust-analyzer',
    languageIds: ['rust'],
    fileExtensions: ['.rs'],
    command: process.platform === 'win32' ? 'rust-analyzer.exe' : 'rust-analyzer',
    args: [],
  },
]
```

لا تشغّل الأمر عبر `shell: true`. استخدم `spawn(definition.command, definition.args, { shell: false, cwd: workspaceRoot })`، وافحص وجود الأمر أولاً عبر `where` في Windows أو `which` في Linux. يجب أن يكون الأمر من registry داخلي أو إعداد صريح وافق عليه المستخدم، لا من نص عشوائي داخل manifest.

### النقل بين main وrenderer

يوجد مساران صالحان. المسار الأول هو تشغيل الخادم في main وفتح WebSocket محلي لكل جلسة، ثم استخدام `monaco-languageclient` و`vscode-ws-jsonrpc` في renderer. المسار الثاني هو بناء transport مباشر فوق IPC، لكنه يحتاج طبقة `MessageReader` و`MessageWriter` خاصة مع إدارة دقيقة للطلبات والإشعارات. المسار الأول أسهل في الاستفادة من الأمثلة المنشورة وأقل خطراً من تمرير streams أصلية إلى DOM.

تبدأ الجلسة عادةً بهذه الخطوات: تشغيل الخادم، إرسال `initialize` مع `rootUri` و`workspaceFolders` و`capabilities`، إرسال `initialized`، إرسال `textDocument/didOpen` عند فتح الملف، إرسال `textDocument/didChange` بعد التعديل مع debounce قصير، إرسال `textDocument/didClose` عند الإغلاق، ثم إرسال `shutdown` و`exit` عند إنهاء الجلسة. ستصل التشخيصات عادةً عبر `textDocument/publishDiagnostics` ويمكن تحويلها إلى Monaco markers.

### سياسة الموارد

لكل workspace حد أقصى لعدد خوادم اللغة، ولكل خادم timeout عند الإقلاع، وحجم أقصى للرسالة، وآلية restart بعد crash مع backoff. سجّل stdout وstderr في Output panel، لكن لا تعرض الأسرار أو متغيرات البيئة كاملة. ابدأ بثلاث لغات فقط: TypeScript/JavaScript وPython وRust أو C/C++، ثم أضف بقية اللغات عبر registry.

## 3. متجر الإضافات الكامل

Open VSX سجل مفتوح ومحايد لإضافات متوافقة مع VS Code، ويقدم البحث والتصنيفات والنشر واستهلاك البيانات عبر API، مع وجود rate limiting معلن [3]. لذلك لا يُنصح بكشط HTML؛ استخدم API الرسمي مع cache وpagination وbackoff.

### مكونات المتجر

| الوحدة | المسؤولية |
|---|---|
| Marketplace Client | البحث والتصنيفات وجلب تفاصيل الإصدار |
| Cache | حفظ metadata والصور ونتائج البحث مدة محددة |
| Download Manager | تنزيل VSIX إلى ملف مؤقت مع progress وإلغاء |
| Verifier | فحص الامتداد والحجم وSHA-256 وZip Slip |
| Extension Store | تثبيت وإزالة وتعطيل وتحديث الإضافات |
| Extension Host | تشغيل كود الإضافة خارج renderer وبصلاحيات محدودة |
| Compatibility Layer | تنفيذ جزء محدد من VS Code Extension API |

### مخطط manifest داخلي

```json
{
  "id": "publisher.extension-name",
  "namespace": "publisher",
  "name": "extension-name",
  "displayName": "Extension Name",
  "version": "1.2.3",
  "description": "وصف قصير",
  "publisher": "publisher",
  "engines": { "vscode": ">=1.80.0" },
  "main": "./dist/extension.js",
  "activationEvents": ["onLanguage:python", "onCommand:extension.run"],
  "contributes": {
    "commands": [],
    "languages": [],
    "configuration": {}
  }
}
```

عند الضغط على تثبيت، نفّذ العملية التالية: احصل على metadata الإصدار، اعرض publisher وpermissions والحجم، نزّل VSIX إلى temp، تحقق من الامتداد والحجم والـ checksum إن توفر، فك الضغط داخل مجلد مؤقت، امنع Zip Slip بحيث لا يخرج أي مسار من مجلد التثبيت، افحص manifest، ثم انقل المجلد ذرياً إلى `userData/extensions/{publisher}.{name}-{version}`. لا تشغّل `npm install` أو install scripts داخل VSIX تلقائياً.

### Extension Host

لا تشغّل كود الإضافة داخل renderer. أنشئ عملية Extension Host منفصلة، وقدم API محدوداً مثل `registerCommand` و`registerCompletionProvider` و`createStatusItem` و`readWorkspaceFile` عبر RPC. ابدأ بإضافات declarative لا تنفذ كوداً: themes وsnippets وlanguage grammars وkeybindings. بعد استقرار ذلك، أضف JavaScript extensions مع قائمة صلاحيات وموافقة المستخدم.

يجب أن تكون كل إضافة قابلة للتعطيل، وأن يُسجل وقت التفعيل واستهلاك الذاكرة والأخطاء، وأن تُقتل العملية إذا علقت. يجب أن تظهر للمستخدم عبارة واضحة بأن توافق إضافات VS Code ليس مضموناً؛ بعض الإضافات تعتمد على APIs خاصة أو على خدمات Microsoft ولا تعمل في محررات أخرى.

### API أولي للمتجر

```ts
type MarketplaceQuery = {
  query?: string
  page?: number
  pageSize?: number
  category?: string
}

type MarketplaceExtension = {
  namespace: string
  name: string
  displayName: string
  version: string
  description: string
  publisher: string
  downloadUrl: string
  checksum?: string
  iconUrl?: string
}

interface MarketplaceClient {
  search(query: MarketplaceQuery): Promise<MarketplaceExtension[]>
  get(namespace: string, name: string, version?: string): Promise<MarketplaceExtension>
  download(extension: MarketplaceExtension, signal?: AbortSignal): Promise<string>
}
```

استخدم cache محلياً، ولا ترسل طلبات الشبكة مع كل ضغطة مفتاح. طبّق debounce من 300 إلى 500 مللي ثانية، pagination، وإعادة المحاولة التدريجية عند HTTP 429 أو أخطاء الشبكة. خزّن آخر metadata صالحة حتى يعمل تبويب الإضافات في وضع offline.

## 4. خطة إصدارات عملية

| الإصدار | النطاق | معيار القبول |
|---|---|---|
| 0.4 | TypeScript/Python LSP عبر stdio، markers وhover وgo-to-definition | فتح مشروع وتشخيص خطأ حقيقي داخل Monaco |
| 0.5 | Open VSX search/details/install/uninstall/update | تثبيت theme أو snippet والتحقق من checksum |
| 0.6 | Extension Host بصلاحيات محدودة وcommands | تشغيل إضافة تجريبية مع عزل renderer |
| 0.7 | DAP Node/Python وlaunch configurations | breakpoint وcontinue وstack frame أساسي |
| 0.8 | Git push/pull/branch/merge وworkspace files | حفظ وإعادة فتح `.code-workspace` |
| 1.0 | استقرار، توقيع، تحديث تلقائي، crash reports اختيارية | اختبار Windows وKali ومصفوفة لغات وإضافات |

## 5. اختبارات إلزامية

اختبر خادم اللغة عند عدم تثبيته، وعند crash، وعند ملف كبير، وعند Unicode وRTL، وعند تعديل سريع متتابع. اختبر متجر الإضافات بملف VSIX تالف، وchecksum خاطئ، وملف ZIP يحاول الكتابة خارج مجلد التثبيت، وحزمة كبيرة، وانقطاع الشبكة، وHTTP 429، وmanifest ناقص.

في Electron، اختبر أن `contextIsolation` و`nodeIntegration: false` مفعّلان، وأن renderer لا يستطيع استدعاء `child_process` مباشرة. اختبر تثبيت الإضافة في Windows وKali، وتحقق من إعادة بناء `node-pty` والوحدات الأصلية لكل Electron version. لا تشغّل أي إضافة غير موثوقة تلقائياً، ولا تعتبر وجودها في registry دليلاً على أمانها.

## 6. توصية مباشرة لـ CodeForge

ابدأ بالإصدار 0.4 باستخدام TypeScript language server وPyright، لكن اجعل اكتشاف الخوادم اختيارياً بحيث يستمر Monaco في تقديم الإكمال الأساسي إذا لم يكن الخادم مثبتاً. بعد ذلك ابنِ متجر Open VSX للثيمات والsnippets أولاً، لأنهما أقل خطراً من الإضافات التنفيذية. ثم نفّذ Extension Host محدوداً، وبعد وجود نموذج صلاحيات واختبارات Zip Slip وprocess isolation أضف دعم JavaScript extensions.

بهذه الخطة يصبح CodeForge محرراً قابلاً للتوسع فعلاً، بدلاً من محاولة نسخ VS Code كاملاً دفعة واحدة. والأهم أن كل طبقة يمكن اختبارها واستبدالها دون تغيير قلب المحرر.

## References

[1] [Language Server Protocol – Microsoft](https://microsoft.github.io/language-server-protocol/)

[2] [monaco-languageclient – TypeFox](https://github.com/TypeFox/monaco-languageclient)

[3] [Open VSX Registry](https://open-vsx.org/)

[4] [VS Code Extension API](https://code.visualstudio.com/api)

[5] [VS Code Extension Manifest](https://code.visualstudio.com/api/references/extension-manifest)

[6] [VS Code Multi-root Workspaces](https://code.visualstudio.com/docs/editing/workspaces/multi-root-workspaces)
