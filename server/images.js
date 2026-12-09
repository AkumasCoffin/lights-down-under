import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { uploadsDir } from './config.js';

sharp.cache(false);
await fs.mkdir(uploadsDir, { recursive: true });

const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'avif', 'heif', 'gif', 'tiff']);
const PIXEL_LIMIT = 60_000_000;

/**
 * Every photo is stored at three sizes, each as AVIF (smallest) and WebP (fallback):
 *   sq      160×160 square crop – list rows
 *   preview 720px longest side – detail panel, loads when a display is opened
 *   full    1600px longest side – only loaded when someone taps the photo
 */
const VARIANTS = {
  sq: { resize: { width: 160, height: 160, fit: 'cover', position: 'attention' }, avif: 50, webp: 70 },
  preview: { resize: { width: 720, height: 720, fit: 'inside', withoutEnlargement: true }, avif: 52, webp: 74 },
  full: { resize: { width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }, avif: 55, webp: 80 },
};
const FORMATS = ['avif', 'webp'];

export class PhotoError extends Error {}

const fileName = (id, variant, format) => `${id}_${variant}.${format}`;

/**
 * Decodes the upload (rejecting anything that isn't a real image), fixes orientation,
 * resizes, and re-encodes. Re-encoding drops all metadata, including GPS EXIF.
 * Returns { id, width, height, placeholder } where placeholder is a tiny blurred data URI.
 */
export async function savePhoto(buffer) {
  let meta;
  try {
    meta = await sharp(buffer, { limitInputPixels: PIXEL_LIMIT }).metadata();
  } catch {
    throw new PhotoError('That file isn’t an image we can read. Try a JPEG or PNG.');
  }
  if (!ACCEPTED.has(meta.format)) {
    throw new PhotoError('That file isn’t an image we can read. Try a JPEG or PNG.');
  }

  const id = crypto.randomBytes(12).toString('hex');
  const base = sharp(buffer, { limitInputPixels: PIXEL_LIMIT, failOn: 'error', animated: false }).rotate();

  try {
    const jobs = [];
    for (const [variant, opts] of Object.entries(VARIANTS)) {
      const resized = base.clone().resize(opts.resize);
      jobs.push(resized.clone().avif({ quality: opts.avif, effort: 4 }).toFile(path.join(uploadsDir, fileName(id, variant, 'avif'))));
      jobs.push(resized.clone().webp({ quality: opts.webp }).toFile(path.join(uploadsDir, fileName(id, variant, 'webp'))));
    }
    const placeholderJob = base.clone()
      .resize({ width: 20, height: 20, fit: 'inside' })
      .webp({ quality: 40 })
      .toBuffer();
    const [placeholderBuf, ...outputs] = await Promise.all([placeholderJob, ...jobs]);
    // outputs[3] is preview.webp's info: [sq.avif, sq.webp, preview.avif, preview.webp, ...]
    const previewInfo = outputs[3];
    return {
      id,
      width: previewInfo.width,
      height: previewInfo.height,
      placeholder: `data:image/webp;base64,${placeholderBuf.toString('base64')}`,
    };
  } catch {
    await deletePhoto(id);
    throw new PhotoError('That image couldn’t be processed. Try a different photo.');
  }
}

export async function deletePhoto(id) {
  if (!id || !/^[a-f0-9]{24}$/.test(id)) return;
  const files = Object.keys(VARIANTS).flatMap((v) => FORMATS.map((f) => fileName(id, v, f)));
  await Promise.all(files.map((f) => fs.rm(path.join(uploadsDir, f), { force: true })));
}

/** Public URLs for a stored photo, grouped by size then format. */
export function photoUrls(row) {
  if (!row?.photo) return null;
  const urls = {};
  for (const variant of Object.keys(VARIANTS)) {
    urls[variant] = Object.fromEntries(FORMATS.map((f) => [f, `/uploads/${fileName(row.photo, variant, f)}`]));
  }
  return { ...urls, width: row.photo_w, height: row.photo_h, placeholder: row.photo_lqip };
}
