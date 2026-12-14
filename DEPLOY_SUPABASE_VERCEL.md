# คู่มือการ Deploy ระบบติดตามสถานะใบคดีขึ้น Production (Neon/Supabase Postgres + Vercel)

เอกสารนี้อธิบายขั้นตอนการนำระบบ **Case Tracking Register PWA** ขึ้นใช้งานจริงบน **Vercel (Serverless API + Static PWA + Vercel Blob)** ร่วมกับ **PostgreSQL (Neon Postgres หรือ Supabase Postgres)** โดยยังคงรองรับการพัฒนาและทดสอบแบบ Local SQLite ในเครื่องได้ตามปกติ

> **Production ปัจจุบัน**: `https://case-tracking-register.vercel.app` ใช้ **Neon Postgres** (`DATABASE_URL`) และ **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`) เป็นหลัก (ยังรองรับ Supabase Postgres + Storage เป็นทางเลือกได้เช่นเดิม)

---

## ภาพรวมสถาปัตยกรรม Production

- **Frontend (Static PWA)**: React + Vite + Tailwind CSS (`client/dist` แบบ Code-split + Service Worker) โฮสต์บน Vercel Edge CDN
- **Backend API (Serverless)**: Express API ผ่าน `api/index.ts` (Dynamic ESM import) รันบน Vercel Functions (`/api/*`)
- **Database**: Neon Postgres หรือ Supabase PostgreSQL (เชื่อมต่อผ่าน Pooled `DATABASE_URL`; auto-migrate ครบ 9 ตารางรวม `audit_log`)
- **File Storage**: Vercel Blob (`BLOB_READ_WRITE_TOKEN`) หรือ Supabase Storage (`case-attachments`)
- **SLA Cron Job**: Vercel Cron เรียก `GET /api/cron/sla` วันละ 1 ครั้ง เวลา 08:00 น. (UTC `0 1 * * *` — รองรับแผนฟรี Vercel Hobby)
- **ตรวจสอบหลัง Deploy**: รัน `npm run verify:prod` (เพิ่ม `PROD_ADMIN_USERNAME` + `PROD_ADMIN_PASSWORD` เพื่อตรวจตาราง `audit_log` บน Production)

---

## ขั้นตอนที่ 1: ตั้งค่า Supabase (ฐานข้อมูล + ที่เก็บไฟล์)

### 1.1 สร้างโปรเจกต์ Supabase
1. เข้าสู่ [Supabase Dashboard](https://supabase.com/dashboard) และกด **New Project**
2. เลือก Region เป็น **Southeast Asia (Singapore)** (`ap-southeast-1`) เพื่อความเร็วสูงสุดในประเทศไทย
3. ตั้ง **Database Password** (จดเก็บไว้เพื่อใช้ใน `DATABASE_URL`)

### 1.2 สร้างตารางฐานข้อมูล (Schema)
1. ไปที่เมนู **SQL Editor** -> **New query**
2. เปิดไฟล์ `supabase/schema.sql` ในโปรเจกต์นี้ คัดลอกคำสั่ง SQL ทั้งหมดไปวาง แล้วกด **Run**
3. ตรวจสอบที่เมนู **Table Editor** ว่ามีครบทั้ง 8 ตาราง:
   - `users`, `cases`, `case_timeline`, `case_attachments`, `notifications`, `push_subscriptions`, `app_settings`, `role_permissions`

> **หมายเหตุ**: เมื่อเปิดใช้งาน API ครั้งแรก ระบบจะสร้างบัญชีทดสอบและข้อมูลตัวอย่างให้โดยอัตโนมัติ (Idempotent Seed) หากตาราง `users` ยังว่างอยู่

### 1.3 คัดลอก Connection String (`DATABASE_URL`)
1. ไปที่ **Project Settings** -> **Database** -> หัวข้อ **Connection string**
2. เลือกแท็บ **URI** และเลือกโหมด **Transaction pooler** (Port `6543`) — *สำคัญมากสำหรับ Vercel Serverless เพื่อป้องกัน connection เต็ม*
3. แทนที่ `[YOUR-PASSWORD]` ด้วยรหัสผ่านฐานข้อมูลที่ตั้งไว้ เช่น:
   ```
   postgresql://postgres.xxxxxxxxxxxx:YOUR_PASSWORD@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
   ```

### 1.4 สร้าง Storage Bucket สำหรับไฟล์แนบ
1. ไปที่เมนู **Storage** -> **New bucket**
2. ตั้งชื่อ Bucket ว่า: `case-attachments`
3. เปิดสวิตช์ **Public bucket** = **ON** (เพื่อให้ลิงก์ไฟล์แนบเปิดดูในหน้าเว็บได้)
4. ตั้งค่า **File size limit** เป็น `15 MB` แล้วกด **Create bucket**
5. ไปที่ **Project Settings** -> **API** เพื่อคัดลอกค่า:
   - **Project URL** -> ใส่ใน `SUPABASE_URL`
   - **service_role (secret)** -> ใส่ใน `SUPABASE_SERVICE_ROLE_KEY` *(ห้ามเปิดเผยฝั่ง Frontend เด็ดขาด)*

---

## ขั้นตอนที่ 2: สร้างคีย์สำหรับ Web Push (VAPID) และรหัสลับ

รันคำสั่งต่อไปนี้ในเครื่องเพื่อสร้าง VAPID Keys สำหรับ Web Push Notification:

```bash
npm run generate:vapid
```

จะได้ผลลัพธ์สำหรับนำไปใส่ใน Vercel Environment Variables:
```env
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
```

และสร้างรหัสลับแบบสุ่มสำหรับ `JWT_SECRET` และ `CRON_SECRET` (อย่างน้อย 32 ตัวอักษร)

---

## ขั้นตอนที่ 3: Deploy ขึ้น Vercel

### 3.1 นำเข้าโปรเจกต์จาก Git
1. Push โค้ดทั้งหมดขึ้น GitHub / GitLab / Bitbucket (ตรวจสอบให้แน่ใจว่าไม่มีไฟล์ `.env` หรือ `server/data/*.db` หลุดขึ้นไป — `.gitignore` ได้กันไว้แล้ว)
2. เข้าสู่ [Vercel Dashboard](https://vercel.com/dashboard) -> **Add New...** -> **Project**
3. เลือก Repository ของระบบนี้
4. ค่า Build Settings จะถูกอ่านจาก `vercel.json` โดยอัตโนมัติ:
   - **Install Command**: `npm install && npm install --prefix server && npm install --prefix client`
   - **Build Command**: `npm run build`
   - **Output Directory**: `client/dist`

### 3.2 ตั้งค่า Environment Variables บน Vercel
ไปที่ **Settings** -> **Environment Variables** แล้วเพิ่มตัวแปรต่อไปนี้ (เลือก Environment เป็น Production, Preview):

| ชื่อตัวแปร | ตัวอย่างค่า | คำอธิบาย |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres....:6543/postgres` | Supabase Transaction Pooler URI |
| `SUPABASE_URL` | `https://xxxx.supabase.co` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJhbGci...` | Service Role Key สำหรับอัปโหลดไฟล์แนบ |
| `SUPABASE_STORAGE_BUCKET` | `case-attachments` | ชื่อ Storage Bucket |
| `JWT_SECRET` | `(สุ่มอย่างน้อย 32 ตัวอักษร)` | รหัสลับสำหรับลงนาม JWT Token |
| `CRON_SECRET` | `(สุ่มอย่างน้อย 24 ตัวอักษร)` | รหัสลับที่ Vercel Cron ส่งมาใน Header `Authorization: Bearer` |
| `VAPID_PUBLIC_KEY` | `(จาก npm run generate:vapid)` | Public Key สำหรับ Web Push |
| `VAPID_PRIVATE_KEY` | `(จาก npm run generate:vapid)` | Private Key สำหรับ Web Push |
| `VAPID_SUBJECT` | `mailto:forensic@hospital.go.th` | อีเมลติดต่อผู้ดูแลระบบ |

### 3.3 กด Deploy และตรวจสอบการทำงาน
1. กด **Deploy** รอจน Build สำเร็จ
2. ทดสอบเปิด URL ต่อไปนี้:
   - `https://<your-domain>.vercel.app/api/health`
     ควรได้ผลลัพธ์: `{"ok":true,"database":"postgres","time":"..."}`
   - `https://<your-domain>.vercel.app/`
     เข้าหน้าเว็บหลัก ล็อกอินด้วยบัญชีเริ่มต้น (`nurse1` / `123456`) แล้วเปลี่ยนรหัสผ่านหรือจัดการผู้ใช้งานจริงในหน้า **จัดการผู้ใช้**
3. ทดสอบอัปโหลดไฟล์แนบในหน้าใบคดี และตรวจสอบว่าไฟล์ไปปรากฏใน Supabase Storage Bucket `case-attachments`
4. ทดสอบ Cron Job SLA ด้วยตนเอง (ส่ง Header `Authorization: Bearer <CRON_SECRET>`):
   ```bash
   curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://<your-domain>.vercel.app/api/cron/sla
   ```

---

## การพัฒนาและทดสอบแบบ Local (SQLite)

เมื่อรันในเครื่องโดย **ไม่ตั้งค่า** `DATABASE_URL`:
- ระบบจะใช้ฐานข้อมูล SQLite (`server/data/cases.db`) และเก็บไฟล์แนบใน `server/uploads/` อัตโนมัติ
- คำสั่งหลัก:
  ```bash
  npm run dev             # รันทั้ง Server + Client พร้อมกัน
  npm run build           # Build ทั้ง Server + Client
  npm test                # รันชุดทดสอบ Backend API ทั้งหมด (SQLite in-memory)
  npm run generate:vapid  # สร้าง VAPID Keys สำหรับ Web Push
  ```

---

## ข้อควรทราบด้านความปลอดภัยสำหรับการใช้งานจริง

1. **เปลี่ยนรหัสผ่านบัญชีเริ่มต้น** (`police1`, `nurse1`, `doctor1`, `doctor2`, `doctor3`) หรือสร้างบัญชี `ADMIN` ใหม่แล้วลบบัญชีทดสอบที่ไม่ใช้งาน
2. ห้ามเปิดเผย `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `JWT_SECRET` หรือ `VAPID_PRIVATE_KEY` ในฝั่ง Client หรือ Git Repository
3. สำหรับการแจ้งเตือนแบบ Real-time บน Vercel Serverless (ซึ่งไม่รองรับ SSE แบบเปิดค้างยาวๆ) ระบบจะสลับมาใช้ **Web Push Notification** และ **Polling / Refresh** อัตโนมัติควบคู่กัน
