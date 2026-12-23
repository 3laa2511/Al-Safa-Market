-- ============================================================================
-- Migration 007: Phase 2.1 Application Integration Remediation
-- Additive & rollback-clean remediation on top of 001..006:
--   1. Product Unit RBAC Alignment:
--      * Allows WAREHOUSE_EMPLOYEE alongside OWNER, MANAGER, and legacy
--        CATALOG_EDITOR in upsert_product_unit_atomic &
--        deactivate_product_unit_atomic.
--   2. Atomic Admin & Legacy Mutation RPCs (Domain DML + audit_logs in 1 TX):
--      * bootstrap_primary_owner_atomic
--      * accept_admin_invitation_atomic (atomic DRIVER -> drivers link)
--      * create_admin_invitation_atomic (validates DRIVER provisioning fields)
--      * update_admin_user_role_atomic (atomic DRIVER activation/deactivation)
--      * revoke_admin_invitation_atomic
--      * revoke_admin_user_access_atomic (deactivates linked DRIVER profile)
--      * update_admin_order_status_atomic (idempotent + atomic audit)
--      * update_product_flags_atomic (inventory_write_owner gate + atomic audit)
--   3. Additive admin_invitations driver metadata columns (dropped in 999).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Additive Schema Additions for DRIVER Invitation Provisioning
-- ----------------------------------------------------------------------------

ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';

ALTER TABLE public.admin_invitations
  ADD COLUMN IF NOT EXISTS driver_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS driver_vehicle_info text NOT NULL DEFAULT '';

