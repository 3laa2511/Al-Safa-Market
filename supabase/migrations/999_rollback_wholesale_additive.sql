-- ============================================================================
-- Non-Destructive Rollback Script (Pre-Production / Pre-Cutover Additive Undo)
-- IMPORTANT:
--   - ONLY execute if rolling back Phase 2 additive objects BEFORE wholesale
--     transactions are recorded in production.
--   - Does NOT touch legacy store_settings, categories, products, promotions,
--     coupons, orders, store_meta, admin_users, admin_invitations, or audit_logs rows.
-- ============================================================================

BEGIN;

-- 0. Safety Guard FIRST: Refuse rollback if ANY live wholesale financial data exists
DO $$
DECLARE
  v_count bigint := 0;
BEGIN
  IF to_regclass('public.invoices') IS NOT NULL THEN
    SELECT v_count + count(*) INTO v_count FROM public.invoices;
  END IF;
  IF to_regclass('public.payments') IS NOT NULL THEN
    SELECT v_count + count(*) INTO v_count FROM public.payments;
  END IF;
  IF to_regclass('public.customer_ledger_transactions') IS NOT NULL THEN
    SELECT v_count + count(*) INTO v_count FROM public.customer_ledger_transactions;
  END IF;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'ROLLBACK_ABORTED_LIVE_FINANCIAL_DATA_EXISTS: Take logical backup before manual archival';
  END IF;
END $$;

