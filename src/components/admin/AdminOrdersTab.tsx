import React, { useMemo, useState } from 'react';
import { Clock, Download, ExternalLink, MessageCircle, Printer, Search, X } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { translateUnit } from '../../i18n/translations';
import type { Order, OrderStatus, StoreSettings } from '../../types/market';
import {
  buildCustomerWhatsAppUrl,
  formatCurrency,
  formatDateTime,
} from '../../utils/marketLogic';
import { downloadCsvFile, exportOrdersCsv } from '../../utils/csvExport';
import { updateOrderStatus } from '../../services/storeService';

interface AdminOrdersTabProps {
  orders: Order[];
  settings: StoreSettings;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  new: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
  confirmed: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30',
  preparing: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30',
  out_for_delivery:
    'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30',
  delivered:
    'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
  cancelled: 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30',
};

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  orders,
  settings,
  onNotify,
}) => {
  const { lang, t } = usePreferences();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerPhone.includes(q) ||
        order.deliveryArea.toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const handleStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    if (updatingStatus || order.status === nextStatus) return;
    setUpdatingStatus(true);
    try {
      await updateOrderStatus(order.id, nextStatus, lang);
      onNotify('ok', t.admin.orders.statusSavedMsg);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const storeName = lang === 'en' ? settings.storeNameEn : settings.storeNameAr;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#687078] dark:text-[#9CA3AF] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.admin.orders.searchPlaceholder}
              className="w-full h-10 ps-9 pe-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            {(
              ['all', 'new', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'] as const
            ).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  statusFilter === st
                    ? 'bg-[#F97316] text-white'
                    : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-white'
                }`}
              >
                {st === 'all' ? `${t.common.all} (${orders.length})` : t.orderStatus[st]}
              </button>
            ))}

            <button
              type="button"
              data-testid="export-orders-csv-btn"
              disabled={filteredOrders.length === 0}
              onClick={() => {
                const csv = exportOrdersCsv(filteredOrders, lang);
                const stamp = new Date().toISOString().slice(0, 10);
                downloadCsvFile(`alsafa-orders-${stamp}.csv`, csv);
              }}
              className="px-3 py-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#1C222B] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:border-[#F97316] disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#F97316]" />
              <span>{t.admin.orders.exportCsvBtn}</span>
            </button>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#687078] dark:text-[#9CA3AF]">
            {t.admin.orders.emptyList}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-start">
                <thead>
                  <tr className="border-b border-[#E2E5E0] dark:border-white/10 text-xs text-[#687078] dark:text-[#9CA3AF]">
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colOrderNum}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colDate}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colCustomer}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colPhone}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colTotal}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colPayment}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colStatus}</th>
                    <th className="py-3 px-3 font-semibold text-start">{t.admin.orders.colAction}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5E0] dark:divide-white/10">
                  {filteredOrders.map((order) => (
                    <tr
                      key={order.id}
                      className={`hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] transition-colors ${
                        order.status === 'new' ? 'bg-amber-500/5' : ''
                      }`}
                    >
                      <td className="py-3 px-3 font-mono-num font-bold">{order.orderNumber}</td>
                      <td className="py-3 px-3 text-xs text-[#687078] dark:text-[#9CA3AF] font-tabular">
                        {formatDateTime(order.createdAt, lang)}
                      </td>
                      <td className="py-3 px-3 font-medium">{order.customerName}</td>
                      <td className="py-3 px-3 font-mono-num text-xs" dir="ltr">
                        {order.customerPhone}
                      </td>
                      <td className="py-3 px-3 font-bold font-tabular text-[#F97316]">
                        {formatCurrency(order.total, lang)}
                      </td>
                      <td className="py-3 px-3 text-xs text-[#687078] dark:text-[#9CA3AF]">
                        {t.common.cashOnDelivery}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                            STATUS_BADGE_STYLES[order.status]
                          }`}
                        >
                          {t.orderStatus[order.status]}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(order.id)}
                          className="px-3 py-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 text-xs font-semibold hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
                        >
                          {t.admin.orders.detailsBtn}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden space-y-3">
              {filteredOrders.map((order) => (
                <div
                  key={order.id}
                  className={`p-4 rounded-xl border ${
                    order.status === 'new'
                      ? 'border-amber-500/40 bg-amber-500/5'
                      : 'border-[#E2E5E0] dark:border-white/10 bg-[#F6F7F4]/60 dark:bg-[#1C222B]'
                  } space-y-2`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num font-bold text-sm">{order.orderNumber}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-semibold ${
                        STATUS_BADGE_STYLES[order.status]
                      }`}
                    >
                      {t.orderStatus[order.status]}
                    </span>
                  </div>
                  <div className="text-xs text-[#687078] dark:text-[#9CA3AF] flex justify-between">
                    <span>{order.customerName}</span>
                    <span className="font-mono-num" dir="ltr">
                      {order.customerPhone}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E2E5E0] dark:border-white/10">
                    <span className="font-bold text-sm font-tabular text-[#F97316]">
                      {formatCurrency(order.total, lang)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedOrderId(order.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#F97316] text-white text-xs font-semibold cursor-pointer"
                    >
                      {t.admin.orders.detailsBtn}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Order Detail Modal / Printable Sheet */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-title"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 w-full sm:max-w-2xl sm:rounded-2xl max-h-[94vh] overflow-y-auto shadow-2xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E5E0] dark:border-white/10">
              <div>
                <h3 id="order-detail-title" className="font-display font-extrabold text-lg">
                  {t.admin.orders.detailTitle}{' '}
                  <span className="font-mono-num text-[#F97316]">{selectedOrder.orderNumber}</span>
                </h3>
                <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5 font-tabular">
                  {formatDateTime(selectedOrder.createdAt, lang)} · {t.common.cashOnDelivery}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label={t.common.close}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] no-print cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-[#F6F7F4] dark:bg-[#1C222B] p-4 rounded-xl border border-[#E2E5E0] dark:border-white/10">
              <div>
                <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                  {t.admin.orders.colCustomer}
                </span>
                <strong>{selectedOrder.customerName}</strong>
              </div>
              <div>
                <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                  {t.admin.orders.colPhone}
                </span>
                <strong className="font-mono-num" dir="ltr">
                  {selectedOrder.customerPhone}
                </strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                  {t.checkout.areaLabel.replace('*', '').trim()}
                </span>
                <strong>
                  {selectedOrder.deliveryArea} — {selectedOrder.deliveryAddress}
                </strong>
                {selectedOrder.landmark && (
                  <span className="block text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
                    {t.checkout.landmarkLabel}: {selectedOrder.landmark}
                  </span>
                )}
              </div>
              {selectedOrder.preferredDeliveryTime && (
                <div>
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.checkout.preferredTimeLabel}
                  </span>
                  <span>{selectedOrder.preferredDeliveryTime}</span>
                </div>
              )}
              {selectedOrder.notes && (
                <div>
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.checkout.notesLabel}
                  </span>
                  <span>{selectedOrder.notes}</span>
                </div>
              )}
            </div>

            <div>
              <h4 className="font-display font-bold text-sm mb-2">
                {t.admin.orders.itemsHeading}
              </h4>
              <div className="border border-[#E2E5E0] dark:border-white/10 rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-[#F6F7F4] dark:bg-[#1C222B] text-xs text-[#687078] dark:text-[#9CA3AF]">
                    <tr>
                      <th className="py-2 px-3 text-start">{t.admin.orders.itemName}</th>
                      <th className="py-2 px-3 text-start">{t.admin.orders.itemQty}</th>
                      <th className="py-2 px-3 text-start">{t.admin.orders.itemPrice}</th>
                      <th className="py-2 px-3 text-start">{t.admin.orders.itemTotal}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5E0] dark:divide-white/10">
                    {selectedOrder.items.map((item, idx) => (
                      <tr key={`${item.productId}-${idx}`}>
                        <td className="py-2 px-3 font-medium">{item.name}</td>
                        <td className="py-2 px-3 font-tabular">
                          {item.quantity} × {translateUnit(item.unit, lang)}
                        </td>
                        <td className="py-2 px-3 font-tabular">
                          {formatCurrency(item.unitPrice, lang)}
                        </td>
                        <td className="py-2 px-3 font-bold font-tabular">
                          {formatCurrency(item.lineTotal, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 space-y-1 text-sm max-w-xs ms-auto">
                <div className="flex justify-between text-[#687078] dark:text-[#9CA3AF]">
                  <span>{t.cart.subtotal}:</span>
                  <span className="font-tabular">{formatCurrency(selectedOrder.subtotal, lang)}</span>
                </div>
                {Number(selectedOrder.couponDiscount || 0) > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                    <span>
                      {t.admin.orders.couponLabel}
                      {selectedOrder.couponCode ? ` (${selectedOrder.couponCode})` : ''}:
                    </span>
                    <span className="font-tabular">
                      -{formatCurrency(Number(selectedOrder.couponDiscount), lang)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#687078] dark:text-[#9CA3AF]">
                  <span>{t.cart.deliveryFee}:</span>
                  <span className="font-tabular">
                    {formatCurrency(selectedOrder.deliveryFee, lang)}
                  </span>
                </div>
                <div className="flex justify-between font-extrabold text-base pt-1 border-t border-[#E2E5E0] dark:border-white/10">
                  <span>{t.admin.orders.colTotal}:</span>
                  <span className="font-tabular text-[#F97316]">
                    {formatCurrency(selectedOrder.total, lang)}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#E2E5E0] dark:border-white/10 no-print">
              <span className="text-xs font-bold text-[#687078] dark:text-[#9CA3AF] block">
                {t.admin.orders.updateStatusLabel}
              </span>
              <div className="flex flex-wrap gap-2">
                {(
                  ['confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'] as const
                ).map((nextSt) => (
                  <button
                    key={nextSt}
                    type="button"
                    disabled={updatingStatus || selectedOrder.status === nextSt}
                    onClick={() => handleStatusChange(selectedOrder, nextSt)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                      selectedOrder.status === nextSt
                        ? 'bg-[#F97316] text-white border-[#F97316]'
                        : 'bg-white dark:bg-[#1C222B] text-[#14171A] dark:text-[#F4F5F7] border-[#D5D9D2] dark:border-white/15 hover:bg-[#F6F7F4] dark:hover:bg-[#232A36]'
                    }`}
                  >
                    {t.orderStatus[nextSt]}
                  </button>
                ))}
              </div>
            </div>

            {selectedOrder.statusHistory && selectedOrder.statusHistory.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[#E2E5E0] dark:border-white/10">
                <span className="text-xs font-bold text-[#687078] dark:text-[#9CA3AF] flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{t.admin.orders.historyLabel}</span>
                </span>
                <ul className="space-y-1 text-xs text-[#687078] dark:text-[#9CA3AF]">
                  {selectedOrder.statusHistory.map((entry, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2">
                      <span>
                        <strong className="text-[#14171A] dark:text-[#F4F5F7]">
                          {t.orderStatus[entry.status]}
                        </strong>
                        {entry.note ? ` — ${entry.note}` : ''}
                      </span>
                      <span className="font-tabular opacity-75">
                        {formatDateTime(entry.updatedAt, lang)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#E2E5E0] dark:border-white/10 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2.5 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-xs font-bold flex items-center gap-2 hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{t.admin.orders.printBtn}</span>
              </button>

              {buildCustomerWhatsAppUrl(
                selectedOrder.customerPhone,
                lang === 'en'
                  ? `Hello ${selectedOrder.customerName}, regarding your order ${selectedOrder.orderNumber} from ${storeName}`
                  : `مرحبًا ${selectedOrder.customerName}، بخصوص طلبك رقم ${selectedOrder.orderNumber} من ${storeName}`
              ) && (
                <a
                  href={
                    buildCustomerWhatsAppUrl(
                      selectedOrder.customerPhone,
                      lang === 'en'
                        ? `Hello ${selectedOrder.customerName}, regarding your order ${selectedOrder.orderNumber} from ${storeName}`
                        : `مرحبًا ${selectedOrder.customerName}، بخصوص طلبك رقم ${selectedOrder.orderNumber} من ${storeName}`
                    ) || '#'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-[#25D366] text-white text-xs font-bold flex items-center gap-2 hover:opacity-95"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t.admin.orders.whatsappCustomerBtn}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
