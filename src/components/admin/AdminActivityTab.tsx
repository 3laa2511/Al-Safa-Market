import React, { useMemo, useState } from 'react';
import { Activity, Info, Search } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { CLOUD_FUNCTIONS_ENABLED } from '../../firebase/functionsService';
import type { AuditLogEntry } from '../../types/market';
import { formatDateTime } from '../../utils/marketLogic';

interface AdminActivityTabProps {
  logs: AuditLogEntry[];
}

export const AdminActivityTab: React.FC<AdminActivityTabProps> = ({ logs }) => {
  const { lang, t } = usePreferences();
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  const uniqueActions = useMemo(() => {
    const set = new Set<string>();
    logs.forEach((l) => set.add(l.action));
    return Array.from(set);
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (!q) return true;
      return (
        entry.actorEmail.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.targetId.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-5">
      {!CLOUD_FUNCTIONS_ENABLED && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-3">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <p className="leading-relaxed">{t.admin.activity.functionsRequiredHint}</p>
        </div>
      )}

      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#F97316]" />
              <span>
                {t.admin.activity.heading} ({filteredLogs.length})
              </span>
            </h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
              {t.admin.activity.subheading}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px]">
              <Search className="w-4 h-4 text-[#687078] dark:text-[#9CA3AF] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.common.search}
                className="w-full h-9 ps-9 pe-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-xs"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-9 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-xs"
            >
              <option value="all">{t.admin.activity.filterAllActions}</option>
              {uniqueActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#687078] dark:text-[#9CA3AF]">
            {t.admin.activity.emptyList}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b border-[#E2E5E0] dark:border-white/10 text-[#687078] dark:text-[#9CA3AF]">
                  <th className="py-2.5 px-3 text-start">{t.admin.activity.colActor}</th>
                  <th className="py-2.5 px-3 text-start">{t.admin.activity.colRole}</th>
                  <th className="py-2.5 px-3 text-start">{t.admin.activity.colAction}</th>
                  <th className="py-2.5 px-3 text-start">{t.admin.activity.colTarget}</th>
                  <th className="py-2.5 px-3 text-start">{t.admin.activity.colTime}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E0] dark:divide-white/10">
                {filteredLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B]">
                    <td className="py-2.5 px-3 font-mono-num" dir="ltr">
                      {entry.actorEmail}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{entry.actorRole}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#F97316]">{entry.action}</td>
                    <td className="py-2.5 px-3">
                      <span className="block font-medium">{entry.summary}</span>
                      <span className="text-[11px] text-[#687078] dark:text-[#9CA3AF] font-mono-num">
                        {entry.targetType}:{entry.targetId}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-tabular text-[#687078] dark:text-[#9CA3AF]">
                      {formatDateTime(entry.createdAt, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
