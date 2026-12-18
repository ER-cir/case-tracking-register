import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { initDatabase, closeDatabase, db } from '../db/database.js';
import { seedDatabase } from '../db/seed.js';
import { createApp } from '../app.js';
import {
  clearInMemoryLoginThrottle,
  getJwtSecret,
  resetLoginThrottle,
} from '../middleware/auth.js';
import { checkSlaAlerts, stopSlaChecker } from '../services/slaService.js';
import {
  getStorageProviderName,
  readStoredFile,
  resetGoogleTokenCache,
  saveUploadedFile,
} from '../services/storageService.js';

let server: Server;
let baseUrl: string;

const tokens: Record<string, string> = {};
const users: Record<string, { id: number; username: string; role: string }> = {};

async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    formData?: FormData;
  } = {}
) {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body,
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }

  return { status: res.status, headers: res.headers, json };
}

before(async () => {
  await initDatabase(':memory:');
  await seedDatabase();
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;

  // Login all seeded accounts
  for (const username of ['police1', 'nurse1', 'doctor1', 'doctor2', 'doctor3']) {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: { username, password: '123456' },
    });
    assert.equal(res.status, 200, `Login failed for ${username}`);
    tokens[username] = res.json.token;
    users[username] = res.json.user;
  }
});

after(async () => {
  stopSlaChecker();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDatabase();
});

describe('Health & Authentication', () => {
  test('GET /api/health returns ok', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.ok(res.json.time);
  });

  test('GET /api/auth/demo-accounts returns 5 accounts without password_hash', async () => {
    const res = await api('/api/auth/demo-accounts');
    assert.equal(res.status, 200);
    assert.equal(res.json.accounts.length, 5);
    for (const acc of res.json.accounts) {
      assert.equal('password_hash' in acc, false);
    }
  });

  test('POST /api/auth/login rejects wrong password', async () => {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'police1', password: 'wrong' },
    });
    assert.equal(res.status, 401);
  });

  test('GET /api/auth/me requires valid JWT', async () => {
    const unauth = await api('/api/auth/me');
    assert.equal(unauth.status, 401);

    const auth = await api('/api/auth/me', { token: tokens.nurse1 });
    assert.equal(auth.status, 200);
    assert.equal(auth.json.user.username, 'nurse1');
    assert.equal(auth.json.user.role, 'NURSE');
  });

  test('GET /api/auth/doctors returns doctors with active_case_count and PATCH duty enforces RBAC', async () => {
    const res = await api('/api/auth/doctors', { token: tokens.nurse1 });
    assert.equal(res.status, 200);
    assert.equal(res.json.doctors.length, 3);
    for (const doc of res.json.doctors) {
      assert.equal(typeof doc.active_case_count, 'number');
    }

    // POLICE cannot change doctor duty
    const forbidden = await api(`/api/auth/doctors/${users.doctor3.id}/duty`, {
      method: 'PATCH',
      token: tokens.police1,
      body: { is_on_duty: true },
    });
    assert.equal(forbidden.status, 403);

    // NURSE can toggle doctor3 duty
    const toggled = await api(`/api/auth/doctors/${users.doctor3.id}/duty`, {
      method: 'PATCH',
      token: tokens.nurse1,
      body: { is_on_duty: true },
    });
    assert.equal(toggled.status, 200);
    assert.equal(toggled.json.doctor.is_on_duty, true);
  });
});

