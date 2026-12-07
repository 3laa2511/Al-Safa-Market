-- ============================================================================
-- Migration 003: Wholesale Row-Level Security (Fail-Closed) & Role Isolation
-- Security Model:
--   - anon: ZERO access to B2B customers, ledger, supplier costs, invoices,
--           payments, expenses, cash register, drivers, deliveries, or returns.
--   - authenticated: Strictly scoped SELECT by active role in public.admin_users.
--     * DRIVER can ONLY read their own driver row, assigned deliveries,
--       delivery items, and their own cash handovers.
--     * Direct INSERT/UPDATE/DELETE from client roles is denied on all
--       financial/inventory/ledger tables; mutations go through Vercel/Node
--       backend API routes -> service_role -> validated SECURITY DEFINER RPCs.
--   - service_role: Full backend access for server API handlers.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_active_erp_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role
  FROM public.admin_users
  WHERE uid = auth.uid()
    AND status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_active_erp_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_active_erp_role() TO authenticated, service_role;

-- Enforce security_invoker on summary views (PostgreSQL 15+)
ALTER VIEW public.customer_balances_view SET (security_invoker = true);
ALTER VIEW public.driver_cash_summary_view SET (security_invoker = true);

-- Enable RLS on all new wholesale tables (fail-closed by default)
ALTER TABLE public.erp_idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_cash_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_register_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_register_closings ENABLE ROW LEVEL SECURITY;

-- Table-level privilege hardening
REVOKE ALL ON TABLE
  public.erp_idempotency_keys,
  public.product_units,
  public.stock_purchases,
  public.stock_purchase_items,
  public.stock_movements,
  public.customers,
  public.customer_prices,
  public.customer_ledger_transactions,
  public.sales_orders,
  public.sales_order_items,
  public.invoices,
  public.invoice_items,
  public.payments,
  public.drivers,
  public.deliveries,
  public.delivery_items,
  public.driver_cash_handovers,
  public.returns,
  public.return_items,
  public.expenses,
  public.cash_register_entries,
  public.cash_register_closings,
  public.customer_balances_view,
  public.driver_cash_summary_view
FROM PUBLIC, anon;

GRANT SELECT ON TABLE
  public.product_units,
  public.stock_purchases,
  public.stock_purchase_items,
  public.stock_movements,
  public.customers,
  public.customer_prices,
  public.customer_ledger_transactions,
  public.sales_orders,
  public.sales_order_items,
  public.invoices,
  public.invoice_items,
  public.payments,
  public.drivers,
  public.deliveries,
  public.delivery_items,
  public.driver_cash_handovers,
  public.returns,
  public.return_items,
  public.expenses,
  public.cash_register_entries,
  public.cash_register_closings,
  public.customer_balances_view,
  public.driver_cash_summary_view
TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Narrow service_role privileges on financial/ledger-protected tables:
-- service_role has NO direct INSERT, DELETE, TRUNCATE, or financial UPDATE on
-- customers or invoices; record creation must go through audited SECURITY DEFINER
-- RPCs (create_customer_atomic, confirm_invoice_atomic) and financial updates
-- must go through audited RPCs -> erp_ledger_writer gates.
-- service_role retains SELECT and UPDATE on non-financial profile/delivery fields only.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.customers FROM service_role;
GRANT UPDATE (
  shop_name, owner_name, phone, whatsapp, address, delivery_area, tax_number,
  credit_limit_piasters, payment_terms_days, is_active, notes, updated_at
) ON TABLE public.customers TO service_role;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.invoices FROM service_role;
GRANT UPDATE (delivery_status, notes, updated_at) ON TABLE public.invoices TO service_role;

-- RLS policies for narrow erp_ledger_writer internal role (NOSUPERUSER, no BYPASSRLS)
DROP POLICY IF EXISTS erp_ledger_writer_select_customers ON public.customers;
CREATE POLICY erp_ledger_writer_select_customers
  ON public.customers FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_customers ON public.customers;
CREATE POLICY erp_ledger_writer_update_customers
  ON public.customers FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_select_invoices ON public.invoices;
CREATE POLICY erp_ledger_writer_select_invoices
  ON public.invoices FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_invoices ON public.invoices;
CREATE POLICY erp_ledger_writer_update_invoices
  ON public.invoices FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- Scoped Read Policies for Active Authenticated ERP Staff
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS erp_read_product_units ON public.product_units;
CREATE POLICY erp_read_product_units
  ON public.product_units FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN (
      'OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'CATALOG_EDITOR'
    )
  );

