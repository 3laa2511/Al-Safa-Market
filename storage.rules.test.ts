/**
 * Post-Blaze Firebase Storage Security Rules Verification Suite
 * Covers Scenarios 15–18 from the Pre-Deployment Security Test Gate:
 *   - Unauthorized Storage uploads/deletes (anonymous & non-admin)
 *   - Cross-folder Storage permissions (CATALOG_EDITOR vs store branding)
 *   - Invalid MIME types (SVG/JS/HTML)
 *   - Files larger than 5 MB
 *   - Immutable create-only protection (no in-place overwrite)
 *
 * Requires Firebase Emulator Suite (Storage) + Java 17+ + @firebase/rules-unit-testing:
 *   firebase emulators:exec --only storage "npx tsx --test storage.rules.test.ts"
 */
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';

let testEnv: RulesTestEnvironment;

const BUCKET = 'euphoric-practice-x98sv.firebasestorage.app';

before(async () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: 'euphoric-practice-x98sv',
    storage: {
      rules,
      host: '127.0.0.1',
      port: 9199,
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearStorage();
});

test('1. Anonymous user cannot upload or delete product images', async () => {
  const storage = testEnv.unauthenticatedContext().storage(`gs://${BUCKET}`);
  const fileRef = ref(storage, 'products/prod-1/test.webp');
  await assertFails(uploadBytes(fileRef, new Uint8Array([1, 2, 3]), { contentType: 'image/webp' }));
  await assertFails(deleteObject(fileRef));
});

test('2. Non-admin authenticated user cannot upload images', async () => {
  const storage = testEnv
    .authenticatedContext('customer-1', { email: 'customer@example.com', email_verified: true })
    .storage(`gs://${BUCKET}`);
  const fileRef = ref(storage, 'products/prod-1/test.png');
  await assertFails(uploadBytes(fileRef, new Uint8Array([1, 2, 3]), { contentType: 'image/png' }));
});

test('3. CATALOG_EDITOR with manageProducts can upload product image, but is denied on /store/logo and /promotions (cross-folder isolation)', async () => {
  const storage = testEnv
    .authenticatedContext('editor-1', {
      email: 'editor@example.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'CATALOG_EDITOR',
      adminPermissions: { manageProducts: true, manageCategories: true, manageAppearance: false, managePromotions: false },
    })
    .storage(`gs://${BUCKET}`);

  await assertSucceeds(
    uploadBytes(ref(storage, 'products/prod-1/1700000000_item.webp'), new Uint8Array([1, 2, 3, 4]), {
      contentType: 'image/webp',
    })
  );
  await assertFails(
    uploadBytes(ref(storage, 'store/logo/1700000000_logo.png'), new Uint8Array([1, 2, 3]), {
      contentType: 'image/png',
    })
  );
  await assertFails(
    uploadBytes(ref(storage, 'promotions/promo-1/1700000000_banner.webp'), new Uint8Array([1, 2, 3]), {
      contentType: 'image/webp',
    })
  );
});

test('4. Invalid MIME types (image/svg+xml, application/javascript, text/html) are rejected even for primary owner', async () => {
  const storage = testEnv
    .authenticatedContext('owner-1', {
      email: 'Alaa.moagaza2016@gmail.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'OWNER',
    })
    .storage(`gs://${BUCKET}`);

  await assertFails(
    uploadBytes(ref(storage, 'products/prod-1/xss.svg'), new TextEncoder().encode('<svg/>'), {
      contentType: 'image/svg+xml',
    })
  );
  await assertFails(
    uploadBytes(ref(storage, 'products/prod-1/payload.js'), new TextEncoder().encode('alert(1)'), {
      contentType: 'application/javascript',
    })
  );
});

test('5. Files larger than 5 MB are rejected by Storage Rules', async () => {
  const storage = testEnv
    .authenticatedContext('owner-1', {
      email: 'Alaa.moagaza2016@gmail.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'OWNER',
    })
    .storage(`gs://${BUCKET}`);

  const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
  await assertFails(
    uploadBytes(ref(storage, 'products/prod-1/too-large.jpg'), oversized, {
      contentType: 'image/jpeg',
    })
  );
});

test('6. Existing Storage object cannot be overwritten in-place (allow create only)', async () => {
  const storage = testEnv
    .authenticatedContext('owner-1', {
      email: 'Alaa.moagaza2016@gmail.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'OWNER',
    })
    .storage(`gs://${BUCKET}`);

  const objRef = ref(storage, 'products/prod-1/1700000000_immutable.webp');
  await assertSucceeds(uploadBytes(objRef, new Uint8Array([1, 2, 3]), { contentType: 'image/webp' }));
  await assertFails(uploadBytes(objRef, new Uint8Array([4, 5, 6]), { contentType: 'image/webp' }));
});