describe('Cases, RBAC & Full Workflow', () => {
  let workflowCaseId: number;
  let workflowTrackingCode: string;

  test('GET /api/cases returns seeded cases and stats', async () => {
    const res = await api('/api/cases', { token: tokens.nurse1 });
    assert.equal(res.status, 200);
    assert.equal(res.json.cases.length, 5);
    assert.equal(res.json.stats.total, 5);
    assert.equal(res.json.stats.submitted, 1);
  });

  test('DOCTOR cannot create cases (403)', async () => {
    const res = await api('/api/cases', {
      method: 'POST',
      token: tokens.doctor1,
      body: {
        police_doc_no: 'ตช 9999/01',
        police_station: 'สน.พญาไท',
        patient_name: 'นายทดสอบ สิทธิ์',
      },
    });
    assert.equal(res.status, 403);
  });

  test('Full workflow: SUBMITTED -> RECEIVED -> ASSIGNED -> IN_PROGRESS -> DOCTOR_DONE -> READY_FOR_PICKUP -> DELIVERED', async () => {
    // 1. POLICE creates case -> SUBMITTED
    const created = await api('/api/cases', {
      method: 'POST',
      token: tokens.police1,
      body: {
        police_doc_no: 'ตช 0015(บก.น.1)/2001',
        police_station: 'สน.พญาไท',
        patient_name: 'นายสมศักดิ์ ทดสอบระบบ',
        patient_hn: 'HN-9900112',
        case_type: 'ทำร้ายร่างกาย',
        priority: 'URGENT',
        description: 'ทดสอบขั้นตอนใบคดีครบวงจร',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.case.status, 'SUBMITTED');
    assert.match(created.json.case.tracking_code, /^CASE-\d{4}-\d{4}-[A-Z2-7]{4}$/);
    workflowCaseId = created.json.case.id;
    workflowTrackingCode = created.json.case.tracking_code;

    // Invalid jump: SUBMITTED -> DELIVERED must fail
    const badJump = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.nurse1,
      body: { to_status: 'DELIVERED' },
    });
    assert.equal(badJump.status, 400);

    // RBAC check: POLICE cannot mark RECEIVED
    const policeReceive = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.police1,
      body: { to_status: 'RECEIVED' },
    });
    assert.equal(policeReceive.status, 403);

    // 2. NURSE marks RECEIVED
    const received = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.nurse1,
      body: { to_status: 'RECEIVED', comment: 'ลงรับเอกสารเรียบร้อย' },
    });
    assert.equal(received.status, 200);
    assert.equal(received.json.case.status, 'RECEIVED');

    // 3. NURSE assigns to doctor1 -> ASSIGNED
    const assigned = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        to_status: 'ASSIGNED',
        assigned_doctor_id: users.doctor1.id,
        comment: 'มอบหมาย นพ.ธนกร',
      },
    });
    assert.equal(assigned.status, 200);
    assert.equal(assigned.json.case.status, 'ASSIGNED');
    assert.equal(assigned.json.case.assigned_doctor_id, users.doctor1.id);

    // RBAC check: doctor2 (not assigned) cannot start progress
    const wrongDoc = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.doctor2,
      body: { to_status: 'IN_PROGRESS' },
    });
    assert.equal(wrongDoc.status, 403);

    // 4. doctor1 starts -> IN_PROGRESS
    const inProgress = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.doctor1,
      body: { to_status: 'IN_PROGRESS', comment: 'เริ่มตรวจเวชระเบียน' },
    });
    assert.equal(inProgress.status, 200);
    assert.equal(inProgress.json.case.status, 'IN_PROGRESS');

    // 5. doctor1 completes -> DOCTOR_DONE
    const doctorDone = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.doctor1,
      body: {
        to_status: 'DOCTOR_DONE',
        doctor_summary: 'พบแผลฟกช้ำ ใช้เวลารักษา 5 วัน',
        comment: 'ลงนามเสร็จสิ้น',
      },
    });
    assert.equal(doctorDone.status, 200);
    assert.equal(doctorDone.json.case.status, 'DOCTOR_DONE');
    assert.equal(doctorDone.json.case.doctor_summary, 'พบแผลฟกช้ำ ใช้เวลารักษา 5 วัน');

    // 6. NURSE marks READY_FOR_PICKUP
    const ready = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.nurse1,
      body: { to_status: 'READY_FOR_PICKUP', comment: 'ประทับตราพร้อมรับ' },
    });
    assert.equal(ready.status, 200);
    assert.equal(ready.json.case.status, 'READY_FOR_PICKUP');

    // 7. NURSE marks DELIVERED
    const delivered = await api(`/api/cases/${workflowCaseId}/transition`, {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        to_status: 'DELIVERED',
        pickup_receiver_name: 'ด.ต. มานะ ใจซื่อ (สน.พญาไท)',
      },
    });
    assert.equal(delivered.status, 200);
    assert.equal(delivered.json.case.status, 'DELIVERED');
    assert.equal(delivered.json.case.pickup_receiver_name, 'ด.ต. มานะ ใจซื่อ (สน.พญาไท)');
    assert.ok(delivered.json.case.delivered_at);
    assert.equal(delivered.json.timeline.length, 7);
  });

  test('Public tracking PDPA masking hides patient_name, patient_hn, doctor_summary', async () => {
    const res = await api(`/api/track/${workflowTrackingCode}`);
    assert.equal(res.status, 200);
    assert.equal(res.json.case.tracking_code, workflowTrackingCode);
    assert.equal(res.json.case.status, 'DELIVERED');
    assert.equal(res.json.case.progress, 100);
    assert.ok(res.json.case.patient_initials.includes('***'));
    assert.equal('patient_name' in res.json.case, false);
    assert.equal('patient_hn' in res.json.case, false);
    assert.equal('patient_cid' in res.json.case, false);
    assert.equal('doctor_summary' in res.json.case, false);
    assert.equal(res.json.timeline.length, 7);

    const notFound = await api('/api/track/CASE-9999-9999');
    assert.equal(notFound.status, 404);
  });

  test('NEEDS_INFO loop: ASSIGNED -> NEEDS_INFO -> RECEIVED -> ASSIGNED', async () => {
    // NURSE creates walk-in case assigned directly to doctor2
    const created = await api('/api/cases', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        police_doc_no: 'ตช 0015(บก.น.1)/2002',
        police_station: 'สน.พญาไท',
        patient_name: 'นางสาววิไล ขอข้อมูลเพิ่ม',
        priority: 'HIGH',
        assigned_doctor_id: users.doctor2.id,
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.case.status, 'ASSIGNED');
    const cid = created.json.case.id;

    // doctor2 requests more info -> NEEDS_INFO
    const needsInfo = await api(`/api/cases/${cid}/transition`, {
      method: 'POST',
      token: tokens.doctor2,
      body: { to_status: 'NEEDS_INFO', comment: 'ขอสำเนาใบบันทึกประจำวันเพิ่มเติม' },
    });
    assert.equal(needsInfo.status, 200);
    assert.equal(needsInfo.json.case.status, 'NEEDS_INFO');

    // police1 replies with info -> RECEIVED
    const replied = await api(`/api/cases/${cid}/transition`, {
      method: 'POST',
      token: tokens.police1,
      body: { to_status: 'RECEIVED', comment: 'แนบสำเนาบันทึกประจำวันเรียบร้อยแล้ว' },
    });
    assert.equal(replied.status, 200);
    assert.equal(replied.json.case.status, 'RECEIVED');

    // nurse1 re-assigns to doctor2 -> ASSIGNED
    const reassigned = await api(`/api/cases/${cid}/transition`, {
      method: 'POST',
      token: tokens.nurse1,
      body: { to_status: 'ASSIGNED', assigned_doctor_id: users.doctor2.id },
    });
    assert.equal(reassigned.status, 200);
    assert.equal(reassigned.json.case.status, 'ASSIGNED');
  });

  test('POST /api/cases/:id/attachments uploads file successfully', async () => {
    const form = new FormData();
    form.append('file', new Blob(['dummy pdf content'], { type: 'application/pdf' }), 'referral.pdf');

    const res = await api(`/api/cases/${workflowCaseId}/attachments`, {
      method: 'POST',
      token: tokens.police1,
      formData: form,
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.attachment.original_name, 'referral.pdf');
    assert.match(res.json.attachment.url, /^\/uploads\//);
  });
});

