-- =============================================================================
-- ระบบติดตามสถานะใบคดี (Thai Medico-Legal Case Tracking Register PWA)
-- Supabase PostgreSQL Schema
-- =============================================================================
-- วิธีใช้งาน:
--   1. เปิด Supabase Dashboard -> SQL Editor -> New Query
--   2. คัดลอกไฟล์นี้ทั้งหมดไปวางแล้วกด Run
--   3. สร้าง Storage Bucket สำหรับไฟล์แนบตามคำแนะนำด้านล่างของไฟล์นี้
-- =============================================================================

-- 1. ตารางผู้ใช้งาน (ตำรวจ / พยาบาล / แพทย์เวร / ผู้ดูแลระบบ)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('POLICE', 'NURSE', 'DOCTOR', 'ADMIN')),
  department TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  is_on_duty INTEGER NOT NULL DEFAULT 0,
  custom_permissions_json TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- 2. ตารางใบคดี
CREATE TABLE IF NOT EXISTS cases (
  id SERIAL PRIMARY KEY,
  tracking_code TEXT UNIQUE NOT NULL,
  police_doc_no TEXT NOT NULL,
  police_station TEXT NOT NULL,
  officer_name TEXT NOT NULL,
  officer_phone TEXT NOT NULL DEFAULT '',
  patient_name TEXT NOT NULL,
  patient_hn TEXT NOT NULL DEFAULT '',
  patient_cid TEXT NOT NULL DEFAULT '',
  case_type TEXT NOT NULL DEFAULT 'ทำร้ายร่างกาย',
  incident_date TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('URGENT', 'HIGH', 'NORMAL')),
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN (
    'SUBMITTED', 'RECEIVED', 'ASSIGNED', 'IN_PROGRESS',
    'NEEDS_INFO', 'DOCTOR_DONE', 'READY_FOR_PICKUP', 'DELIVERED'
  )),
  created_by INTEGER NOT NULL REFERENCES users(id),
  received_by INTEGER REFERENCES users(id),
  assigned_doctor_id INTEGER REFERENCES users(id),
  due_date TEXT,
  doctor_summary TEXT NOT NULL DEFAULT '',
  pickup_receiver_name TEXT NOT NULL DEFAULT '',
  delivered_at TEXT,
  sla_near_notified INTEGER NOT NULL DEFAULT 0,
  sla_overdue_notified INTEGER NOT NULL DEFAULT 0,
  expedite_count INTEGER NOT NULL DEFAULT 0,
  last_expedited_at TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- 3. ตารางประวัติการดำเนินงาน (Timeline / Audit Trail)
CREATE TABLE IF NOT EXISTS case_timeline (
  id SERIAL PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- 4. ตารางไฟล์แนบเอกสารใบคดี
CREATE TABLE IF NOT EXISTS case_attachments (
  id SERIAL PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  url TEXT NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  uploaded_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- 5. ตารางการแจ้งเตือนในแอป
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id INTEGER REFERENCES cases(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'INFO',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- 6. ตาราง Web Push Subscriptions
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- 7. ตารางตั้งค่าระบบ (SLA / Webhook / LINE)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 8. ตารางสิทธิ์การใช้งานตามบทบาท (RBAC)
CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT PRIMARY KEY,
  permissions_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 9. ตารางบันทึกเหตุการณ์ความปลอดภัย (Audit Log)
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- Indexes สำหรับเพิ่มความเร็วในการค้นหา
CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_assigned_doctor ON cases(assigned_doctor_id);
CREATE INDEX IF NOT EXISTS idx_cases_tracking_code ON cases(tracking_code);
CREATE INDEX IF NOT EXISTS idx_timeline_case_id ON case_timeline(case_id);
CREATE INDEX IF NOT EXISTS idx_attachments_case_id ON case_attachments(case_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);

-- ค่าเริ่มต้นของ app_settings
INSERT INTO app_settings (key, value) VALUES
  ('sla_urgent_hours', '4'),
  ('sla_high_hours', '24'),
  ('sla_normal_hours', '72'),
  ('webhook_url', ''),
  ('line_target_id', ''),
  ('line_channel_access_token', '')
ON CONFLICT (key) DO NOTHING;

-- =============================================================================
-- การสร้าง Supabase Storage Bucket สำหรับไฟล์แนบ (case-attachments)
-- =============================================================================
-- วิธีที่ 1 (ผ่าน Supabase Dashboard - แนะนำ):
--   1. ไปที่เมนู Storage -> New bucket
--   2. ตั้งชื่อ Bucket ว่า: case-attachments
--   3. เปิดสวิตช์ Public bucket = ON (เพื่อให้ลิงก์ไฟล์แนบเปิดดูได้โดยตรง)
--   4. ตั้งค่า File size limit เป็น 15 MB (15728640 bytes)
--
-- วิธีที่ 2 (ผ่าน SQL Editor):
--   INSERT INTO storage.buckets (id, name, public, file_size_limit)
--   VALUES ('case-attachments', 'case-attachments', true, 15728640)
--   ON CONFLICT (id) DO NOTHING;
--
--   CREATE POLICY "Public read case-attachments"
--   ON storage.objects FOR SELECT
--   USING (bucket_id = 'case-attachments');
--
--   (ฝั่ง Backend จะอัปโหลดไฟล์ด้วย SUPABASE_SERVICE_ROLE_KEY ซึ่ง bypass RLS ได้อยู่แล้ว)
-- =============================================================================
