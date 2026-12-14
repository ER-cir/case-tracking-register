# AGENTS.md — Case Tracking Register (ระบบติดตามใบคดี)

ระบบติดตามสถานะใบคดี medico-legal ของ รพ.เจาะไอร้อง — React PWA + Express + Postgres (Neon) บน Vercel

## คำสั่งที่ใช้บ่อย (run จาก root ของ repo)
- `npm run dev` — server + client พร้อมกัน (server :3001, client :5173)
- `npm test` — server tests (node:test ผ่าน tsx) — ต้องเขียวทั้งหมดก่อน commit
- `npm run build` — build server (tsc) + client (tsc --noEmit + vite build)
- `cd server && npm i` / `cd client && npm i` — root ไม่มี node_modules

## โครงสร้าง
- `server/src` — Express API: `routes/` (auth, cases, track, users, permissions, settings, notifications, auditLogs), `services/` (sla, notification, push, sse, storage, settings, permission), `db/database.ts` (dual mode: postgres ถ้ามี `DATABASE_URL` ไม่งั้น sqlite), `middleware/auth.ts` (JWT + `logAuditAction({userId, username, action, targetType, targetId, details})`), `tests/api.test.ts` (34 tests)
- `client/src/pages` — รวม `SettingsPage.tsx` (เปลี่ยนรหัสผ่านเอง) และ `AuditLogsPage.tsx` (ADMIN ดู audit log, มีปุ่ม shortcut บน top bar)
- `client/src` — React + Vite + react-router + workbox (PWA, `sw.ts`), pages/components/contexts, ภาษาไทยทั้ง UI
- `api/` — Vercel serverless entry, `vercel.json` — config การ deploy
- `DEPLOY_SUPABASE_VERCEL.md` — deploy notes (ชื่อไฟล์เก่า; production จริงใช้ Neon Postgres + Vercel Blob)

## Production
- https://case-tracking-register.vercel.app
- DB: Neon Postgres (schema มี `audit_log`), ไฟล์แนบ: Vercel Blob (`storageService.ts`), push: web-push/VAPID

## Env (ชื่อคีย์เท่านั้น — ค่าจริงอยู่ใน `server/.env.local`, ห้าม commit/ห้ามพิมพ์ออกมา)
`DATABASE_URL`, `JWT_SECRET`, `ALLOWED_ORIGINS`, `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` (ของเก่า), `BLOB_READ_WRITE_TOKEN`

## กติกา
- UI เป็นภาษาไทย, ศัพท์ราชการ/โรงพยาบาล, วันที่ พ.ศ.
- เปลี่ยน schema → อัปเดตทั้ง sqlite path และ postgres path ใน `db/database.ts` (มี migration แบบ idempotent)
- audit log ต้องไม่ทำให้ request ล้ม (เขียนแบบ non-fatal)
- ก่อน commit: `npm test` ผ่าน + `npm run build` ผ่าน; commit message ภาษาอังกฤษแบบ conventional (`fix:`, `feat:`, `security:`)
- ห้าม commit ไฟล์ `.env*`, `pass.txt`, `server/uploads/*`

## สถานะล่าสุด (HEAD)
รวม Phase 4 + Security Hardening ครบวงจร:
- สิทธิ์ `audit.view` (เปิดให้ NURSE & ADMIN ปรับได้ใน Permission Matrix), Case Audit Trail, CSV Export (UTF-8 BOM + กัน Formula Injection), PWA Code Splitting (`index-*.js` ~38 kB), `multer` 2.x, Serverless Login Throttle, `verify:prod`
- Security Hardening: ป้องกัน Privilege Escalation (`ADMIN`), ป้องกัน IDOR ใบคดีและไฟล์แนบ, Authenticated Attachment Download, แก้ Vercel Blob env (`BLOB_READ_WRITE_TOKEN`), Mask `line_channel_access_token`, SSRF Guard บน Webhook, HTTP Security Headers, Password >= 6 ตัวอักษร, Fail-closed `/api/cron/sla`
- `logAuditAction()` ใน `middleware/auth.ts` — signature เป็น object เดียวและ non-fatal ห้ามเพิ่มตัวซ้ำ
