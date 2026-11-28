// Branded Promotional Image Generator.
//
// Takes the seller's raw cover photo and composites it onto one of several
// professional KM Car Deals marketing templates (logo bar, gradient scrim,
// vehicle title/specs, trust badges, contact line). This is what makes the
// published listing look like a branded ad everywhere it travels — website,
// WhatsApp Business Catalogue, Instagram, or someone forwarding the photo
// itself — since the branding is baked into the pixels at publish time, not
// dependent on any platform chrome.
//
// Hard rule inherited from images.ts: the seller's ORIGINAL photo is never
// touched or replaced in storage — this generates a new derived asset and
// returns its URL; callers decide which variant slots point at it.

import sharp from 'sharp';
import { put } from '@vercel/blob';
import { BRAND_CONFIG } from './config.js';
import { INTER_BOLD_TTF_BASE64 } from './assets/inter-bold-font.js';

// Serverless Linux containers ship no system fonts, so a plain "Arial"/
// "sans-serif" font-family in the overlay SVG silently rasterizes as empty
// glyph boxes (confirmed in production). Embedding the font directly as a
// data URI guarantees text renders correctly regardless of the host.
const FONT_FACE_DEFS = `<defs><style>
  @font-face {
    font-family: 'KMPromo';
    src: url(data:font/ttf;base64,${INTER_BOLD_TTF_BASE64}) format('truetype');
    font-weight: 400 900;
  }
</style></defs>`;

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 900; // 4:3 — matches the site's car-card aspect ratio
const CONTACT_LINE = '+91 81239 91847 · Kalaburagi';

