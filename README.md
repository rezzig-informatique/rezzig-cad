# RezzigCAD — رزيق كاد

برنامج رسم هندسي ثنائي الأبعاد (2D CAD) مجاني ومفتوح المصدر، بواجهة عربية، يعمل على ويندوز.
A free, open-source 2D CAD program for Windows with an Arabic (RTL) interface.

## المميزات | Features

- فتح ملفات **DXF** (كل الإصدارات ASCII من R12 إلى 2018) مباشرة — قارئ مكتوب من الصفر.
- فتح ملفات **DWG** (R13 إلى 2018) عبر محوّل GNU LibreDWG المدمج في نسخة exe.
- الكيانات المدعومة: خطوط، متعدد خطوط (مع الأقواس/bulges)، دوائر، أقواس، قطوع ناقصة، نصوص (عربية وأجنبية)، MTEXT، نقاط، SOLID/TRACE، 3DFACE، بلوكات INSERT متداخلة مع نصوص ATTRIB، أبعاد DIMENSION (عرض)، هاشور HATCH (مصمت وأنماط خطوط)، خطوط إنشاء XLINE/RAY، الطبقات بألوانها وحالتها.
- الرسم: خط، متعدد خطوط، مستطيل، دائرة، قوس بثلاث نقاط، نص. التعديل: تحديد، تحريك، نسخ، تدوير، حذف، تراجع.
- طبقات (إضافة/إعادة تسمية/لون/إظهار)، التقاط نقاط (نهاية/منتصف/مركز)، وضع متعامد F8، شبكة F7، تقريب وإبعاد وملاءمة.
- الحفظ بصيغة DXF أو كملف مشروع JSON.
- يعمل أيضاً كملف HTML واحد بدون تثبيت (افتحه في Chrome/Edge).

- Opens **DXF** (ASCII R12–2018) natively — parser written from scratch.
- Opens **DWG** (R13–2018) via the bundled GNU LibreDWG `dwg2dxf` converter (exe build).
- Entities: LINE, LWPOLYLINE/POLYLINE with bulges, CIRCLE, ARC, ELLIPSE, TEXT/MTEXT, POINT, SOLID/TRACE, 3DFACE, INSERT blocks with ATTRIB, DIMENSION (display), HATCH (solid + line patterns), XLINE/RAY, layers with colors and frozen state.
- Drawing: line, polyline, rectangle, circle, 3-point arc, text. Editing: select, move, copy, rotate, delete, undo.
- Layers, object snaps (endpoint/midpoint/center), ortho (F8), grid (F7), zoom/pan/fit.
- Saves DXF and project JSON. Also runs as a single HTML file, no install needed.

## الحدود المعروفة (بصراحة) | Honest limits

- ملفات DWG الحديثة جداً (إصدار 2023 وما بعده) قد لا تُفتح — حدود مكتبة LibreDWG نفسها.
- الكتابة تكون بصيغة DXF فقط (لا حفظ بصيغة DWG).
- كيانات تُعرض جزئياً أو تُتخطى مع إشعار: REGION، WIPEOUT، 3DSOLID، TOLERANCE، ACAD_TABLE، MULTILEADER، MLINE، LIGHT، كيانات مساحة الورق (VIEWPORT)، وSPLINE تُقرّب بخطوط مستقيمة عبر نقاط التحكم، وأنماط الهاشور المعقدة تُرسم كخطوط بزاوية النمط، والأبعاد تُعرض كما خُزنت ولا تتحدث تلقائياً عند التعديل.
- Very new DWG (2023+) may not convert (LibreDWG limits). Saving is DXF-only. Partially skipped with an on-screen note: REGION, WIPEOUT, 3DSOLID, TOLERANCE, ACAD_TABLE, MULTILEADER, MLINE, LIGHT, paper-space VIEWPORTs; SPLINE approximated through control points; complex hatch patterns drawn as lines at the pattern angle; dimensions are displayed as stored and do not update when geometry is edited.

## ويندوز 7 / 10 / 11 | Windows versions

- نسخة **Win7**: `RezzigCAD-*-win7-x64.exe` — مبنية بـ Electron 22.3.27 (آخر إصدار يدعم ويندوز 7؛ يتطلب SP1). ملاحظة بصراحة: متصفح Chromium 108 فيها قديم وبدون تحديثات أمنية، فالأفضل استعمال نسخة ويندوز 10/11 إن أمكن.
- نسخة **Win10-11**: `RezzigCAD-*-win10-11-x64.exe` — بـ Electron حديث مدعوم.
- الكود مكتوب ليعمل على Chromium 108 فما فوق (بدون ميزات JavaScript/CSS الأحدث).

- **Win7 build** uses Electron 22.3.27 (last with Windows 7 support; SP1 required). Honest note: its Chromium 108 is old and unpatched — prefer the Win10-11 build where possible.
- **Win10-11 build** uses a current supported Electron. Code targets Chromium 108+.

## التشغيل | Run

- **ملف واحد**: افتح `dist/rezzig-cad.html` في المتصفح. Single file: open `dist/rezzig-cad.html` in a browser.
- **نسخة ويندوز**: حمّل exe المناسب من Releases (win7 أو win10-11) — بدون تثبيت. Windows: download the matching portable exe from Releases.

## البناء من المصدر | Build

```bash
npm test              # parser unit tests
python3 build-html.py # single-file build -> dist/rezzig-cad.html
npm run dist          # portable Windows exe (needs bin/dwg2dxf.exe, built by CI)
```

بناء exe يتطلب محوّل dwg2dxf — يُبنى تلقائياً في GitHub Actions من مصدر LibreDWG.
The exe build needs the dwg2dxf converter, built automatically in CI from LibreDWG sources.

## الترخيص | License

GPLv3 — انظر LICENSE و NOTICE. البرنامج يدمج GNU LibreDWG (GPLv3) لذلك يُنشر كاملاً تحت GPLv3.
GPLv3 — see LICENSE and NOTICE. This program bundles GNU LibreDWG (GPLv3), so it is published under GPLv3 as a whole.
