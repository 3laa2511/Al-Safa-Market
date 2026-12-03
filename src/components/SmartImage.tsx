import React, { useEffect, useState } from 'react';
import { ShoppingBasket } from 'lucide-react';

interface SmartImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export const SmartImage: React.FC<SmartImageProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#EFF1EC] dark:bg-[#1C222B] text-[#F97316]/75 p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <ShoppingBasket className="w-8 h-8 mb-1.5 opacity-70" />
        {fallbackLabel && (
          <span className="text-xs font-medium text-[#687078] dark:text-[#9CA3AF] line-clamp-2">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
};