describe('Notifications, SSE, Push, Settings & SLA Checker', () => {
  test('Notifications list, mark read, read-all, VAPID key, subscribe & test notification', async () => {
    const vapid = await api('/api/notifications/vapid-public-key');
    assert.equal(vapid.status, 200);
    assert.ok(typeof vapid.json.publicKey === 'string' && vapid.json.publicKey.length > 20);

    const sub = await api('/api/notifications/subscribe', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        endpoint: 'https://push.example.test/sub/1',
        keys: { p256dh: 'test-p256dh', auth: 'test-auth' },
      },
    });
    assert.equal(sub.status, 200);

    const testNotif = await api('/api/notifications/test', {
      method: 'POST',
      token: tokens.nurse1,
    });
    assert.equal(testNotif.status, 200);
    const notifId = testNotif.json.notification.id;

    const list = await api('/api/notifications', { token: tokens.nurse1 });
    assert.equal(list.status, 200);
    assert.ok(list.json.unread_count >= 1);

    const markOne = await api(`/api/notifications/${notifId}/read`, {
      method: 'PATCH',
      token: tokens.nurse1,
    });
    assert.equal(markOne.status, 200);
    assert.equal(markOne.json.notification.is_read, 1);

    const markAll = await api('/api/notifications/read-all', {
      method: 'PATCH',
      token: tokens.nurse1,
    });
    assert.equal(markAll.status, 200);
    assert.equal(markAll.json.unread_count, 0);
  });

  test('SSE stream connects with token and emits connected event', async () => {
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}/api/notifications/stream?token=${tokens.nurse1}`, {
      signal: controller.signal,
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/);

    const reader = res.body!.getReader();
    const { value } = await reader.read();
    const chunk = new TextDecoder().decode(value);
    assert.match(chunk, /event: connected/);
    controller.abort();
  });

  test('Settings GET & PUT with RBAC', async () => {
    const getRes = await api('/api/settings', { token: tokens.nurse1 });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json.settings.sla_urgent_hours, 4);

    const forbidden = await api('/api/settings', {
      method: 'PUT',
      token: tokens.police1,
      body: { sla_urgent_hours: 2 },
    });
    assert.equal(forbidden.status, 403);

    const putRes = await api('/api/settings', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { sla_urgent_hours: 3, sla_high_hours: 12 },
    });
    assert.equal(putRes.status, 200);
    assert.equal(putRes.json.settings.sla_urgent_hours, 3);
    assert.equal(putRes.json.settings.sla_high_hours, 12);
  });

  test('SLA checker notifies overdue case once without duplicating', async () => {
    const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
    await db.run(
      "UPDATE cases SET due_date = ?, sla_overdue_notified = 0 WHERE tracking_code = 'CASE-2026-0002'",
      pastIso
    );

    const first = await checkSlaAlerts();
    assert.equal(first.overdueCount, 1);

    // Running again immediately must not spam duplicate alerts
    const second = await checkSlaAlerts();
    assert.equal(second.overdueCount, 0);
  });

  test('GET /api/cron/sla enforces CRON_SECRET when set and runs SLA check', async () => {
    const prevSecret = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      const openRes = await api('/api/cron/sla');
      assert.equal(openRes.status, 200);
      assert.equal(openRes.json.ok, true);
      assert.equal(typeof openRes.json.overdueCount, 'number');

      process.env.CRON_SECRET = 'test-cron-secret-123';
      const unauthRes = await api('/api/cron/sla');
      assert.equal(unauthRes.status, 401);

      const wrongRes = await api('/api/cron/sla', { token: 'wrong-secret' });
      assert.equal(wrongRes.status, 401);

      const okRes = await api('/api/cron/sla', { token: 'test-cron-secret-123' });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.json.ok, true);
    } finally {
      if (prevSecret === undefined) {
        delete process.env.CRON_SECRET;
      } else {
        process.env.CRON_SECRET = prevSecret;
      }
    }
  });
});

describe('User Management API (/api/users)', () => {
  let newPoliceId: number;
  let newNurseId: number;
  let newDoctorId: number;

  test('RBAC: POLICE and DOCTOR cannot list or create users (403)', async () => {
    const policeList = await api('/api/users', { token: tokens.police1 });
    assert.equal(policeList.status, 403);

    const docList = await api('/api/users', { token: tokens.doctor1 });
    assert.equal(docList.status, 403);

    const policeCreate = await api('/api/users', {
      method: 'POST',
      token: tokens.police1,
      body: {
        username: 'unauth_user',
        password: 'password123',
        full_name: 'ไม่ควรสร้างได้',
        role: 'POLICE',
        department_or_station: 'สภ.เจาะไอร้อง',
      },
    });
    assert.equal(policeCreate.status, 403);
  });

  test('NURSE can create Police, Nurse, and Doctor users, rejects duplicate username (409)', async () => {
    const createPolice = await api('/api/users', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        username: 'police_choairong',
        password: 'password123',
        full_name: 'ร.ต.อ. พิทักษ์ เจาะไอร้อง',
        role: 'POLICE',
        department_or_station: 'สภ.เจาะไอร้อง',
        phone: '081-999-0001',
      },
    });
    assert.equal(createPolice.status, 201);
    assert.equal(createPolice.json.user.username, 'police_choairong');
    assert.equal(createPolice.json.user.role, 'POLICE');
    assert.equal(createPolice.json.user.department, 'สภ.เจาะไอร้อง');
    assert.equal('password_hash' in createPolice.json.user, false);
    newPoliceId = createPolice.json.user.id;

    const createNurse = await api('/api/users', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        username: 'nurse_choairong',
        password: 'password123',
        full_name: 'พว. สุดารัตน์ รพ.เจาะไอร้อง',
        role: 'NURSE',
        department_or_station: 'ห้องฉุกเฉิน รพ.เจาะไอร้อง',
        phone: '073-591-111',
        is_on_duty: true,
      },
    });
    assert.equal(createNurse.status, 201);
    assert.equal(createNurse.json.user.role, 'NURSE');
    assert.equal(createNurse.json.user.is_on_duty, true);
    newNurseId = createNurse.json.user.id;

    const createDoctor = await api('/api/users', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        username: 'doctor_choairong',
        password: 'password123',
        full_name: 'นพ. สมเกียรติ เวชกรรม',
        role: 'DOCTOR',
        department_or_station: 'แพทย์เวรนิติเวช รพ.เจาะไอร้อง',
        phone: '089-888-7777',
        is_on_duty: true,
      },
    });
    assert.equal(createDoctor.status, 201);
    assert.equal(createDoctor.json.user.role, 'DOCTOR');
    assert.equal(createDoctor.json.user.is_on_duty, true);
    newDoctorId = createDoctor.json.user.id;

    // Duplicate username must fail with 409
    const dup = await api('/api/users', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        username: 'police_choairong',
        password: 'password123',
        full_name: 'ชื่อซ้ำ',
        role: 'POLICE',
        department_or_station: 'สภ.เจาะไอร้อง',
      },
    });
    assert.equal(dup.status, 409);
  });

  test('GET /api/users lists users with role/search filters and active_case_count', async () => {
    const allRes = await api('/api/users', { token: tokens.nurse1 });
    assert.equal(allRes.status, 200);
    assert.ok(allRes.json.users.length >= 8);
    for (const u of allRes.json.users) {
      assert.equal('password_hash' in u, false);
      assert.equal(typeof u.active_case_count, 'number');
    }

    const policeOnly = await api('/api/users?role=POLICE', { token: tokens.nurse1 });
    assert.equal(policeOnly.status, 200);
    assert.ok(policeOnly.json.users.length >= 2);
    assert.ok(policeOnly.json.users.every((u: { role: string }) => u.role === 'POLICE'));

    const searchRes = await api('/api/users?search=เจาะไอร้อง', { token: tokens.nurse1 });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json.users.length, 3);
  });

  test('PATCH /api/users/:id updates user profile/password and login works with new password', async () => {
    const updated = await api(`/api/users/${newPoliceId}`, {
      method: 'PATCH',
      token: tokens.nurse1,
      body: {
        full_name: 'พ.ต.ท. พิทักษ์ เจาะไอร้อง',
        department_or_station: 'สภ.เจาะไอร้อง (งานสอบสวน)',
        phone: '081-999-8888',
        password: 'newpassword456',
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.user.full_name, 'พ.ต.ท. พิทักษ์ เจาะไอร้อง');
    assert.equal(updated.json.user.department, 'สภ.เจาะไอร้อง (งานสอบสวน)');
    assert.equal(updated.json.user.phone, '081-999-8888');

    // Old password should fail
    const oldLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'police_choairong', password: 'password123' },
    });
    assert.equal(oldLogin.status, 401);

    // New password should succeed
    const newLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'police_choairong', password: 'newpassword456' },
    });
    assert.equal(newLogin.status, 200);
    assert.equal(newLogin.json.user.username, 'police_choairong');
    assert.equal(newLogin.json.user.role, 'POLICE');
  });

  test('DELETE /api/users/:id disallows self-delete and referenced users, deletes unreferenced user', async () => {
    // Disallow deleting self
    const selfDel = await api(`/api/users/${users.nurse1.id}`, {
      method: 'DELETE',
      token: tokens.nurse1,
    });
    assert.equal(selfDel.status, 400);

    // Disallow deleting user referenced in cases (police1)
    const refDel = await api(`/api/users/${users.police1.id}`, {
      method: 'DELETE',
      token: tokens.nurse1,
    });
    assert.equal(refDel.status, 400);

    // Delete unreferenced users created in test
    for (const uid of [newPoliceId, newNurseId, newDoctorId]) {
      const del = await api(`/api/users/${uid}`, {
        method: 'DELETE',
        token: tokens.nurse1,
      });
      assert.equal(del.status, 200);
      assert.equal(del.json.ok, true);
    }
  });
});

describe('Police Case Expedite / Nudge API (POST /api/cases/:id/expedite)', () => {
  test('Validates reason, RBAC, and disallows expediting DELIVERED case', async () => {
    // Get CASE-2026-0002 (ASSIGNED to doctor1, priority HIGH, created by police1)
    const caseRes = await api('/api/cases/CASE-2026-0002', { token: tokens.police1 });
    assert.equal(caseRes.status, 200);
    const caseId = caseRes.json.case.id;

    // Empty reason -> 400
    const emptyReason = await api(`/api/cases/${caseId}/expedite`, {
      method: 'POST',
      token: tokens.police1,
      body: { reason: '   ' },
    });
    assert.equal(emptyReason.status, 400);

    // DOCTOR cannot expedite -> 403
    const docExpedite = await api(`/api/cases/${caseId}/expedite`, {
      method: 'POST',
      token: tokens.doctor1,
      body: { reason: 'ทดสอบสิทธิ์' },
    });
    assert.equal(docExpedite.status, 403);

    // Delivered case cannot be expedited -> 400
    const allCases = await api('/api/cases?status=DELIVERED', { token: tokens.nurse1 });
    assert.ok(allCases.json.cases.length >= 1);
    const deliveredId = allCases.json.cases[0].id;
    const expDelivered = await api(`/api/cases/${deliveredId}/expedite`, {
      method: 'POST',
      token: tokens.police1,
      body: { reason: 'เร่งรัดคดีที่ส่งมอบแล้ว' },
    });
    assert.equal(expDelivered.status, 400);
  });

  test('POST /api/cases/:id/expedite increments expedite_count, upgrades priority to URGENT, records timeline, and notifies doctor + nurse', async () => {
    const beforeCase = await api('/api/cases/CASE-2026-0002', { token: tokens.police1 });
    assert.equal(beforeCase.status, 200);
    const caseId = beforeCase.json.case.id;
    assert.equal(beforeCase.json.case.expedite_count, 0);
    assert.equal(beforeCase.json.case.priority, 'HIGH');

    const reason = 'ผู้ต้องหาฝากขังใกล้ครบกำหนด ต้องการใบความเห็นแพทย์ด่วน';
    const res = await api(`/api/cases/${caseId}/expedite`, {
      method: 'POST',
      token: tokens.police1,
      body: { reason, upgrade_priority: true },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json.case.expedite_count, 1);
    assert.ok(res.json.case.last_expedited_at);
    assert.equal(res.json.case.priority, 'URGENT');

    // Verify timeline contains [เร่งรัดใบคดี] comment
    const lastTimeline = res.json.timeline[res.json.timeline.length - 1];
    assert.equal(lastTimeline.from_status, 'ASSIGNED');
    assert.equal(lastTimeline.to_status, 'ASSIGNED');
    assert.equal(lastTimeline.comment, `[เร่งรัดใบคดี] ${reason}`);

    // Verify GET /api/cases includes expedite_count and last_expedited_at
    const listRes = await api('/api/cases?mine=true', { token: tokens.police1 });
    assert.equal(listRes.status, 200);
    const listedCase = listRes.json.cases.find((c: { id: number }) => c.id === caseId);
    assert.ok(listedCase);
    assert.equal(listedCase.expedite_count, 1);
    assert.ok(listedCase.last_expedited_at);

    // Verify assigned doctor (doctor1) received EXPEDITE notification
    const docNotifs = await api('/api/notifications', { token: tokens.doctor1 });
    assert.equal(docNotifs.status, 200);
    const docExpediteNotif = docNotifs.json.notifications.find(
      (n: { type: string; case_id: number }) => n.type === 'EXPEDITE' && n.case_id === caseId
    );
    assert.ok(docExpediteNotif, 'Assigned doctor should receive EXPEDITE notification');
    assert.match(docExpediteNotif.title, /🚨 เร่งรัดใบคดี CASE-2026-0002/);
    assert.match(docExpediteNotif.message, /ผู้ต้องหาฝากขังใกล้ครบกำหนด/);

    // Verify nurse1 received EXPEDITE notification
    const nurseNotifs = await api('/api/notifications', { token: tokens.nurse1 });
    assert.equal(nurseNotifs.status, 200);
    const nurseExpediteNotif = nurseNotifs.json.notifications.find(
      (n: { type: string; case_id: number }) => n.type === 'EXPEDITE' && n.case_id === caseId
    );
    assert.ok(nurseExpediteNotif, 'Nurse should receive EXPEDITE notification');
    assert.match(nurseExpediteNotif.title, /🚨 เร่งรัดใบคดี CASE-2026-0002/);
  });
});

describe('Role & User Permission System (/api/permissions)', () => {
  test('GET /api/permissions returns all 12 definitions, default role_permissions, and my_permissions', async () => {
    const res = await api('/api/permissions', { token: tokens.nurse1 });
    assert.equal(res.status, 200);
    assert.equal(res.json.definitions.length, 12);

    const keys = res.json.definitions.map((d: { key: string }) => d.key);
    for (const expectedKey of [
      'case.view_all',
      'case.create',
      'case.receive',
      'case.assign_doctor',
      'case.write_opinion',
      'case.request_info',
      'case.ready_deliver',
      'case.expedite',
      'duty.manage',
      'users.manage',
      'settings.manage',
      'audit.view',
    ]) {
      assert.ok(keys.includes(expectedKey), `Missing permission definition: ${expectedKey}`);
    }

    assert.equal(res.json.role_permissions.POLICE['case.create'], true);
    assert.equal(res.json.role_permissions.POLICE['case.expedite'], true);
    assert.equal(res.json.role_permissions.POLICE['case.view_all'], false);
    assert.equal(res.json.role_permissions.NURSE['settings.manage'], true);
    assert.equal(res.json.role_permissions.DOCTOR['case.write_opinion'], true);
    assert.equal(res.json.role_permissions.DOCTOR['case.create'], false);
    assert.equal(res.json.role_permissions.ADMIN['settings.manage'], true);

    assert.ok(Array.isArray(res.json.my_permissions));
    assert.ok(res.json.my_permissions.includes('settings.manage'));
    assert.ok(res.json.my_permissions.includes('users.manage'));

    // Also verify login and /me include permissions & custom_permissions
    const meRes = await api('/api/auth/me', { token: tokens.police1 });
    assert.equal(meRes.status, 200);
    assert.ok(Array.isArray(meRes.json.user.permissions));
    assert.ok(meRes.json.user.permissions.includes('case.expedite'));
    assert.equal(meRes.json.user.custom_permissions, null);
  });

  test('PUT /api/permissions/roles/POLICE dynamically revokes and restores case.expedite, and enforces ADMIN safety guard', async () => {
    // Unauthorized role cannot update role permissions
    const unauth = await api('/api/permissions/roles/POLICE', {
      method: 'PUT',
      token: tokens.police1,
      body: { permissions: { 'case.expedite': false } },
    });
    assert.equal(unauth.status, 403);

    const caseRes = await api('/api/cases/CASE-2026-0002', { token: tokens.police1 });
    assert.equal(caseRes.status, 200);
    const caseId = caseRes.json.case.id;

    // Revoke case.expedite from POLICE
    const revokeRes = await api('/api/permissions/roles/POLICE', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { permissions: { 'case.expedite': false } },
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.json.role, 'POLICE');
    assert.equal(revokeRes.json.permissions['case.expedite'], false);
    assert.equal(revokeRes.json.role_permissions.POLICE['case.expedite'], false);

    // police1 can no longer expedite -> 403
    const deniedExp = await api(`/api/cases/${caseId}/expedite`, {
      method: 'POST',
      token: tokens.police1,
      body: { reason: 'ทดสอบเมื่อถูกปิดสิทธิ์เร่งรัด' },
    });
    assert.equal(deniedExp.status, 403);

    // Restore case.expedite for POLICE
    const restoreRes = await api('/api/permissions/roles/POLICE', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { permissions: { 'case.expedite': true } },
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.json.permissions['case.expedite'], true);

    // police1 can expedite again -> 200
    const allowedExp = await api(`/api/cases/${caseId}/expedite`, {
      method: 'POST',
      token: tokens.police1,
      body: { reason: 'ทดสอบเมื่อเปิดสิทธิ์เร่งรัดกลับคืน' },
    });
    assert.equal(allowedExp.status, 200);

    // Safety guard: ADMIN always keeps settings.manage = true
    const adminGuard = await api('/api/permissions/roles/ADMIN', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { permissions: { 'settings.manage': false } },
    });
    assert.equal(adminGuard.status, 200);
    assert.equal(adminGuard.json.permissions['settings.manage'], true);
  });

  test('Per-user custom_permissions override via PATCH /api/users/:id reflects in GET /api/auth/me and enforces access', async () => {
    // Grant case.expedite to doctor1 via custom_permissions and revoke duty.manage
    const patchRes = await api(`/api/users/${users.doctor1.id}`, {
      method: 'PATCH',
      token: tokens.nurse1,
      body: {
        custom_permissions: {
          'case.expedite': true,
          'duty.manage': false,
        },
      },
    });
    assert.equal(patchRes.status, 200);
    assert.deepEqual(patchRes.json.user.custom_permissions, {
      'case.expedite': true,
      'duty.manage': false,
    });
    assert.ok(patchRes.json.user.permissions.includes('case.expedite'));
    assert.equal(patchRes.json.user.permissions.includes('duty.manage'), false);

    // Verify GET /api/auth/me for doctor1 reflects the overrides
    const meRes = await api('/api/auth/me', { token: tokens.doctor1 });
    assert.equal(meRes.status, 200);
    assert.deepEqual(meRes.json.user.custom_permissions, {
      'case.expedite': true,
      'duty.manage': false,
    });
    assert.ok(meRes.json.user.permissions.includes('case.expedite'));
    assert.equal(meRes.json.user.permissions.includes('duty.manage'), false);

    // doctor1 cannot toggle own duty while duty.manage override is false -> 403
    const deniedDuty = await api(`/api/auth/doctors/${users.doctor1.id}/duty`, {
      method: 'PATCH',
      token: tokens.doctor1,
      body: { is_on_duty: false },
    });
    assert.equal(deniedDuty.status, 403);

    // Clear custom_permissions override back to null
    const clearRes = await api(`/api/users/${users.doctor1.id}`, {
      method: 'PATCH',
      token: tokens.nurse1,
      body: { custom_permissions: null },
    });
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.json.user.custom_permissions, null);
    assert.equal(clearRes.json.user.permissions.includes('case.expedite'), false);
    assert.ok(clearRes.json.user.permissions.includes('duty.manage'));
  });

  test('POST /api/permissions/reset restores default role permissions', async () => {
    // Modify POLICE permissions first
    const mod = await api('/api/permissions/roles/POLICE', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { permissions: { 'case.expedite': false, 'case.view_all': true } },
    });
    assert.equal(mod.status, 200);
    assert.equal(mod.json.permissions['case.expedite'], false);
    assert.equal(mod.json.permissions['case.view_all'], true);

    // Reset all roles to defaults
    const resetRes = await api('/api/permissions/reset', {
      method: 'POST',
      token: tokens.nurse1,
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json.role_permissions.POLICE['case.expedite'], true);
    assert.equal(resetRes.json.role_permissions.POLICE['case.view_all'], false);
    assert.equal(resetRes.json.role_permissions.NURSE['settings.manage'], true);
    assert.equal(resetRes.json.role_permissions.ADMIN['settings.manage'], true);
  });
});

describe('Security & Governance Controls', () => {
  test('JWT_SECRET fail-fast throws in production when unset', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      assert.throws(() => getJwtSecret(), /JWT_SECRET/);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });

  test('GET /api/auth/demo-accounts returns 404 in production', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const res = await api('/api/auth/demo-accounts');
      assert.equal(res.status, 404);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });

  test('POST /api/auth/login throttles after 10 failed attempts (429)', async () => {
    resetLoginThrottle();
    try {
      for (let i = 0; i < 10; i++) {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: { username: 'doctor3', password: 'wrong-password' },
        });
        assert.equal(res.status, 401);
      }
      const throttled = await api('/api/auth/login', {
        method: 'POST',
        body: { username: 'doctor3', password: 'wrong-password' },
      });
      assert.equal(throttled.status, 429);
    } finally {
      resetLoginThrottle();
    }
  });

  test('PATCH /api/auth/change-password validates, updates password, and writes audit_log', async () => {
    const badCurrent = await api('/api/auth/change-password', {
      method: 'PATCH',
      token: tokens.doctor3,
      body: { current_password: 'wrong', new_password: 'newpass123' },
    });
    assert.equal(badCurrent.status, 401);

    const shortNew = await api('/api/auth/change-password', {
      method: 'PATCH',
      token: tokens.doctor3,
      body: { current_password: '123456', new_password: '123' },
    });
    assert.equal(shortNew.status, 400);

    const ok = await api('/api/auth/change-password', {
      method: 'PATCH',
      token: tokens.doctor3,
      body: { current_password: '123456', new_password: 'newpass123' },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.ok, true);

    const loginNew = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'doctor3', password: 'newpass123' },
    });
    assert.equal(loginNew.status, 200);

    const audit = await db.get<{ action: string; username: string }>(
      "SELECT action, username FROM audit_log WHERE username = 'doctor3' AND action = 'PASSWORD_CHANGED' ORDER BY id DESC LIMIT 1"
    );
    assert.ok(audit);
    assert.equal(audit.action, 'PASSWORD_CHANGED');

    // Restore original password
    const restore = await api('/api/auth/change-password', {
      method: 'PATCH',
      token: loginNew.json.token,
      body: { current_password: 'newpass123', new_password: '123456' },
    });
    assert.equal(restore.status, 200);
  });

  test('POST /api/cases/:id/attachments rejects disallowed file types with 400', async () => {
    const form = new FormData();
    form.append('file', new Blob(['malicious'], { type: 'text/plain' }), 'script.txt');
    const res = await api('/api/cases/1/attachments', {
      method: 'POST',
      token: tokens.police1,
      formData: form,
    });
    assert.equal(res.status, 400);
  });

  test('POST /api/cases generates randomized tracking code CASE-YYYY-NNNN-XXXX', async () => {
    const created = await api('/api/cases', {
      method: 'POST',
      token: tokens.police1,
      body: {
        police_doc_no: 'ตช 0015/9999',
        police_station: 'สน.พญาไท',
        officer_name: 'ร.ต.อ. ทดสอบ',
        patient_name: 'นายทดสอบ รหัสคดี',
        priority: 'NORMAL',
      },
    });
    assert.equal(created.status, 201);
    assert.match(created.json.case.tracking_code, /^CASE-\d{4}-\d{4}-[A-Z2-7]{4}$/);
  });

  test('GET /api/audit-logs enforces audit.view permission (NURSE & ADMIN allowed by default, POLICE/DOCTOR denied) and supports filtering', async () => {
    // Roles without audit.view must be rejected with 403
    for (const roleUser of ['police1', 'doctor1']) {
      const denied = await api('/api/audit-logs', { token: tokens[roleUser] });
      assert.equal(denied.status, 403, `${roleUser} should not access audit-logs`);
    }

    // NURSE has audit.view by default
    const nurseAllowed = await api('/api/audit-logs?limit=10', { token: tokens.nurse1 });
    assert.equal(nurseAllowed.status, 200);
    assert.ok(Array.isArray(nurseAllowed.json.logs));

    // Dynamically revoking audit.view from NURSE blocks access with 403, then restore
    const revokeNurse = await api('/api/permissions/roles/NURSE', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { permissions: { 'audit.view': false } },
    });
    assert.equal(revokeNurse.status, 200);
    const nurseDenied = await api('/api/audit-logs?limit=10', { token: tokens.nurse1 });
    assert.equal(nurseDenied.status, 403);
    const restoreNurse = await api('/api/permissions/roles/NURSE', {
      method: 'PUT',
      token: tokens.nurse1,
      body: { permissions: { 'audit.view': true } },
    });
    assert.equal(restoreNurse.status, 200);

    // Seed a temporary ADMIN user directly in DB (non-ADMIN cannot create ADMIN via API)
    const adminHash = bcrypt.hashSync('adminpassword', 10);
    await db.run(
      `INSERT INTO users (username, password_hash, full_name, role, department, phone, is_on_duty)
       VALUES (?, ?, ?, 'ADMIN', ?, '', 0)`,
      'admin_audit_test',
      adminHash,
      'ผู้ดูแลระบบ ทดสอบ',
      'ศูนย์คอมพิวเตอร์'
    );

    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin_audit_test', password: 'adminpassword' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.json.token;

    // Admin can list audit logs
    const res = await api('/api/audit-logs?limit=20', { token: adminToken });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json.logs));
    assert.ok(res.json.total >= 1);
    assert.ok(res.json.actions.includes('PASSWORD_CHANGED'));
    assert.ok(res.json.actions.includes('USER_CREATED'));

    // Filter by action
    const filtered = await api('/api/audit-logs?action=PASSWORD_CHANGED&search=doctor3', {
      token: adminToken,
    });
    assert.equal(filtered.status, 200);
    assert.ok(filtered.json.logs.length >= 1);
    for (const entry of filtered.json.logs) {
      assert.equal(entry.action, 'PASSWORD_CHANGED');
    }
  });

  test('Persistent login throttle survives in-memory Map reset (serverless cold start)', async () => {
    resetLoginThrottle();
    const targetUser = 'serverless_throttle_user';
    try {
      for (let i = 0; i < 10; i++) {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: { username: targetUser, password: 'wrong-password' },
        });
        assert.equal(res.status, 401);
      }
      // Simulate cold start wiping in-memory throttle Map
      clearInMemoryLoginThrottle();

      const throttled = await api('/api/auth/login', {
        method: 'POST',
        body: { username: targetUser, password: 'wrong-password' },
      });
      assert.equal(throttled.status, 429);
    } finally {
      resetLoginThrottle();
    }
  });

  test('GET /api/cases/export enforces RBAC, returns UTF-8 BOM CSV, prevents formula injection, and writes CASE_EXPORT audit log', async () => {
    // POLICE (no case.view_all) gets 403
    const denied = await fetch(`${baseUrl}/api/cases/export`, {
      headers: { Authorization: `Bearer ${tokens.police1}` },
    });
    assert.equal(denied.status, 403);

    // Create a case with a formula-like patient name to verify CSV injection neutralization
    const created = await api('/api/cases', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        police_doc_no: 'ตช 0099/CSV',
        police_station: 'สภ.เจาะไอร้อง',
        officer_name: 'ร.ต.อ. ส่งออก',
        patient_name: '=CMD|calc',
        priority: 'NORMAL',
      },
    });
    assert.equal(created.status, 201);
    const createdCode = created.json.case.tracking_code;

    const exportRes = await fetch(
      `${baseUrl}/api/cases/export?search=${encodeURIComponent(createdCode)}`,
      { headers: { Authorization: `Bearer ${tokens.nurse1}` } }
    );
    assert.equal(exportRes.status, 200);
    assert.match(exportRes.headers.get('content-type') || '', /text\/csv/i);
    assert.match(exportRes.headers.get('content-disposition') || '', /case-register-\d{4}-\d{2}-\d{2}\.csv/);

    const rawBytes = new Uint8Array(await exportRes.arrayBuffer());
    assert.equal(rawBytes[0], 0xef, 'CSV should begin with UTF-8 BOM byte 0xEF');
    assert.equal(rawBytes[1], 0xbb, 'CSV should begin with UTF-8 BOM byte 0xBB');
    assert.equal(rawBytes[2], 0xbf, 'CSV should begin with UTF-8 BOM byte 0xBF');
    const csvText = Buffer.from(rawBytes).toString('utf8');
    assert.ok(csvText.includes('รหัสติดตาม,เลขหนังสือนำส่ง,สน./สภ.'));
    assert.ok(csvText.includes(createdCode));
    assert.ok(csvText.includes("'=CMD|calc"), 'Formula cell must be neutralized with leading quote');

    // Verify CASE_CREATE and CASE_EXPORT exist in audit_log
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin_audit_test', password: 'adminpassword' },
    });
    const adminToken = adminLogin.json.token;

    const auditRes = await api('/api/audit-logs?limit=50', { token: adminToken });
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.json.actions.includes('CASE_CREATE'), 'audit_log should include CASE_CREATE');
    assert.ok(auditRes.json.actions.includes('CASE_EXPORT'), 'audit_log should include CASE_EXPORT');
  });

  test('Privilege escalation guard: NURSE cannot create, promote to, edit, or delete ADMIN accounts (403)', async () => {
    const createDenied = await api('/api/users', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        username: 'escalated_admin',
        password: 'password123',
        full_name: 'แอดมินเถื่อน',
        role: 'ADMIN',
        department_or_station: 'IT',
      },
    });
    assert.equal(createDenied.status, 403);

    const adminRow = await db.get<{ id: number }>(
      "SELECT id FROM users WHERE username = 'admin_audit_test'"
    );
    assert.ok(adminRow?.id);

    const editAdminDenied = await api(`/api/users/${adminRow.id}`, {
      method: 'PATCH',
      token: tokens.nurse1,
      body: { password: 'hackedpassword' },
    });
    assert.equal(editAdminDenied.status, 403);

    const deleteAdminDenied = await api(`/api/users/${adminRow.id}`, {
      method: 'DELETE',
      token: tokens.nurse1,
    });
    assert.equal(deleteAdminDenied.status, 403);

    const promoteDenied = await api('/api/users/1', {
      method: 'PATCH',
      token: tokens.nurse1,
      body: { role: 'ADMIN' },
    });
    assert.equal(promoteDenied.status, 403);
  });

  test('IDOR protection: DOCTOR cannot view, upload to, or download attachments of another doctor case (403)', async () => {
    const doc1Row = await db.get<{ id: number }>("SELECT id FROM users WHERE username = 'doctor1'");
    assert.ok(doc1Row?.id);

    const created = await api('/api/cases', {
      method: 'POST',
      token: tokens.nurse1,
      body: {
        police_doc_no: 'ตช IDOR-001',
        police_station: 'สภ.เจาะไอร้อง',
        officer_name: 'ร.ต.อ. พิทักษ์',
        patient_name: 'นายความลับ ผู้ป่วย',
        priority: 'NORMAL',
        assigned_doctor_id: doc1Row.id,
      },
    });
    assert.equal(created.status, 201);
    const caseId = created.json.case.id;

    const form = new FormData();
    form.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'secret-doc.pdf');
    const upRes = await api(`/api/cases/${caseId}/attachments`, {
      method: 'POST',
      token: tokens.nurse1,
      formData: form,
    });
    assert.equal(upRes.status, 201);
    const attId = upRes.json.attachment.id;

    // doctor2 (not assigned) must get 403 on view, upload, and download
    const doc2View = await api(`/api/cases/${caseId}`, { token: tokens.doctor2 });
    assert.equal(doc2View.status, 403);

    const doc2UploadForm = new FormData();
    doc2UploadForm.append(
      'file',
      new Blob(['%PDF-1.4 rogue'], { type: 'application/pdf' }),
      'rogue.pdf'
    );
    const doc2Upload = await api(`/api/cases/${caseId}/attachments`, {
      method: 'POST',
      token: tokens.doctor2,
      formData: doc2UploadForm,
    });
    assert.equal(doc2Upload.status, 403);

    const doc2Download = await fetch(`${baseUrl}/api/cases/${caseId}/attachments/${attId}`, {
      headers: { Authorization: `Bearer ${tokens.doctor2}` },
    });
    assert.equal(doc2Download.status, 403);

    // Unauthenticated download must get 401
    const unauthDownload = await fetch(`${baseUrl}/api/cases/${caseId}/attachments/${attId}`);
    assert.equal(unauthDownload.status, 401);

    // Assigned doctor1 CAN view and download (200)
    const doc1View = await api(`/api/cases/${caseId}`, { token: tokens.doctor1 });
    assert.equal(doc1View.status, 200);
    const doc1Download = await fetch(`${baseUrl}/api/cases/${caseId}/attachments/${attId}`, {
      headers: { Authorization: `Bearer ${tokens.doctor1}` },
    });
    assert.equal(doc1Download.status, 200);
    assert.equal(await doc1Download.text(), '%PDF-1.4 test');
  });

  test('Settings masks line_channel_access_token, preserves secret on masked resubmit, and blocks SSRF webhook URLs', async () => {
    // Save real secret token & valid HTTPS webhook
    const saveRes = await api('/api/settings', {
      method: 'PUT',
      token: tokens.nurse1,
      body: {
        line_channel_access_token: 'super-secret-line-token-9876',
        webhook_url: 'https://hooks.example.com/notify',
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.json.settings.line_channel_access_token, '••••••••9876');
    assert.equal(saveRes.json.settings.line_channel_access_token_set, true);

    // Resubmitting masked token preserves original secret in DB
    const resubmitRes = await api('/api/settings', {
      method: 'PUT',
      token: tokens.nurse1,
      body: {
        line_channel_access_token: '••••••••9876',
        sla_normal_hours: 72,
      },
    });
    assert.equal(resubmitRes.status, 200);
    assert.equal(resubmitRes.json.settings.line_channel_access_token, '••••••••9876');
    const rawRow = await db.get<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'line_channel_access_token'"
    );
    assert.equal(rawRow?.value, 'super-secret-line-token-9876');

    // SSRF URLs must be rejected with 400
    for (const badUrl of [
      'http://127.0.0.1:3001/api/health',
      'http://localhost/internal',
      'http://169.254.169.254/latest/meta-data/',
      'http://192.168.1.1/admin',
      'javascript:alert(1)',
    ]) {
      const ssrfRes = await api('/api/settings', {
        method: 'PUT',
        token: tokens.nurse1,
        body: { webhook_url: badUrl },
      });
      assert.equal(ssrfRes.status, 400, `Expected 400 for SSRF URL: ${badUrl}`);
    }
  });

  test('HTTP security headers are set on responses and /api/cron/sla fails closed in production without CRON_SECRET', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(healthRes.headers.get('permissions-policy') || '', /camera=\(self\)/);

    const prevEnv = process.env.NODE_ENV;
    const prevCron = process.env.CRON_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.CRON_SECRET;
      const cronRes = await fetch(`${baseUrl}/api/cron/sla`);
      assert.equal(cronRes.status, 503);
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevCron === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevCron;
    }
  });

  test('Google Drive OAuth2 storage uploads multipart, returns gdrive:// URL, and reads private bytes back', async () => {
    const prevFolder = process.env.GOOGLE_DRIVE_FOLDER_ID;
    const prevClientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
    const prevClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    const prevRefresh = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
    const origFetch = globalThis.fetch;

    try {
      process.env.GOOGLE_DRIVE_FOLDER_ID = 'folder_choairong_123';
      process.env.GOOGLE_OAUTH_CLIENT_ID = 'client_id_test';
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'client_secret_test';
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN = 'refresh_token_test';
      resetGoogleTokenCache();

      assert.equal(getStorageProviderName(), 'google-drive');

      const seenUrls: string[] = [];
      let uploadedAuth = '';
      let uploadedBodyStr = '';

      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        seenUrls.push(url);

        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'mock_access_tok', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
          const headers = (init?.headers || {}) as Record<string, string>;
          uploadedAuth = headers.Authorization || '';
          uploadedBodyStr = Buffer.isBuffer(init?.body) ? init.body.toString('utf8') : String(init?.body || '');
          return new Response(JSON.stringify({ id: 'gdrive_file_999', name: 'case-42_scan.pdf' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://www.googleapis.com/drive/v3/files/gdrive_file_999?alt=media') {
          return new Response(Buffer.from('%PDF-1.7-GDRIVE-PRIVATE'), {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' },
          });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      const fakeFile = {
        originalname: 'scan.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7-GDRIVE-PRIVATE'),
        size: 23,
      } as Express.Multer.File;

      const saved = await saveUploadedFile(fakeFile, 42);
      assert.equal(saved.url, 'gdrive://gdrive_file_999');
      assert.equal(uploadedAuth, 'Bearer mock_access_tok');
      assert.ok(uploadedBodyStr.includes('"folder_choairong_123"'));
      assert.ok(uploadedBodyStr.includes('case-42_scan.pdf'));

      const readBack = await readStoredFile({
        filename: saved.filename,
        url: saved.url,
        mime_type: 'application/pdf',
      });
      assert.equal(readBack.contentType, 'application/pdf');
      assert.equal(readBack.buffer.toString('utf8'), '%PDF-1.7-GDRIVE-PRIVATE');
      // Token should have been cached so oauth2 token endpoint was only called once
      assert.equal(
        seenUrls.filter((u) => u === 'https://oauth2.googleapis.com/token').length,
        1
      );
    } finally {
      globalThis.fetch = origFetch;
      resetGoogleTokenCache();
      if (prevFolder === undefined) delete process.env.GOOGLE_DRIVE_FOLDER_ID;
      else process.env.GOOGLE_DRIVE_FOLDER_ID = prevFolder;
      if (prevClientId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
      else process.env.GOOGLE_OAUTH_CLIENT_ID = prevClientId;
      if (prevClientSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
      else process.env.GOOGLE_OAUTH_CLIENT_SECRET = prevClientSecret;
      if (prevRefresh === undefined) delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
      else process.env.GOOGLE_OAUTH_REFRESH_TOKEN = prevRefresh;
    }
  });

  test('Audit log records client IP address (including X-Forwarded-For) and supports searching by IP', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.150.10.25, 10.0.0.1',
      },
      body: JSON.stringify({ username: 'nurse1', password: '123456' }),
    });
    assert.equal(loginRes.status, 200);

    const searchRes = await api('/api/audit-logs?search=203.150.10.25', {
      token: tokens.nurse1,
    });
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.json.logs.length >= 1, 'Should find audit log entry by IP address');
    assert.equal(searchRes.json.logs[0].ip_address, '203.150.10.25');
    assert.equal(searchRes.json.logs[0].action, 'LOGIN_SUCCESS');
  });
});
