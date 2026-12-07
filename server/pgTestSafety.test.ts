import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedTestDatabaseName,
  isForbiddenProductionHost,
  resolveSafeTestPostgresConfig,
  validateSafeTestPostgresUrl,
  verifyConnectedDisposableDatabase,
} from './pgTestSafety.js';

describe('pgTestSafety — Real PostgreSQL Test Database Safeguards', () => {
  it('ignores DATABASE_URL completely and skips when TEST_POSTGRES_URL is absent', () => {
    const res = resolveSafeTestPostgresConfig({
      DATABASE_URL: 'postgres://user:pass@localhost:5432/alsafa_test',
      ALLOW_DISPOSABLE_TEST_DB_RESET: '1',
    });
    assert.equal(res.runnable, false);
    if (!res.runnable) {
      assert.match(res.skipReason, /TEST_POSTGRES_URL is not set/);
    }
  });

  it('rejects Supabase hosts, AWS/managed hosts, and production-like hostnames even with _test DB names', () => {
    assert.equal(isForbiddenProductionHost('db.abcdefghijklmnop.supabase.co'), true);
    assert.equal(isForbiddenProductionHost('aws-0-eu-central-1.pooler.supabase.com'), true);
    assert.equal(isForbiddenProductionHost('my-prod-pg.internal'), true);
    assert.equal(isForbiddenProductionHost('localhost'), false);
    assert.equal(isForbiddenProductionHost('127.0.0.1'), false);

    assert.throws(
      () =>
        validateSafeTestPostgresUrl(
          'postgres://postgres:secret@db.abcxyz.supabase.co:5432/alsafa_test',
          { ALLOW_DISPOSABLE_TEST_DB_RESET: '1' }
        ),
      /PG_TEST_SAFETY_ERROR/
    );

    assert.throws(
      () =>
        validateSafeTestPostgresUrl(
          'postgres://postgres:secret@prod.db.internal:5432/alsafa_test',
          { ALLOW_DISPOSABLE_TEST_DB_RESET: '1' }
        ),
      /PG_TEST_SAFETY_ERROR/
    );
  });

  it('enforces strict _test or _disposable database naming and rejects standard DB names', () => {
    assert.equal(isAllowedTestDatabaseName('erp_wholesale_test'), true);
    assert.equal(isAllowedTestDatabaseName('erp_disposable'), true);
    assert.equal(isAllowedTestDatabaseName('postgres'), false);
    assert.equal(isAllowedTestDatabaseName('alsafa_market'), false);
    assert.equal(isAllowedTestDatabaseName('test'), false);

    assert.throws(
      () =>
        validateSafeTestPostgresUrl('postgres://postgres:postgres@localhost:5432/postgres', {
          ALLOW_DISPOSABLE_TEST_DB_RESET: '1',
        }),
      /must end with "_test" or "_disposable"/
    );
  });

  it('requires explicit ALLOW_DISPOSABLE_TEST_DB_RESET=1 opt-in before running', () => {
    assert.throws(
      () =>
        validateSafeTestPostgresUrl('postgres://postgres:postgres@localhost:5432/wholesale_test', {}),
      /ALLOW_DISPOSABLE_TEST_DB_RESET=1/
    );

    const resolved = resolveSafeTestPostgresConfig({
      TEST_POSTGRES_URL: 'postgres://postgres:postgres@127.0.0.1:5432/wholesale_disposable',
      ALLOW_DISPOSABLE_TEST_DB_RESET: '1',
    });
    assert.equal(resolved.runnable, true);
    if (resolved.runnable) {
      assert.equal(resolved.config.databaseName, 'wholesale_disposable');
      assert.equal(resolved.config.host, '127.0.0.1');
    }
  });

  it('re-verifies connected server current_database() against expected disposable DB name', async () => {
    const config = validateSafeTestPostgresUrl(
      'postgres://postgres:postgres@localhost:5432/wholesale_test',
      { ALLOW_DISPOSABLE_TEST_DB_RESET: '1' }
    );

    // Mismatched server database (e.g. pooler remap to production) must throw
    await assert.rejects(
      verifyConnectedDisposableDatabase(
        {
          query: async () => ({
            rows: [{ db_name: 'production_main', server_addr: '10.0.0.5', db_user: 'postgres' }] as any,
          }),
        },
        config
      ),
      /PG_TEST_SAFETY_ERROR/
    );

    const verified = await verifyConnectedDisposableDatabase(
      {
        query: async () => ({
          rows: [{ db_name: 'wholesale_test', server_addr: '127.0.0.1', db_user: 'postgres' }] as any,
        }),
      },
      config
    );
    assert.equal(verified.database, 'wholesale_test');
  });
});
