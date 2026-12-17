'use client';

import { createClient } from '@/lib/supabase/client';

/**
 * Importing pictures from the user's machine, the clipboard or another tab.
 *
 * Every picture is decoded and redrawn in the browser before upload: phone
 * photos are often 5–15 MB, the bucket takes 5 MB, and a redraw also drops
 * EXIF (GPS) and turns SVG into plain pixels so nothing scriptable lands in a
 * public bucket. Small GIFs are kept as they are so they stay animated.
 */

const MAX_SIDE = 2400;
const TARGET_BYTES = 1.8 * 1024 * 1024;
const KEEP_GIF_BYTES = 3 * 1024 * 1024;
const IMAGE_EXT = /\.(png|jpe?g|jfif|webp|gif|avif|bmp|ico|svg|tiff?|heic|heif)$/i;

export function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || IMAGE_EXT.test(f.name);
}

/** Image files from a drop or paste (ignores text, folders and other files). */
export function imageFilesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = Array.from(dt.files || []);
  if (files.length === 0 && dt.items) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file') { const f = item.getAsFile(); if (f) files.push(f); }
    }
  }
  return files.filter(isImageFile);
}

/** A picture dragged from another web page arrives as a link, not a file. */
export function imageUrlFrom(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  const html = dt.getData('text/html');
  const src = html && /<img[^>]+src=["']([^"']+)["']/i.exec(html)?.[1];
  const raw = src || dt.getData('text/uri-list').split('\n').find((l) => l && !l.startsWith('#')) || dt.getData('text/plain');
  const url = raw?.trim();
  return url && /^https?:\/\/\S+$/i.test(url) ? url : null;
}

/** True while something with files is being dragged over (not a card move). */
export function dragHasFiles(e: React.DragEvent | DragEvent): boolean {
  return Array.from(e.dataTransfer?.types || []).includes('Files');
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    // Safari and SVG: fall back to an <img>, which also decodes HEIC on Apple devices.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const width = img.naturalWidth || 1600, height = img.naturalHeight || 1200;
      return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(/\.(heic|heif)$/i.test((file as File).name || '')
        ? 'This browser can’t open HEIC photos. Try Safari, or export the photo as JPEG.'
        : 'That file couldn’t be opened as a picture.');
    }
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Shrinks a picture to at most MAX_SIDE px and about TARGET_BYTES. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  if (file.type === 'image/gif' && file.size <= KEEP_GIF_BYTES) return file;
  const img = await decode(file);
  try {
    let scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser couldn’t process the picture.');
    for (let attempt = 0; attempt < 5; attempt++) {
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
      for (const q of [0.86, 0.74, 0.62]) {
        let blob = await toBlob(canvas, 'image/webp', q);
        // Older Safari ignores webp and hands back PNG.
        if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', q);
        if (blob && blob.size <= TARGET_BYTES) return blob;
      }
      scale *= 0.75;
    }
    throw new Error('That picture is too large to import.');
  } finally {
    img.close();
  }
}

const BUCKET = 'project-covers';

/**
 * Uploads a picture for a project and returns its public URL. Stored under
 * `<projectId>/ideas/` in the project-covers bucket, whose policies already let
 * owners, admins, writers and editors of the project upload.
 */
export async function uploadProjectImage(projectId: string, file: Blob, folder = 'ideas'): Promise<string> {
  const blob = await shrinkImage(file);
  const ext = blob.type === 'image/gif' ? 'gif' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${projectId}/${folder}/${id}.${ext}`;
  const supabase = createClient();
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: blob.type || 'image/jpeg', upsert: false, cacheControl: '31536000',
  });
  if (error) {
    throw new Error(/row-level security|unauthori[sz]ed|403/i.test(error.message)
      ? 'You need edit access to this project to add pictures.'
      : error.message);
  }
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Best-effort removal of a picture this module uploaded (ignores others). */
export async function removeProjectImage(url: string | null | undefined) {
  if (!url) return;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  if (i < 0 || !url.includes('/ideas/')) return;
  try { await createClient().storage.from(BUCKET).remove([decodeURIComponent(url.slice(i + marker.length))]); } catch { /* not allowed or gone */ }
}

/** A readable title from a file name: "IMG_2041 (1).jpeg" → "IMG 2041 (1)". */
export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
  return base && !/^image$/i.test(base) ? base.slice(0, 80) : 'Image';
}
