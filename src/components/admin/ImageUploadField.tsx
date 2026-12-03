import React, { useId, useState } from 'react';
import { Image as ImageIcon, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  deleteStorageObjectByPath,
  uploadImageToFirebaseStorage,
  type StorageFolderCategory,
} from '../../firebase/storageService';
import { SmartImage } from '../SmartImage';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  storagePath?: string;
  folder: StorageFolderCategory;
  entityId?: string;
  onChange: (url: string, path?: string) => void;
  presets?: Array<{ label: string; url: string }>;
  defaultUrl?: string;
  placeholder?: string;
  previewShape?: 'square' | 'wide' | 'circle';
}

export const ImageUploadField: React.FC<ImageUploadFieldProps> = ({
  label,
  value,
  storagePath,
  folder,
  entityId,
  onChange,
  presets,
  defaultUrl,
  placeholder = 'https://...',
  previewShape = 'square',
}) => {
  const { lang, t } = usePreferences();
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setProgress(5);
    setStatusMsg(null);
    const previousPath = storagePath;

    try {
      const result = await uploadImageToFirebaseStorage({
        file,
        folder,
        entityId,
        lang,
        onProgress: (pct) => setProgress(pct),
      });
      onChange(result.url, result.path);
      setStatusMsg({ type: 'ok', text: t.storage.uploadSuccess });
      if (previousPath && previousPath !== result.path) {
        void deleteStorageObjectByPath(previousPath);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t.storage.uploadFailed;
      setStatusMsg({ type: 'err', text: msg });
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const handleRemove = async () => {
    const previousPath = storagePath;
    onChange('', '');
    setStatusMsg(null);
    if (previousPath) {
      await deleteStorageObjectByPath(previousPath);
    }
  };

  const previewClass =
    previewShape === 'circle'
      ? 'w-16 h-16 rounded-full'
      : previewShape === 'wide'
        ? 'w-28 h-16 rounded-xl'
        : 'w-16 h-16 rounded-xl';

  return (
    <div className="space-y-2.5">
      <label className="block text-xs font-bold text-[#14171A] dark:text-[#F4F5F7]">
        {label}
      </label>

      <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10">
        <div
          className={`${previewClass} overflow-hidden bg-white dark:bg-[#14181E] border border-[#E2E5E0] dark:border-white/10 flex items-center justify-center shrink-0`}
        >
          {value.trim() ? (
            <SmartImage src={value} alt={label} className="w-full h-full object-cover" />
          ) : (
            <ImageIcon className="w-6 h-6 text-[#687078] dark:text-[#9CA3AF]" />
          )}
        </div>

        <div className="flex-1 min-w-[200px] space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={inputId}
              className={`h-9 px-3.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                uploading ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : value.trim() ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>
                {uploading
                  ? `${t.storage.uploadingBtn} ${progress}%`
                  : value.trim()
                    ? t.storage.replaceBtn
                    : t.storage.uploadBtn}
              </span>
              <input
                id={inputId}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                onChange={handleFileChange}
                disabled={uploading}
                className="hidden"
              />
            </label>

            {value.trim() && (
              <button
                type="button"
                onClick={handleRemove}
                disabled={uploading}
                className="h-9 px-3 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.storage.removeBtn}</span>
              </button>
            )}

            {defaultUrl && (
              <button
                type="button"
                onClick={() => {
                  onChange(defaultUrl, '');
                  setStatusMsg(null);
                }}
                className="h-9 px-3 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] text-xs font-semibold hover:opacity-85 cursor-pointer"
              >
                {t.common.defaultLabel}
              </button>
            )}
          </div>

          <p className="text-[11px] text-[#687078] dark:text-[#9CA3AF]">
            {t.storage.allowedFormats}
          </p>

          {uploading && (
            <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#F97316] transition-all duration-200"
                style={{ width: `${Math.max(8, progress)}%` }}
              />
            </div>
          )}
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-semibold text-[#687078] dark:text-[#9CA3AF] mb-1">
          {t.storage.urlFallbackLabel}
        </label>
        <input
          type="text"
          dir="ltr"
          value={value}
          onChange={(e) => {
            setStatusMsg(null);
            onChange(e.target.value, '');
          }}
          placeholder={placeholder}
          className="w-full h-9 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-xs text-left text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]"
        />
      </div>

      {presets && presets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset.url}
              type="button"
              onClick={() => {
                onChange(preset.url, '');
                setStatusMsg(null);
              }}
              className={`text-[11px] px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                value === preset.url
                  ? 'bg-[#F97316]/15 border-[#F97316] text-[#F97316] font-bold'
                  : 'bg-[#F6F7F4] dark:bg-[#1C222B] border-[#E2E5E0] dark:border-white/10 text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-white'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {statusMsg && (
        <p
          className={`text-xs font-semibold ${
            statusMsg.type === 'ok'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }`}
        >
          {statusMsg.text}
        </p>
      )}
    </div>
  );
};