export interface PromoImageCarInfo {
  id: string;
  brand?: string;
  model?: string;
  variant?: string;
  year?: number | string;
  fuelType?: string;
  transmission?: string;
  bodyType?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function titleFor(car: PromoImageCarInfo): string {
  const parts = [car.brand, car.model, car.variant].filter(Boolean);
  return escapeXml(parts.join(' ').trim() || 'Pre-Owned Vehicle');
}

function subtitleFor(car: PromoImageCarInfo): string {
  const parts = [car.year, car.fuelType, car.transmission, car.bodyType].filter(Boolean);
  return escapeXml(parts.join('  ·  '));
}

// Deterministic template choice — same car always renders the same template
// (stable re-publishes), but the fleet of listings feels varied overall.
export function pickTemplate(carId: string): 'classic' | 'modern' | 'bold' {
  let hash = 0;
  for (let i = 0; i < carId.length; i++) hash = (hash * 31 + carId.charCodeAt(i)) >>> 0;
  const templates: Array<'classic' | 'modern' | 'bold'> = ['classic', 'modern', 'bold'];
  return templates[hash % templates.length];
}

const GOLD = BRAND_CONFIG.primaryBrandColor; // '#d97706'
const GOLD_LIGHT = BRAND_CONFIG.secondaryBrandColor; // '#f59e0b'

function classicOverlay(title: string, subtitle: string): string {
  return `
    <rect x="0" y="${CANVAS_HEIGHT - 230}" width="${CANVAS_WIDTH}" height="230" fill="rgba(10,10,12,0.0)"/>
    <defs>
      <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="rgba(10,10,12,0)"/>
        <stop offset="100%" stop-color="rgba(10,10,12,0.92)"/>
      </linearGradient>
    </defs>
    <rect x="0" y="${CANVAS_HEIGHT - 260}" width="${CANVAS_WIDTH}" height="260" fill="url(#scrim)"/>
    <rect x="0" y="0" width="${CANVAS_WIDTH}" height="86" fill="rgba(10,10,12,0.78)"/>
    <rect x="0" y="86" width="${CANVAS_WIDTH}" height="4" fill="${GOLD}"/>
    <text x="40" y="55" font-family="KMPromo, sans-serif" font-size="32" font-weight="700" fill="#ffffff">KM CAR DEALS</text>
    <text x="${CANVAS_WIDTH - 40}" y="55" font-family="KMPromo, sans-serif" font-size="18" font-weight="600" fill="${GOLD_LIGHT}" text-anchor="end">100% NON-ACCIDENTAL</text>
    <text x="40" y="${CANVAS_HEIGHT - 150}" font-family="KMPromo, sans-serif" font-size="46" font-weight="800" fill="#ffffff">${title}</text>
    <text x="40" y="${CANVAS_HEIGHT - 105}" font-family="KMPromo, sans-serif" font-size="24" font-weight="500" fill="#e5e5e5">${subtitle}</text>
    <rect x="40" y="${CANVAS_HEIGHT - 72}" width="300" height="2" fill="${GOLD}"/>
    <text x="40" y="${CANVAS_HEIGHT - 38}" font-family="KMPromo, sans-serif" font-size="20" font-weight="600" fill="${GOLD_LIGHT}">150-Point Inspected · Verified Odometer</text>
    <text x="${CANVAS_WIDTH - 40}" y="${CANVAS_HEIGHT - 38}" font-family="KMPromo, sans-serif" font-size="20" font-weight="600" fill="#ffffff" text-anchor="end">${CONTACT_LINE}</text>
  `;
}

function modernOverlay(title: string, subtitle: string): string {
  return `
    <defs>
      <linearGradient id="diag" x1="0" y1="1" x2="0.6" y2="0">
        <stop offset="0%" stop-color="rgba(10,10,12,0.95)"/>
        <stop offset="55%" stop-color="rgba(10,10,12,0.45)"/>
        <stop offset="100%" stop-color="rgba(10,10,12,0)"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" fill="url(#diag)"/>
    <circle cx="70" cy="66" r="26" fill="${GOLD}"/>
    <text x="70" y="74" font-family="KMPromo, sans-serif" font-size="26" font-weight="800" fill="#0a0a0c" text-anchor="middle">KM</text>
    <text x="112" y="60" font-family="KMPromo, sans-serif" font-size="26" font-weight="700" fill="#ffffff">KM CAR DEALS</text>
    <text x="112" y="84" font-family="KMPromo, sans-serif" font-size="15" font-weight="500" fill="${GOLD_LIGHT}">Multi Brand Pre-Owned Cars</text>
    <rect x="40" y="${CANVAS_HEIGHT - 190}" width="${Math.min(CANVAS_WIDTH - 80, 60 + title.length * 22)}" height="4" fill="${GOLD}"/>
    <text x="40" y="${CANVAS_HEIGHT - 140}" font-family="KMPromo, sans-serif" font-size="48" font-weight="800" fill="#ffffff">${title}</text>
    <text x="40" y="${CANVAS_HEIGHT - 96}" font-family="KMPromo, sans-serif" font-size="23" font-weight="500" fill="#eaeaea">${subtitle}</text>
    <text x="40" y="${CANVAS_HEIGHT - 44}" font-family="KMPromo, sans-serif" font-size="19" font-weight="600" fill="${GOLD_LIGHT}">150-Point Inspected  ·  Non-Accidental Guarantee</text>
    <text x="40" y="${CANVAS_HEIGHT - 16}" font-family="KMPromo, sans-serif" font-size="18" font-weight="500" fill="#ffffff">${CONTACT_LINE}</text>
  `;
}

function boldOverlay(title: string, subtitle: string): string {
  return `
    <rect x="0" y="0" width="${CANVAS_WIDTH}" height="96" fill="${GOLD}"/>
    <text x="40" y="60" font-family="KMPromo, sans-serif" font-size="34" font-weight="800" fill="#0a0a0c">KM CAR DEALS</text>
    <text x="${CANVAS_WIDTH - 40}" y="60" font-family="KMPromo, sans-serif" font-size="20" font-weight="700" fill="#0a0a0c" text-anchor="end">KALABURAGI</text>
    <rect x="0" y="${CANVAS_HEIGHT - 240}" width="${CANVAS_WIDTH}" height="240" fill="rgba(5,5,6,0.9)"/>
    <text x="40" y="${CANVAS_HEIGHT - 170}" font-family="KMPromo, sans-serif" font-size="46" font-weight="800" fill="#ffffff">${title}</text>
    <text x="40" y="${CANVAS_HEIGHT - 124}" font-family="KMPromo, sans-serif" font-size="24" font-weight="500" fill="#e5e5e5">${subtitle}</text>
    <rect x="40" y="${CANVAS_HEIGHT - 95}" width="430" height="40" rx="20" fill="${GOLD}"/>
    <text x="255" y="${CANVAS_HEIGHT - 68}" font-family="KMPromo, sans-serif" font-size="18" font-weight="700" fill="#0a0a0c" text-anchor="middle">100% NON-ACCIDENTAL · 150-PT CHECK</text>
    <text x="${CANVAS_WIDTH - 40}" y="${CANVAS_HEIGHT - 68}" font-family="KMPromo, sans-serif" font-size="20" font-weight="600" fill="#ffffff" text-anchor="end">${CONTACT_LINE}</text>
  `;
}

function buildOverlaySvg(template: 'classic' | 'modern' | 'bold', car: PromoImageCarInfo): Buffer {
  const title = titleFor(car);
  const subtitle = subtitleFor(car);
  const body =
    template === 'modern' ? modernOverlay(title, subtitle) :
    template === 'bold' ? boldOverlay(title, subtitle) :
    classicOverlay(title, subtitle);

  const svg = `<svg width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" xmlns="http://www.w3.org/2000/svg">${FONT_FACE_DEFS}${body}</svg>`;
  return Buffer.from(svg);
}

/**
 * Fetches the source photo, composites the chosen branded template on top,
 * and returns a flattened JPEG buffer ready to upload.
 */
export async function renderBrandedImage(
  sourceImageUrl: string,
  car: PromoImageCarInfo,
  template?: 'classic' | 'modern' | 'bold'
): Promise<Buffer> {
  const chosen = template || pickTemplate(car.id);
  const res = await fetch(sourceImageUrl);
  if (!res.ok) throw new Error(`Failed to fetch source image (${res.status})`);
  const sourceBuffer = Buffer.from(await res.arrayBuffer());

  const base = sharp(sourceBuffer)
    .resize(CANVAS_WIDTH, CANVAS_HEIGHT, { fit: 'cover', position: 'attention' });

  const overlay = buildOverlaySvg(chosen, car);

  return base
    .composite([{ input: overlay, top: 0, left: 0 }])
    .jpeg({ quality: 88 })
    .toBuffer();
}

/**
 * Renders the branded image and uploads it to Vercel Blob, returning the
 * public URL. Safe to call repeatedly for the same car — each call gets a
 * fresh random suffix, old derived promo images are not retained/cleaned up
 * here (the caller only ever needs the latest one).
 */
export async function generateAndUploadPromoImage(
  sourceImageUrl: string,
  car: PromoImageCarInfo,
  template?: 'classic' | 'modern' | 'bold'
): Promise<string> {
  const buffer = await renderBrandedImage(sourceImageUrl, car, template);
  const blob = await put(`cars/promo/${car.id}-${Date.now()}.jpg`, buffer, {
    access: 'public',
    contentType: 'image/jpeg',
    addRandomSuffix: true,
  });
  return blob.url;
}
