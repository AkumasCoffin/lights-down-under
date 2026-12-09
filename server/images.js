import crypto from 'node:crypto';
import sharp from 'sharp';
import { storage } from './storage.js';

sharp.cache(false);

const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'avif', 'heif', 'gif', 'tiff']);
const PIXEL_LIMIT = 40_000_000; // ~48 MP phone photos fit; bigger "decompression bombs" don't
const MAX_SIZE = 1600;          // the largest variant: everything else is made from this

// Decoding and encoding are CPU and memory heavy: process at most two photos at once.
let running = 0;
const waiting = [];
async function twoAtATime(fn) {
  if (running >= 2) await new Promise((resolve) => waiting.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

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

export const fileName = (id, variant, format) => `${id}_${variant}.${format}`;
export const photoFiles = (id) => Object.keys(VARIANTS).flatMap((v) => FORMATS.map((f) => fileName(id, v, f)));
const MIME = { avif: 'image/avif', webp: 'image/webp' };

/**
 * Decodes the upload (rejecting anything that isn't a real image), fixes orientation,
 * resizes, and re-encodes. Re-encoding drops all metadata, including GPS EXIF.
 * Returns { id, width, height, placeholder } where placeholder is a tiny blurred data URI.
 */
export function savePhoto(buffer) {
  return twoAtATime(() => processPhoto(buffer));
}

async function processPhoto(buffer) {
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

  let encoded;
  try {
    // Decode the upload once, shrunk to the largest size we keep; every variant starts from that.
    const { data, info } = await sharp(buffer, { limitInputPixels: PIXEL_LIMIT, failOn: 'error', animated: false })
      .rotate()
      .resize({ width: MAX_SIZE, height: MAX_SIZE, fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const base = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
    const jobs = [];
    for (const [variant, opts] of Object.entries(VARIANTS)) {
      const resized = base.clone().resize(opts.resize);
      jobs.push(resized.clone().avif({ quality: opts.avif, effort: 4 }).toBuffer({ resolveWithObject: true })
        .then((out) => ({ ...out, key: fileName(id, variant, 'avif'), format: 'avif' })));
      jobs.push(resized.clone().webp({ quality: opts.webp }).toBuffer({ resolveWithObject: true })
        .then((out) => ({ ...out, key: fileName(id, variant, 'webp'), format: 'webp', variant })));
    }
    const placeholderJob = base.clone()
      .resize({ width: 20, height: 20, fit: 'inside' })
      .webp({ quality: 40 })
      .toBuffer();
    encoded = await Promise.all([placeholderJob, ...jobs]);
  } catch {
    throw new PhotoError('That image couldn’t be processed. Try a different photo.');
  }

  const [placeholderBuf, ...outputs] = encoded;
  try {
    await Promise.all(outputs.map((o) => storage.put(o.key, o.data, MIME[o.format])));
  } catch (err) {
    await deletePhoto(id).catch(() => {});
    throw err; // storage trouble is our problem, not the person's photo: let it be a 500 and get logged
  }
  const preview = outputs.find((o) => o.variant === 'preview');
  return {
    id,
    width: preview.info.width,
    height: preview.info.height,
    placeholder: `data:image/webp;base64,${placeholderBuf.toString('base64')}`,
  };
}

export async function deletePhoto(id) {
  if (!id || !/^[a-f0-9]{24}$/.test(id)) return;
  await Promise.all(photoFiles(id).map((key) => storage.remove(key)));
}

/** Public URLs for a stored photo, grouped by size then format. */
export function photoUrls(row) {
  if (!row?.photo) return null;
  const urls = {};
  for (const variant of Object.keys(VARIANTS)) {
    urls[variant] = Object.fromEntries(FORMATS.map((f) => [f, storage.url(fileName(row.photo, variant, f))]));
  }
  return { ...urls, width: row.photo_w, height: row.photo_h, placeholder: row.photo_lqip };
}
