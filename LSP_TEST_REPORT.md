# تقرير اختبار LSP — CodeForge Studio 0.4.0

## النتيجة العامة

تم تشغيل جلسات LSP فعلية عبر `stdio` وJSON-RPC من عملية Electron/Node، وليس مجرد فحص أسماء الأوامر. نجح الخادم في تهيئة جلسة، واستقبال ملف مفتوح، وإرسال `textDocument/publishDiagnostics`.

| اللغة | Language ID | الامتدادات | الخادم | الحالة |
|---|---|---|---|---|
| TypeScript | `typescript` | `.ts`, `.tsx` | `typescript-language-server --stdio` | ناجح، diagnostics مستلمة |
| JavaScript | `javascript` | `.js`, `.jsx` | نفس خادم TypeScript | مربوط في registry، يستعمل جلسة TypeScript |
| Python | `python` | `.py` | `pyright-langserver --stdio` | ناجح، diagnostics مستلمة |
| Rust | `rust` | `.rs` | `rust-analyzer` | fallback إلى مثبت عالمي، غير متوفر في بيئة الاختبار |
| Go | `go` | `.go` | `gopls` | fallback إلى مثبت عالمي، غير متوفر في بيئة الاختبار |
| C/C++ | `c`, `cpp` | `.c`, `.h`, `.cpp`, `.hpp` | `clangd` | fallback إلى مثبت عالمي، غير متوفر في بيئة الاختبار |

## اختبارات التشغيل

اختبار TypeScript استخدم ملفاً يحتوي على تعارض نوعي متعمد: `const answer: string = 42`. ظهرت رسالة `textDocument/publishDiagnostics` من الخادم.

اختبار Python استخدم تعريفاً نحوياً غير صالح: `def broken(:`. ظهرت رسالة `textDocument/publishDiagnostics` من Pyright.

نجح اختبار الطرفية التفاعلية أيضاً بنتيجة `PTY_OK`، ونجح فحص البناء عبر TypeScript وVite وElectron.

## الربط داخل الواجهة

عند فتح ملف مدعوم، يطلب التطبيق بدء جلسة الخادم المناسبة. عند تعديل الملف يرسل `didChange`، وعند تبديل التبويب يرسل `didClose`. تصل diagnostics إلى الواجهة عبر IPC معزول، ثم تتحول إلى Monaco markers بالخط والسطر والعمود ومصدر الخطأ.

خوادم TypeScript وPyright موجودة داخل dependencies المشروع، ويضبط `electron-builder` مسارات `asarUnpack` لها ولـ `node-pty` حتى يمكن تشغيلها بعد تثبيت التطبيق. أما Rust وGo وC/C++ فتحتاج أدواتها الخاصة من مدير الحزم أو من الموقع الرسمي لكل لغة، ويعرض CodeForge حالتها كـ `غير مثبت` إذا لم يجدها.

## ملاحظات

لا يتم تشغيل خادم لغة مجهول من manifest عشوائي؛ registry داخلي هو الذي يحدد الأمر والامتدادات. كما أن renderer لا يصل إلى `child_process` مباشرة، وتبقى عملية التشغيل في main مع `contextIsolation` و`nodeIntegration: false`.
