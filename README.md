# QAReadar

เว็บแอปฝั่ง client ล้วน (ไม่มี backend) สำหรับ **แก้ไขไฟล์ Markdown**, **หา path ของค่าใน JSON** และ **หา locator ขององค์ประกอบในหน้า HTML** (Playwright / Robot Framework / Cucumber Java / Playwright Java)
ไฟล์ทั้งหมดอยู่ในเบราว์เซอร์ของคุณ ไม่มีการอัปโหลดไปไหน

📖 **คู่มือการใช้งาน: [docs/USER_GUIDE.md](docs/USER_GUIDE.md)** · คู่มือออก release: [docs/RELEASE.md](docs/RELEASE.md) · ความเป็นส่วนตัวและหลักฐาน: [docs/PRIVACY.md](docs/PRIVACY.md)

## เริ่มใช้งาน

```bash
npm install
npm run dev        # เปิด dev server
npm test           # unit tests (vitest)
npm run build      # type-check + build ไปที่ dist/
npm run preview    # ลองไฟล์ที่ build แล้ว
```

Build ใช้ `base: './'` จึงนำ `dist/` ไปวางบน static host ที่ sub-path ใดก็ได้

## ออก release (เพิ่มเวอร์ชัน → commit → push → deploy)

คำสั่งเดียวจบ: เพิ่มเลขเวอร์ชัน, เพิ่ม changelog, รันเทสต์ + build, commit, push และ deploy ขึ้น Cloudflare Pages (https://qareadar.pages.dev)

📖 **คู่มือฉบับเต็ม: [docs/RELEASE.md](docs/RELEASE.md)** (เตรียมเครื่อง, การเลือก patch/minor/major, changelog, แก้ปัญหา, การย้อนกลับ)

```bash
npm run release -- patch "fix: แก้ค้นหา JSON ไม่สนตัวพิมพ์"     # 1.2.0 → 1.2.1
npm run release -- minor "feat: export locator เป็น CSV"        # 1.2.0 → 1.3.0
npm run release -- major "feat!: เปลี่ยนรูปแบบไฟล์"              # 1.2.0 → 2.0.0
npm run release -- 1.5.0 "feat: ..."                            # กำหนดเลขเอง
npm run release -- none  "docs: แก้ README"                     # ไม่เปลี่ยนเวอร์ชัน
npm run release -- patch "fix: ..." --dry-run                   # ดูก่อนว่าจะทำอะไร ไม่แก้อะไรจริง
npm run deploy                                                  # deploy อย่างเดียว ไม่แตะ git
```

- ตัวเลือกเพิ่ม: `--no-push` (commit อย่างเดียว), `--no-deploy` (ไม่ deploy)
- **Windows / PowerShell** ใช้ไฟล์ `.ps1` ได้เลย (ต้องมี Node.js):
  ```powershell
  .\scripts\release.ps1 patch "fix: แก้บั๊ก ..."
  .\scripts\release.ps1 minor "feat: ฟีเจอร์ใหม่" -NoDeploy
  .\scripts\release.ps1 patch "fix: ..." -DryRun
  ```
  ถ้า PowerShell ไม่ยอมรันสคริปต์ ให้รันครั้งเดียว: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`
- ถ้าใน `src/lib/changelog.ts` ยังไม่มีรายการของเวอร์ชันใหม่ สคริปต์จะเพิ่มให้จากข้อความ commit (`feat:` → เพิ่ม, `fix:` → แก้ไข, อื่น ๆ → เปลี่ยน) อยากเขียนให้ละเอียดกว่านั้นก็เพิ่มรายการเองก่อนรัน
- ถ้าเทสต์หรือ build ไม่ผ่าน จะยกเลิกการเปลี่ยนเลขเวอร์ชัน/changelog และไม่ commit / push / deploy
- commit ทุกไฟล์ที่เปลี่ยนในโปรเจกต์ (`git add -A`) ควรดู `git status` ก่อน
- ต้อง login Cloudflare ไว้ครั้งแรก: `npx wrangler login`

## ฟีเจอร์

### Markdown
- **แผนภาพ**: Mermaid และ Graphviz (`dot`) วาดในเครื่อง, PlantUML วาดผ่าน plantuml.com เมื่อผู้ใช้อนุญาต
- **Editor สองโหมด**: Markdown source พร้อม preview แบบ split และ WYSIWYG (ใช้ [Toast UI Editor](https://github.com/nhn/tui.editor), รองรับ GFM table และ task list)
- **Read & edit**: มุมมองอ่านแบบสะอาด (ซ่อน toolbar) ที่ **แก้ไขได้ในตัว** ไม่ต้องสลับกลับไปโหมด Edit
- **ปรับการอ่าน**: ขนาดตัวอักษร (A− / A+) และความกว้างคอลัมน์ (narrow / normal / wide) จำค่าไว้ให้
- **หลายเอกสาร**: เปิดหลายไฟล์พร้อมกันเป็นแท็บ มีจุด ● บอกว่ายังไม่บันทึก และเตือนก่อนปิดแท็บที่ยังไม่บันทึก
- **Outline**: สารบัญหัวข้อ คลิกเพื่อกระโดดไปหัวข้อนั้น (ไม่นับ `#` ที่อยู่ใน code block)
- **ค้นหา / แทนที่** (`Ctrl+F` / `Ctrl+H`): รองรับ regex, case-sensitive, Replace all และ `$1` / `$&` ในโหมด regex
  - Replace ทีละจุดใช้ได้เฉพาะใน Markdown source view
- **สถิติ**: จำนวนคำ ตัวอักษร และเวลาอ่านโดยประมาณ (นับคำไทยด้วย `Intl.Segmenter`)
- **Export**: บันทึกเป็น HTML, คัดลอกเป็น HTML, พิมพ์ / บันทึกเป็น PDF (ผ่าน command palette)
- **จำเอกสารที่เปิดไว้**: เอกสารที่เปิดค้างไว้ (ข้อความ + การผูกกับไฟล์) ถูกเก็บใน IndexedDB และเปิดกลับมาเหมือนเดิมเมื่อโหลดหน้าใหม่ (draft ที่ยังไม่บันทึกยังสำรองใน localStorage ด้วย)
- **Refresh**: โหลดไฟล์จากดิสก์ใหม่เมื่อถูกแก้จากโปรแกรมอื่น (มีจุดบนปุ่มเมื่อตรวจพบว่าไฟล์เปลี่ยน และถามก่อนทับการแก้ที่ยังไม่บันทึก)
- **ไฟล์หาย / ถูกย้าย**: ข้อความในแอปไม่หาย แค่ขึ้นไฟเตือนสีเหลือง "File not found on disk" ใช้ Save as เพื่อบันทึกเป็นไฟล์ใหม่ได้

### JSON Path
- **Tree แบบ lazy** ใช้คีย์บอร์ดได้ (ลูกศร, Enter, ←/→) แบ่งหน้าทีละ 200 รายการสำหรับ array ใหญ่
- **คัดลอก path 3 สไตล์**: JSONPath (`$.a[0].b`), JavaScript (`data.a[0].b`), Lodash (`a[0].b`) ดับเบิลคลิกที่ path เพื่อคัดลอกทันที
- **Copy value**: คัดลอกค่าที่เลือก (object / array จะเป็น JSON ที่จัดรูปแล้ว)
- **ค้นหา**: ตามคีย์ ค่า หรือทั้งคู่ รองรับ regex
- **JSONPath expression**: พิมพ์ในช่องค้นหาที่ขึ้นต้นด้วย `$` ได้เลย เช่น `$.users[*].name`
  - รองรับ `.key`, `['key']`, `[n]`, index ติดลบ, `[*]`, `..` (recursive), union `[0,2]`, slice `[1:3]`
  - ไม่รองรับ filter expression `?()`
- **เลือกความลึกของ tree**: Collapsed / 1 / 2 / 3 / Expand all (เอกสารที่เกิน 5,000 node จะลดเหลือความลึก 4 พร้อมแจ้งเตือน)
- **Format / Minify**
- **Error ที่หาตำแหน่งได้**: แสดงบรรทัดและคอลัมน์ พร้อมปุ่ม *Go to error*
- **แปลงเป็น JSON**: เปิดหรือวางข้อความแบบ JSON Lines, CSV (ตรวจ delimiter `,` `;` tab อัตโนมัติ) และ YAML
  - ไฟล์ที่แปลงจะกลายเป็นเอกสาร JSON ใหม่ (`ชื่อ.json`) และ **ไม่ผูกกับไฟล์ต้นฉบับ** ดังนั้น Save จะไม่ทับ CSV / YAML เดิม

### Locator
วาง HTML source ของหน้าเว็บ (หรือเปิดไฟล์ `.html` / `.htm`) แล้วคลิกองค์ประกอบใน preview เพื่อดู locator ที่ใช้เขียน test automation
- **Preview แบบ sandbox**: แสดงหน้าใน iframe ที่ไม่รัน script และบล็อกทุก request ภายนอก (CSP, ตัด `<base>`, `meta refresh`, resource hint) หน้าจึงแสดงด้วย inline style เท่านั้น
- **คลิกได้สองทาง**: คลิกองค์ประกอบใน preview แล้ว source จะเลือก start tag และเลื่อนไปให้ หรือคลิก / เลื่อนเคอร์เซอร์ใน source (ข้อความหรือแท็ก) แล้ว locator ขึ้นทันที
- **Select parent**: ขยับไปที่ element แม่เมื่อ locator ของตัวที่เลือกยังไม่เจาะจงพอ
- **เลือกไวยากรณ์ได้**: Playwright (`page.getByRole(...)`, `getByTestId`, `getByLabel` ฯลฯ), Robot Framework (SeleniumLibrary เช่น `id:`, `css:`, `xpath:`), Cucumber Java (Selenium WebDriver เช่น `driver.findElement(By.id("..."))`) และ Playwright Java (`page.getByRole(AriaRole.BUTTON, ...)`, `getByTestId` ฯลฯ) จำค่าที่เลือกไว้ให้
- **ผู้สมัคร locator เรียงจากแนะนำที่สุด**: test id (`data-testid`, `data-test-id`, `data-test`, `data-qa`, `data-cy`), role + accessible name, label, placeholder, text, alt, title, id, name, link text, CSS (class), CSS path, XPath
  - Robot Framework และ Cucumber Java (Selenium) ไม่มี role / label จึงข้ามสองแบบนี้
- **ป้ายจำนวนที่ตรง**: แต่ละ locator บอกว่าตรงกี่ element ในหน้า (`unique` = ใช้ได้เลย, `N matches` = ต้องจำกัดให้แคบลง)
- **Copy**: ปุ่ม Copy หรือดับเบิลคลิกที่โค้ด
- **เพิ่มเครื่องมือใหม่**: เพิ่ม `LocatorFramework` ใน `FRAMEWORKS` ที่ `src/lib/locatorFormats.ts`

### PDF
- **ดูและแก้ไขพื้นฐาน** (`Alt+6`): เพิ่มข้อความ (รองรับภาษาไทยด้วยฟอนต์ [Sarabun](src/assets/fonts/OFL.txt), SIL OFL), ไฮไลต์, กรอบ, ปิดทับ, ปากกา, ย้อนกลับ / ทำซ้ำ
- **จัดการหน้า**: หมุน ลบ ย้าย ทำสำเนา และแทรกหน้าจาก PDF อื่น
- **ส่งออก**: PDF, PNG, JPEG, `.txt`, `.md`
- ข้อจำกัด: การปิดทับซ่อนเฉพาะที่มองเห็น ข้อความเดิมยังอยู่ในไฟล์ (ห้ามใช้ลบข้อมูลลับ), ไม่รองรับ PDF ที่มีรหัสผ่าน

### cURL
- **วางคำสั่ง curl แล้วกดส่ง** (`Alt+7`, ส่งด้วย `Ctrl+Enter`): แยก method, URL, query params, headers, body ให้แก้ทีละช่อง แก้ช่องแล้วคำสั่งเปลี่ยนตาม
- **ดู response**: status, เวลา, ขนาด, body (จัดรูป JSON ให้) และ headers
- **แอป Desktop** ส่งแบบเดียวกับ curl (ไม่ติด CORS) ส่วน**บนเว็บ**เบราว์เซอร์บังคับ CORS และไม่ส่งบาง header เช่น `Cookie`, `Origin`
- ข้อจำกัด: ไม่อ่านไฟล์ในเครื่อง (`@file`), ไม่ใช้ proxy, response ตัดที่ 10 MB, หมดเวลา 30 วินาที (เปลี่ยนด้วย `-m`)

### YouTube
- **วางลิงก์ YouTube** (`Alt+8`): ดู subtitle ทั้งหมดของวิดีโอ เลือกภาษาได้ แสดง subtitle ที่เจ้าของวิดีโอใส่ไว้ก่อนเสมอ ถ้าเป็นที่ YouTube สร้างอัตโนมัติจะมีป้ายสีเหลืองบอกชัดเจน
- **ไฮไลต์ตามเสียงที่พูด**: บรรทัดที่กำลังพูดถูกเน้นและเลื่อนตาม คลิกบรรทัดไหนวิดีโอก็กระโดดไปตรงนั้น
- **เลือกมุมมอง subtitle**: ทั้งวิดีโอ หรือเฉพาะบรรทัดที่กำลังพูด (ตัวใหญ่)
- **ปรับความเร็ว** ทีละ 0.05× (0.25–2×) ด้วยปุ่ม − / +
- **กลับภาพวิดีโอ** ซ้าย-ขวา / บน-ล่าง (กลับเฉพาะที่แสดงผลในแอป ไม่ได้แก้ตัววิดีโอ) และเต็มจอแล้วยังคงภาพที่กลับไว้ (ใช้ปุ่มเต็มจอของแอป ไม่ใช่ของ YouTube)
- เลือกรูปแบบหน้าจอได้ 6 แบบ (วิดีโอซ้าย/ขวา, วิดีโอใหญ่, บน/ล่าง, เน้นข้อความพร้อมวิดีโอเล็กลอย) จำค่าไว้ให้
- ปุ่มดาวน์โหลด subtitle เป็น `.srt` (ชื่อไฟล์มีภาษา และ `.auto` ถ้าสร้างอัตโนมัติ)
- ปุ่มเปิดไฟล์ `.srt` / `.vtt` เล่นคู่กับวิดีโอที่โหลดอยู่ (ใช้บนเว็บได้) หรืออ่านโดยไม่มีวิดีโอ
- **ต้องใช้แอป Desktop** ในการดึง subtitle เพราะเบราว์เซอร์ติด CORS ของ YouTube (บนเว็บ วิดีโอยังเล่นได้ และเปิดไฟล์ `.srt` มาเล่นคู่กันได้)

### ทั่วไป
- **Command palette** (`Ctrl+K`): ค้นหาแบบ fuzzy รวมคำสั่งของไฟล์ มุมมอง และแต่ละแท็บ
- **เปิดไฟล์**: ปุ่ม Open, ลากไฟล์มาวางทั้งหน้า (สลับแท็บตามนามสกุล `.md` `.markdown` `.txt` `.json` `.jsonl` `.ndjson` `.csv` `.yaml` `.yml` `.html` `.htm`)
- **บันทึก**: `Ctrl+S` บันทึกทับไฟล์เดิม, `Ctrl+Shift+S` บันทึกเป็นไฟล์ใหม่
- **ไฟล์ล่าสุด** (Recent): จำได้ 10 ไฟล์ล่าสุด
- **ปุ่มเป็นไอคอน** พร้อม tooltip บอกชื่อและคีย์ลัด
- **ภาษา**: English / ไทย สลับได้ทันทีจากปุ่ม 文A ที่แถบบน (หรือ command palette) จำค่าไว้ และเลือกตามภาษาเบราว์เซอร์ในครั้งแรก ข้อความทั้งหมดอยู่ที่ `src/lib/i18n/` (`en.ts`, `th.ts`)
- **Theme**: auto / light / dark
- **ซ่อน UI (focus mode)** (`Ctrl+.`): ซ่อนแถบเครื่องมือทั้งหมด เหลือแต่เนื้อหา ออกด้วย `Esc` หรือ `Ctrl+.`
- **เตือนก่อนปิดหน้า** เมื่อมีงานที่ยังไม่บันทึก
- **PWA**: ติดตั้งเป็นแอปและใช้งานออฟไลน์ได้หลังเปิดครั้งแรก (ทำงานเฉพาะ build จริง ไม่ทำงานใน `npm run dev`)
- **รองรับจอแคบ**: layout สองคอลัมน์พับเป็นแนวตั้ง

## ตัวอย่างไฟล์

โฟลเดอร์ [examples/](examples/) มีไฟล์สำหรับลองฟีเจอร์ทั้งหมด เปิดด้วย `Ctrl+O` หรือลากมาวางที่หน้าต่าง

| ไฟล์ | เปิดในแท็บ | ใช้ลองอะไร |
| ---- | ---------- | ---------- |
| [showcase.md](examples/showcase.md) | Markdown | Outline, Read & edit, ค้นหา/แทนที่ (รวม regex `$3/$2/$1`), ตาราง, task list, code block ที่มี `#` (ต้องไม่นับเป็นหัวข้อ), นับคำไทย, Export, หลายเอกสาร |
| [showcase.json](examples/showcase.json) | JSON Path | tree หลายระดับ, `$.store.products[*].name`, `$..productId`, `$.matrix[1:3]`, คีย์พิเศษ (`e-mail`, `it's`, ชื่อไทย), ค่า `null`/`true`, ค้นหาแบบ regex, Copy value |
| [users.csv](examples/users.csv) | JSON Path | แปลง CSV (ค่าในเครื่องหมายคำพูด, `""`, ขึ้นบรรทัดใหม่ในเซลล์) |
| [config.yaml](examples/config.yaml) | JSON Path | แปลง YAML (object ซ้อน, array ผสม) |
| [events.jsonl](examples/events.jsonl) | JSON Path | แปลง JSON Lines (ข้ามบรรทัดว่าง) |
| [broken.json](examples/broken.json) | JSON Path | error ระบุบรรทัด/คอลัมน์ และปุ่ม *Go to error* |
| [login.html](examples/login.html) | Locator | หน้า login จำลอง: `data-testid`, label ↔ input, placeholder, link, ปุ่ม `.btn` ซ้ำหลายตัว (ดูป้าย matches), ตาราง |

แต่ละแท็บมีเอกสารตัวอย่าง (`showcase.md`, `showcase.json`, `login.html`) โหลดไว้ให้ตอนเปิดครั้งแรก

ไฟล์ที่แปลงมาจาก CSV / YAML / JSONL จะเป็นเอกสาร JSON ใหม่ ไม่ทับไฟล์ต้นฉบับ

## คีย์ลัด

| คีย์ | การทำงาน |
| ---- | -------- |
| `Ctrl+K` | เปิด command palette |
| `Ctrl+O` | เปิดไฟล์ |
| `Ctrl+S` | บันทึก |
| `Ctrl+Shift+S` | บันทึกเป็นไฟล์ใหม่ |
| `Ctrl+F` | ค้นหา (แท็บ Markdown) |
| `Ctrl+H` | ค้นหาและแทนที่ (แท็บ Markdown) |
| `Ctrl+.` | ซ่อน / แสดง UI (focus mode) |
| `Esc` | ปิด palette / แถบค้นหา / ออกจาก focus mode |
| `Enter` / `Shift+Enter` | ผลค้นหาถัดไป / ก่อนหน้า (ในช่อง Find) |

บน macOS ใช้ `Cmd` แทน `Ctrl`

## ข้อจำกัดและการรองรับเบราว์เซอร์

- **บันทึกทับไฟล์เดิมและ Recent** ใช้ [File System Access API](https://developer.mozilla.org/docs/Web/API/File_System_Access_API) ซึ่งมีใน Chrome / Edge
  เบราว์เซอร์อื่น (Firefox, Safari) จะเปิดไฟล์ผ่านช่องเลือกไฟล์ปกติ และ Save จะดาวน์โหลดไฟล์ใหม่แทน และไม่มีรายการ Recent
- ไฟล์ใหญ่เกิน **20 MB** จะไม่ถูกเปิด
- แท็บ Locator วิเคราะห์ DOM ที่ parse จาก HTML source เท่านั้น: **ไม่รัน JavaScript** และไม่โหลด CSS / รูป / font จากภายนอก ดังนั้นองค์ประกอบที่ถูกสร้างตอน runtime จะไม่ปรากฏ และจำนวน matches เป็นของหน้า static นี้ ควรตรวจซ้ำกับหน้าจริง
- เมื่อแก้ source ใน Locator preview จะโหลดใหม่ (หน่วงประมาณ 0.3 วินาที) และล้างองค์ประกอบที่เลือกไว้
- การแก้ไขใน WYSIWYG / Read & edit อาจจัดรูปแบบ Markdown ใหม่เล็กน้อยตอนบันทึก (เช่น สัญลักษณ์ bullet) เป็นพฤติกรรมของ editor
- Draft เก็บใน localStorage ถ้าเบราว์เซอร์บล็อกหรือเต็ม ระบบจะข้ามไปเงียบ ๆ และไม่กระทบการแก้ไข

## โครงสร้างโปรเจกต์

```
src/
├── main.ts            # ประกอบแอป: แท็บ, ปุ่ม, คีย์ลัด, theme, recent, drag-drop
├── style.css          # รวม styles/ ด้วย @import (ลำดับ = ลำดับ cascade)
├── styles/            # CSS แยกตามส่วน / แท็บ
├── lib/               # logic ล้วน (ไม่แตะ DOM) มีเทสต์คู่กันทุกไฟล์
│   ├── jsonPath.ts    # format path, parse, flatten
│   ├── jsonQuery.ts   # JSONPath evaluator
│   ├── jsonSearch.ts  # ค้นหา key / value / regex
│   ├── jsonError.ts   # หาตำแหน่ง error ของ JSON
│   ├── convert.ts     # JSONL / CSV / YAML → JSON
│   ├── locators.ts    # หา locator candidate ของ element (ไม่ผูกกับเครื่องมือ)
│   ├── locatorFormats.ts  # แปลง candidate เป็นโค้ด Playwright / Robot Framework / Cucumber Java / Playwright Java + นับ matches
│   ├── accessibility.ts   # role และ accessible name
│   ├── domSelectors.ts, matchCount.ts   # CSS / XPath และการนับ element ที่ตรง
│   ├── previewDoc.ts  # เตรียม HTML สำหรับ iframe sandbox (CSP)
│   ├── sourceMap.ts   # จับคู่ element ใน preview กับตำแหน่งใน source
│   ├── findReplace.ts # ค้นหา / แทนที่
│   ├── outline.ts     # ดึงหัวข้อ Markdown
│   ├── docSet.ts      # สถานะหลายเอกสาร (immutable) และ draft
│   ├── textStats.ts   # นับคำ เวลาอ่าน
│   ├── commands.ts    # fuzzy filter ของ palette
│   ├── exportHtml.ts  # สร้างเอกสาร HTML
│   ├── recent.ts / recentStore.ts   # ไฟล์ล่าสุด (IndexedDB)
│   ├── i18n/          # ข้อความ UI (en.ts / th.ts) และการสลับภาษา (index.ts)
│   ├── theme.ts / readingPrefs.ts / safeStorage.ts
│   └── fileAccess.ts  # เปิด / บันทึกไฟล์
└── ui/                # ส่วนที่แตะ DOM
    ├── markdownTab.ts, findBar.ts, docTabStrip.ts (แถบเอกสารของ Markdown / Text)
    ├── markdown/      # แท็บ Markdown: session (จำเอกสาร), diskSync (ตรวจไฟล์บนดิสก์)
    ├── mergeTab.ts, merge/diffView.ts   # Diff & Merge และส่วนวาด diff
    ├── dragDrop.ts, shortcutDispatcher.ts   # ลากไฟล์มาวาง และส่งต่อคีย์ลัด
    ├── pdfTab.ts, pdfEngine.ts, pdfExportActions.ts
    ├── pdf/           # แท็บ PDF: viewport, thumbnails, annotationLayer, gestures, actions
    ├── textTab.ts, csvTable.ts
    ├── text/          # แท็บ Text: splits, pane, overlay, columnSelect, editing
    ├── jsonTab.ts, jsonTree.ts
    ├── locatorTab.ts, locatorPreview.ts, textareaScroll.ts
    └── palette.ts, icons.ts, toast.ts, clipboard.ts, dom.ts, types.ts
public/                # manifest, service worker, icon (PWA)
scripts/release.mjs    # สคริปต์ release (npm run release)
scripts/release.ps1    # ตัวเรียกสคริปต์ release จาก PowerShell
```

เพิ่มแท็บใหม่ได้โดยทำ `TabController` (ดู `src/ui/types.ts`) แล้วเพิ่มเข้า `tabs` ใน `src/main.ts`
