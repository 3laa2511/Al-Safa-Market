import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuthenticatedAdmin } from './authMiddleware';
import {
  buildStorageObjectPath,
  hasFolderMediaPermission,
  isValidStorageCleanupPath,
} from './handlers/adminStorageHandler';
import { FULL_OWNER_PERMISSIONS } from './rbacLogic';
import { ROLE_DEFAULT_PERMISSIONS } from '../src/constants/defaults';

function makeAdmin(overrides: Partial<AuthenticatedAdmin>): AuthenticatedAdmin {
  return {
    uid: '11111111-1111-4111-8111-111111111111',
    email: 'staff@example.com',
    displayName: 'Staff',
    role: 'CATALOG_EDITOR',
    permissions: { ...ROLE_DEFAULT_PERMISSIONS.CATALOG_EDITOR },
    isPrimaryOwner: false,
    ...overrides,
  };
}

test('hasFolderMediaPermission isolates catalog folders from store branding folders', () => {
  const owner = makeAdmin({
    role: 'OWNER',
    permissions: { ...FULL_OWNER_PERMISSIONS },
    isPrimaryOwner: true,
  });
  const catalogEditor = makeAdmin({
    role: 'CATALOG_EDITOR',
    permissions: { ...ROLE_DEFAULT_PERMISSIONS.CATALOG_EDITOR },
  });
  const supportViewer = makeAdmin({
    role: 'SUPPORT_VIEWER',
    permissions: { ...ROLE_DEFAULT_PERMISSIONS.SUPPORT_VIEWER },
  });

  // Owner allowed across all folders
  for (const folder of ['products', 'categories', 'promotions', 'banners', 'logo', 'hero']) {
    assert.equal(hasFolderMediaPermission(owner, folder), true);
  }

  // Catalog editor allowed for products/categories/promotions/banners (manageHomepage), blocked from appearance (logo/hero)
  assert.equal(hasFolderMediaPermission(catalogEditor, 'products'), true);
  assert.equal(hasFolderMediaPermission(catalogEditor, 'categories'), true);
  assert.equal(hasFolderMediaPermission(catalogEditor, 'promotions'), true);
  assert.equal(hasFolderMediaPermission(catalogEditor, 'banners'), true);
  assert.equal(hasFolderMediaPermission(catalogEditor, 'logo'), false);
  assert.equal(hasFolderMediaPermission(catalogEditor, 'hero'), false);

  const orderManager = makeAdmin({
    role: 'ORDER_MANAGER',
    permissions: { ...ROLE_DEFAULT_PERMISSIONS.ORDER_MANAGER },
  });
  assert.equal(hasFolderMediaPermission(orderManager, 'banners'), false);
  assert.equal(hasFolderMediaPermission(orderManager, 'products'), false);

  // Support viewer blocked from all folders
  assert.equal(hasFolderMediaPermission(supportViewer, 'products'), false);
  assert.equal(hasFolderMediaPermission(owner, 'unknown-folder'), false);
});

test('buildStorageObjectPath sanitizes entityId and fileName cleanly', () => {
  const prodPath = buildStorageObjectPath('products', 'prod../evil', 'my photo (1).png');
  assert.match(prodPath, /^products\/prod___evil\/[^/]+_my_photo__1_\.png$/);

  const logoPath = buildStorageObjectPath('logo', 'store-logo', 'brand.webp');
  assert.match(logoPath, /^store\/logo\/[^/]+_brand\.webp$/);
});

test('isValidStorageCleanupPath rejects URLs, leading slashes, and path traversal', () => {
  assert.equal(isValidStorageCleanupPath('products/prod-1/12345_img.webp'), true);
  assert.equal(isValidStorageCleanupPath('store/banners/b1/12345_img.png'), true);
  assert.equal(isValidStorageCleanupPath('https://cdn.example.com/img.png'), false);
  assert.equal(isValidStorageCleanupPath('/src/assets/images/hero.png'), false);
  assert.equal(isValidStorageCleanupPath('products/../../secret'), false);
  assert.equal(isValidStorageCleanupPath(''), false);
});
