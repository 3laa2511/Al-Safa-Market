import React, { useMemo, useState } from 'react';
import { CalendarClock, Pencil, Plus, Tag, Ticket, Trash2, X } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { interpolate } from '../../i18n/translations';
import { createCoupon, deleteCoupon, updateCoupon } from '../../services/storeService';
import type { Coupon } from '../../types/market';
import { formatCurrency } from '../../utils/marketLogic';

interface AdminCouponsTabProps {
  coupons: Coupon[];
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

function toLocalDateTimeInput(isoStr?: string): string {
  const dt = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function fromLocalDateTimeInput(val: string): string {
  if (!val) return new Date().toISOString();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export const AdminCouponsTab: React.FC<AdminCouponsTabProps> = ({ coupons, onNotify }) => {
  const { lang, t } = usePreferences();
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Coupon | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const displayedList = useMemo(() => coupons, [coupons]);

  const [form, setForm] = useState({
    code: '',
    descriptionAr: '',
    descriptionEn: '',
    discountType: 'percentage' as 'percentage' | 'fixed',
    discountValue: '10',
    minOrderAmount: '100',
    maxDiscountAmount: '50',
    maxUses: '',
    startAt: toLocalDateTimeInput(new Date().toISOString()),
    endAt: toLocalDateTimeInput(new Date(Date.now() + 30 * 86400000).toISOString()),
    isActive: true,
  });

  const openCreate = () => {
    setFormError(null);
    setEditing(null);
    setCreating(true);
    setForm({
      code: '',
      descriptionAr: '',
      descriptionEn: '',
      discountType: 'percentage',
      discountValue: '10',
      minOrderAmount: '100',
      maxDiscountAmount: '50',
      maxUses: '',
      startAt: toLocalDateTimeInput(new Date().toISOString()),
      endAt: toLocalDateTimeInput(new Date(Date.now() + 30 * 86400000).toISOString()),
      isActive: true,
    });
  };

  const openEdit = (coupon: Coupon) => {
    setFormError(null);
    setCreating(false);
    setEditing(coupon);
    setForm({
      code: coupon.code,
      descriptionAr: coupon.descriptionAr,
      descriptionEn: coupon.descriptionEn,
      discountType: coupon.discountType,
      discountValue: String(coupon.discountValue),
      minOrderAmount: String(coupon.minOrderAmount ?? 0),
      maxDiscountAmount:
        typeof coupon.maxDiscountAmount === 'number' ? String(coupon.maxDiscountAmount) : '',
      maxUses: typeof coupon.maxUses === 'number' ? String(coupon.maxUses) : '',
      startAt: toLocalDateTimeInput(coupon.startAt),
      endAt: toLocalDateTimeInput(coupon.endAt),
      isActive: coupon.isActive,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedCode = form.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(normalizedCode)) {
      setFormError(t.admin.coupons.validationCode);
      return;
    }

    const discountValue = Number(form.discountValue);
    if (
      form.discountType === 'percentage' &&
      (!Number.isFinite(discountValue) || discountValue < 1 || discountValue > 95)
    ) {
      setFormError(t.admin.coupons.validationDiscount);
      return;
    }
    if (
      form.discountType === 'fixed' &&
      (!Number.isFinite(discountValue) || discountValue <= 0)
    ) {
      setFormError(t.admin.coupons.validationDiscount);
      return;
    }

    const startIso = fromLocalDateTimeInput(form.startAt);
    const endIso = fromLocalDateTimeInput(form.endAt);
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      setFormError(t.admin.coupons.validationDates);
      return;
    }

    const minOrderAmount = Math.max(0, Number(form.minOrderAmount) || 0);
    const maxDiscountAmount = form.maxDiscountAmount.trim()
      ? Math.max(1, Number(form.maxDiscountAmount) || 0)
      : null;
    const maxUses = form.maxUses.trim()
      ? Math.max(1, Math.floor(Number(form.maxUses) || 0))
      : null;

    setSaving(true);
    try {
      const payload: Omit<Coupon, 'id' | 'usedCount' | 'createdAt' | 'updatedAt'> = {
        code: normalizedCode,
        descriptionAr: form.descriptionAr.trim(),
        descriptionEn: form.descriptionEn.trim(),
        discountType: form.discountType,
        discountValue,
        minOrderAmount,
        maxDiscountAmount,
        maxUses,
        startAt: startIso,
        endAt: endIso,
        isActive: form.isActive,
      };

      if (editing) {
        await updateCoupon(editing.id, payload);
      } else {
        await createCoupon(payload);
      }
      onNotify('ok', t.admin.coupons.savedMsg);
      setCreating(false);
      setEditing(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('COUPON_CODE_EXISTS')) {
        setFormError(t.admin.coupons.duplicateCodeError);
      } else {
        setFormError(t.errors.generic);
      }
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setSaving(true);
    try {
      await deleteCoupon(confirmDelete.id);
      onNotify('ok', t.admin.coupons.deletedMsg);
      setConfirmDelete(null);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base">
              {t.admin.coupons.heading} ({displayedList.length})
            </h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
              {t.admin.coupons.subheading}
            </p>
          </div>
          <button
            type="button"
            data-testid="admin-add-coupon-btn"
            onClick={openCreate}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t.admin.coupons.addBtn}</span>
          </button>
        </div>

        {displayedList.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#687078] dark:text-[#9CA3AF]">
            {t.admin.coupons.emptyList}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {displayedList.map((coupon) => {
              const nowMs = Date.now();
              const expired = Date.parse(coupon.endAt) < nowMs;
              const desc = lang === 'en' ? coupon.descriptionEn : coupon.descriptionAr;
              return (
                <div
                  key={coupon.id}
                  className="border border-[#E2E5E0] dark:border-white/10 bg-[#F6F7F4]/60 dark:bg-[#1C222B]/80 rounded-2xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-9 h-9 rounded-xl bg-[#F97316]/15 text-[#F97316] flex items-center justify-center shrink-0">
                        <Ticket className="w-4 h-4" />
                      </span>
                      <div>
                        <span className="font-mono-num font-extrabold text-sm tracking-wide block">
                          {coupon.code}
                        </span>
                        {desc && (
                          <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                            {desc}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {coupon.isDemo && (
                        <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-500/15 px-1.5 py-0.5 rounded">
                          {t.common.demoBadge}
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                          !coupon.isActive || expired
                            ? 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300 border-neutral-500/30'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {coupon.isActive && !expired ? t.common.active : t.common.inactive}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#687078] dark:text-[#9CA3AF]">
                    <span className="inline-flex items-center gap-1 font-bold text-[#F97316]">
                      <Tag className="w-3 h-3" />
                      {coupon.discountType === 'percentage'
                        ? `${coupon.discountValue}%`
                        : formatCurrency(coupon.discountValue, lang)}
                      {coupon.maxDiscountAmount
                        ? ` (≤ ${formatCurrency(coupon.maxDiscountAmount, lang)})`
                        : ''}
                    </span>
                    <span>
                      · {t.admin.coupons.colMinOrder}:{' '}
                      <strong className="font-tabular">
                        {formatCurrency(coupon.minOrderAmount, lang)}
                      </strong>
                    </span>
                    <span>
                      · {t.admin.coupons.colUsage}:{' '}
                      <strong className="font-tabular">
                        {coupon.usedCount} / {coupon.maxUses ?? t.admin.coupons.unlimitedLabel}
                      </strong>
                    </span>
                  </div>

                  <p className="text-[11px] text-[#687078] dark:text-[#9CA3AF] flex items-center gap-1 font-tabular">
                    <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {new Date(coupon.startAt).toLocaleDateString(
                        lang === 'en' ? 'en-EG' : 'ar-EG'
                      )}{' '}
                      →{' '}
                      {new Date(coupon.endAt).toLocaleDateString(
                        lang === 'en' ? 'en-EG' : 'ar-EG'
                      )}
                    </span>
                  </p>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEdit(coupon)}
                      className="px-2.5 py-1 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{t.common.edit}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(coupon)}
                      className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{t.common.delete}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {(creating || editing) && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 w-full sm:max-w-xl sm:rounded-2xl max-h-[94vh] overflow-y-auto p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E5E0] dark:border-white/10 mb-4">
              <h3 className="font-display font-bold text-lg">
                {editing ? t.admin.coupons.editTitle : t.admin.coupons.createTitle}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditing(null);
                }}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-700 dark:text-red-200 text-xs">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">
                  {t.admin.coupons.codeLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={form.code}
                  onChange={(e) => setForm((s) => ({ ...s, code: e.target.value.toUpperCase() }))}
                  placeholder="SAFA10"
                  className={`${INPUT_CLASS} font-mono-num text-left`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.descArLabel}
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={form.descriptionAr}
                    onChange={(e) => setForm((s) => ({ ...s, descriptionAr: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.descEnLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.descriptionEn}
                    onChange={(e) => setForm((s) => ({ ...s, descriptionEn: e.target.value }))}
                    className={`${INPUT_CLASS} text-left`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.discountTypeLabel}
                  </label>
                  <select
                    value={form.discountType}
                    onChange={(e) =>
                      setForm((s) => ({
                        ...s,
                        discountType: e.target.value as 'percentage' | 'fixed',
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="percentage">{t.admin.products.discountTypePercent}</option>
                    <option value="fixed">{t.admin.products.discountTypeFixed}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.discountValueLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    required
                    value={form.discountValue}
                    onChange={(e) => setForm((s) => ({ ...s, discountValue: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.minOrderLabel}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.minOrderAmount}
                    onChange={(e) => setForm((s) => ({ ...s, minOrderAmount: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.maxDiscountLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder="—"
                    value={form.maxDiscountAmount}
                    onChange={(e) => setForm((s) => ({ ...s, maxDiscountAmount: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.maxUsesLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder={t.admin.coupons.unlimitedLabel}
                    value={form.maxUses}
                    onChange={(e) => setForm((s) => ({ ...s, maxUses: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.startAtLabel}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    required
                    value={form.startAt}
                    onChange={(e) => setForm((s) => ({ ...s, startAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.coupons.endAtLabel}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    required
                    value={form.endAt}
                    onChange={(e) => setForm((s) => ({ ...s, endAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))}
                  className="w-4 h-4 accent-[#F97316]"
                />
                <span>{t.admin.coupons.activeToggleLabel}</span>
              </label>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#E2E5E0] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setEditing(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
                >
                  {saving ? t.common.saving : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg">
              {t.admin.coupons.confirmDeleteTitle}
            </h3>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF]">
              {interpolate(t.admin.coupons.confirmDeleteBody, {
                code: confirmDelete.code,
              })}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer"
              >
                {t.common.confirmDelete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
