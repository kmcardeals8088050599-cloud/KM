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
//
// Text rendering note: sharp rasterizes SVG via librsvg, which has no
// reliable @font-face/custom-font support and no system fonts to fall back
// to on Vercel's serverless Linux (confirmed in production — text silently
// rendered as empty glyph boxes). Satori sidesteps this entirely: it shapes
// text into vector <path> outlines itself, in pure JS, using the font buffer
// we hand it directly — the SVG that reaches sharp afterward contains only
// paths/rects, nothing that depends on librsvg's font resolution.

import sharp from 'sharp';
import satori from 'satori';
import { put } from '@vercel/blob';
import { BRAND_CONFIG } from './config.js';
import { INTER_BOLD_TTF_BASE64 } from './assets/inter-bold-font.js';

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 900; // 4:3 — matches the site's car-card aspect ratio
const CONTACT_LINE = '+91 81239 91847 · Kalaburagi';

const INTER_BOLD_BUFFER = Buffer.from(INTER_BOLD_TTF_BASE64, 'base64');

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

// Minimal satori element-tree helper — satori's input shape is a tiny subset
// of the React element protocol, no JSX/React runtime needed.
type SatoriNode = { type: string; props: Record<string, any> };
function el(type: string, style: Record<string, any>, children?: SatoriNode | SatoriNode[] | string): SatoriNode {
  return { type, props: { style, ...(children !== undefined ? { children } : {}) } };
}

function titleFor(car: PromoImageCarInfo): string {
  const parts = [car.brand, car.model, car.variant].filter(Boolean);
  return parts.join(' ').trim() || 'Pre-Owned Vehicle';
}

function subtitleFor(car: PromoImageCarInfo): string {
  const parts = [car.year, car.fuelType, car.transmission, car.bodyType].filter(Boolean);
  return parts.join('  ·  ');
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
const abs = { position: 'absolute' as const };

function classicOverlay(title: string, subtitle: string): SatoriNode {
  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: 86, display: 'flex', backgroundColor: 'rgba(10,10,12,0.78)' }),
    el('div', { ...abs, top: 86, left: 0, width: CANVAS_WIDTH, height: 4, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 260, left: 0, width: CANVAS_WIDTH, height: 260, display: 'flex', backgroundImage: 'linear-gradient(to bottom, rgba(10,10,12,0), rgba(10,10,12,0.92))' }),
    el('div', { ...abs, top: 20, left: 40, fontSize: 32, fontWeight: 700, color: '#ffffff', display: 'flex' }, 'KM CAR DEALS'),
    el('div', { ...abs, top: 26, right: 40, fontSize: 18, fontWeight: 600, color: GOLD_LIGHT, display: 'flex' }, '100% NON-ACCIDENTAL'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 185, left: 40, fontSize: 46, fontWeight: 800, color: '#ffffff', display: 'flex' }, title),
    el('div', { ...abs, top: CANVAS_HEIGHT - 128, left: 40, fontSize: 24, fontWeight: 500, color: '#e5e5e5', display: 'flex' }, subtitle),
    el('div', { ...abs, top: CANVAS_HEIGHT - 80, left: 40, width: 300, height: 2, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 58, left: 40, fontSize: 20, fontWeight: 600, color: GOLD_LIGHT, display: 'flex' }, '150-Point Inspected · Verified Odometer'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 58, right: 40, fontSize: 20, fontWeight: 600, color: '#ffffff', display: 'flex' }, CONTACT_LINE),
  ]);
}

function modernOverlay(title: string, subtitle: string): SatoriNode {
  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex', backgroundImage: `linear-gradient(190deg, rgba(10,10,12,0) 0%, rgba(10,10,12,0.45) 45%, rgba(10,10,12,0.95) 100%)` }),
    el('div', { ...abs, top: 40, left: 44, width: 52, height: 52, borderRadius: 26, display: 'flex', backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
      el('div', { fontSize: 26, fontWeight: 800, color: '#0a0a0c', display: 'flex' }, 'KM')),
    el('div', { ...abs, top: 44, left: 112, fontSize: 26, fontWeight: 700, color: '#ffffff', display: 'flex' }, 'KM CAR DEALS'),
    el('div', { ...abs, top: 78, left: 112, fontSize: 15, fontWeight: 500, color: GOLD_LIGHT, display: 'flex' }, 'Multi Brand Pre-Owned Cars'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 196, left: 40, width: Math.min(CANVAS_WIDTH - 80, 60 + title.length * 20), height: 4, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 175, left: 40, fontSize: 48, fontWeight: 800, color: '#ffffff', display: 'flex' }, title),
    el('div', { ...abs, top: CANVAS_HEIGHT - 116, left: 40, fontSize: 23, fontWeight: 500, color: '#eaeaea', display: 'flex' }, subtitle),
    el('div', { ...abs, top: CANVAS_HEIGHT - 62, left: 40, fontSize: 19, fontWeight: 600, color: GOLD_LIGHT, display: 'flex' }, '150-Point Inspected  ·  Non-Accidental Guarantee'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 32, left: 40, fontSize: 18, fontWeight: 500, color: '#ffffff', display: 'flex' }, CONTACT_LINE),
  ]);
}

function boldOverlay(title: string, subtitle: string): SatoriNode {
  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: 96, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: 28, left: 40, fontSize: 34, fontWeight: 800, color: '#0a0a0c', display: 'flex' }, 'KM CAR DEALS'),
    el('div', { ...abs, top: 36, right: 40, fontSize: 20, fontWeight: 700, color: '#0a0a0c', display: 'flex' }, 'KALABURAGI'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 240, left: 0, width: CANVAS_WIDTH, height: 240, display: 'flex', backgroundColor: 'rgba(5,5,6,0.9)' }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 205, left: 40, fontSize: 46, fontWeight: 800, color: '#ffffff', display: 'flex' }, title),
    el('div', { ...abs, top: CANVAS_HEIGHT - 148, left: 40, fontSize: 24, fontWeight: 500, color: '#e5e5e5', display: 'flex' }, subtitle),
    el('div', { ...abs, top: CANVAS_HEIGHT - 103, left: 40, width: 430, height: 40, borderRadius: 20, display: 'flex', backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
      el('div', { fontSize: 17, fontWeight: 700, color: '#0a0a0c', display: 'flex' }, '100% NON-ACCIDENTAL · 150-PT CHECK')),
    el('div', { ...abs, top: CANVAS_HEIGHT - 92, right: 40, fontSize: 20, fontWeight: 600, color: '#ffffff', display: 'flex' }, CONTACT_LINE),
  ]);
}

async function buildOverlaySvg(template: 'classic' | 'modern' | 'bold', car: PromoImageCarInfo): Promise<string> {
  const title = titleFor(car);
  const subtitle = subtitleFor(car);
  const tree =
    template === 'modern' ? modernOverlay(title, subtitle) :
    template === 'bold' ? boldOverlay(title, subtitle) :
    classicOverlay(title, subtitle);

  return satori(tree as any, {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    fonts: [{ name: 'Inter', data: INTER_BOLD_BUFFER, weight: 700, style: 'normal' }],
  });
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

  // 'contain' (not 'cover') — the seller's original photo is never cropped
  // into; it's letterboxed on a dark background so the whole vehicle stays
  // visible exactly as photographed.
  const base = sharp(sourceBuffer)
    .resize(CANVAS_WIDTH, CANVAS_HEIGHT, { fit: 'contain', background: '#0a0a0c' });

  const overlaySvg = await buildOverlaySvg(chosen, car);

  return base
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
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
