
## DAP
المصدر: https://microsoft.github.io/debug-adapter-protocol/

يعرّف Debug Adapter Protocol واجهة مجردة بين أداة التطوير ومصحح الأخطاء، ويعتمد على وسيط Debug Adapter قابل لإعادة الاستخدام بين أدوات متعددة. تذكر الصفحة الرسمية أن المواصفة الحالية الظاهرة هي 1.71.0.

القرار: سيستضيف CodeForge مدير جلسات تصحيح قابل لإضافة adapters، مع البدء بتشغيل البرامج ونقاط التوقف الأساسية قبل دعم كل اللغات.

## Multi-root Workspaces
المصدر: https://code.visualstudio.com/docs/editing/workspaces/multi-root-workspaces

تسمح مساحة العمل متعددة الجذور بضم عدة مجلدات مشاريع مرتبطة، مع ملف `.code-workspace` يحتوي مصفوفة folders ومسارات قد تكون نسبية، وإعدادات workspace وتوصيات الإضافات.

القرار: ستستخدم CodeForge ملف `.code-workspace` بمخطط folders/settings/extensions، مع الحفاظ على دعم فتح مجلد واحد.

## References
5. [Debug Adapter Protocol](https://microsoft.github.io/debug-adapter-protocol/)
6. [VS Code Multi-root Workspaces](https://code.visualstudio.com/docs/editing/workspaces/multi-root-workspaces)
