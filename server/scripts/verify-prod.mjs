/**
 * Non-destructive production smoke verification for Case Tracking Register PWA.
 *
 * Usage:
 *   npm run verify:prod
 *   PROD_URL=https://case-tracking-register.vercel.app npm run verify:prod
 *   PROD_ADMIN_USERNAME=admin PROD_ADMIN_PASSWORD=... npm run verify:prod
 *
 * Never prints secrets or modifies production data.
 */

const BASE_URL = (process.env.PROD_URL || 'https://case-tracking-register.vercel.app').replace(
  /\/+$/,
  ''
);
const ADMIN_USER = process.env.PROD_ADMIN_USERNAME?.trim() || '';
const ADMIN_PASS = process.env.PROD_ADMIN_PASSWORD || '';

let passed = 0;
let failed = 0;

function ok(label, detail = '') {
  passed += 1;
  console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
}

function fail(label, detail = '') {
  failed += 1;
  console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
}

async function fetchSafe(path, init = {}) {
  const url = `${BASE_URL}${path}`;
  const res = await fetch(url, {
    redirect: 'follow',
    ...init,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json response
  }
  return { res, text, json, url };
}

async function main() {
  console.log(`\nVerifying Production Deployment: ${BASE_URL}\n`);

  // 1. Health check
  try {
    const { res, json } = await fetchSafe('/api/health');
    if (res.status === 200 && json?.ok === true) {
      ok('GET /api/health', `status=200, database=${json.database || 'unknown'}`);
      if (json.database === 'postgres') {
        ok('Database mode is Postgres (Neon/Supabase)');
      } else {
        fail('Database mode check', `expected postgres, got ${json.database}`);
      }
    } else {
      fail('GET /api/health', `status=${res.status}`);
    }
  } catch (err) {
    fail('GET /api/health', err instanceof Error ? err.message : String(err));
  }

  // 2. Demo accounts disabled in production
  try {
    const { res } = await fetchSafe('/api/auth/demo-accounts');
    if (res.status === 404) {
      ok('GET /api/auth/demo-accounts disabled in production', 'status=404');
    } else {
      fail('GET /api/auth/demo-accounts', `expected 404 in production, got ${res.status}`);
    }
  } catch (err) {
    fail('GET /api/auth/demo-accounts', err instanceof Error ? err.message : String(err));
  }

  // 3. PWA Manifest & Service Worker
  try {
    const { res, json } = await fetchSafe('/manifest.webmanifest');
    if (res.status === 200 && json?.name) {
      ok('GET /manifest.webmanifest', `name="${json.name}"`);
    } else {
      fail('GET /manifest.webmanifest', `status=${res.status}`);
    }
  } catch (err) {
    fail('GET /manifest.webmanifest', err instanceof Error ? err.message : String(err));
  }

  try {
    const { res } = await fetchSafe('/sw.js');
    if (res.status === 200) {
      ok('GET /sw.js', 'status=200');
    } else {
      fail('GET /sw.js', `status=${res.status}`);
    }
  } catch (err) {
    fail('GET /sw.js', err instanceof Error ? err.message : String(err));
  }

  // 4. Optional Authenticated Admin & audit_log check
  if (ADMIN_USER && ADMIN_PASS) {
    try {
      const loginRes = await fetchSafe('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }),
      });

      if (loginRes.res.status === 200 && loginRes.json?.token) {
        ok('POST /api/auth/login (Admin)', `role=${loginRes.json.user?.role}`);
        const token = loginRes.json.token;

        const auditRes = await fetchSafe('/api/audit-logs?limit=5', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (auditRes.res.status === 200 && Array.isArray(auditRes.json?.logs)) {
          ok(
            'GET /api/audit-logs (Neon audit_log table)',
            `total=${auditRes.json.total}, latest=${auditRes.json.logs[0]?.action || 'none'}`
          );
        } else {
          fail('GET /api/audit-logs', `status=${auditRes.res.status}`);
        }
      } else {
        fail('POST /api/auth/login (Admin)', `status=${loginRes.res.status}`);
      }
    } catch (err) {
      fail('Authenticated Admin check', err instanceof Error ? err.message : String(err));
    }
  } else {
    console.log(
      '  [SKIP] Authenticated /api/audit-logs check (set PROD_ADMIN_USERNAME & PROD_ADMIN_PASSWORD to run)'
    );
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
