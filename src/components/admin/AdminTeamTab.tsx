import React, { useState } from 'react';
import { Shield, ShieldCheck, UserPlus, XCircle } from 'lucide-react';
import {
  ADMIN_ROLE_OPTIONS,
  AUTHORIZED_ADMIN_EMAIL,
  ROLE_DEFAULT_PERMISSIONS,
} from '../../constants/defaults';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  inviteAdmin,
  revokeAdminAccess,
  updateAdminRole,
} from '../../services/storeService';
import type {
  AdminInvitationRecord,
  AdminPermissionKey,
  AdminPermissions,
  AdminRole,
  AdminUserRecord,
} from '../../types/market';

interface AdminTeamTabProps {
  admins: AdminUserRecord[];
  invitations: AdminInvitationRecord[];
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const PERMISSION_KEYS: AdminPermissionKey[] = [
  'manageProducts',
  'managePrices',
  'manageCategories',
  'managePromotions',
  'manageOrders',
  'manageHomepage',
  'manageAppearance',
  'manageStoreSettings',
  'manageAdmins',
  'viewAuditLogs',
];

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

export const AdminTeamTab: React.FC<AdminTeamTabProps> = ({
  admins,
  invitations,
  onNotify,
}) => {
  const { lang, t } = usePreferences();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [driverVehicleInfo, setDriverVehicleInfo] = useState('');
  const [role, setRole] = useState<AdminRole>('MANAGER');
  const [permissions, setPermissions] = useState<AdminPermissions>(
    ROLE_DEFAULT_PERMISSIONS.MANAGER
  );
  const [submitting, setSubmitting] = useState(false);

  const handleRoleSelect = (nextRole: AdminRole) => {
    setRole(nextRole);
    setPermissions({ ...ROLE_DEFAULT_PERMISSIONS[nextRole] });
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    if (role === 'DRIVER' && (!displayName.trim() || !driverPhone.trim())) {
      onNotify('err', t.admin.administrators.driverFieldsRequiredError);
      return;
    }
    setSubmitting(true);
    try {
      await inviteAdmin({
        email: email.trim().toLowerCase(),
        displayName: displayName.trim(),
        driverPhone: role === 'DRIVER' ? driverPhone.trim() : undefined,
        driverVehicleInfo: role === 'DRIVER' ? driverVehicleInfo.trim() : undefined,
        role,
        permissions,
      });
      setEmail('');
      setDisplayName('');
      setDriverPhone('');
      setDriverVehicleInfo('');
      onNotify('ok', t.admin.actionSavedSuccess);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message === 'DRIVER_PROVISIONING_FIELDS_REQUIRED' ||
          err.message === 'INVALID_DRIVER_PHONE')
      ) {
        onNotify('err', t.admin.administrators.driverFieldsRequiredError);
      } else {
        onNotify('err', t.admin.actionErrorGeneric);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDisable = async (admin: AdminUserRecord) => {
    setSubmitting(true);
    try {
      const nextStatus = admin.status === 'active' ? 'disabled' : 'active';
      await updateAdminRole({
        targetUid: admin.uid,
        role: admin.role,
        permissions: admin.permissions,
        status: nextStatus,
      });
      onNotify('ok', t.admin.actionSavedSuccess);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (payload: { targetUid?: string; invitationId?: string }) => {
    setSubmitting(true);
    try {
      await revokeAdminAccess(payload);
      onNotify('ok', t.admin.actionSavedSuccess);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSubmitting(false);
    }
  };

  const permissionLabels: Record<AdminPermissionKey, string> = {
    manageProducts: t.admin.tabs.products,
    managePrices: lang === 'en' ? 'Quick Price Edits' : 'تعديل الأسعار',
    manageCategories: t.admin.tabs.categories,
    managePromotions: t.admin.tabs.promotions,
    manageOrders: t.admin.tabs.orders,
    manageHomepage: t.admin.tabs.homepage,
    manageAppearance: t.admin.tabs.appearance,
    manageStoreSettings: t.admin.tabs.settings,
    manageAdmins: t.admin.tabs.administrators,
    viewAuditLogs: t.admin.tabs.activity,
  };

  return (
    <div className="space-y-6">

      {/* Primary Owner Card */}
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#F97316]/30 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#F97316]/15 text-[#F97316] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <strong className="font-mono-num text-sm" dir="ltr">
                {AUTHORIZED_ADMIN_EMAIL}
              </strong>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F97316]/15 text-[#F97316]">
                {t.admin.administrators.ownerProtectedTag}
              </span>
            </div>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
              {t.admin.administrators.roles.OWNER}
            </p>
          </div>
        </div>
      </div>

      {/* Invite New Admin Form */}
      <form
        onSubmit={handleInvite}
        className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-4"
      >
        <div>
          <h3 className="font-display font-bold text-base">{t.admin.administrators.heading}</h3>
          <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
            {t.admin.administrators.subheading}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.administrators.emailLabel}
            </label>
            <input
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="manager@example.com"
              className={`${INPUT_CLASS} text-left`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.administrators.displayNameLabel}
              {role === 'DRIVER' ? ' *' : ''}
            </label>
            <input
              type="text"
              required={role === 'DRIVER'}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.administrators.roleLabel}
            </label>
            <select
              value={role}
              onChange={(e) => handleRoleSelect(e.target.value as AdminRole)}
              className={INPUT_CLASS}
            >
              {ADMIN_ROLE_OPTIONS.filter((r) => r !== 'OWNER').map((r) => (
                <option key={r} value={r}>
                  {t.admin.administrators.roles[r]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {role === 'DRIVER' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10">
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.administrators.driverPhoneLabel}
              </label>
              <input
                type="tel"
                dir="ltr"
                required
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                placeholder="010XXXXXXXX"
                className={`${INPUT_CLASS} text-left`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.administrators.driverVehicleLabel}
              </label>
              <input
                type="text"
                value={driverVehicleInfo}
                onChange={(e) => setDriverVehicleInfo(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        )}

        <div>
          <span className="block text-xs font-bold mb-2">
            {t.admin.administrators.permissionsLabel}
          </span>
          {role === 'DRIVER' && (
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mb-2">
              {t.admin.administrators.driverPermissionsLockedNote}
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {PERMISSION_KEYS.map((key) => {
              const isLockedPerm =
                role === 'DRIVER' || (key === 'manageAdmins' && role !== 'OWNER');
              return (
                <label
                  key={key}
                  className={`flex items-center gap-2 p-2 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-semibold ${
                    isLockedPerm ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isLockedPerm}
                    checked={isLockedPerm ? false : Boolean(permissions[key])}
                    onChange={(e) => {
                      if (isLockedPerm) return;
                      setPermissions((prev) => ({ ...prev, [key]: e.target.checked }));
                    }}
                    className="w-4 h-4 accent-[#F97316]"
                  />
                  <span className="truncate">{permissionLabels[key]}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 disabled:opacity-45 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t.admin.administrators.inviteBtn}</span>
          </button>
        </div>
      </form>

      {/* Active Admins + Pending Invites */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 space-y-3">
          <h4 className="font-display font-bold text-sm flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#F97316]" />
            <span>
              {t.admin.administrators.activeAdminsTitle} ({admins.length})
            </span>
          </h4>
          {admins.length === 0 ? (
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] py-4">
              {AUTHORIZED_ADMIN_EMAIL}
            </p>
          ) : (
            <ul className="divide-y divide-[#E2E5E0] dark:divide-white/10 text-xs">
              {admins.map((adm) => {
                const isPrimary =
                  adm.email.toLowerCase() === AUTHORIZED_ADMIN_EMAIL.toLowerCase();
                return (
                  <li key={adm.uid} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <strong className="font-mono-num block truncate" dir="ltr">
                        {adm.email}
                      </strong>
                      <span className="text-[#687078] dark:text-[#9CA3AF]">
                        {t.admin.administrators.roles[adm.role]} ·{' '}
                        {adm.status === 'active'
                          ? t.admin.administrators.statusActive
                          : adm.status === 'disabled'
                            ? t.admin.administrators.statusDisabled
                            : t.admin.administrators.statusRevoked}
                      </span>
                    </div>
                    {!isPrimary && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleToggleDisable(adm)}
                          className="px-2.5 py-1 rounded-lg border border-[#D5D9D2] dark:border-white/15 font-semibold cursor-pointer"
                        >
                          {adm.status === 'active'
                            ? t.admin.administrators.disableBtn
                            : t.admin.administrators.restoreBtn}
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleRevoke({ targetUid: adm.uid })}
                          className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 font-semibold cursor-pointer"
                        >
                          {t.admin.administrators.revokeBtn}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 space-y-3">
          <h4 className="font-display font-bold text-sm">
            {t.admin.administrators.pendingInvitesTitle} ({invitations.length})
          </h4>
          {invitations.length === 0 ? (
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] py-4">
              {t.admin.administrators.noInvites}
            </p>
          ) : (
            <ul className="divide-y divide-[#E2E5E0] dark:divide-white/10 text-xs">
              {invitations.map((inv) => (
                <li key={inv.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <strong className="font-mono-num block truncate" dir="ltr">
                      {inv.email}
                    </strong>
                    <span className="text-[#687078] dark:text-[#9CA3AF]">
                      {t.admin.administrators.roles[inv.role]} ·{' '}
                      {inv.status === 'pending'
                        ? t.admin.administrators.statusPending
                        : inv.status === 'accepted'
                          ? t.admin.administrators.statusActive
                          : t.admin.administrators.statusRevoked}
                    </span>
                  </div>
                  {inv.status === 'pending' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleRevoke({ invitationId: inv.id })}
                      className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3 h-3" />
                      <span>{t.admin.administrators.revokeBtn}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
