// Branded Promotional Image Generator.
//
// Takes the seller's raw cover photo and composites it onto the approved
// reference showroom photo itself — the literal premium white studio
// background (logo wall, tiled floor, soft lighting) the user supplied as
// the final approved theme — with a dealership display plate ("KM CAR
// DEALS" only) added on the vehicle. This is what makes the published
// listing look like a branded dealership photo everywhere it travels —
// website, WhatsApp Business Catalogue, Instagram, or someone forwarding
// the photo itself — since the branding is baked into the pixels at
// publish time, not dependent on any platform chrome.
//
// Hard rules (non-negotiable, per the approved brand spec):
//  - The vehicle photograph itself is never regenerated, recolored, or
//    reshaped — only scaled down to fit (never cropped/cut into) on top of
//    the approved showroom backdrop, and branding is composited on top.
//  - The showroom background is the literal approved reference photo, not
//    a redrawn or re-vectorized stand-in — "do not invent a new logo"
//    extends to the whole approved scene.
//  - The display plate reads exactly "KM CAR DEALS" — no tagline, no extra
//    symbols, no fabricated registration number.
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
import { INTER_BOLD_TTF_BASE64 } from './assets/inter-bold-font.js';
import { REFERENCE_PHOTO_WEBP_BASE64 } from './assets/reference-photo.js';

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 900; // 4:3 — matches the site's car-card aspect ratio

const INTER_BOLD_BUFFER = Buffer.from(INTER_BOLD_TTF_BASE64, 'base64');
const REFERENCE_PHOTO_BUFFER = Buffer.from(REFERENCE_PHOTO_WEBP_BASE64, 'base64');

// The car sits within this box on top of the showroom backdrop — leaves
// the logo wall fully visible above and a strip of tiled floor below,
// matching the approved reference photo's own composition.
const CAR_BOX_TOP = 195;
const CAR_BOX_BOTTOM = CANVAS_HEIGHT - 40;
const CAR_BOX_LEFT = 60;
const CAR_BOX_RIGHT = CANVAS_WIDTH - 60;

// The full approved reference photo, resized to fill the canvas — this is
// the literal showroom backdrop (logo wall, floor, lighting) every
// generated image is composited onto. Cached once per process since it
// never changes per car.
let backdropBufferPromise: Promise<Buffer> | null = null;
function getBackdropBuffer(): Promise<Buffer> {
  if (!backdropBufferPromise) {
    backdropBufferPromise = sharp(REFERENCE_PHOTO_BUFFER)
      .resize(CANVAS_WIDTH, CANVAS_HEIGHT, { fit: 'cover', position: 'top' })
      .toBuffer();
  }
  return backdropBufferPromise;
}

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

// Deterministic template choice kept for API/back-compat (the admin preview
// UI and publish pipeline both pass a template name) — all three now render
// the single approved brand template, so every listing stays visually
// consistent regardless of which one is requested.
export function pickTemplate(carId: string): 'classic' | 'modern' | 'bold' {
  let hash = 0;
  for (let i = 0; i < carId.length; i++) hash = (hash * 31 + carId.charCodeAt(i)) >>> 0;
  const templates: Array<'classic' | 'modern' | 'bold'> = ['classic', 'modern', 'bold'];
  return templates[hash % templates.length];
}

const abs = { position: 'absolute' as const };

const PLATE_WIDTH = 420;
const PLATE_HEIGHT = 78;

// The only overlay left once the showroom backdrop is the approved
// reference photo itself: a dealership display plate reading exactly
// "KM CAR DEALS" — nothing else. No price/spec text, no tagline on the
// plate, no extra badges.
function plateOverlay(): SatoriNode {
  const plateLeft = Math.round((CANVAS_WIDTH - PLATE_WIDTH) / 2);
  const plateTop = CANVAS_HEIGHT - 170;

  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    el('div', {
      ...abs,
      top: plateTop,
      left: plateLeft,
      width: PLATE_WIDTH,
      height: PLATE_HEIGHT,
      display: 'flex',
      backgroundColor: '#ffffff',
      borderRadius: 10,
      border: '3px solid #0a0a0a',
      alignItems: 'center',
      justifyContent: 'center',
    }, el('div', { fontSize: 36, fontWeight: 800, color: '#0a0a0a', letterSpacing: 3, display: 'flex' }, 'KM CAR DEALS')),
  ]);
}

async function buildPlateOverlaySvg(): Promise<string> {
  return satori(plateOverlay() as any, {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    fonts: [{ name: 'Inter', data: INTER_BOLD_BUFFER, weight: 700, style: 'normal' }],
  });
}

/**
 * Fetches the source photo, composites it (uncropped, scaled to fit — never
 * cut into) onto the approved reference showroom backdrop, adds the
 * dealership display plate, and returns a flattened JPEG buffer ready to
 * upload. The `template` parameter is accepted for API back-compat but no
 * longer changes the output — there is a single approved KM Car Deals
 * template.
 */
export async function renderBrandedImage(
  sourceImageUrl: string,
  _car: PromoImageCarInfo,
  _template?: 'classic' | 'modern' | 'bold'
): Promise<Buffer> {
  const res = await fetch(sourceImageUrl);
  if (!res.ok) throw new Error(`Failed to fetch source image (${res.status})`);
  const sourceBuffer = Buffer.from(await res.arrayBuffer());

  const boxWidth = CAR_BOX_RIGHT - CAR_BOX_LEFT;
  const boxHeight = CAR_BOX_BOTTOM - CAR_BOX_TOP;

  // 'contain' with a transparent background — the vehicle is scaled down to
  // fit the box, never cropped or cut into, so it always shows exactly as
  // photographed on top of the approved showroom backdrop.
  const [backdrop, carForeground, plateSvg] = await Promise.all([
    getBackdropBuffer(),
    sharp(sourceBuffer)
      .resize(boxWidth, boxHeight, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer(),
    buildPlateOverlaySvg(),
  ]);

  return sharp(backdrop)
    .composite([
      { input: carForeground, top: CAR_BOX_TOP, left: CAR_BOX_LEFT },
      { input: Buffer.from(plateSvg), top: 0, left: 0 },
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