-- 1. Drop Wholesale & Phase 2.1 RPCs
DROP FUNCTION IF EXISTS public.update_product_flags_atomic(uuid, text, boolean, boolean, boolean, boolean, boolean, text);
DROP FUNCTION IF EXISTS public.update_admin_order_status_atomic(uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.revoke_admin_user_access_atomic(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.revoke_admin_invitation_atomic(uuid, text, text);
DROP FUNCTION IF EXISTS public.update_admin_user_role_atomic(uuid, uuid, text, jsonb, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.create_admin_invitation_atomic(uuid, text, text, text, text, jsonb, timestamptz, text, text, text, text);
DROP FUNCTION IF EXISTS public.accept_admin_invitation_atomic(uuid, text, text);
DROP FUNCTION IF EXISTS public.bootstrap_primary_owner_atomic(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.erp_sanitize_admin_permissions(jsonb, text);
DROP FUNCTION IF EXISTS public.deactivate_product_unit_atomic(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.upsert_product_unit_atomic(uuid, text, text, text, integer, bigint, text, boolean, boolean, text, text);
DROP FUNCTION IF EXISTS public.deactivate_customer_price_atomic(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.upsert_customer_price_atomic(uuid, text, text, text, bigint, boolean, text, text);
DROP FUNCTION IF EXISTS public.upsert_driver_atomic(uuid, text, uuid, text, text, text, boolean, boolean, text, text);
DROP FUNCTION IF EXISTS public.update_customer_credit_terms_atomic(uuid, text, bigint, integer, text, text);
DROP FUNCTION IF EXISTS public.cancel_sales_order_atomic(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.update_sales_order_atomic(uuid, text, jsonb, integer, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.create_sales_order_atomic(uuid, text, jsonb, integer, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.write_audit_log_atomic(text, text, text, text, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.close_cash_register_atomic(uuid, date, bigint, text);
DROP FUNCTION IF EXISTS public.record_expense_atomic(uuid, text, text, bigint, text, date, text);
DROP FUNCTION IF EXISTS public.record_financial_adjustment_atomic(uuid, text, text, bigint, text, text);
DROP FUNCTION IF EXISTS public.process_return_atomic(uuid, text, jsonb, text, text, text);
DROP FUNCTION IF EXISTS public.cancel_confirmed_invoice_atomic(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.reconcile_driver_cash_handover_atomic(uuid, text, bigint, jsonb, text, text);
DROP FUNCTION IF EXISTS public.submit_driver_cash_handover_atomic(uuid, text, bigint, text, text, text);
DROP FUNCTION IF EXISTS public.update_delivery_status_atomic(uuid, text, text, bigint, text, text, text);
DROP FUNCTION IF EXISTS public.assign_driver_delivery_atomic(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.record_payment_atomic(uuid, text, bigint, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.confirm_invoice_atomic(uuid, text, jsonb, integer, bigint, bigint, text, text, text, boolean, text, text, text, text);
DROP FUNCTION IF EXISTS public.adjust_stock_atomic(uuid, text, bigint, text, text, boolean, text);
DROP FUNCTION IF EXISTS public.receive_stock_purchase_atomic(uuid, text, text, jsonb, text, text);
DROP FUNCTION IF EXISTS public.create_customer_atomic(uuid, text, text, text, text, text, text, text, bigint, integer, bigint, text, text);
DROP FUNCTION IF EXISTS public.reconcile_customer_balance(uuid, text);
DROP FUNCTION IF EXISTS public.cutover_legacy_to_wholesale_inventory_atomic(uuid);
DROP FUNCTION IF EXISTS public.erp_apply_product_unit_deactivate(text);
DROP FUNCTION IF EXISTS public.erp_apply_product_unit_upsert(text, text, text, text, integer, bigint, text, boolean, boolean);
DROP FUNCTION IF EXISTS public.erp_apply_customer_price_deactivate(text, text);
DROP FUNCTION IF EXISTS public.erp_apply_customer_price_upsert(text, text, text, text, bigint, boolean, text);
DROP FUNCTION IF EXISTS public.erp_apply_driver_upsert(text, uuid, text, text, text, boolean);
DROP FUNCTION IF EXISTS public.erp_apply_customer_credit_terms_update(text, bigint, integer);
DROP FUNCTION IF EXISTS public.erp_apply_sales_order_cancel(text, text, text);
DROP FUNCTION IF EXISTS public.erp_apply_sales_order_upsert(text, text, text, text, text, bigint, integer, bigint, integer, bigint, bigint, bigint, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.erp_apply_sales_order_conversion(text, text, text);
DROP FUNCTION IF EXISTS public.erp_is_product_unit_referenced(text);
DROP FUNCTION IF EXISTS public.erp_apply_product_stock_update(text, bigint, boolean, bigint);
DROP FUNCTION IF EXISTS public.erp_apply_invoice_financial_update(text, text, bigint, bigint, bigint, text, text, text);
DROP FUNCTION IF EXISTS public.erp_apply_customer_ledger_update(text, bigint, bigint, bigint, bigint);
DROP FUNCTION IF EXISTS public.assert_inventory_owned_by_wholesale();
DROP FUNCTION IF EXISTS public.assert_erp_actor_permission(uuid, text[]);

-- 1b. Drop Additive Phase 2.1 Columns on Legacy Tables
DO $$
BEGIN
  IF to_regclass('public.admin_invitations') IS NOT NULL THEN
    ALTER TABLE public.admin_invitations
      DROP COLUMN IF EXISTS driver_vehicle_info,
      DROP COLUMN IF EXISTS driver_phone;
  END IF;
END $$;

-- 2. Drop Views
DROP VIEW IF EXISTS public.driver_cash_summary_view;
DROP VIEW IF EXISTS public.customer_balances_view;

-- 3. Drop Triggers Added to Legacy Tables
DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON public.audit_logs;
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
DO $$
BEGIN
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.audit_logs TO service_role;
  END IF;
END $$;

-- 4. Drop New Wholesale Tables (cascades their RLS policies & table triggers safely)
DROP TABLE IF EXISTS public.cash_register_closings;
DROP TABLE IF EXISTS public.cash_register_entries;
DROP TABLE IF EXISTS public.expenses;
DROP TABLE IF EXISTS public.return_items;
DROP TABLE IF EXISTS public.returns;
DROP TABLE IF EXISTS public.driver_cash_handovers;
DROP TABLE IF EXISTS public.delivery_items;
DROP TABLE IF EXISTS public.deliveries;
DROP TABLE IF EXISTS public.drivers;
DROP TABLE IF EXISTS public.payments;
DROP TABLE IF EXISTS public.invoice_items;
DROP TABLE IF EXISTS public.invoices;
DROP TABLE IF EXISTS public.sales_order_items;
DROP TABLE IF EXISTS public.sales_orders;
DROP TABLE IF EXISTS public.customer_ledger_transactions;
DROP TABLE IF EXISTS public.customer_prices;
DROP TABLE IF EXISTS public.customers;
DROP TABLE IF EXISTS public.stock_movements;
DROP TABLE IF EXISTS public.stock_purchase_items;
DROP TABLE IF EXISTS public.stock_purchases;
DROP TABLE IF EXISTS public.product_units;
DROP TABLE IF EXISTS public.erp_idempotency_keys;

-- 5. Drop RLS Role Helper, Trigger Functions, & Internal Writer Roles
DROP POLICY IF EXISTS erp_writer_select_products ON public.products;
DROP POLICY IF EXISTS erp_writer_update_products ON public.products;
DROP TRIGGER IF EXISTS trg_guard_products_inventory_owner ON public.products;
DROP FUNCTION IF EXISTS public.guard_legacy_product_stock_writes();
DROP FUNCTION IF EXISTS public.current_active_erp_role();
DROP FUNCTION IF EXISTS public.erp_guard_product_units_mutation();
DROP FUNCTION IF EXISTS public.erp_guard_customer_prices_mutation();
DROP FUNCTION IF EXISTS public.erp_guard_driver_mutation();
DROP FUNCTION IF EXISTS public.erp_guard_sales_order_item_mutation();
DROP FUNCTION IF EXISTS public.erp_guard_sales_order_mutation();
DROP FUNCTION IF EXISTS public.erp_guard_invoice_mutation();
DROP FUNCTION IF EXISTS public.erp_guard_customer_cached_aggregates();
DROP FUNCTION IF EXISTS public.erp_forbid_truncate();
DROP FUNCTION IF EXISTS public.erp_forbid_mutation();

DO $$
DECLARE
  v_role text;
  v_member text;
  v_granted_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['erp_inventory_writer', 'erp_ledger_writer']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      -- 1. Revoke this internal writer role from every member dynamically (migration/RPC owner, etc.)
      FOR v_member IN
        SELECT DISTINCT m.rolname
        FROM pg_auth_members am
        JOIN pg_roles r ON r.oid = am.roleid
        JOIN pg_roles m ON m.oid = am.member
        WHERE r.rolname = v_role
      LOOP
        EXECUTE format('REVOKE %I FROM %I', v_role, v_member);
      END LOOP;

      IF current_user <> v_role THEN
        EXECUTE format('REVOKE %I FROM %I', v_role, current_user);
      END IF;

      -- 2. Revoke any roles granted TO the writer role
      FOR v_granted_role IN
        SELECT DISTINCT r.rolname
        FROM pg_auth_members am
        JOIN pg_roles r ON r.oid = am.roleid
        JOIN pg_roles m ON m.oid = am.member
        WHERE m.rolname = v_role
      LOOP
        EXECUTE format('REVOKE %I FROM %I', v_granted_role, v_role);
      END LOOP;

      -- 3. Revoke any remaining object/schema privileges held by the role
      IF to_regclass('public.products') IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON TABLE public.products FROM %I', v_role);
      END IF;
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', v_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', v_role);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', v_role);
      EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', v_role);

      EXECUTE format('DROP ROLE %I', v_role);
    END IF;
  END LOOP;
END $$;

-- 5. Drop Sequences
DROP SEQUENCE IF EXISTS public.purchase_number_seq;
DROP SEQUENCE IF EXISTS public.return_number_seq;
DROP SEQUENCE IF EXISTS public.handover_number_seq;
DROP SEQUENCE IF EXISTS public.delivery_number_seq;
DROP SEQUENCE IF EXISTS public.payment_number_seq;
DROP SEQUENCE IF EXISTS public.invoice_number_seq;
DROP SEQUENCE IF EXISTS public.sales_order_number_seq;
DROP SEQUENCE IF EXISTS public.customer_code_seq;

COMMIT;
