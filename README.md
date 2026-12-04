# RezzigCAD — رزيق كاد

برنامج رسم هندسي ثنائي الأبعاد (2D CAD) مجاني ومفتوح المصدر، بواجهة عربية، يعمل على ويندوز.
A free, open-source 2D CAD program for Windows with an Arabic (RTL) interface.

## المميزات

- فتح ملفات **DXF** (كل الإصدارات ASCII من R12 إلى 2018) مباشرة — قارئ مكتوب من الصفر.
- فتح ملفات **DWG** (R13 إلى 2018) عبر محوّل GNU LibreDWG المدمج في نسخة exe.
- أدوات رسم: خط، متعدد خطوط (مع أقواس)، مستطيل، مضلع منتظم، دائرة، قوس، قطع ناقص، نقطة، نص، **نص متعدد الأسطر (MTEXT)**، جداول، خطوط موجهة (LEADER)، خطوط إنشاء (XLINE/RAY).
- أدوات تعديل: تحديد بالنافذة (يسار=احتواء كامل، يمين=تقاطع)، تحريك، نسخ، تدوير، انعكاس، تحجيم، مصفوفة (مستطيلة/دائرية)، إزاحة، تقويس، قص، تمديد، حذف، مطابقة خصائص، تراجع/إعادة، تنظيف (PURGE).
- تفجير البلوكات والهاشور (EXPLODE)، أنماط أبعاد قابلة للتخصيص (DDIM: ارتفاع النص، حجم السهم، الكسور)، أنماط نص (STYLE: الخط والارتفاع)، مقياس نوع الخط لكل عنصر وللرسم كاملاً.
- لوحة بلوكات للإدراج السريع مع إعادة تسمية البلوكات وحذفها (يظهر عدد الإدراجات)، اختصارات لوحة مفاتيح شبيهة بأوتوكاد (L, C, A, M, E, T, H, B, I, X, F3, F7, F8, Ctrl+Z/Y/S/O/P/A/C/V).
- خصائص البلوكات (ATTDEF): تعريف خصائص داخل البلوك، تُطلب قيمها عند الإدراج وتظهر في لوحة الخصائص وتُفكَّك بقيمها عند التفجير/التصدير.
- شريط حالة بمفاتيح التقاط/شبكة/متعامد/سماكة، لوحات ورقية متعددة (إضافة/إعادة تسمية/تبديل)، وحدات الرسم (UNITS)، حفظ تلقائي كل 30 ثانية مع استعادة.
- **دعم اللمس للهواتف والأجهزة اللوحية (أندرويد)**: إصبع واحد = رسم/تحديد/سحب نافذة التحديد/سحب المقابض، إصبعان = تكبير بالقرص وتحريك العرض، ضغطة مطوّلة = إنهاء السلسلة (مثل الزر الأيمن)، نقرة مزدوجة بأداة التحديد = ملاءمة الرسم، لوحة طبقات تنزلق فوق الشاشة على الهواتف الصغيرة، أزرار أكبر للمس.
- **تحرير بالمقابض (GRIPS)**: حدد عنصراً لتظهر مقابض زرقاء — اسحبها للتمدد/التحريك (نهايات الخطوط، رؤوس متعدد الخطوط، مركز ونصف قطر الدائرة/القوس، محور القطع الناقص، مواضع النصوص والبلوكات)، تعمل بالفأرة واللمس، والتراجع يعيد الحركة كاملة.
- **إدخال ديناميكي (DYN)**: قراءة حية قرب المؤشر للإحداثيات أو المسافة والزاوية أثناء الرسم — F12 أو زر «إدخال» في شريط الحالة.
- أدوات تعديل متقدمة: **كسر (BREAK)** عند نقطة للخط/القوس/الدائرة/متعدد الخطوط، **دمج (JOIN)** للعناصر المتصلة في متعدد خطوط، **تحرير متعدد الخطوط (PEDIT)**: إغلاق/فتح وإضافة وحذف الرؤوس، **إطالة (LENGTHEN)** بطول كلي، **تقسيم (DIVIDE)** و**قياس (MEASURE)** بنقاط أو بلوكات على طول العنصر (مع تدوير البلوك باتجاه المسار)، **شطبة (CHAMFER)** بين خطين بمسافة واحدة أو مسافتين (D=…), **بحث واستبدال (FIND)** في النصوص والخصائص، **تحديد سريع (QSELECT)** حسب النوع والطبقة، **قائمة (LIST)** لعرض بيانات أي عنصر، **استدارة (REVOLVE)** لإنشاء مجسّم 3D من شكل جانبي حول محور.
- **تتبع قطبي (POLAR)** بزوايا 45 درجة (F10)، **تكبير بنافذة (Z)**، و**تكبير سابق (ZP)** بسجل عروض، عروض 3D جاهزة (علوي/أمامي/جانبي/أيزو: 3DTOP/3DFRONT/3DRIGHT/3DISO).
- **مط (STRETCH)** للرؤوس داخل نافذة تقاطع، **محاذاة (ALIGN)** بنقطتي مصدر وهدف (تحريك+تدوير+تحجيم).
- **تصدير التحديد (WBLOCK)**: حدّد عناصر ثم اكتب `WBLOCK` لتصديرها كملف DXF مستقل.
- **تحرير النص بنقرة مزدوجة**: نقرة مزدوجة على أي نص/نص متعدد لفتح تحرير محتواه مباشرة.
- استيراد **MLINE** كتقريب (خط مركزي + خطا حدّ بمقياس النمط) قابل للتحرير والتصدير، واستيراد **LEADER** و**MULTILEADER** و**الجداول (ACAD_TABLE)** كتقريبات قابلة للتحرير والتصدير.
- أمر **ID**: انقر أي نقطة لعرض إحداثياتها.
- **نسخ ولصق داخل الرسم (Ctrl+C / Ctrl+V)**: نسخ التحديد ولصقه بإزاحة ثابتة مع بقاء الجديد محددًا.
- بلوكات (إنشاء/إدراج)، **مرفقات خارجية (XREF)** بعرض شبحي ودمج كبلوك، أبعاد (طولي ونصف قطر)، هاشور (مصمت وأنماط) **بالنقر داخل أي منطقة مغلقة** (كشف الحدود تلقائياً بالتعبئة النقطية مثل أوتوكاد) أو بالنقر على متعدد خطوط مغلق، قياس مسافة ومساحة.
- **بثق 3D** للأشكال المغلقة، مجسّمات جاهزة: **صندوق (BOX)** و**أسطوانة (CYLINDER)** و**كرة (SPHERE)** و**مخروط (CONE)** و**طارة (TORUS)** كأوجه 3DFACE قابلة للتصدير، **استيراد شبكات 3D من DXF** (شبكة أوجه POLYFACE وشبكة مضلعات M×N وكيان MESH تُحوَّل كلها إلى أوجه 3DFACE مع حفظ الإحداثي Z)، عمليات **اتحاد/طرح/تقاطع (UNION/SUBTRACT/INTERSECT)** بين المجسّمات بخوارزمية BSP-CSG، و**عرض ثلاثي الأبعاد مُظلَّل WebGL** مع تحديد المجسّمات بالنقر داخل العرض 3D (مدار بالسحب، تحريك بـ Shift+سحب، تكبير بالعجلة/القرص، إضاءة اتجاهية وإخفاء أسطح)، مع رجوع تلقائي لمعاينة أيزومترية 2D على الأجهزة بلا WebGL.
- **أداء**: فهرس مكاني يُسرّع التحديد والتقاط النقاط على الرسومات الكبيرة، مع إخفاء العناصر خارج نافذة العرض.
- طباعة/تصدير PDF بحوار طباعة (مقاس الورقة، الاتجاه، المقياس 1:1 إلى 1:100، أحادي/ألوان).
- إدارة طبقات: لون، نوع خط، سماكة خط، إظهار/إخفاء، إعادة تسمية.
- الكيانات المدعومة: خطوط، متعدد خطوط (مع الأقواس/bulges)، دوائر، أقواس، قطوع ناقصة، نصوص (عربية وأجنبية)، MTEXT، نقاط، SOLID/TRACE، 3DFACE، بلوكات INSERT متداخلة مع نصوص ATTRIB، أبعاد DIMENSION (عرض)، هاشور HATCH (مصمت وأنماط خطوط)، خطوط إنشاء XLINE/RAY، الطبقات بألوانها وحالتها.
- سطر أوامر بالعربية والإنجليزية مع إدخال إحداثيات (x,y و @dx,dy و @مسافة<زاوية)، لوحة خصائص، أنواع وسماكات الخطوط، عرض مساحة الورق مع الإطارات.
- التقاط نقاط (نهاية/منتصف/مركز)، وضع متعامد F8، شبكة F7، تقريب وإبعاد وملاءمة.
- الحفظ بصيغة DXF أو كملف مشروع JSON. يعمل أيضاً كملف HTML واحد بدون تثبيت (افتحه في Chrome/Edge).

