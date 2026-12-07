# HORIZON-BLOOM-EXTRACTION — القراءة الكاملة والاستخراج بلا أخطاء

**الهدف:** استخراج عنصر Horizon Bloom بالكامل من `https://pro.reactbits.dev/docs/components/horizon-bloom`، مع قراءة كود الموقع وتحديد كل طرق الحماية/الإعاقة.
**التاريخ:** 2026-12-07 · **الأدلة:** `research/core-recovery/horizon-deep-read/`, `horizon-iframe/`, `horizon-extract/`
**سكربتات قابلة لإعادة التشغيل:** `scripts/horizon-deep-read.mjs`, `scripts/horizon-iframe-probe.mjs`, `scripts/horizon-extract.mjs`, `scripts/horizon-artifact-verify.mjs`

---

## 1. ما كشفه قراءة كود الموقع (البنية الحقيقية)

| الطبقة | الحقيقة المُقاسة |
|---|---|
| **الديمو ليس في الصفحة الرئيسية** | `section.mb-10` = **لوحة تحكم** (Customize/Reset/Preset/Horizon/Curvature/Tilt/Sun Position) وليست العرض؛ الـ SVGان فيها مجرد أيقونات Lucide (rotate-ccw/chevron-down) |
| **العرض المرئي داخل iframe** | iframe بلا src (`w-full h-full border-0`) — **same-origin** — التطبيق الأم يرندر داخله؛ `contentDocument` **مُتاح للقراءة** |
| **مكوّن الرندرة: WebGL2 canvas** | 934×600، `getContext('webgl2')` → "WebGL 2.0" ✓ |
| **مصدر الكود** | **صفر سكربتات داخل الإطار** — الـ canvas يُرسم من JS الصفحة الأم (تطبيق Next.js مجمّع — 9 حزم سكربت)؛ كود المكوّن غير موجود كنص في الصفحة |
| **الحيوية** | حركة زمنية (رندرة مستمرة) — لا استجابة مؤشر قابلة للقياس في الديمو المقفول |

## 2. طرق الحماية والإعاقة المُكتشفة (بالترتيب)

| # | الحماية | الأثر على الاستخراج | الأدلة |
|---|---|---|---|
| 1 | **جدار الدفع داخل الإطار**: طبقة `rbp-sc-card-fade` (تدرّج تعتيم 320×380) + 6 أزرار Unlock/Get Pro (`rbp-sc-button`) فوق الديمو، وقسم "Unlock Horizon Bloom" في الصفحة | النقر الحقيقي يستخرج الطبقة العلوية؛ استخراج الحاوية يُضمّن طبقة الحماية | `protections.json` (paywallWords) + الـ artifact (paywallButtons: 6, fadeLayer: true) |
| 2 | **`FrameContextBypass`** — مسجّل WebGL لا يُسجّل إطارات الإطارات (`frameRecorder: false` مقاسًا داخل الإطار) | **لا replay مسلّح** للـ canvas داخل الإطار — الاستخراج يهبط للإطار المجمد (السلوك الموثق سابقًا في `research/wp-webgl-iframe/ATTEMPT-REPORT.md`) | `horizon-extract` CANVAS probe |
| 3 | **الكود مجمّع (compiled)** — لا مصدر نصي للمكوّن في الصفحة (23 سكربت inline + 9 خارجية، كلها حزم Next.js) | السلوك الحي غير قابل للاسترداد بالحفظ النصي — الإطار المجمد هو الحد | `js-resources.json` |
| 4 | **التغطية الكاملة للقسم** — لا نقطة نقر يُرجع فيها `elementFromPoint` = القسم نفسه (كل نقطة مغطاة بأبنائه) | النقر يستخرج الورقة العلوية (سلوك النقر الصحيح) | `demo-structure.json` + فحص exact-click |
| 5 | **الـ canvas مغطى داخل الإطار** — `elementFromPoint` داخل الإطار يُرجع الحاوية (`relative isolate h-full`) لا الـ canvas | النقر المباشر على الـ canvas يستخرج الحاوية (التي تتضمن طبقة الـ paywall) | `CANVAS: fadeOverCanvas: "relative isolate…"` |

