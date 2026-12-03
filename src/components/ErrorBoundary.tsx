import React from 'react';
import { TRANSLATIONS, type Language } from '../i18n/translations';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function getSafeLang(): Language {
  try {
    const saved = localStorage.getItem('alsafa_lang_v1');
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // ignore
  }
  return document.documentElement.lang === 'en' ? 'en' : 'ar';
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '',
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  override render() {
    if (this.state.hasError) {
      const lang = getSafeLang();
      const dir = lang === 'en' ? 'ltr' : 'rtl';
      const dict = TRANSLATIONS[lang];

      let friendly = dict.errors.generic;
      if (this.state.message.includes('Quota exceeded')) {
        friendly = dict.errors.quota;
      } else if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = dict.errors.permissions;
      }

      return (
        <div
          dir={dir}
          className="min-h-screen bg-[#F7F8F5] dark:bg-[#101713] text-[#17251D] dark:text-[#F4F7F4] flex items-center justify-center p-6 text-start"
        >
          <div className="max-w-lg w-full bg-white dark:bg-[#19231D] border border-[#E4E9E5] dark:border-white/10 rounded-2xl p-8 shadow-sm">
            <h1 className="text-xl font-bold mb-3">{dict.errors.boundaryTitle}</h1>
            <p className="text-[#778279] dark:text-[#A6B4AA] text-sm leading-relaxed mb-6">
              {friendly}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-5 py-2.5 rounded-xl bg-[#176B45] dark:bg-[#55B982] text-white dark:text-[#101713] text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
              >
                {dict.common.reloadPage}
              </button>
              <a
                href="/"
                className="px-5 py-2.5 rounded-xl border border-[#D5DDD8] dark:border-white/15 text-[#17251D] dark:text-[#F4F7F4] text-sm font-semibold hover:bg-[#F7F8F5] dark:hover:bg-[#202C25] transition-colors"
              >
                {dict.common.backToStore}
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
