# CodeForge Studio

**CodeForge Studio 0.4.0** هو محرر أكواد سطح مكتب متعدد المنصات مبني على Electron وReact وTypeScript وMonaco Editor، ويعمل على Windows وLinux بما في ذلك Kali Linux.

## الميزات المنفذة

يحتوي الإصدار الحالي على محرر Monaco مع الإكمال التلقائي والقوالب البرمجية، تلوين صياغة لعدة لغات، تبويبات متعددة، حفظ الملفات، تحذير قبل فقدان التعديلات غير المحفوظة، مستكشف ملفات ومجلدات، بحث شامل داخل المشروع، مساحة عمل متعددة الجذور، وتشغيل ملفات JavaScript وTypeScript وPython وRuby وGo وPHP وShell وPowerShell.

كما يحتوي على طرفية تفاعلية مستمرة مبنية على xterm.js وnode-pty، وتشغيل scripts الموجودة في `package.json`، وتكاملاً عملياً مع Git لعرض الفرع والتغييرات وتنفيذ `stage` و`unstage` و`commit` و`diff`، ومدير إضافات محلية، وإعدادات محفوظة لحجم الخط.

### LSP الحقيقي

تم دمج مدير جلسات LSP فعلي يعمل عبر `stdio` لخادمي TypeScript وPyright، مع رسائل `initialize` و`didOpen` و`didChange` و`didClose`، واستقبال `textDocument/publishDiagnostics` وتحويلها إلى markers داخل Monaco. إذا لم يكن الخادم متوفراً أو فشل تشغيله، يستمر المحرر بالإكمال المدمج ويعرض سبب فشل LSP في شريط الحالة.

### متجر Open VSX

توجد واجهة متجر Open VSX للبحث عن الإضافات وعرض الاسم والوصف والإصدار والناشر وعدد التنزيلات وحالة التوثيق. يدعم النظام تنزيل VSIX والتحقق من مصدر HTTPS والحجم الأقصى وSHA-256 وفحص مسارات الأرشيف لمنع Zip Slip، ثم التثبيت الذري داخل مجلد بيانات المستخدم. لا يتم تشغيل كود الإضافات تلقائياً في هذا الإصدار.

> تشغيل الأكواد والطرفية وخوادم اللغة ينفذ عمليات على جهاز المستخدم؛ استخدم CodeForge مع مشاريع وأوامر موثوقة فقط.

## المتطلبات

يحتاج المشروع إلى Node.js 20 أو أحدث وnpm. يتطلب تشغيل خادم TypeScript وPyright وجود اعتماديات المشروع، بينما تحتاج خوادم اللغات الأخرى مثل Rust وGo وC/C++ إلى تثبيت أدواتها على الجهاز.

## التشغيل المحلي

```bash
npm install
npm run dev
```

## فحص البناء

```bash
npm run build
node lsp-multi-smoke.cjs
node pty-smoke.cjs
```

## إنشاء الحزم

```bash
# Linux: AppImage و deb
npm run dist:linux

# Windows: مُثبت NSIS
npm run dist:win
```

## التثبيت على Kali Linux

لتشغيل AppImage:

```bash
chmod +x "CodeForge Studio-0.4.0.AppImage"
./CodeForge\\ Studio-0.4.0.AppImage
```

أو لتثبيت حزمة Debian:

```bash
sudo dpkg -i codeforge-studio_0.4.0_amd64.deb
sudo apt-get install -f
```

## بناء Windows

على جهاز Windows ثبّت Node.js وأدوات C++، ثم شغّل:

```powershell
npm install
npm run dist:win
```

ينتج المُثبت داخل مجلد `release/`. يتم إعادة بناء `node-pty` تلقائياً مع إصدار Electron المستخدم.

## دليل متجر الإضافات

لشرح فتح متجر Open VSX والبحث عن الإضافات وتثبيت VSIX والتحقق من SHA-256 وإدارة الإضافات المثبتة وحل المشكلات، راجع [دليل متجر الإضافات العربي](EXTENSIONS_GUIDE_AR.md).

## بنية المشروع

| المسار | المسؤولية |
|---|---|
| `src/main/index.ts` | نافذة Electron، IPC، الملفات، Git، متجر Open VSX، وإدارة العمليات |
| `src/main/lsp.ts` | جلسات LSP عبر stdio، JSON-RPC، lifecycle، والتشخيصات |
| `src/preload/index.ts` | الجسر المعزول بين Electron والواجهة |
| `src/renderer/App.tsx` | المستكشف، التبويبات، Monaco، الطرفية، Git، LSP، والمتجر |
| `src/renderer/styles.css` | الهوية البصرية والتخطيط ودعم RTL |
| `src/renderer/electron.d.ts` | تعريفات TypeScript للواجهات بين الطبقات |

## الاختبارات الحالية

اختبار `lsp-multi-smoke.cjs` يشغل TypeScript وPyright ويتحقق من استقبال diagnostics حقيقية. واختبار `pty-smoke.cjs` يتحقق من إنشاء جلسة طرفية مستمرة. يظل اختبار واجهة Electron على Windows وKali ضرورياً قبل الإصدار العام.

## ما تبقى للإصدار 1.0

الخطوات التالية هي Extension Host معزول لتشغيل الإضافات التنفيذية، دعم contribution points وactivation events، مصحح DAP لـ Node وPython، Git push/pull/merge، حفظ وإعادة فتح ملفات `.code-workspace`، توقيع الحزم، وتحديث تلقائي آمن.

## مراجع معمارية

- [Language Server Protocol](https://microsoft.github.io/language-server-protocol/)
- [monaco-languageclient](https://github.com/TypeFox/monaco-languageclient)
- [Open VSX Registry](https://open-vsx.org/)
- [VS Code Extension API](https://code.visualstudio.com/api)
- [VS Code Multi-root Workspaces](https://code.visualstudio.com/docs/editing/workspaces/multi-root-workspaces)