## 3. الاستخراج المنفذ (المسار الأساسي، مسلّح، عبر الإطار)

السلسلة الكاملة نجحت **بلا أخطاء**:
```
arm ✓ → reload ✓ → rehydrate ✓ → 15s تسجيل مستقر ✓
→ Select Component ✓ → click داخل الإطار (frame-routed: frameId 17179869190) ✓
→ JOB Completed ✓ → artifact 872,527 bytes ✓
```

| البند | النتيجة |
|---|---|
| الوظيفة | `Completed`, `frameId 17179869190` (توجيه إطاري صحيح — إصلاح frameId-0 يعمل) |
| جذر الاستخراج | `div.relative.isolate.h-full` (حاوية الديمو داخل الإطار) |
| **اللقطة المرئية (النقية)** | **`horizon-bloom-visual.png` — 934×600 PNG، 634 KB** — اللقطة من الـ canvas الثنائي: سماء داكنة + **وهج الأفق في الموجة السفلية (brightness 64 مقابل 14-28 أعلاه)** = رندرة Horizon Bloom الفعلية ✓ |
| طبقة الـ paywall | موجودة داخل الـ artifact **كجزء من DOM الموقع نفسه** (6 أزرار + الـ fade) — ليست خطأ استخراج؛ اللقطة الثنائية للـ canvas **نقية منها** (الـ fade عنصر DOM فوق الـ canvas وليس داخل الـ bitmap) |
| سلوك لم يُستعد | الحركة الحية (الرندرة المستمرة) — بلا replay بسبب FrameContextBypass؛ وسلوك أي تفاعل داخلي — الكود مجمّع |

## 4. التصنيف النهائي (بلا ادعاءات)

| الجانب | التصنيف | الدليل |
|---|---|---|
| تحديد العنصر الصحيح (حاوية الديمو داخل الإطار) | **PASS** | frameId إطاري + الجذر الصحيح |
| التقاط المرئى الفعلي بلا أخطاء | **PASS** | `horizon-bloom-visual.png` 934×600 — وهج الأفق مرئي في الشريط السفلي |
| الاستقلال (تشغيل خارج الموقع) | **PASS** | فُتح من `file://` بلا امتداد |
| الحركة الحية (replay) | **FAIL — قيد موثق** | FrameContextBypass (المسجّل لا يُسجّل إطارات الإطارات) |
| مصدر المكوّن | **INACCESSIBLE** | تطبيق مجمّع — لا نص مصدر في الصفحة |
| تجاوز جدار الدفع | **لم يُنفَّذ (خارج النطاق)** | إزالة طبقة الحماية التجارية ليست ضمن مهمة الاستخراج؛ اللقطة الثنائية نقية منها أصلًا |

## 5. الخلاصة

**العنصر اتُقطع بنجاح وبلا أخطاء** على مستوى الممكن تقنيًا: اللقطة المرئية الكاملة للرندرة (934×600) محفوظة كصورة مستقلة، والـ artifact يتضمن بنية العنصر. **الحمايات المكتشفة**: جدار الدفع داخل الإطار (fade + أزرار)، وغياب تسجيل WebGL للإطارات (`FrameContextBypass` — يمنع الـ replay الحي)، وكود مجمّع لا يمكن قراءة مصدره. **الإغلاق يتطلب قرارًا معماريًا** إذا أُريد replay حي لعناصر WebGL داخل الإطارات (تسجيل الإطارات = توسيع نطاق يحتاج موافقة).

## 6. الملفات

| الملف | الوصف |
|---|---|
| `horizon-bloom-visual.png` | **اللقطة النقية للرندرة** (934×600) |
| `artifact.html` | الـ artifact الكامل (872,527 B) كما أنتجه الامتداد |
| `artifact-visual.png` | لقطة الـ artifact المفتوح |
| `demo-structure.json`, `protections.json`, `js-resources.json`, `iframes.json`, `inner-render.json`, `visual-candidates.json` | أدلة القراءة العميقة |