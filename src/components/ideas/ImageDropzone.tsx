'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Link2, Loader2, Trash2 } from 'lucide-react';
import { toast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { dragHasFiles, imageFilesFrom, imageUrlFrom, uploadProjectImage } from '@/lib/image-import';

/**
 * One picture for an idea: click to pick, drop a file (or a picture from
 * another tab), paste with Cmd/Ctrl+V while it has focus, or type a link.
 */
export function ImageDropzone({ projectId, value, onChange, compact = false, autoFocus = false }: {
  projectId: string;
  value: string | null;
  onChange: (url: string | null) => void;
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [link, setLink] = useState('');

  const importFile = async (file: File | Blob) => {
    setBusy(true);
    try { onChange(await uploadProjectImage(projectId, file)); }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Couldn’t add the picture'); }
    finally { setBusy(false); }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const [file] = imageFilesFrom(e.dataTransfer);
    if (file) return void importFile(file);
    const url = imageUrlFrom(e.dataTransfer);
    if (url) onChange(url); else toast.error('Drop a picture file, like JPG, PNG, WebP or GIF.');
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const [file] = imageFilesFrom(e.clipboardData);
    if (file) { e.preventDefault(); e.stopPropagation(); void importFile(file); }
  };

  const saveLink = () => {
    const url = link.trim();
    if (url && !/^https?:\/\//i.test(url)) return toast.error('Links start with https://');
    onChange(url || null); setShowLink(false); setLink('');
  };

  return (
    <div onPaste={onPaste} onClick={(e) => e.stopPropagation()}>
      <div
        role="button"
        tabIndex={0}
        autoFocus={autoFocus}
        aria-label="Add a picture: click to choose, drop or paste"
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
        onDragOver={(e) => { if (dragHasFiles(e) || e.dataTransfer.types.includes('text/uri-list')) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'relative w-full overflow-hidden rounded-lg border-2 border-dashed transition-colors cursor-pointer outline-none',
          'focus-visible:border-brand-500/60',
          over ? 'border-brand-500/70 bg-brand-600/10' : 'border-surface-700 hover:border-surface-600 bg-surface-900/40',
          value ? (compact ? 'h-28' : 'h-44') : (compact ? 'h-24' : 'h-32'),
        )}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-3 text-center">
            <ImagePlus className="h-5 w-5 text-surface-500" />
            <p className="text-xs text-surface-300">{compact ? 'Choose, drop or paste' : 'Choose a picture, drop it here, or paste it'}</p>
            {!compact && <p className="text-[11px] text-surface-500">JPG, PNG, WebP, GIF, AVIF, HEIC and more. Big photos are shrunk for you.</p>}
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <Loader2 className="h-5 w-5 animate-spin text-white" />
          </div>
        )}
        {over && !busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-brand-600/20 text-xs font-medium text-white">Drop to add</div>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif,.avif"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }}
      />
      <div className="mt-1.5 flex items-center gap-1">
        <button type="button" onClick={() => { setShowLink((s) => !s); setLink(value && !value.includes('/storage/v1/') ? value : ''); }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-surface-400 hover:bg-surface-800 hover:text-white">
          <Link2 className="h-3 w-3" /> Use a link
        </button>
        {value && (
          <button type="button" onClick={() => onChange(null)}
            className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-surface-400 hover:bg-red-500/10 hover:text-red-400">
            <Trash2 className="h-3 w-3" /> Remove
          </button>
        )}
      </div>
      {showLink && (
        <div className="mt-1 flex gap-1">
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://…"
            autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveLink(); } if (e.key === 'Escape') setShowLink(false); }}
            className="min-w-0 flex-1 rounded border border-surface-700 bg-surface-800 px-2 py-1.5 text-xs text-white placeholder:text-surface-500 focus:border-brand-500/50 focus:outline-none"
          />
          <button type="button" onClick={saveLink} className="rounded bg-surface-800 px-2 text-xs text-white hover:bg-surface-700">Save</button>
        </div>
      )}
    </div>
  );
}
