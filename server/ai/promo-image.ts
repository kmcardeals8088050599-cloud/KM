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
const INK = '#1d1d1f'; // near-black text, reads cleanly on light panels
const MUTED = '#55565c';
const PANEL = '#ffffff';
const abs = { position: 'absolute' as const };

// A single minimal, light-themed layout: thin white logo bar on top, a
// clean white info panel at the bottom, gold used only as a thin accent —
// never as a block behind the photo, so the original car always reads
// clearly against a light background instead of being framed in dark bands.
function classicOverlay(title: string, subtitle: string): SatoriNode {
  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: 210, display: 'flex', backgroundColor: PANEL }),
    el('div', { ...abs, top: 210, left: 0, width: CANVAS_WIDTH, height: 3, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: 22, left: 40, fontSize: 30, fontWeight: 700, color: INK, display: 'flex' }, 'KM CAR DEALS'),
    el('div', { ...abs, top: 28, right: 40, fontSize: 16, fontWeight: 600, color: GOLD, display: 'flex' }, '100% NON-ACCIDENTAL'),
    el('div', { ...abs, top: 100, left: 40, fontSize: 44, fontWeight: 800, color: INK, display: 'flex' }, title),
    el('div', { ...abs, top: 155, left: 40, fontSize: 22, fontWeight: 500, color: MUTED, display: 'flex' }, subtitle),
    el('div', { ...abs, top: CANVAS_HEIGHT - 70, left: 0, width: CANVAS_WIDTH, height: 70, display: 'flex', backgroundColor: PANEL }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 73, left: 0, width: CANVAS_WIDTH, height: 3, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 48, left: 40, fontSize: 19, fontWeight: 600, color: GOLD, display: 'flex' }, '150-Point Inspected · Verified Odometer'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 48, right: 40, fontSize: 19, fontWeight: 600, color: INK, display: 'flex' }, CONTACT_LINE),
  ]);
}

function modernOverlay(title: string, subtitle: string): SatoriNode {
  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: 100, display: 'flex', backgroundColor: PANEL }),
    el('div', { ...abs, top: 24, left: 40, width: 52, height: 52, borderRadius: 12, display: 'flex', backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
      el('div', { fontSize: 24, fontWeight: 800, color: '#ffffff', display: 'flex' }, 'KM')),
    el('div', { ...abs, top: 28, left: 108, fontSize: 25, fontWeight: 700, color: INK, display: 'flex' }, 'KM CAR DEALS'),
    el('div', { ...abs, top: 60, left: 108, fontSize: 14, fontWeight: 500, color: MUTED, display: 'flex' }, 'Multi Brand Pre-Owned Cars'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 170, left: 0, width: CANVAS_WIDTH, height: 170, display: 'flex', backgroundColor: PANEL }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 170, left: 0, width: CANVAS_WIDTH, height: 3, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 148, left: 40, fontSize: 42, fontWeight: 800, color: INK, display: 'flex' }, title),
    el('div', { ...abs, top: CANVAS_HEIGHT - 98, left: 40, fontSize: 21, fontWeight: 500, color: MUTED, display: 'flex' }, subtitle),
    el('div', { ...abs, top: CANVAS_HEIGHT - 55, left: 40, fontSize: 17, fontWeight: 600, color: GOLD, display: 'flex' }, '150-Point Inspected  ·  Non-Accidental Guarantee'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 55, right: 40, fontSize: 17, fontWeight: 600, color: INK, display: 'flex' }, CONTACT_LINE),
  ]);
}

function boldOverlay(title: string, subtitle: string): SatoriNode {
  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: 84, display: 'flex', backgroundColor: PANEL }),
    el('div', { ...abs, top: 26, left: 40, fontSize: 32, fontWeight: 800, color: INK, display: 'flex' }, 'KM CAR DEALS'),
    el('div', { ...abs, top: 32, right: 40, fontSize: 18, fontWeight: 700, color: GOLD, display: 'flex' }, 'KALABURAGI'),
    el('div', { ...abs, top: CANVAS_HEIGHT - 195, left: 0, width: CANVAS_WIDTH, height: 195, display: 'flex', backgroundColor: PANEL }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 195, left: 0, width: CANVAS_WIDTH, height: 3, display: 'flex', backgroundColor: GOLD }),
    el('div', { ...abs, top: CANVAS_HEIGHT - 170, left: 40, fontSize: 42, fontWeight: 800, color: INK, display: 'flex' }, title),
    el('div', { ...abs, top: CANVAS_HEIGHT - 118, left: 40, fontSize: 21, fontWeight: 500, color: MUTED, display: 'flex' }, subtitle),
    el('div', { ...abs, top: CANVAS_HEIGHT - 68, left: 40, width: 420, height: 38, borderRadius: 19, display: 'flex', backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
      el('div', { fontSize: 16, fontWeight: 700, color: '#ffffff', display: 'flex' }, '100% NON-ACCIDENTAL · 150-PT CHECK')),
    el('div', { ...abs, top: CANVAS_HEIGHT - 58, right: 40, fontSize: 19, fontWeight: 600, color: INK, display: 'flex' }, CONTACT_LINE),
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

  // Studio-backdrop technique: a heavily blurred, cover-fit copy of the same
  // photo fills the whole canvas (no flat/plain letterbox bars), and the
  // sharp, untouched original is layered centered on top at 'contain' so the
  // whole vehicle stays visible exactly as photographed — never cropped —
  // while the background still looks like a deliberate professional backdrop.
  const backdrop = await sharp(sourceBuffer)
    .resize(CANVAS_WIDTH, CANVAS_HEIGHT, { fit: 'cover', position: 'attention' })
    .blur(42)
    .modulate({ brightness: 1.04, saturation: 0.9 })
    .linear(0.82, 12) // dim/flatten slightly so the sharp foreground pops
    .toBuffer();

  const foreground = await sharp(sourceBuffer)
    .resize(CANVAS_WIDTH, CANVAS_HEIGHT, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  const overlaySvg = await buildOverlaySvg(chosen, car);

  return sharp(backdrop)
    .composite([
      { input: foreground, top: 0, left: 0 },
      { input: Buffer.from(overlaySvg), top: 0, left: 0 },
    ])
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
