import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import type { ThemePreference } from '../i18n/translations';

interface ThemeLanguageControlsProps {
  compact?: boolean;
}

export const ThemeLanguageControls: React.FC<ThemeLanguageControlsProps> = ({ compact = false }) => {
  const { lang, setLang, theme, resolvedTheme, setTheme, t } = usePreferences();

  const cycleTheme = () => {
    const order: ThemePreference[] = ['dark', 'light', 'system'];
    const idx = order.indexOf(theme);
    const next = order[(idx + 1) % order.length];
    setTheme(next);
  };

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
      {compact && (
        <button
          type="button"
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          aria-label={lang === 'ar' ? t.language.english : t.language.arabic}
          className="sm:hidden h-9 px-2.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-xs font-bold text-[#14171A] dark:text-[#F4F5F7] hover:border-[#F97316] transition-colors cursor-pointer whitespace-nowrap"
        >
          {lang === 'ar' ? 'EN' : 'عربي'}
        </button>
      )}
      <div
        role="group"
        aria-label={t.language.label}
        className={`${
          compact ? 'hidden sm:inline-flex' : 'inline-flex'
        } items-center rounded-xl p-0.5 bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10`}
      >
        <button
          type="button"
          data-testid="lang-switch-ar"
          onClick={() => setLang('ar')}
          aria-pressed={lang === 'ar'}
          className={`px-2 sm:px-2.5 h-8 rounded-[9px] text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            lang === 'ar'
              ? 'bg-white dark:bg-[#F97316] text-[#14171A] dark:text-white shadow-xs'
              : 'text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-[#F4F5F7]'
          }`}
        >
          عربي
        </button>
        <button
          type="button"
          data-testid="lang-switch-en"
          onClick={() => setLang('en')}
          aria-pressed={lang === 'en'}
          className={`px-2 sm:px-2.5 h-8 rounded-[9px] text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            lang === 'en'
              ? 'bg-white dark:bg-[#F97316] text-[#14171A] dark:text-white shadow-xs'
              : 'text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-[#F4F5F7]'
          }`}
        >
          EN
        </button>
      </div>

      {compact ? (
        <button
          type="button"
          data-testid="theme-cycle-btn"
          onClick={cycleTheme}
          title={`${t.theme.label}: ${t.theme[theme]}`}
          aria-label={`${t.theme.label}: ${t.theme[theme]}`}
          className="h-9 w-9 sm:w-auto sm:px-2.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-[#14171A] dark:text-[#F4F5F7] hover:border-[#F97316] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {theme === 'system' ? (
            <Monitor className="w-4 h-4 text-[#F97316]" />
          ) : resolvedTheme === 'dark' ? (
            <Moon className="w-4 h-4 text-[#F97316]" />
          ) : (
            <Sun className="w-4 h-4 text-[#F97316]" />
          )}
          <span className="hidden xl:inline text-xs font-semibold">{t.theme[theme]}</span>
        </button>
      ) : (
        <div
          role="group"
          aria-label={t.theme.label}
          className="inline-flex items-center rounded-xl p-0.5 bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10"
        >
          {(
            [
              { id: 'light', icon: Sun, label: t.theme.light },
              { id: 'dark', icon: Moon, label: t.theme.dark },
              { id: 'system', icon: Monitor, label: t.theme.system },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`theme-switch-${item.id}`}
                onClick={() => setTheme(item.id)}
                aria-pressed={active}
                title={item.label}
                aria-label={item.label}
                className={`px-2 h-8 rounded-[9px] text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#F97316] text-[#14171A] dark:text-white shadow-xs'
                    : 'text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-[#F4F5F7]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