## Features

- Opens **DXF** (ASCII R12–2018) natively — parser written from scratch.
- Opens **DWG** (R13–2018) via the bundled GNU LibreDWG `dwg2dxf` converter (exe build).
- Draw: line, polyline (with arcs), rectangle, regular polygon, circle, arc, ellipse, point, text, **multiline text (MTEXT)**, tables, leaders (LEADER), construction lines (XLINE/RAY).
- Modify: window select (left = contained, right = crossing), move, copy, rotate, mirror, scale, array (rect/polar), offset, fillet, trim, extend, erase, match properties, undo/redo, purge.
- Block and hatch **EXPLODE**, customizable dimension styles (DDIM: text height, arrow size, fractions), text styles (STYLE: font and height), per-entity and per-drawing linetype scale.
- Block palette for quick insertion with rename/delete (shows insert counts), AutoCAD-like keyboard shortcuts (L, C, A, M, E, T, H, B, I, X, F3, F7, F8, Ctrl+Z/Y/S/O/P/A/C/V).
- Block attributes (ATTDEF): define attributes inside blocks, prompted on insert, shown in the properties panel, exploded with their values.
- Status bar with snap/grid/ortho/lineweight toggles, multiple paper layouts (add/rename/switch), drawing units (UNITS), autosave every 30 seconds with restore.
- **Touch support (Android phones/tablets)**: one finger = draw/pick/window-select/grip drag, two fingers = pinch zoom + pan, long-press = finish chain (right-click equivalent), double-tap with the select tool = zoom fit, slide-over layers panel on small screens, larger touch targets.
- **Grip editing (GRIPS)**: select an entity and drag its grips to stretch/move (line ends, polyline vertices, circle/arc center+radius, ellipse axis, text/block positions), works with mouse and touch, single undo per drag.
- **Dynamic input (DYN)**: live heads-up readout of coordinates or distance+angle while drawing — F12 or the status-bar toggle.
- Advanced editing: **BREAK** at point (line/arc/circle/polyline), **JOIN** connected entities into one polyline, **PEDIT** close/open plus vertex add/remove, **LENGTHEN** to a total length, **DIVIDE**/**MEASURE** with points or blocks along an entity (blocks aligned to the path direction), **CHAMFER** between two lines with one or two distances (D=…), **FIND** replace across texts and attributes, **QSELECT** by type and layer, **LIST** entity data, **REVOLVE** a profile into a 3D solid.
- **Polar tracking** (45° steps, F10), **zoom window (Z)** and **zoom previous (ZP)** with view history, 3D view presets (3DTOP/3DFRONT/3DRIGHT/3DISO).
- **STRETCH** vertices inside a crossing window, **ALIGN** by two source/target point pairs (move+rotate+scale).
- **WBLOCK**: select entities, then type `WBLOCK` to export them as a standalone DXF file.
- **Double-click text edit**: double-click any text/mtext entity to edit its contents in place.
- **MLINE** imports as an editable approximation (centerline + two offset lines at the style scale); **LEADER**, **MULTILEADER** and **ACAD_TABLE** import as editable approximations and export as plain entities.
- **ID** command: click any point to read its coordinates.
- **In-drawing copy/paste (Ctrl+C / Ctrl+V)**: copy the selection and paste it with a fixed offset, keeping the new entities selected.
- Blocks (create/insert), **external references (XREF)** with ghost display and bind-to-block, dimensions (aligned + radius), hatch (solid + patterns) **by picking inside any closed region** (automatic boundary detection by raster flood-fill, like AutoCAD) or by picking a closed polyline, distance/area inquiry.
- **3D extrude** of closed shapes, solid primitives **BOX / CYLINDER / SPHERE / CONE / TORUS** as exportable 3DFACE meshes, **3D mesh import from DXF** (polyface meshes, M×N polygon meshes and MESH entities all convert to 3DFACE with Z preserved), **UNION / SUBTRACT / INTERSECT** boolean ops between solids (BSP-CSG), and a **shaded WebGL 3D view** with click-to-select solids inside the 3D view (drag to orbit, Shift+drag to pan, wheel/pinch zoom, directional lighting with hidden-surface removal) with an automatic 2D isometric fallback where WebGL is unavailable.
- **Performance**: spatial index speeds up picking and snapping on large drawings, plus viewport culling.
- Print/PDF dialog (paper size, orientation, scale 1:1–1:100, mono/color).
- Layer manager: color, linetype, lineweight, on/off, rename.
- Entities: LINE, LWPOLYLINE/POLYLINE with bulges, CIRCLE, ARC, ELLIPSE, TEXT/MTEXT, POINT, SOLID/TRACE, 3DFACE, INSERT blocks with ATTRIB, DIMENSION (display), HATCH (solid + line patterns), XLINE/RAY, layers with colors and frozen state.
- Arabic/English command line with typed coordinates (x,y, @dx,dy, @dist<angle), properties panel, linetypes/lineweights, paper-space view with viewports.
- Object snaps (endpoint/midpoint/center), ortho (F8), grid (F7), zoom/pan/fit.
- Saves DXF and project JSON. Also runs as a single HTML file, no install needed.

## لقطات شاشة | Screenshots

![هاشور بالنقر داخل منطقة مغلقة — Hatch by interior pick](screenshots/hatch-interior-pick.png)

هاشور بنمط ANSI31 داخل مستطيل وهاشور مصمت داخل دائرة، كلاهما بالنقر داخل المنطقة.
ANSI31 pattern hatch inside a rectangle and solid hatch inside a circle, both found by picking an interior point.

![عرض 3D مظلل لشبكة مستوردة — Shaded 3D view of an imported mesh](screenshots/3d-mesh-view.png)

صندوق مستورد كشبكة أوجه (POLYFACE) من ملف DXF، معروض في العرض ثلاثي الأبعاد المظلَّل.
A box imported as a polyface mesh (POLYFACE) from a DXF file, shown in the shaded 3D view.

## الحدود المعروفة (بصراحة)

- ملفات DWG الحديثة جداً (إصدار 2023 وما بعده) قد لا تُفتح — حدود مكتبة LibreDWG نفسها.
- تصدير **DWG** (بإصدارات R2000 إلى R2018) متوفّر في نسخة exe عبر أداة `dxf2dwg` من LibreDWG — **تجريبي**: البلوكات تُفكَّك إلى عناصر عادية، والهاشور ذو الحدود المنحنية يُحوَّل إلى مقاطع مستقيمة دقيقة، والإصدارات الأحدث من R2000 أقل اختباراً في LibreDWG نفسها، ولا تُصدَّر أنواع العناصر المتخطّاة أصلاً. R2000 هو الأكثر توافقاً.
- المرفقات الخارجية تُحفظ في ملف المشروع فقط؛ في DXF تُدمج أولاً بزر «دمج». المرفقات لا تُصدَّر إلى DWG.
- اللوحات الورقية المتعددة تُحفظ في ملف المشروع؛ تصدير DXF يكتب اللوحة النشطة فقط.
- عرض 3D مُظلَّل WebGL (أو إيزومتري احتياطي) — التحرير الهندسي يتم في العرض العلوي ثنائي الأبعاد؛ في العرض 3D يمكن تحديد المجسّمات بالنقر (وحذفها بـ Del) فقط، ولا تُرسم النصوص فيه.
- نصف قطر المحور الثاني للقطع الناقص يُقدَّر من نقطة ثالثة (مسافة عمودية عن المحور الأول).
- كيانات تُعرض جزئياً أو تُتخطى مع إشعار: REGION، WIPEOUT، 3DSOLID، TOLERANCE، LIGHT، كيانات مساحة الورق (VIEWPORT)، MULTILEADER يُستورد كتقريب (خط موجه + نص) ولا يُصدَّر ككيان MULTILEADER، وMLINE يُستورد كتقريب (خط مركزي + خطا حدّ بمقياس النمط) ويُصدَّر كخطوط عادية، وLEADER يُستورد كتقريب (خط موجه بلا نص)، وACAD_TABLE يُستورد كتقريب (شبكة خطوط + نصوص الخلايا) ويُصدَّر كعناصر عادية، وSPLINE تُقيّم كمنحنى B-spline حقيقي وتُرسم بمقاطع كثيرة، وأنماط الهاشور المعقدة تُرسم كخطوط بزاوية النمط، و**كشف حدود الهاشور بالنقر الداخلي يعمل داخل نافذة العرض المرئية فقط** (قرّب العرض حتى تظهر المنطقة كاملة) ويتجاهل النصوص كجزر، و**شبكات 3D المستوردة تُصدَّر كأوجه 3DFACE منفصلة** (لا تُعاد كتابتها ككيان MESH)، ومتعدد الخطوط ثلاثي الأبعاد (3D POLYLINE) يُسطَّح إلى 2D عند الاستيراد، والأبعاد تُعرض كما خُزنت ولا تتحدث تلقائياً عند التعديل.
- DIVIDE/MEASURE ببلوك يدرج البلوك بمقياسه الأصلي مع تدويره باتجاه المسار.

## Honest limits

- Very new DWG (2023+) may not convert (LibreDWG limits).
- **DWG export** (R2000–R2018) is available in the exe build via LibreDWG `dxf2dwg` — experimental: block inserts are exploded to plain entities, curved hatch boundaries are approximated with fine segments, versions newer than R2000 are less tested in LibreDWG itself, and skipped entity types are not exported. R2000 is the most compatible.
- XREFs are stored in the project file only; use "bind" to embed them as blocks before saving DXF/DWG.
- Multiple paper layouts are stored in the project file; DXF export writes the active layout only.
- The 3D view (shaded WebGL, or a 2D isometric fallback) supports click-to-select solids (and Del to delete); geometry editing happens in the 2D top view. Texts are not drawn in the 3D view.
- Ellipse minor radius is approximated from a third pick point (perpendicular distance to the major axis).
- Partially displayed or skipped with an on-screen note: REGION, WIPEOUT, 3DSOLID, TOLERANCE, LIGHT, paper-space VIEWPORTs; MULTILEADER imports as a polyline+text approximation and is not written back as MULTILEADER; MLINE imports as a centerline+offsets approximation and exports as plain polylines; LEADER imports as a leader polyline without its text; ACAD_TABLE imports as a grid+texts approximation and exports as plain entities; SPLINE evaluated as a true B-spline and drawn with fine segments; complex hatch patterns drawn as lines at the pattern angle; **hatch boundary detection by interior pick works within the visible view only** (zoom so the whole region is on screen) and ignores texts as islands; **imported 3D meshes export as individual 3DFACE** (not re-written as MESH); 3D polylines are flattened to 2D on import; dimensions are displayed as stored and do not update when geometry is edited.
- DIVIDE/MEASURE with a block inserts it at its original scale, rotated to the path direction.

### حدود اللمس على الهاتف | Touch limits (honest)

- لا توجد معاينة التقاط/مرور مثل الفأرة قبل اللمس — التقاط النقاط يعمل عند اللمسة نفسها، لكن الدقة بإصبع أقل من الفأرة (يفضّل قلم أو تفعيل الشبكة/المتعامد).
- النقرة المزدوجة للملاءمة تعمل فقط مع أداة التحديد.
- عرض 3D يكبَّر بالقرص ويدور بإصبع واحد؛ لا توجد إيماءة إمالة بإصبعين.
- لا حساسية لضغط القلم، ولا قوائم سياق بالزر الأيمن (الضغطة المطوّلة تنهي السلسلة فقط).
- No hover/snap preview before touch (snapping applies at the tap point itself); finger precision is lower than a mouse, so use grid/ortho or a stylus for fine work.
- Double-tap-to-fit works only with the select tool; 3D view pinches to zoom and orbits with one finger (no two-finger tilt); no stylus pressure and no right-click menus (long-press finishes the chain only).

## أندرويد | Android

- نسخة أندرويد (APK) للهواتف والأجهزة اللوحية تُبنى في GitHub Actions بتغليف ملف `dist/rezzig-cad.html` نفسه في WebView — نفس البرنامج بدعم اللمس أعلاه.
- The Android APK (phones/tablets) is built in CI by packaging the same touch-ready `dist/rezzig-cad.html` in a WebView.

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
npm run dist          # portable Windows exe (needs bin/dwg2dxf.exe + bin/dxf2dwg.exe, built by CI)
```

بناء exe يتطلب محوّلي dwg2dxf و dxf2dwg — يُبنَيان تلقائياً في GitHub Actions من مصدر LibreDWG.
The exe build needs the dwg2dxf and dxf2dwg converters, built automatically in CI from LibreDWG sources.

## الترخيص | License

GPLv3 — انظر LICENSE و NOTICE. البرنامج يدمج GNU LibreDWG (GPLv3) لذلك يُنشر كاملاً تحت GPLv3.
GPLv3 — see LICENSE and NOTICE. This program bundles GNU LibreDWG (GPLv3), so it is published under GPLv3 as a whole.
