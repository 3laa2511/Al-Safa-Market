// ============================================================================
// Safe-by-Construction Guard for Destructive Real PostgreSQL Integration Tests
//
// Invariants:
//   1. NEVER fall back to DATABASE_URL (only TEST_POSTGRES_URL is accepted).
//   2. If TEST_POSTGRES_URL is unset/empty, tests MUST skip (never fake pass).
//   3. If TEST_POSTGRES_URL IS set, refuse to run unless:
//      - Protocol is postgres:// or postgresql://
//      - Hostname is NOT a Supabase / cloud-managed / production hostname
//      - Database name strictly ends with _test or _disposable
//      - ALLOW_DISPOSABLE_TEST_DB_RESET=1 is explicitly set when resetting/bootstrapping
//   4. After connecting, re-verify current_database() on the server itself and
//      log host/db/user diagnostic BEFORE executing any DDL or DROP SCHEMA.
// ============================================================================

export interface PgTestConnectionConfig {
  url: string;
  host: string;
  port: string;
  databaseName: string;
  allowDisposableReset: boolean;
}

export type ResolveTestPgResult =
  | { runnable: false; skipReason: string }
  | { runnable: true; config: PgTestConnectionConfig };

const FORBIDDEN_HOST_SUFFIXES = [
  '.supabase.co',
  '.supabase.com',
  '.supabase.in',
  '.pooler.supabase.com',
  '.amazonaws.com',
  '.neon.tech',
  '.render.com',
  '.railway.app',
  '.vercel-storage.com',
] as const;

const FORBIDDEN_HOST_SEGMENTS = /(^|[.-])(prod|production|live|primary|master|main)([.-]|$)/i;
const ALLOWED_TEST_DB_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_]*_(test|disposable)$/;

export function isAllowedTestDatabaseName(dbName: string): boolean {
  return ALLOWED_TEST_DB_NAME_PATTERN.test(dbName.trim());
}

export function isForbiddenProductionHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  if (!clean) return true;
  if (FORBIDDEN_HOST_SUFFIXES.some((suffix) => clean.endsWith(suffix) || clean === suffix.slice(1))) {
    return true;
  }
  if (FORBIDDEN_HOST_SEGMENTS.test(clean)) {
    return true;
  }
  return false;
}

export function validateSafeTestPostgresUrl(
  rawUrl: string,
  env: Record<string, string | undefined> = process.env
): PgTestConnectionConfig {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('PG_TEST_SAFETY_ERROR: TEST_POSTGRES_URL is empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('PG_TEST_SAFETY_ERROR: TEST_POSTGRES_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      `PG_TEST_SAFETY_ERROR: Unsupported protocol "${parsed.protocol}". Expected postgres:// or postgresql://.`
    );
  }

  const host = parsed.hostname.trim().toLowerCase();
  if (isForbiddenProductionHost(host)) {
    throw new Error(
      `PG_TEST_SAFETY_ERROR: Refusing to connect to potential production/managed host "${host}".`
    );
  }

  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, '').split('/')[0] || '');
  if (!dbName || !isAllowedTestDatabaseName(dbName)) {
    throw new Error(
      `PG_TEST_SAFETY_ERROR: Database name "${dbName || '<empty>'}" is not allowed. ` +
        'Database name must end with "_test" or "_disposable".'
    );
  }

  const allowReset = env.ALLOW_DISPOSABLE_TEST_DB_RESET === '1';
  if (!allowReset) {
    throw new Error(
      'PG_TEST_SAFETY_ERROR: Destructive test bootstrap requires ALLOW_DISPOSABLE_TEST_DB_RESET=1 explicitly.'
    );
  }

  return {
    url: trimmed,
    host,
    port: parsed.port || '5432',
    databaseName: dbName,
    allowDisposableReset: true,
  };
}

export function resolveSafeTestPostgresConfig(
  env: Record<string, string | undefined> = process.env
): ResolveTestPgResult {
  const testUrl = (env.TEST_POSTGRES_URL || '').trim();
  if (!testUrl) {
    // Deliberately ignore DATABASE_URL so a dev/shared/prod DATABASE_URL can NEVER trigger test runs.
    return {
      runnable: false,
      skipReason: 'TEST_POSTGRES_URL is not set (DATABASE_URL fallback intentionally disabled).',
    };
  }

  return {
    runnable: true,
    config: validateSafeTestPostgresUrl(testUrl, env),
  };
}

export async function verifyConnectedDisposableDatabase(
  client: {
    query: <T extends Record<string, unknown>>(
      sql: string
    ) => Promise<{ rows: T[] }>;
  },
  expectedConfig: PgTestConnectionConfig
): Promise<{ database: string; serverAddr: string; user: string }> {
  const res = await client.query<{
    db_name: string;
    server_addr: string | null;
    db_user: string;
  }>(
    `SELECT current_database() AS db_name, inet_server_addr()::text AS server_addr, current_user AS db_user`
  );

  const row = res.rows[0];
  const connectedDb = String(row?.db_name || '');
  const serverAddr = String(row?.server_addr || expectedConfig.host);
  const user = String(row?.db_user || '');

  if (!isAllowedTestDatabaseName(connectedDb)) {
    throw new Error(
      `PG_TEST_SAFETY_ERROR: Connected server reported database "${connectedDb}", which violates _test / _disposable naming.`
    );
  }

  if (connectedDb !== expectedConfig.databaseName) {
    throw new Error(
      `PG_TEST_SAFETY_ERROR: Connected database "${connectedDb}" does not match URL database "${expectedConfig.databaseName}".`
    );
  }

  console.info(
    `[pg-test-safety] Verified disposable test database: db=${connectedDb} host=${expectedConfig.host}:${expectedConfig.port} server_addr=${serverAddr} user=${user} reset_opt_in=${expectedConfig.allowDisposableReset}`
  );

  return { database: connectedDb, serverAddr, user };
}