DROP POLICY IF EXISTS erp_read_stock_purchases ON public.stock_purchases;
CREATE POLICY erp_read_stock_purchases
  ON public.stock_purchases FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_stock_purchase_items ON public.stock_purchase_items;
CREATE POLICY erp_read_stock_purchase_items
  ON public.stock_purchase_items FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_stock_movements ON public.stock_movements;
CREATE POLICY erp_read_stock_movements
  ON public.stock_movements FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_customers ON public.customers;
CREATE POLICY erp_read_customers
  ON public.customers FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_customer_prices ON public.customer_prices;
CREATE POLICY erp_read_customer_prices
  ON public.customer_prices FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_customer_ledger ON public.customer_ledger_transactions;
CREATE POLICY erp_read_customer_ledger
  ON public.customer_ledger_transactions FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT', 'SALES_EMPLOYEE')
  );

DROP POLICY IF EXISTS erp_read_sales_orders ON public.sales_orders;
CREATE POLICY erp_read_sales_orders
  ON public.sales_orders FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_sales_order_items ON public.sales_order_items;
CREATE POLICY erp_read_sales_order_items
  ON public.sales_order_items FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_invoices ON public.invoices;
CREATE POLICY erp_read_invoices
  ON public.invoices FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_invoice_items ON public.invoice_items;
CREATE POLICY erp_read_invoice_items
  ON public.invoice_items FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_payments ON public.payments;
CREATE POLICY erp_read_payments
  ON public.payments FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT', 'SALES_EMPLOYEE')
  );

-- Strict Driver Isolation: Drivers see ONLY their own driver profile, deliveries & handovers
DROP POLICY IF EXISTS erp_read_drivers ON public.drivers;
CREATE POLICY erp_read_drivers
  ON public.drivers FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'SALES_EMPLOYEE')
    OR (public.current_active_erp_role() = 'DRIVER' AND user_uid = auth.uid())
  );

DROP POLICY IF EXISTS erp_read_deliveries ON public.deliveries;
CREATE POLICY erp_read_deliveries
  ON public.deliveries FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'SALES_EMPLOYEE')
    OR (
      public.current_active_erp_role() = 'DRIVER'
      AND EXISTS (
        SELECT 1 FROM public.drivers d
        WHERE d.id = deliveries.driver_id AND d.user_uid = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS erp_read_delivery_items ON public.delivery_items;
CREATE POLICY erp_read_delivery_items
  ON public.delivery_items FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'SALES_EMPLOYEE')
    OR (
      public.current_active_erp_role() = 'DRIVER'
      AND EXISTS (
        SELECT 1 FROM public.deliveries del
        JOIN public.drivers d ON d.id = del.driver_id
        WHERE del.id = delivery_items.delivery_id AND d.user_uid = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS erp_read_driver_cash_handovers ON public.driver_cash_handovers;
CREATE POLICY erp_read_driver_cash_handovers
  ON public.driver_cash_handovers FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT')
    OR (
      public.current_active_erp_role() = 'DRIVER'
      AND EXISTS (
        SELECT 1 FROM public.drivers d
        WHERE d.id = driver_cash_handovers.driver_id AND d.user_uid = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS erp_read_returns ON public.returns;
CREATE POLICY erp_read_returns
  ON public.returns FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT', 'WAREHOUSE_EMPLOYEE', 'SALES_EMPLOYEE')
  );

DROP POLICY IF EXISTS erp_read_return_items ON public.return_items;
CREATE POLICY erp_read_return_items
  ON public.return_items FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT', 'WAREHOUSE_EMPLOYEE', 'SALES_EMPLOYEE')
  );

DROP POLICY IF EXISTS erp_read_expenses ON public.expenses;
CREATE POLICY erp_read_expenses
  ON public.expenses FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_cash_register_entries ON public.cash_register_entries;
CREATE POLICY erp_read_cash_register_entries
  ON public.cash_register_entries FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT')
  );

DROP POLICY IF EXISTS erp_read_cash_register_closings ON public.cash_register_closings;
CREATE POLICY erp_read_cash_register_closings
  ON public.cash_register_closings FOR SELECT TO authenticated
  USING (
    public.current_active_erp_role() IN ('OWNER', 'MANAGER', 'ACCOUNTANT')
  );