-- ----------------------------------------------------------------------------
-- 2. Internal Permission Sanitization Helper (Not Callable by Client/Service)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.erp_sanitize_admin_permissions(
  p_raw jsonb,
  p_role text
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_src jsonb := CASE WHEN p_raw IS NOT NULL AND jsonb_typeof(p_raw) = 'object' THEN p_raw ELSE '{}'::jsonb END;
BEGIN
  IF p_role = 'OWNER' THEN
    RETURN jsonb_build_object(
      'manageProducts', true,
      'managePrices', true,
      'manageCategories', true,
      'managePromotions', true,
      'manageOrders', true,
      'manageHomepage', true,
      'manageAppearance', true,
      'manageStoreSettings', true,
      'manageAdmins', true,
      'viewAuditLogs', true
    );
  END IF;

  -- DRIVER accounts receive zero legacy storefront admin privileges.
  IF p_role = 'DRIVER' THEN
    RETURN jsonb_build_object(
      'manageProducts', false,
      'managePrices', false,
      'manageCategories', false,
      'managePromotions', false,
      'manageOrders', false,
      'manageHomepage', false,
      'manageAppearance', false,
      'manageStoreSettings', false,
      'manageAdmins', false,
      'viewAuditLogs', false
    );
  END IF;

  RETURN jsonb_build_object(
    'manageProducts', CASE WHEN jsonb_typeof(v_src->'manageProducts') = 'boolean' THEN (v_src->>'manageProducts')::boolean ELSE false END,
    'managePrices', CASE WHEN jsonb_typeof(v_src->'managePrices') = 'boolean' THEN (v_src->>'managePrices')::boolean ELSE false END,
    'manageCategories', CASE WHEN jsonb_typeof(v_src->'manageCategories') = 'boolean' THEN (v_src->>'manageCategories')::boolean ELSE false END,
    'managePromotions', CASE WHEN jsonb_typeof(v_src->'managePromotions') = 'boolean' THEN (v_src->>'managePromotions')::boolean ELSE false END,
    'manageOrders', CASE WHEN jsonb_typeof(v_src->'manageOrders') = 'boolean' THEN (v_src->>'manageOrders')::boolean ELSE false END,
    'manageHomepage', CASE WHEN jsonb_typeof(v_src->'manageHomepage') = 'boolean' THEN (v_src->>'manageHomepage')::boolean ELSE false END,
    'manageAppearance', CASE WHEN jsonb_typeof(v_src->'manageAppearance') = 'boolean' THEN (v_src->>'manageAppearance')::boolean ELSE false END,
    'manageStoreSettings', CASE WHEN jsonb_typeof(v_src->'manageStoreSettings') = 'boolean' THEN (v_src->>'manageStoreSettings')::boolean ELSE false END,
    'manageAdmins', false,
    'viewAuditLogs', CASE WHEN jsonb_typeof(v_src->'viewAuditLogs') = 'boolean' THEN (v_src->>'viewAuditLogs')::boolean ELSE false END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.erp_sanitize_admin_permissions(jsonb, text) FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Phase 2: Align Product Unit RPC Authorization with WAREHOUSE_EMPLOYEE
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.upsert_product_unit_atomic(
  p_actor_uid uuid,
  p_product_id text,
  p_unit_name text,
  p_unit_name_en text DEFAULT '',
  p_conversion_factor integer DEFAULT 1,
  p_selling_price_piasters bigint DEFAULT 0,
  p_barcode text DEFAULT '',
  p_is_default boolean DEFAULT false,
  p_is_active boolean DEFAULT true,
  p_unit_id text DEFAULT NULL,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing_resp jsonb;
  v_prod public.products%ROWTYPE;
  v_apply jsonb;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'CATALOG_EDITOR']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT response INTO v_existing_resp
  FROM public.erp_idempotency_keys
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  v_apply := public.erp_apply_product_unit_upsert(
    p_unit_id,
    p_product_id,
    p_unit_name,
    COALESCE(p_unit_name_en, ''),
    p_conversion_factor,
    p_selling_price_piasters,
    COALESCE(p_barcode, ''),
    COALESCE(p_is_default, false),
    COALESCE(p_is_active, true)
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'PRODUCT_UNIT_UPSERTED', 'product_unit', v_apply->>'unitId',
    format('Upserted unit %s for product %s (factor=%s, price=%s)', trim(p_unit_name), p_product_id, p_conversion_factor, p_selling_price_piasters),
    jsonb_build_object(
      'productId', p_product_id,
      'unitName', trim(p_unit_name),
      'conversionFactor', p_conversion_factor,
      'sellingPricePiasters', p_selling_price_piasters,
      'previousSellingPricePiasters', v_apply->'previousSellingPricePiasters',
      'previousConversionFactor', v_apply->'previousConversionFactor',
      'isDefault', COALESCE(p_is_default, false),
      'isActive', COALESCE(p_is_active, true)
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'unitId', v_apply->>'unitId',
    'operation', v_apply->>'operation',
    'productId', p_product_id,
    'conversionFactor', p_conversion_factor,
    'sellingPricePiasters', p_selling_price_piasters,
    'isActive', COALESCE(p_is_active, true)
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'upsert_product_unit_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.deactivate_product_unit_atomic(
  p_actor_uid uuid,
  p_unit_id text,
  p_reason text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing_resp jsonb;
  v_unit public.product_units%ROWTYPE;
  v_other_active_count integer;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'CATALOG_EDITOR']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT response INTO v_existing_resp
  FROM public.erp_idempotency_keys
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
  END IF;

  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_unit
  FROM public.product_units
  WHERE id = p_unit_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND:%', p_unit_id;
  END IF;

  SELECT COUNT(*) INTO v_other_active_count
  FROM public.product_units
  WHERE product_id = v_unit.product_id
    AND is_active = true
    AND id <> v_unit.id;

  IF v_other_active_count = 0 THEN
    RAISE EXCEPTION 'CANNOT_DEACTIVATE_ONLY_ACTIVE_UNIT';
  END IF;

  PERFORM public.erp_apply_product_unit_deactivate(v_unit.id);

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'PRODUCT_UNIT_DEACTIVATED', 'product_unit', v_unit.id,
    format('Deactivated product unit %s (%s)', v_unit.unit_name, trim(p_reason)),
    jsonb_build_object('productId', v_unit.product_id, 'unitName', v_unit.unit_name, 'reason', trim(p_reason))
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'unitId', v_unit.id,
    'productId', v_unit.product_id,
    'isActive', false
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'deactivate_product_unit_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Phase 3: Atomic Primary Owner Bootstrap & Invitation Acceptance RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.bootstrap_primary_owner_atomic(
  p_actor_uid uuid,
  p_email text,
  p_display_name text DEFAULT '',
  p_expected_owner_email text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_email text := lower(trim(COALESCE(p_email, '')));
  v_expected text := lower(trim(COALESCE(p_expected_owner_email, '')));
  v_lock public.store_meta%ROWTYPE;
  v_other_owner_uid uuid;
  v_resolved_name text;
  v_owner_perms jsonb := public.erp_sanitize_admin_permissions('{}'::jsonb, 'OWNER');
  v_bootstrapped boolean := false;
BEGIN
  IF p_actor_uid IS NULL OR v_clean_email = '' THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACTOR: actor uid and email required';
  END IF;
  IF v_expected = '' OR v_clean_email <> v_expected THEN
    RAISE EXCEPTION 'NOT_PRIMARY_OWNER_EMAIL';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('store_meta:owner_lock'));

  SELECT * INTO v_lock
  FROM public.store_meta
  WHERE id = 'owner_lock'
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT uid INTO v_other_owner_uid
    FROM public.admin_users
    WHERE role = 'OWNER' AND uid <> p_actor_uid
    LIMIT 1;

    IF v_other_owner_uid IS NOT NULL THEN
      RAISE EXCEPTION 'PRIMARY_OWNER_UID_MISMATCH';
    END IF;

    INSERT INTO public.store_meta (id, primary_owner_uid, primary_owner_email)
    VALUES ('owner_lock', p_actor_uid, v_clean_email);

    INSERT INTO public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
    ) VALUES (
      'aud-' || gen_random_uuid()::text,
      p_actor_uid::text,
      v_clean_email,
      'OWNER',
      'OWNER_BOOTSTRAPPED',
      'admin_users',
      p_actor_uid::text,
      left(format('Primary owner %s initialized and pinned (one-time lock)', v_clean_email), 300),
      jsonb_build_object('primaryOwnerUid', p_actor_uid::text)
    );

    v_bootstrapped := true;
  ELSE
    IF v_lock.primary_owner_uid IS DISTINCT FROM p_actor_uid THEN
      RAISE EXCEPTION 'PRIMARY_OWNER_UID_MISMATCH';
    END IF;
  END IF;

  v_resolved_name := left(
    COALESCE(NULLIF(trim(COALESCE(p_display_name, '')), ''), NULLIF(split_part(v_clean_email, '@', 1), ''), 'Owner'),
    120
  );

  INSERT INTO public.admin_users (
    uid, email, display_name, role, status, permissions, updated_at, last_login_at
  ) VALUES (
    p_actor_uid, v_clean_email, v_resolved_name, 'OWNER', 'active', v_owner_perms, now(), now()
  )
  ON CONFLICT (uid) DO UPDATE SET
    email = EXCLUDED.email,
    display_name = COALESCE(NULLIF(EXCLUDED.display_name, ''), public.admin_users.display_name),
    role = 'OWNER',
    status = 'active',
    permissions = v_owner_perms,
    updated_at = now(),
    last_login_at = now();

  RETURN jsonb_build_object(
    'uid', p_actor_uid,
    'email', v_clean_email,
    'displayName', v_resolved_name,
    'role', 'OWNER',
    'permissions', v_owner_perms,
    'bootstrapped', v_bootstrapped
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_admin_invitation_atomic(
  p_actor_uid uuid,
  p_email text,
  p_display_name text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_email text := lower(trim(COALESCE(p_email, '')));
  v_existing public.admin_users%ROWTYPE;
  v_inv public.admin_invitations%ROWTYPE;
  v_clean_perms jsonb;
  v_resolved_name text;
  v_drv public.drivers%ROWTYPE;
  v_driver_id text := NULL;
  v_drv_phone text := '';
  v_drv_vehicle text := '';
BEGIN
  IF p_actor_uid IS NULL OR v_clean_email = '' THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACTOR: actor uid and email required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('admin_invite_accept:' || v_clean_email));

  SELECT * INTO v_existing
  FROM public.admin_users
  WHERE uid = p_actor_uid OR lower(email) = v_clean_email
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status IN ('revoked', 'disabled') THEN
      RAISE EXCEPTION 'ADMIN_REVOKED_OR_DISABLED';
    END IF;
    IF v_existing.uid IS DISTINCT FROM p_actor_uid THEN
      RAISE EXCEPTION 'ADMIN_EMAIL_UID_CONFLICT';
    END IF;
  END IF;

  FOR v_inv IN
    SELECT *
    FROM public.admin_invitations
    WHERE lower(email) = v_clean_email
      AND status = 'pending'
    ORDER BY created_at DESC
    FOR UPDATE
  LOOP
    IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
      UPDATE public.admin_invitations
      SET status = 'expired'
      WHERE id = v_inv.id;
      CONTINUE;
    END IF;

    IF v_inv.role NOT IN (
      'MANAGER',
      'SALES_EMPLOYEE',
      'WAREHOUSE_EMPLOYEE',
      'ACCOUNTANT',
      'DRIVER',
      'CATALOG_EDITOR',
      'ORDER_MANAGER',
      'SUPPORT_VIEWER'
    ) THEN
      CONTINUE;
    END IF;

    v_clean_perms := public.erp_sanitize_admin_permissions(v_inv.permissions, v_inv.role);
    v_resolved_name := left(
      COALESCE(
        NULLIF(trim(COALESCE(v_inv.display_name, '')), ''),
        NULLIF(trim(COALESCE(p_display_name, '')), ''),
        split_part(v_clean_email, '@', 1)
      ),
      120
    );

    IF v_inv.role = 'DRIVER' THEN
      SELECT * INTO v_drv
      FROM public.drivers
      WHERE user_uid = p_actor_uid
      FOR UPDATE;

      v_drv_phone := COALESCE(
        NULLIF(trim(COALESCE(v_inv.driver_phone, '')), ''),
        NULLIF(trim(COALESCE(v_existing.phone, '')), ''),
        NULLIF(trim(COALESCE(v_drv.phone, '')), ''),
        ''
      );
      IF v_drv_phone = '' OR v_resolved_name = '' THEN
        RAISE EXCEPTION 'DRIVER_PHONE_REQUIRED';
      END IF;
      v_drv_vehicle := COALESCE(
        NULLIF(trim(COALESCE(v_inv.driver_vehicle_info, '')), ''),
        NULLIF(trim(COALESCE(v_drv.vehicle_info, '')), ''),
        ''
      );
      v_driver_id := COALESCE(v_drv.id, 'drv-' || gen_random_uuid()::text);
    END IF;

    UPDATE public.admin_invitations
    SET status = 'accepted'
    WHERE id = v_inv.id;

    INSERT INTO public.admin_users (
      uid, email, display_name, role, status, permissions, phone, invited_by, updated_at, last_login_at
    ) VALUES (
      p_actor_uid,
      v_clean_email,
      v_resolved_name,
      v_inv.role,
      'active',
      v_clean_perms,
      COALESCE(NULLIF(v_drv_phone, ''), COALESCE(v_existing.phone, '')),
      COALESCE(v_inv.invited_by_email, ''),
      now(),
      now()
    )
    ON CONFLICT (uid) DO UPDATE SET
      email = EXCLUDED.email,
      display_name = EXCLUDED.display_name,
      role = EXCLUDED.role,
      status = 'active',
      permissions = EXCLUDED.permissions,
      phone = COALESCE(NULLIF(EXCLUDED.phone, ''), public.admin_users.phone),
      invited_by = EXCLUDED.invited_by,
      updated_at = now(),
      last_login_at = now();

    IF v_inv.role = 'DRIVER' THEN
      PERFORM public.erp_apply_driver_upsert(
        v_driver_id,
        p_actor_uid,
        v_resolved_name,
        v_drv_phone,
        v_drv_vehicle,
        true
      );
    END IF;

    INSERT INTO public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
    ) VALUES (
      'aud-' || gen_random_uuid()::text,
      p_actor_uid::text,
      v_clean_email,
      v_inv.role,
      'ADMIN_INVITATION_ACCEPTED',
      'admin_users',
      p_actor_uid::text,
      left(format('%s accepted role %s', v_clean_email, v_inv.role), 300),
      jsonb_build_object(
        'invitationId', v_inv.id,
        'role', v_inv.role,
        'driverId', v_driver_id
      )
    );

    RETURN jsonb_build_object(
      'accepted', true,
      'invitationId', v_inv.id,
      'role', v_inv.role,
      'permissions', v_clean_perms,
      'displayName', v_resolved_name,
      'invitedBy', COALESCE(v_inv.invited_by_email, ''),
      'driverId', v_driver_id
    );
  END LOOP;

  RETURN jsonb_build_object('accepted', false);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Phase 3: Atomic Admin Team Management RPCs (OWNER Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_admin_invitation_atomic(
  p_actor_uid uuid,
  p_invitation_id text,
  p_email text,
  p_display_name text DEFAULT '',
  p_role text DEFAULT 'MANAGER',
  p_permissions jsonb DEFAULT '{}'::jsonb,
  p_expires_at timestamptz DEFAULT (now() + interval '7 days'),
  p_primary_owner_email text DEFAULT '',
  p_driver_phone text DEFAULT '',
  p_driver_vehicle_info text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_resp jsonb;
  v_clean_id text := trim(COALESCE(p_invitation_id, ''));
  v_clean_email text := lower(trim(COALESCE(p_email, '')));
  v_primary_owner text := lower(trim(COALESCE(p_primary_owner_email, '')));
  v_clean_name text := left(trim(COALESCE(p_display_name, '')), 120);
  v_clean_phone text := left(trim(COALESCE(p_driver_phone, '')), 30);
  v_clean_vehicle text := left(trim(COALESCE(p_driver_vehicle_info, '')), 160);
  v_clean_perms jsonb;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(p_actor_uid, ARRAY['OWNER']);

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || v_idem));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  IF v_clean_id !~ '^[a-zA-Z0-9_-]{1,128}$' THEN
    RAISE EXCEPTION 'INVALID_INVITATION_ID';
  END IF;

  IF length(v_clean_email) < 5 OR length(v_clean_email) > 160 OR v_clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'INVALID_INVITE_EMAIL';
  END IF;

  IF v_clean_email = lower(v_actor.email) OR (v_primary_owner <> '' AND v_clean_email = v_primary_owner) THEN
    RAISE EXCEPTION 'CANNOT_INVITE_PRIMARY_OWNER';
  END IF;

  IF p_role NOT IN (
    'MANAGER',
    'SALES_EMPLOYEE',
    'WAREHOUSE_EMPLOYEE',
    'ACCOUNTANT',
    'DRIVER',
    'CATALOG_EDITOR',
    'ORDER_MANAGER',
    'SUPPORT_VIEWER'
  ) THEN
    RAISE EXCEPTION 'INVALID_TARGET_ROLE';
  END IF;

  IF p_role = 'DRIVER' AND (v_clean_name = '' OR v_clean_phone = '') THEN
    RAISE EXCEPTION 'DRIVER_PROVISIONING_FIELDS_REQUIRED';
  END IF;

  v_clean_perms := public.erp_sanitize_admin_permissions(p_permissions, p_role);

  PERFORM pg_advisory_xact_lock(hashtext('admin_invite_create:' || v_clean_email));

  UPDATE public.admin_invitations
  SET status = 'revoked'
  WHERE lower(email) = v_clean_email
    AND status = 'pending';

  INSERT INTO public.admin_invitations (
    id, email, display_name, role, permissions, status, invited_by_email, expires_at,
    driver_phone, driver_vehicle_info
  ) VALUES (
    v_clean_id,
    v_clean_email,
    v_clean_name,
    p_role,
    v_clean_perms,
    'pending',
    v_actor.email,
    COALESCE(p_expires_at, now() + interval '7 days'),
    v_clean_phone,
    v_clean_vehicle
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'ADMIN_INVITED',
    'admin_invitations',
    v_clean_id,
    left(format('Invited %s as %s', v_clean_email, p_role), 300),
    jsonb_build_object(
      'email', v_clean_email,
      'role', p_role,
      'driverPhoneProvided', v_clean_phone <> ''
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'invitationId', v_clean_id,
    'email', v_clean_email,
    'role', p_role
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (v_idem, 'create_admin_invitation_atomic', v_actor.uid::text, v_response);
  END IF;

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admin_user_role_atomic(
  p_actor_uid uuid,
  p_target_uid uuid,
  p_role text,
  p_permissions jsonb DEFAULT '{}'::jsonb,
  p_status text DEFAULT 'active',
  p_primary_owner_email text DEFAULT '',
  p_display_name text DEFAULT NULL,
  p_driver_phone text DEFAULT '',
  p_driver_vehicle_info text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_resp jsonb;
  v_target public.admin_users%ROWTYPE;
  v_primary_owner text := lower(trim(COALESCE(p_primary_owner_email, '')));
  v_next_status text := COALESCE(NULLIF(trim(COALESCE(p_status, '')), ''), 'active');
  v_clean_perms jsonb;
  v_existing_drv public.drivers%ROWTYPE;
  v_driver_id text := NULL;
  v_drv_name text;
  v_drv_phone text;
  v_drv_vehicle text;
  v_next_display_name text;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(p_actor_uid, ARRAY['OWNER']);

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || v_idem));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  IF p_target_uid IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_UID';
  END IF;
  IF p_target_uid = p_actor_uid THEN
    RAISE EXCEPTION 'SELF_MODIFICATION_FORBIDDEN';
  END IF;

  SELECT * INTO v_target
  FROM public.admin_users
  WHERE uid = p_target_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMIN_NOT_FOUND';
  END IF;

  IF v_target.role = 'OWNER' OR (v_primary_owner <> '' AND lower(v_target.email) = v_primary_owner) THEN
    RAISE EXCEPTION 'PRIMARY_OWNER_PROTECTED';
  END IF;

  IF p_role NOT IN (
    'MANAGER',
    'SALES_EMPLOYEE',
    'WAREHOUSE_EMPLOYEE',
    'ACCOUNTANT',
    'DRIVER',
    'CATALOG_EDITOR',
    'ORDER_MANAGER',
    'SUPPORT_VIEWER'
  ) THEN
    RAISE EXCEPTION 'INVALID_TARGET_ROLE';
  END IF;

  IF v_next_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'INVALID_ADMIN_STATUS';
  END IF;

  v_clean_perms := public.erp_sanitize_admin_permissions(p_permissions, p_role);
  v_next_display_name := left(
    COALESCE(NULLIF(trim(COALESCE(p_display_name, '')), ''), v_target.display_name, ''),
    120
  );

  SELECT * INTO v_existing_drv
  FROM public.drivers
  WHERE user_uid = p_target_uid
  FOR UPDATE;

  IF p_role = 'DRIVER' AND v_next_status = 'active' THEN
    v_drv_name := left(
      COALESCE(
        NULLIF(v_next_display_name, ''),
        NULLIF(trim(COALESCE(v_existing_drv.full_name, '')), ''),
        split_part(v_target.email, '@', 1)
      ),
      120
    );
    v_drv_phone := left(
      COALESCE(
        NULLIF(trim(COALESCE(p_driver_phone, '')), ''),
        NULLIF(trim(COALESCE(v_target.phone, '')), ''),
        NULLIF(trim(COALESCE(v_existing_drv.phone, '')), ''),
        ''
      ),
      30
    );
    IF v_drv_phone = '' THEN
      RAISE EXCEPTION 'DRIVER_PHONE_REQUIRED';
    END IF;
    v_drv_vehicle := left(
      COALESCE(
        NULLIF(trim(COALESCE(p_driver_vehicle_info, '')), ''),
        COALESCE(v_existing_drv.vehicle_info, ''),
        ''
      ),
      160
    );
    v_driver_id := COALESCE(v_existing_drv.id, 'drv-' || gen_random_uuid()::text);

    PERFORM public.erp_apply_driver_upsert(
      v_driver_id,
      p_target_uid,
      v_drv_name,
      v_drv_phone,
      v_drv_vehicle,
      true
    );
  ELSIF FOUND THEN
    v_driver_id := v_existing_drv.id;
    PERFORM public.erp_apply_driver_upsert(
      v_existing_drv.id,
      p_target_uid,
      v_existing_drv.full_name,
      v_existing_drv.phone,
      v_existing_drv.vehicle_info,
      false
    );
  END IF;

  UPDATE public.admin_users
  SET
    role = p_role,
    permissions = v_clean_perms,
    status = v_next_status,
    display_name = v_next_display_name,
    phone = COALESCE(NULLIF(trim(COALESCE(p_driver_phone, '')), ''), phone),
    updated_at = now()
  WHERE uid = p_target_uid;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'ADMIN_ROLE_UPDATED',
    'admin_users',
    p_target_uid::text,
    left(format('Updated %s -> %s (%s)', v_target.email, p_role, v_next_status), 300),
    jsonb_build_object(
      'previousRole', v_target.role,
      'nextRole', p_role,
      'previousStatus', v_target.status,
      'nextStatus', v_next_status,
      'driverId', v_driver_id
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'ok', true,
    'targetUid', p_target_uid,
    'role', p_role,
    'status', v_next_status,
    'driverId', v_driver_id
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (v_idem, 'update_admin_user_role_atomic', v_actor.uid::text, v_response);
  END IF;

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_admin_invitation_atomic(
  p_actor_uid uuid,
  p_invitation_id text,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_resp jsonb;
  v_inv public.admin_invitations%ROWTYPE;
  v_clean_id text := trim(COALESCE(p_invitation_id, ''));
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(p_actor_uid, ARRAY['OWNER']);

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || v_idem));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  IF v_clean_id !~ '^[a-zA-Z0-9_-]{1,128}$' THEN
    RAISE EXCEPTION 'INVALID_INVITATION_ID';
  END IF;

  SELECT * INTO v_inv
  FROM public.admin_invitations
  WHERE id = v_clean_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'INVITE_NOT_PENDING';
  END IF;

  UPDATE public.admin_invitations
  SET status = 'revoked'
  WHERE id = v_clean_id;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'ADMIN_INVITE_REVOKED',
    'admin_invitations',
    v_clean_id,
    left(format('Revoked admin invitation %s', v_clean_id), 300),
    jsonb_build_object('email', v_inv.email, 'role', v_inv.role)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'ok', true,
    'invitationId', v_clean_id
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (v_idem, 'revoke_admin_invitation_atomic', v_actor.uid::text, v_response);
  END IF;

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_admin_user_access_atomic(
  p_actor_uid uuid,
  p_target_uid uuid,
  p_primary_owner_email text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_resp jsonb;
  v_target public.admin_users%ROWTYPE;
  v_primary_owner text := lower(trim(COALESCE(p_primary_owner_email, '')));
  v_existing_drv public.drivers%ROWTYPE;
  v_driver_id text := NULL;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(p_actor_uid, ARRAY['OWNER']);

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || v_idem));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  IF p_target_uid IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET_UID';
  END IF;
  IF p_target_uid = p_actor_uid THEN
    RAISE EXCEPTION 'SELF_REVOCATION_FORBIDDEN';
  END IF;

  SELECT * INTO v_target
  FROM public.admin_users
  WHERE uid = p_target_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMIN_NOT_FOUND';
  END IF;

  IF v_target.role = 'OWNER' OR (v_primary_owner <> '' AND lower(v_target.email) = v_primary_owner) THEN
    RAISE EXCEPTION 'PRIMARY_OWNER_PROTECTED';
  END IF;

  UPDATE public.admin_users
  SET
    status = 'revoked',
    updated_at = now()
  WHERE uid = p_target_uid;

  SELECT * INTO v_existing_drv
  FROM public.drivers
  WHERE user_uid = p_target_uid
  FOR UPDATE;

  IF FOUND THEN
    v_driver_id := v_existing_drv.id;
    PERFORM public.erp_apply_driver_upsert(
      v_existing_drv.id,
      p_target_uid,
      v_existing_drv.full_name,
      v_existing_drv.phone,
      v_existing_drv.vehicle_info,
      false
    );
  END IF;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'ADMIN_ACCESS_REVOKED',
    'admin_users',
    p_target_uid::text,
    left(format('Revoked access for %s', v_target.email), 300),
    jsonb_build_object(
      'email', v_target.email,
      'previousRole', v_target.role,
      'driverDeactivated', v_driver_id
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'ok', true,
    'targetUid', p_target_uid,
    'driverId', v_driver_id
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (v_idem, 'revoke_admin_user_access_atomic', v_actor.uid::text, v_response);
  END IF;

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Phase 3: Atomic Legacy Order Status & Product Inline Flags RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_admin_order_status_atomic(
  p_actor_uid uuid,
  p_order_id text,
  p_next_status text,
  p_note text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_resp jsonb;
  v_order public.orders%ROWTYPE;
  v_clean_note text;
  v_entry jsonb;
  v_history jsonb;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'CATALOG_EDITOR', 'ORDER_MANAGER', 'SUPPORT_VIEWER']
  );

  IF v_actor.role <> 'OWNER' THEN
    IF jsonb_typeof(v_actor.permissions) = 'object' AND (v_actor.permissions ? 'manageOrders') THEN
      IF COALESCE((v_actor.permissions->>'manageOrders')::boolean, false) IS NOT TRUE THEN
        RAISE EXCEPTION 'PERMISSION_DENIED:manageOrders';
      END IF;
    ELSIF v_actor.role NOT IN ('MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ORDER_MANAGER', 'SUPPORT_VIEWER') THEN
      RAISE EXCEPTION 'FORBIDDEN_ROLE:%', v_actor.role;
    END IF;
  END IF;

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || v_idem));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  IF p_next_status NOT IN ('new', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_ORDER_STATUS';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND:%', p_order_id;
  END IF;

  v_clean_note := COALESCE(
    NULLIF(left(trim(COALESCE(p_note, '')), 240), ''),
    'Status updated to ' || p_next_status
  );

  v_entry := jsonb_build_object(
    'status', p_next_status,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updatedBy', v_actor.email,
    'note', v_clean_note
  );

  v_history := CASE
    WHEN v_order.status_history IS NOT NULL AND jsonb_typeof(v_order.status_history) = 'array'
      THEN v_order.status_history
    ELSE '[]'::jsonb
  END || jsonb_build_array(v_entry);

  IF jsonb_array_length(v_history) > 20 THEN
    SELECT COALESCE(jsonb_agg(sub.val ORDER BY sub.idx), '[]'::jsonb)
    INTO v_history
    FROM (
      SELECT t.val, t.idx
      FROM jsonb_array_elements(v_history) WITH ORDINALITY AS t(val, idx)
      ORDER BY t.idx DESC
      LIMIT 20
    ) sub;
  END IF;

  UPDATE public.orders
  SET
    status = p_next_status,
    status_history = v_history,
    updated_at = now()
  WHERE id = v_order.id;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'ORDER_STATUS_UPDATED',
    'orders',
    v_order.id,
    left(format('Order %s -> %s', v_order.order_number, p_next_status), 300),
    jsonb_build_object(
      'orderNumber', v_order.order_number,
      'previousStatus', v_order.status,
      'nextStatus', p_next_status,
      'note', v_clean_note
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'ok', true,
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'status', p_next_status
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (v_idem, 'update_admin_order_status_atomic', v_actor.uid::text, v_response);
  END IF;

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_product_flags_atomic(
  p_actor_uid uuid,
  p_product_id text,
  p_is_active boolean DEFAULT NULL,
  p_is_available boolean DEFAULT NULL,
  p_is_featured boolean DEFAULT NULL,
  p_is_popular boolean DEFAULT NULL,
  p_is_new boolean DEFAULT NULL,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_resp jsonb;
  v_prod public.products%ROWTYPE;
  v_inv_owner text;
  v_next_active boolean;
  v_next_available boolean;
  v_next_featured boolean;
  v_next_popular boolean;
  v_next_new boolean;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'CATALOG_EDITOR', 'ORDER_MANAGER', 'SUPPORT_VIEWER']
  );

  IF v_actor.role <> 'OWNER' THEN
    IF jsonb_typeof(v_actor.permissions) = 'object' AND (v_actor.permissions ? 'manageProducts') THEN
      IF COALESCE((v_actor.permissions->>'manageProducts')::boolean, false) IS NOT TRUE THEN
        RAISE EXCEPTION 'PERMISSION_DENIED:manageProducts';
      END IF;
    ELSIF v_actor.role NOT IN ('MANAGER', 'WAREHOUSE_EMPLOYEE', 'CATALOG_EDITOR') THEN
      RAISE EXCEPTION 'FORBIDDEN_ROLE:%', v_actor.role;
    END IF;
  END IF;

  IF p_is_active IS NULL
     AND p_is_available IS NULL
     AND p_is_featured IS NULL
     AND p_is_popular IS NULL
     AND p_is_new IS NULL THEN
    RAISE EXCEPTION 'INVALID_FLAGS_PATCH';
  END IF;

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || v_idem));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  IF p_is_available IS NOT NULL AND v_prod.track_stock = true THEN
    SELECT to_jsonb(s)->>'inventory_write_owner' INTO v_inv_owner
    FROM public.store_settings s
    WHERE s.id = 'main'
    FOR SHARE;

    IF COALESCE(v_inv_owner, 'legacy_storefront') <> 'legacy_storefront' THEN
      RAISE EXCEPTION 'LEGACY_STOCK_WRITE_RETIRED:%', COALESCE(v_inv_owner, 'wholesale_erp');
    END IF;
  END IF;

  v_next_active := COALESCE(p_is_active, v_prod.is_active);
  v_next_available := COALESCE(p_is_available, v_prod.is_available);
  v_next_featured := COALESCE(p_is_featured, v_prod.is_featured);
  v_next_popular := COALESCE(p_is_popular, v_prod.is_popular);
  v_next_new := COALESCE(p_is_new, v_prod.is_new);

  UPDATE public.products
  SET
    is_active = v_next_active,
    is_available = v_next_available,
    is_featured = v_next_featured,
    is_popular = v_next_popular,
    is_new = v_next_new,
    updated_at = now()
  WHERE id = v_prod.id;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'PRODUCT_FLAGS_UPDATED',
    'products',
    v_prod.id,
    left(
      format(
        'Updated flags for %s (active=%s, available=%s, featured=%s, popular=%s, new=%s)',
        v_prod.id, v_next_active, v_next_available, v_next_featured, v_next_popular, v_next_new
      ),
      300
    ),
    jsonb_build_object(
      'isActive', v_next_active,
      'isAvailable', v_next_available,
      'isFeatured', v_next_featured,
      'isPopular', v_next_popular,
      'isNew', v_next_new
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'ok', true,
    'productId', v_prod.id,
    'isActive', v_next_active,
    'isAvailable', v_next_available,
    'isFeatured', v_next_featured,
    'isPopular', v_next_popular,
    'isNew', v_next_new
  );

  IF v_idem IS NOT NULL THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (v_idem, 'update_product_flags_atomic', v_actor.uid::text, v_response);
  END IF;

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Strict Function Execute Grants (service_role Only)
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.upsert_product_unit_atomic(uuid, text, text, text, integer, bigint, text, boolean, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deactivate_product_unit_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bootstrap_primary_owner_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_admin_invitation_atomic(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_admin_invitation_atomic(uuid, text, text, text, text, jsonb, timestamptz, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_admin_user_role_atomic(uuid, uuid, text, jsonb, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_admin_invitation_atomic(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_admin_user_access_atomic(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_admin_order_status_atomic(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_product_flags_atomic(uuid, text, boolean, boolean, boolean, boolean, boolean, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.upsert_product_unit_atomic(uuid, text, text, text, integer, bigint, text, boolean, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.deactivate_product_unit_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bootstrap_primary_owner_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_admin_invitation_atomic(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_admin_invitation_atomic(uuid, text, text, text, text, jsonb, timestamptz, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_admin_user_role_atomic(uuid, uuid, text, jsonb, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_admin_invitation_atomic(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_admin_user_access_atomic(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_admin_order_status_atomic(uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_product_flags_atomic(uuid, text, boolean, boolean, boolean, boolean, boolean, text) TO service_role;

COMMIT;
