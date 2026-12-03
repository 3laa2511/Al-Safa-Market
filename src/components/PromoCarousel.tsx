import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import type { PromoBannerSlide, StoreSettings } from '../types/market';
import { getLocalizedText } from '../utils/marketLogic';
import { SmartImage } from './SmartImage';

interface PromoCarouselProps {
  slides: PromoBannerSlide[];
  settings: StoreSettings;
  onCtaClick: (target: string) => void;
}

export const PromoCarousel: React.FC<PromoCarouselProps> = ({
  slides,
  settings,
  onCtaClick,
}) => {
  const { lang, dir } = usePreferences();
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const safeIndex = slides.length > 0 ? activeIndex % slides.length : 0;
  const current = slides[safeIndex];
  if (!current) return null;

  const title = getLocalizedText(lang, current.titleAr, current.titleEn);
  const description = getLocalizedText(lang, current.descriptionAr, current.descriptionEn);
  const badge = getLocalizedText(lang, current.badgeAr, current.badgeEn);
  const ctaLabel = getLocalizedText(lang, current.ctaLabelAr, current.ctaLabelEn);

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  };

  const PrevIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <div className="relative rounded-3xl overflow-hidden border border-black/10 dark:border-white/10 bg-[#14181E] shadow-lg">
      <div className="relative min-h-[240px] sm:min-h-[300px] lg:min-h-[330px] flex items-end sm:items-center">
        <SmartImage
          src={current.imageUrl}
          alt={title}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              dir === 'rtl'
                ? 'linear-gradient(270deg, rgba(11,13,16,0.92) 0%, rgba(11,13,16,0.72) 52%, rgba(11,13,16,0.28) 100%)'
                : 'linear-gradient(90deg, rgba(11,13,16,0.92) 0%, rgba(11,13,16,0.72) 52%, rgba(11,13,16,0.28) 100%)',
          }}
        />

        <div className="relative z-10 w-full px-5 py-6 sm:px-14 sm:py-8 lg:px-16 lg:py-10 max-w-2xl space-y-3 sm:space-y-4">
          {badge && (
            <span
              className="inline-block px-3 py-1 rounded-lg text-[11px] sm:text-xs font-extrabold text-white tracking-wide shadow-xs"
              style={{ backgroundColor: settings.primaryColor }}
            >
              {badge}
            </span>
          )}

          <h2
            className="font-display font-extrabold text-2xl sm:text-3xl lg:text-4xl text-white leading-tight"
            style={{ textWrap: 'balance' }}
          >
            {title}
          </h2>

          {description && (
            <p className="text-xs sm:text-sm lg:text-base text-gray-200 leading-relaxed max-w-xl line-clamp-2 sm:line-clamp-3">
              {description}
            </p>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-3">
            {ctaLabel && (
              <button
                type="button"
                onClick={() => onCtaClick(current.ctaTarget || 'catalog')}
                className="min-h-[42px] px-5 py-2.5 rounded-xl text-white font-bold text-xs sm:text-sm transition-all hover:opacity-95 active:scale-[0.99] cursor-pointer shadow-md"
                style={{ backgroundColor: settings.primaryColor }}
              >
                {ctaLabel}
              </button>
            )}
          </div>
        </div>

        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous slide"
              className="hidden sm:flex absolute top-1/2 -translate-y-1/2 start-3 z-10 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 items-center justify-center transition-colors cursor-pointer"
            >
              <PrevIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next slide"
              className="hidden sm:flex absolute top-1/2 -translate-y-1/2 end-3 z-10 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 items-center justify-center transition-colors cursor-pointer"
            >
              <NextIcon className="w-4 h-4" />
            </button>

            <div className="absolute bottom-3.5 end-5 z-10 flex items-center gap-1.5">
              {slides.map((slide, idx) => (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  className="h-2 rounded-full transition-all cursor-pointer"
                  style={{
                    width: idx === safeIndex ? '22px' : '8px',
                    backgroundColor:
                      idx === safeIndex ? settings.primaryColor : 'rgba(255,255,255,0.38)',
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
