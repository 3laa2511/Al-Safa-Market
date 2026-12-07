import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ApiError } from './httpTypes';
import { writeAuditLog, type WriteAuditLogInput } from './supabaseAdmin';

const SAMPLE_INPUT: WriteAuditLogInput = {
  actorUid: '11111111-1111-4111-8111-111111111111',
  actorEmail: 'owner@example.com',
  actorRole: 'OWNER',
  action: 'TEST_AUDIT_ACTION',
  targetType: 'store_settings',
  targetId: 'main',
  summary: 'A'.repeat(400),
  metadata: { key: 'value' },
};

function createMockSupabase(options: {
  rpcError?: { code?: string; message?: string } | null;
  insertError?: { code?: string; message?: string } | null;
}) {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const insertCalls: Array<{ table: string; payload: Record<string, unknown> }> = [];

  const client = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      rpcCalls.push({ fn, params });
      return { data: options.rpcError ? null : 'aud-1', error: options.rpcError ?? null };
    },
    from: (table: string) => ({
      insert: async (payload: Record<string, unknown>) => {
        insertCalls.push({ table, payload });
        return { data: null, error: options.insertError ?? null };
      },
    }),
  };

  return {
    client: client as unknown as Parameters<typeof writeAuditLog>[0],
    rpcCalls,
    insertCalls,
  };
}

test('writeAuditLog succeeds via write_audit_log_atomic and truncates summary to 300 chars', async () => {
  const mock = createMockSupabase({ rpcError: null });
  await writeAuditLog(mock.client, { ...SAMPLE_INPUT, metadata: undefined });

  assert.equal(mock.rpcCalls.length, 1);
  assert.equal(mock.rpcCalls[0].fn, 'write_audit_log_atomic');
  assert.equal(String(mock.rpcCalls[0].params.p_summary).length, 300);
  assert.deepEqual(mock.rpcCalls[0].params.p_metadata, {});
  assert.equal(mock.insertCalls.length, 0);
});

test('writeAuditLog fails closed with 503 AUDIT_SCHEMA_CACHE_STALE on PGRST202 by default and never writes audit_logs directly', async () => {
  const prevEnv = process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
  delete process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
  try {
    const mock = createMockSupabase({
      rpcError: { code: 'PGRST202', message: 'Could not find the function public.write_audit_log_atomic' },
    });

    await assert.rejects(
      writeAuditLog(mock.client, SAMPLE_INPUT),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 503 &&
        err.code === 'AUDIT_SCHEMA_CACHE_STALE'
    );
    assert.equal(mock.insertCalls.length, 0);
  } finally {
    if (prevEnv === undefined) delete process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
    else process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK = prevEnv;
  }
});

test('writeAuditLog fails closed with 500 AUDIT_LOG_FAILED on 42883, 42501, and unexpected RPC errors by default', async () => {
  const prevEnv = process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
  process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK = 'false';
  try {
    for (const code of ['42883', '42501', 'XX000']) {
      const mock = createMockSupabase({
        rpcError: { code, message: `RPC failed (${code})` },
      });
      await assert.rejects(
        writeAuditLog(mock.client, SAMPLE_INPUT),
        (err: unknown) =>
          err instanceof ApiError &&
          err.statusCode === 500 &&
          err.code === 'AUDIT_LOG_FAILED'
      );
      assert.equal(mock.insertCalls.length, 0);
    }
  } finally {
    if (prevEnv === undefined) delete process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
    else process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK = prevEnv;
  }
});

test('writeAuditLog uses legacy audit_logs insert ONLY when allowLegacyPre005Fallback is explicitly enabled, and still throws 500 if insert is denied', async () => {
  const prevEnv = process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
  process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK = 'true';
  try {
    const okMock = createMockSupabase({
      rpcError: { code: 'PGRST202', message: 'Missing RPC pre-005' },
      insertError: null,
    });
    await writeAuditLog(okMock.client, SAMPLE_INPUT);
    assert.equal(okMock.insertCalls.length, 1);
    assert.equal(okMock.insertCalls[0].table, 'audit_logs');

    const failMock = createMockSupabase({
      rpcError: { code: '42883', message: 'function does not exist' },
      insertError: { code: '42501', message: 'permission denied for table audit_logs' },
    });
    await assert.rejects(
      writeAuditLog(failMock.client, SAMPLE_INPUT),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 500 &&
        err.code === 'AUDIT_LOG_FAILED'
    );
    assert.equal(failMock.insertCalls.length, 1);
  } finally {
    if (prevEnv === undefined) delete process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK;
    else process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK = prevEnv;
  }
});

test('writeAuditLog only suppresses errors when critical: false is explicitly requested', async () => {
  const mock = createMockSupabase({
    rpcError: { code: 'PGRST202', message: 'Schema cache stale' },
  });
  await writeAuditLog(mock.client, SAMPLE_INPUT, { critical: false });
  assert.equal(mock.insertCalls.length, 0);
});

test('critical audit callers never opt out of critical mode (critical: false)', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const callerFiles = [
    'server/authMiddleware.ts',
    'server/handlers/adminTeamHandler.ts',
    'server/handlers/adminOrdersHandler.ts',
    'server/handlers/adminCatalogHandler.ts',
  ];
  for (const relPath of callerFiles) {
    const source = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.equal(
      /critical\s*:\s*false/.test(source),
      false,
      `${relPath} must not disable fail-closed critical audit enforcement`
    );
  }
});
