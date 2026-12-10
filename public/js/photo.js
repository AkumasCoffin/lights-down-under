import { h, icon } from './dom.js';

const SAFE_DATA_URI = /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/;

/**
 * A responsive photo: blurred placeholder shows instantly, then the AVIF (or WebP) version fades in.
 * variant: 'sq' | 'preview' | 'full'
 */
export function photoEl(photo, variant, { alt = '', className = '', zoomable = false, lazy = false } = {}) {
  const wrap = h('div', { class: `photo photo--${variant} ${className}`.trim() });
  if (!photo) return wrap;

  if (photo.placeholder && SAFE_DATA_URI.test(photo.placeholder)) {
    wrap.style.backgroundImage = `url("${photo.placeholder}")`;
  }
  if (variant !== 'sq' && photo.width && photo.height) {
    wrap.style.aspectRatio = `${photo.width} / ${photo.height}`;
  }

  const img = h('img', {
    src: photo[variant].webp,
    alt,
    loading: variant === 'sq' || lazy ? 'lazy' : 'eager',
    decoding: 'async',
    width: variant === 'sq' ? 160 : photo.width,
    height: variant === 'sq' ? 160 : photo.height,
  });
  const markLoaded = () => wrap.classList.add('is-loaded');
  img.addEventListener('load', markLoaded);
  img.addEventListener('error', () => wrap.classList.add('is-broken'));

  wrap.append(h('picture', null, h('source', { srcset: photo[variant].avif, type: 'image/avif' }), img));
  if (img.complete && img.naturalWidth) markLoaded();

  if (zoomable) {
    const btn = h('button', {
      type: 'button',
      class: 'photo-zoom',
      'aria-label': alt ? `View larger photo of ${alt}` : 'View larger photo',
      onclick: () => openLightbox(photo, alt),
    });
    wrap.append(btn);
  }
  return wrap;
}

let lightbox;

/** Full-size photo, only fetched when the person asks for it. */
export function openLightbox(photo, alt = '') {
  closeLightbox();
  const previouslyFocused = document.activeElement;
  const closeBtn = h('button', { type: 'button', class: 'lightbox-close', 'aria-label': 'Close photo', onclick: closeLightbox }, icon('close'));

  // The preview (already cached from the panel) shows underneath while the full image downloads.
  const full = h('img', { alt, src: photo.full.webp, decoding: 'async' });
  const frame = h('div', { class: 'lightbox-frame' },
    h('picture', null, h('source', { srcset: photo.full.avif, type: 'image/avif' }), full));
  frame.style.backgroundImage = `url("${photo.preview.webp}")`;
  if (photo.width && photo.height) frame.style.aspectRatio = `${photo.width} / ${photo.height}`;
  const picture = frame;

  lightbox = h('div', {
    class: 'lightbox',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': alt || 'Photo',
    onclick: (e) => { if (e.target === lightbox) closeLightbox(); },
  }, h('figure', null, picture), closeBtn);
  lightbox._restoreFocus = previouslyFocused;
  document.body.append(lightbox);
  document.addEventListener('keydown', onKey);
  closeBtn.focus();
}

function onKey(e) {
  if (e.key === 'Escape') closeLightbox();
}

export function closeLightbox() {
  if (!lightbox) return;
  document.removeEventListener('keydown', onKey);
  const restore = lightbox._restoreFocus;
  lightbox.remove();
  lightbox = null;
  restore?.focus?.();
}
