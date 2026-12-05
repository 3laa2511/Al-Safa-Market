import assert from 'node:assert/strict';
import test from 'node:test';
import type { ApiRequest, ApiResponse } from './httpTypes';
import { handlePublicStore } from './handlers/publicStoreHandler';

function makeMockRes(): {
  res: ApiResponse;
  getStatus: () => number;
  getBody: () => Record<string, unknown>;
} {
  let statusCode = 200;
  let jsonBody: Record<string, unknown> = {};
  const res: ApiResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: unknown) {
      jsonBody = (data || {}) as Record<string, unknown>;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
  };
}

test('handlePublicStore GET returns demo storefront snapshot when Supabase is unconfigured', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    const req: ApiRequest = { method: 'GET', headers: {} };
    const mock = makeMockRes();
    await handlePublicStore(req, mock.res);

    assert.equal(mock.getStatus(), 200);
    const body = mock.getBody();
    assert.equal(body.configured, false);
    assert.equal(body.demoMode, true);
    assert.ok(Array.isArray(body.products) && body.products.length > 0);
    assert.ok(Array.isArray(body.categories) && body.categories.length > 0);
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

test('handlePublicStore POST validate_coupon enforces SAFA10 demo coupon discount and minOrderAmount', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    // Valid subtotal (200 >= 100)
    const reqOk: ApiRequest = {
      method: 'POST',
      headers: { 'x-forwarded-for': '127.0.0.10' },
      body: { action: 'validate_coupon', code: 'safa10', subtotal: 200 },
    };
    const mockOk = makeMockRes();
    await handlePublicStore(reqOk, mockOk.res);
    assert.equal(mockOk.getStatus(), 200);
    assert.equal(mockOk.getBody().valid, true);
    assert.equal(mockOk.getBody().code, 'SAFA10');
    assert.equal(mockOk.getBody().discountAmount, 20);

    // Below min order (80 < 100)
    const reqLow: ApiRequest = {
      method: 'POST',
      headers: { 'x-forwarded-for': '127.0.0.11' },
      body: { action: 'validate_coupon', code: 'SAFA10', subtotal: 80 },
    };
    const mockLow = makeMockRes();
    await handlePublicStore(reqLow, mockLow.res);
    assert.equal(mockLow.getStatus(), 200);
    assert.equal(mockLow.getBody().valid, false);
    assert.equal(mockLow.getBody().reason, 'COUPON_MIN_ORDER_NOT_MET');
    assert.equal(mockLow.getBody().minOrderAmount, 100);

    // Unknown coupon
    const reqUnknown: ApiRequest = {
      method: 'POST',
      headers: { 'x-forwarded-for': '127.0.0.12' },
      body: { action: 'validate_coupon', code: 'INVALID99', subtotal: 200 },
    };
    const mockUnknown = makeMockRes();
    await handlePublicStore(reqUnknown, mockUnknown.res);
    assert.equal(mockUnknown.getStatus(), 200);
    assert.equal(mockUnknown.getBody().valid, false);
    assert.equal(mockUnknown.getBody().reason, 'COUPON_NOT_FOUND');
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});
