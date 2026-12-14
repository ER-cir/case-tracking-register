import bcrypt from 'bcryptjs';
import { isProductionEnv } from '../middleware/auth.js';
import { db } from './database.js';

const DEFAULT_SETTINGS: Record<string, string> = {
  sla_urgent_hours: '4',
  sla_high_hours: '24',
  sla_normal_hours: '72',
  webhook_url: '',
  line_target_id: '',
  line_channel_access_token: '',
};

function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

export async function seedDatabase(): Promise<void> {
  // 1. Seed default app_settings (SQLite + PostgreSQL compatible)
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db.run(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING',
      key,
      value
    );
  }

  // 2. Never seed demo users/cases in production (Vercel / NODE_ENV=production)
  if (isProductionEnv()) {
    return;
  }

  // 3. Check if users already seeded
  const existingUsers = await db.get<{ count: number | string }>(
    'SELECT COUNT(*) as count FROM users'
  );
  if (Number(existingUsers?.count ?? 0) > 0) {
    return;
  }

  const passwordHash = bcrypt.hashSync('123456', 10);

  const insertUserSql = `
    INSERT INTO users (username, password_hash, full_name, role, department, phone, is_on_duty)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `;

  const police1 = Number(
    (
      await db.run(
        insertUserSql,
        'police1',
        passwordHash,
        'ร.ต.อ. สมชาย รักษาธรรม',
        'POLICE',
        'สน.พญาไท',
        '081-234-5678',
        0
      )
    ).lastInsertRowid
  );

  const nurse1 = Number(
    (
      await db.run(
        insertUserSql,
        'nurse1',
        passwordHash,
        'พว. วิภาดา ใจดี',
        'NURSE',
        'แผนกนิติเวช/ER',
        '02-201-1234',
        1
      )
    ).lastInsertRowid
  );

  const doctor1 = Number(
    (
      await db.run(
        insertUserSql,
        'doctor1',
        passwordHash,
        'นพ. ธนกร เก่งการแพทย์',
        'DOCTOR',
        'แพทย์เวรศัลยกรรม',
        '089-111-2233',
        1
      )
    ).lastInsertRowid
  );

  const doctor2 = Number(
    (
      await db.run(
        insertUserSql,
        'doctor2',
        passwordHash,
        'พญ. ปิยะดา สุขสันต์',
        'DOCTOR',
        'แพทย์เวรนิติเวช',
        '089-222-3344',
        1
      )
    ).lastInsertRowid
  );

  await db.run(
    insertUserSql,
    'doctor3',
    passwordHash,
    'นพ. อรรถพล วิทยา',
    'DOCTOR',
    'แพทย์เวรฉุกเฉิน',
    '089-333-4455',
    0
  );

  // 3. Seed 5 realistic Thai medico-legal cases across statuses
  const insertCaseSql = `
    INSERT INTO cases (
      tracking_code, police_doc_no, police_station, officer_name, officer_phone,
      patient_name, patient_hn, patient_cid, case_type, incident_date, description,
      priority, status, created_by, received_by, assigned_doctor_id, due_date,
      doctor_summary, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const insertTimelineSql = `
    INSERT INTO case_timeline (case_id, from_status, to_status, actor_id, actor_name, actor_role, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const insertNotificationSql = `
    INSERT INTO notifications (user_id, case_id, title, message, type, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `;

  // Case 1: SUBMITTED (URGENT)
  const c1 = Number(
    (
      await db.run(
        insertCaseSql,
        'CASE-2026-0001',
        'ตช 0015(บก.น.1)/1042',
        'สน.พญาไท',
        'ร.ต.อ. สมชาย รักษาธรรม',
        '081-234-5678',
        'นายเอกชัย มั่นคง',
        'HN-6901245',
        '1100800912345',
        'ทำร้ายร่างกาย',
        '2026-12-09',
        'ขอใบรับรองแพทย์ชันสูตรบาดแผลผู้เสียหายจากการถูกทำร้ายร่างกายด้วยของแข็ง บริเวณศีรษะและแขนขวา เพื่อประกอบสำนวนคดีเร่งด่วน',
        'URGENT',
        'SUBMITTED',
        police1,
        null,
        null,
        hoursFromNow(3),
        '',
        hoursAgo(1),
        hoursAgo(1)
      )
    ).lastInsertRowid
  );
  await db.run(
    insertTimelineSql,
    c1,
    null,
    'SUBMITTED',
    police1,
    'ร.ต.อ. สมชาย รักษาธรรม',
    'POLICE',
    'ส่งคำขอตรวจชันสูตรบาดแผลเร่งด่วน ประกอบสำนวนจับกุมผู้ต้องหา',
    hoursAgo(1)
  );
  await db.run(
    insertNotificationSql,
    nurse1,
    c1,
    'ใบคดีใหม่ (ด่วนมาก): CASE-2026-0001',
    'สน.พญาไท ส่งคำขอใบคดีใหม่ เลขที่ ตช 0015(บก.น.1)/1042 รอพยาบาลลงรับ',
    'CASE_NEW',
    0,
    hoursAgo(1)
  );

  // Case 2: ASSIGNED (HIGH) -> assigned to doctor1
  const c2 = Number(
    (
      await db.run(
        insertCaseSql,
        'CASE-2026-0002',
        'ตช 0015(บก.น.1)/1038',
        'สน.พญาไท',
        'ร.ต.อ. สมชาย รักษาธรรม',
        '081-234-5678',
        'นางสาวกมลชนก สุวรรณภูมิ',
        'HN-6901190',
        '1101400287654',
        'อุบัติเหตุจราจร',
        '2026-12-08',
        'ขอความเห็นแพทย์ระบุระยะเวลารักษาตัวและระดับความรุนแรงของบาดแผลจากอุบัติเหตุรถจักรยานยนต์เฉี่ยวชน บริเวณแยกพญาไท',
        'HIGH',
        'ASSIGNED',
        police1,
        nurse1,
        doctor1,
        hoursFromNow(16),
        '',
        hoursAgo(8),
        hoursAgo(6)
      )
    ).lastInsertRowid
  );
  await db.run(
    insertTimelineSql,
    c2,
    null,
    'SUBMITTED',
    police1,
    'ร.ต.อ. สมชาย รักษาธรรม',
    'POLICE',
    'ส่งคำขอใบความเห็นแพทย์กรณีอุบัติเหตุจราจร',
    hoursAgo(8)
  );
  await db.run(
    insertTimelineSql,
    c2,
    'SUBMITTED',
    'RECEIVED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'ตรวจสอบหนังสือนำส่งและเวชระเบียนเรียบร้อย ลงรับเข้าสู่ระบบ',
    hoursAgo(7)
  );
  await db.run(
    insertTimelineSql,
    c2,
    'RECEIVED',
    'ASSIGNED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'มอบหมายให้ นพ. ธนกร เก่งการแพทย์ (แพทย์เวรศัลยกรรม) พิจารณา',
    hoursAgo(6)
  );
  await db.run(
    insertNotificationSql,
    doctor1,
    c2,
    'ได้รับมอบหมายใบคดี: CASE-2026-0002',
    'พว. วิภาดา ใจดี มอบหมายใบคดีอุบัติเหตุจราจร (สน.พญาไท) กรุณาดำเนินการภายใน SLA',
    'CASE_ASSIGNED',
    0,
    hoursAgo(6)
  );

  // Case 3: IN_PROGRESS (HIGH) -> assigned to doctor2
  const c3 = Number(
    (
      await db.run(
        insertCaseSql,
        'CASE-2026-0003',
        'ตช 0015(บก.น.1)/1025',
        'สน.ดินแดง',
        'พ.ต.ต. วิชัย กล้าหาญ',
        '082-555-7890',
        'นายธนาธิป ประเสริฐศรี',
        'HN-6900988',
        '1100200345678',
        'ทำร้ายร่างกาย',
        '2026-12-07',
        'ตรวจชันสูตรบาดแผลและผลเอกซเรย์กระดูกซี่โครง กรณีทะเลาะวิวาทในสถานบันเทิง',
        'HIGH',
        'IN_PROGRESS',
        nurse1,
        nurse1,
        doctor2,
        hoursFromNow(6),
        '',
        hoursAgo(20),
        hoursAgo(4)
      )
    ).lastInsertRowid
  );
  await db.run(
    insertTimelineSql,
    c3,
    null,
    'RECEIVED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'รับหนังสือนำส่งจาก สน.ดินแดง หน้าเคาน์เตอร์แผนกนิติเวช',
    hoursAgo(20)
  );
  await db.run(
    insertTimelineSql,
    c3,
    'RECEIVED',
    'ASSIGNED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'มอบหมาย พญ. ปิยะดา สุขสันต์ ดำเนินการ',
    hoursAgo(18)
  );
  await db.run(
    insertTimelineSql,
    c3,
    'ASSIGNED',
    'IN_PROGRESS',
    doctor2,
    'พญ. ปิยะดา สุขสันต์',
    'DOCTOR',
    'กำลังตรวจทานผลเอกซเรย์ทรวงอกและบันทึกความเห็นแพทย์',
    hoursAgo(4)
  );

  // Case 4: DOCTOR_DONE (NORMAL) -> doctor1 finished, waiting nurse QA
  const c4 = Number(
    (
      await db.run(
        insertCaseSql,
        'CASE-2026-0004',
        'ตช 0015(บก.น.1)/1011',
        'สน.พญาไท',
        'ร.ต.อ. สมชาย รักษาธรรม',
        '081-234-5678',
        'นายประยุทธ์ แสนดี',
        'HN-6900741',
        '1100500456789',
        'อุบัติเหตุจราจร',
        '2026-12-06',
        'ขอใบชันสูตรบาดแผลและระดับแอลกอฮอล์ในเลือดเพื่อประกอบสำนวนคดีจราจร',
        'NORMAL',
        'DOCTOR_DONE',
        police1,
        nurse1,
        doctor1,
        hoursFromNow(28),
        'พบแผลถลอกบริเวณเข่าซ้ายและฟกช้ำบริเวณไหล่ซ้าย ใช้เวลารักษาประมาณ 7 วัน ไม่มีภาวะแทรกซ้อนรุนแรง แนบผลตรวจเลือดประกอบสำนวนเรียบร้อย',
        hoursAgo(36),
        hoursAgo(2)
      )
    ).lastInsertRowid
  );
  await db.run(
    insertTimelineSql,
    c4,
    null,
    'SUBMITTED',
    police1,
    'ร.ต.อ. สมชาย รักษาธรรม',
    'POLICE',
    'ส่งคำขอตรวจชันสูตรและผลตรวจแอลกอฮอล์',
    hoursAgo(36)
  );
  await db.run(
    insertTimelineSql,
    c4,
    'SUBMITTED',
    'RECEIVED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'ลงรับเอกสารเรียบร้อย',
    hoursAgo(34)
  );
  await db.run(
    insertTimelineSql,
    c4,
    'RECEIVED',
    'ASSIGNED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'มอบหมาย นพ. ธนกร เก่งการแพทย์',
    hoursAgo(33)
  );
  await db.run(
    insertTimelineSql,
    c4,
    'ASSIGNED',
    'IN_PROGRESS',
    doctor1,
    'นพ. ธนกร เก่งการแพทย์',
    'DOCTOR',
    'เริ่มตรวจสอบเวชระเบียนและผลแล็บ',
    hoursAgo(12)
  );
  await db.run(
    insertTimelineSql,
    c4,
    'IN_PROGRESS',
    'DOCTOR_DONE',
    doctor1,
    'นพ. ธนกร เก่งการแพทย์',
    'DOCTOR',
    'บันทึกความเห็นแพทย์และลงนามเสร็จสิ้น ส่งคืนพยาบาลตรวจทาน',
    hoursAgo(2)
  );
  await db.run(
    insertNotificationSql,
    nurse1,
    c4,
    'แพทย์เขียนใบคดีเสร็จแล้ว: CASE-2026-0004',
    'นพ. ธนกร เก่งการแพทย์ ดำเนินการเสร็จสิ้น รอพยาบาลตรวจทานและแจ้งรับเอกสาร',
    'CASE_STATUS',
    0,
    hoursAgo(2)
  );

  // Case 5: READY_FOR_PICKUP (NORMAL) -> ready for police pickup
  const c5 = Number(
    (
      await db.run(
        insertCaseSql,
        'CASE-2026-0005',
        'ตช 0015(บก.น.1)/0998',
        'สน.พญาไท',
        'ร.ต.อ. สมชาย รักษาธรรม',
        '081-234-5678',
        'นางสุนิสา วงศ์สว่าง',
        'HN-6900512',
        '1100900567890',
        'ทำร้ายร่างกาย',
        '2026-12-05',
        'ขอใบรับรองแพทย์ประกอบการแจ้งความกรณีถูกทำร้ายร่างกายในครอบครัว',
        'NORMAL',
        'READY_FOR_PICKUP',
        police1,
        nurse1,
        doctor2,
        hoursFromNow(12),
        'พบรอยฟกช้ำบริเวณต้นแขนทั้งสองข้างและแก้มซ้าย ประเมินระยะเวลาหายภายใน 10 วัน ลงนามรับรองเรียบร้อย',
        hoursAgo(52),
        hoursAgo(3)
      )
    ).lastInsertRowid
  );
  await db.run(
    insertTimelineSql,
    c5,
    null,
    'SUBMITTED',
    police1,
    'ร.ต.อ. สมชาย รักษาธรรม',
    'POLICE',
    'ส่งคำขอใบรับรองแพทย์ประกอบสำนวน',
    hoursAgo(52)
  );
  await db.run(
    insertTimelineSql,
    c5,
    'SUBMITTED',
    'RECEIVED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'ลงรับเอกสารเรียบร้อย',
    hoursAgo(50)
  );
  await db.run(
    insertTimelineSql,
    c5,
    'RECEIVED',
    'ASSIGNED',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'มอบหมาย พญ. ปิยะดา สุขสันต์',
    hoursAgo(48)
  );
  await db.run(
    insertTimelineSql,
    c5,
    'ASSIGNED',
    'IN_PROGRESS',
    doctor2,
    'พญ. ปิยะดา สุขสันต์',
    'DOCTOR',
    'เริ่มเขียนใบความเห็นแพทย์',
    hoursAgo(24)
  );
  await db.run(
    insertTimelineSql,
    c5,
    'IN_PROGRESS',
    'DOCTOR_DONE',
    doctor2,
    'พญ. ปิยะดา สุขสันต์',
    'DOCTOR',
    'เขียนใบคดีเสร็จสิ้นและลงนามแล้ว',
    hoursAgo(10)
  );
  await db.run(
    insertTimelineSql,
    c5,
    'DOCTOR_DONE',
    'READY_FOR_PICKUP',
    nurse1,
    'พว. วิภาดา ใจดี',
    'NURSE',
    'ตรวจสอบเอกสารและประทับตราโรงพยาบาลเรียบร้อย สามารถมารับได้ที่เคาน์เตอร์นิติเวช ชั้น 1',
    hoursAgo(3)
  );
  await db.run(
    insertNotificationSql,
    police1,
    c5,
    'เอกสารใบคดีพร้อมรับแล้ว: CASE-2026-0005',
    'ใบคดีเลขที่ ตช 0015(บก.น.1)/0998 พร้อมให้เจ้าหน้าที่มารับที่แผนกนิติเวช/ER',
    'READY_FOR_PICKUP',
    0,
    hoursAgo(3)
  );
}
