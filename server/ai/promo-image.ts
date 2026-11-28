// Branded Promotional Image Generator.
//
// Takes the seller's raw cover photo and composites the single approved
// KM Car Deals template on top: the real brand logo in a clean white band
// above the vehicle, and a dealership display plate ("KM CAR DEALS" only)
// near the bottom. This is what makes the published listing look like a
// branded ad everywhere it travels — website, WhatsApp Business Catalogue,
// Instagram, or someone forwarding the photo itself — since the branding is
// baked into the pixels at publish time, not dependent on any platform chrome.
//
// Hard rules (non-negotiable, per the approved brand spec):
//  - The vehicle photograph itself is never regenerated, recolored, or
//    reshaped — only cropped the same way the website's own car cards crop
//    it (CarCard.tsx: 4:3, object-cover), and branding is composited on top.
//  - The logo is the SAME monogram + wordmark used sitewide (KmLogo.tsx),
//    never a reinvented mark.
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
// paths/rects/embedded raster images, nothing that depends on librsvg's font
// resolution. The logo band itself is a raster crop of the approved
// reference photo (no text to render), embedded as a data-URI <img> inside
// the satori tree so the whole overlay still renders in one pass.

import sharp from 'sharp';
import satori from 'satori';
import { put } from '@vercel/blob';
import { INTER_BOLD_TTF_BASE64 } from './assets/inter-bold-font.js';
import { REFERENCE_PHOTO_WEBP_BASE64 } from './assets/reference-photo.js';

const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 900; // 4:3 — matches the site's car-card aspect ratio

const INTER_BOLD_BUFFER = Buffer.from(INTER_BOLD_TTF_BASE64, 'base64');
const REFERENCE_PHOTO_BUFFER = Buffer.from(REFERENCE_PHOTO_WEBP_BASE64, 'base64');

// The approved reference photo's logo band is a real photograph (the logo
// mounted on the showroom wall), not a redrawn graphic — "do not invent a
// new logo" means using those literal pixels, not a re-vectorized stand-in.
// We crop just that band (the top slice, before the vehicle appears) once
// per process and reuse it on every generated image.
const REFERENCE_LOGO_BAND_FRACTION = 0.165; // matches where the tagline ends in the reference photo
let logoBandDataUriPromise: Promise<string> | null = null;
function getLogoBandDataUri(): Promise<string> {
  if (!logoBandDataUriPromise) {
    logoBandDataUriPromise = sharp(REFERENCE_PHOTO_BUFFER)
      .metadata()
      .then(meta => {
        const srcWidth = meta.width || 1536;
        const srcHeight = meta.height || 1024;
        const cropHeight = Math.round(srcHeight * REFERENCE_LOGO_BAND_FRACTION);
        return sharp(REFERENCE_PHOTO_BUFFER)
          .extract({ left: 0, top: 0, width: srcWidth, height: cropHeight })
          .resize(CANVAS_WIDTH, LOGO_BAND_HEIGHT, { fit: 'cover', position: 'top' })
          .png()
          .toBuffer();
      })
      .then(buf => `data:image/png;base64,${buf.toString('base64')}`);
  }
  return logoBandDataUriPromise;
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

const LOGO_BAND_HEIGHT = 170;

const PLATE_WIDTH = 420;
const PLATE_HEIGHT = 78;

// The single approved KM Car Deals template: the literal photographed logo
// band from the approved reference image above the vehicle, and a
// dealership display plate reading exactly "KM CAR DEALS" — nothing else.
// No price/spec text, no taglines on the plate, no extra badges: this
// reproduces the approved reference image as closely as a fixed overlay
// (rather than per-photo object detection) allows.
function canonicalOverlay(logoBandDataUri: string): SatoriNode {
  const plateLeft = Math.round((CANVAS_WIDTH - PLATE_WIDTH) / 2);
  const plateTop = CANVAS_HEIGHT - 170;

  return el('div', { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, display: 'flex' }, [
    // Logo band — the real photographed logo wall from the approved reference photo
    {
      type: 'img',
      props: {
        src: logoBandDataUri,
        style: { ...abs, top: 0, left: 0, width: CANVAS_WIDTH, height: LOGO_BAND_HEIGHT },
      },
    } as SatoriNode,

    // Dealership display plate — reads exactly "KM CAR DEALS", nothing else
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

async function buildOverlaySvg(): Promise<string> {
  const logoBandDataUri = await getLogoBandDataUri();
  const tree = canonicalOverlay(logoBandDataUri);

  return satori(tree as any, {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    fonts: [{ name: 'Inter', data: INTER_BOLD_BUFFER, weight: 700, style: 'normal' }],
  });
}

/**
 * Fetches the source photo, composites the approved branded template on
 * top, and returns a flattened JPEG buffer ready to upload. The `template`
 * parameter is accepted for API back-compat but no longer changes the
 * output — there is a single approved KM Car Deals template.
 */
export async function renderBrandedImage(
  sourceImageUrl: string,
  _car: PromoImageCarInfo,
  _template?: 'classic' | 'modern' | 'bold'
): Promise<Buffer> {
  const res = await fetch(sourceImageUrl);
  if (!res.ok) throw new Error(`Failed to fetch source image (${res.status})`);
  const sourceBuffer = Buffer.from(await res.arrayBuffer());

  // Same treatment the website's own car cards use for every listing photo
  // (CarCard.tsx: a 4:3 box, object-cover) — this canvas is already 4:3, so
  // cropping it the identical way keeps the promo image consistent with how
  // the car already looks everywhere else on the site. The vehicle photo
  // itself is never regenerated or altered beyond this crop.
  const base = sharp(sourceBuffer)
    .resize(CANVAS_WIDTH, CANVAS_HEIGHT, { fit: 'cover', position: 'attention' });

  const overlaySvg = await buildOverlaySvg();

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
