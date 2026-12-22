// Turns the field settings (fieldAssets.js) into pictures: the bundled images, the built-in
// variants painted from them on a canvas, and uploaded pictures from fieldImageStore.js.
import grassUrl from "../../assets/images/grass.png";
import concreteUrl from "../../assets/images/concrete.png";
import concrete2Url from "../../assets/images/concrete2.png";
import { loadImage } from "../../utils/loadImage.js";
import { FIELD_SLOTS, FIELD_VARIANTS, SLOT_BASE, STADIUM_GRASS_COLOR, resolveFieldSettings, resolveFieldSlot } from "./fieldAssets.js";
import { resolveFieldImageUrl } from "./fieldImageStore.js";

// The bundled pictures, by the names SLOT_BASE and the variants' `base` use.
const BUNDLED = { grass: grassUrl, hockey: concreteUrl, hockeyOutside: concrete2Url };

// Uploaded pictures are shrunk to this many px on their longest side: GPUs (mostly on phones)
// refuse bigger textures, and a repeated background gains nothing from more.
const MAX_SIDE = 2048;

function newCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function solidColor(color) {
  const canvas = newCanvas(8, 8);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 8, 8);
  return canvas;
}

// Paints a built-in variant (see FIELD_VARIANTS) of the bundled picture `base` on a new canvas.
function paintVariant(base, variant) {
  if (variant.color) return solidColor(variant.color);
  const w = base.naturalWidth || base.width, h = base.naturalHeight || base.height;
  if (variant.stripes) {
    // Two tiles side by side, one lighter and one darker: repeated, they make wide mowing stripes.
    const canvas = newCanvas(2 * w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(base, 0, 0, w, h);
    ctx.drawImage(base, w, 0, w, h);
    ctx.fillStyle = `rgba(255, 255, 255, ${variant.stripes.alpha})`;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(0, 0, 0, ${variant.stripes.alpha})`;
    ctx.fillRect(w, 0, w, h);
    return canvas;
  }
  const canvas = newCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0, w, h);
  if (variant.shade) {
    ctx.globalAlpha = variant.shade.alpha;
    ctx.fillStyle = variant.shade.color;
    ctx.fillRect(0, 0, w, h);
  }
  return canvas;
}

function fitImage(img) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = MAX_SIDE / Math.max(w, h);
  if (k >= 1) return img;
  const canvas = newCanvas(w * k, h * k);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function loadCustom(ref) {
  const url = await resolveFieldImageUrl(ref);
  return url ? fitImage(await loadImage(url)) : null;
}

// The picture a slot shows ({ slot, variant, custom } from resolveFieldSlot). A new element on every
// call: PIXI keeps one texture per element and the renderer destroys a slot's texture when it is
// replaced, so two slots must never share an element. A missing uploaded picture (deleted data,
// another device) falls back to the built-in one. null: the slot shows no picture (the variant is
// `none`: around the grass field the renderer keeps the stadium's color).
export async function loadSlotImage({ slot, variant, custom }) {
  if (custom) {
    try {
      const img = await loadCustom(custom);
      if (img) return img;
    } catch (e) {
      console.warn("Could not load the field picture; using the default one", e);
    }
  }
  if (variant?.none) return null;
  if (variant?.color) return solidColor(variant.color);
  const base = await loadImage(BUNDLED[variant?.base ?? SLOT_BASE[slot]]);
  return variant && variant.id !== "default" ? paintVariant(base, variant) : base;
}

// { images, scales } for the renderer (params.images / params.fieldScales, or setFieldAssets),
// keyed like renderer.js: grass, concrete, concrete2. Only `slots` are loaded.
export async function loadFieldAssets(settings, slots = FIELD_SLOTS) {
  const resolved = resolveFieldSettings(settings);
  const images = {}, scales = {};
  await Promise.all(slots.map(async (slot) => {
    const { imageKey, scale } = resolved[slot];
    images[imageKey] = await loadSlotImage(resolved[slot]);
    scales[imageKey] = scale;
  }));
  return { images, scales };
}

// Pictures for the settings thumbnails and previews (2D canvas only, never given to the renderer,
// so they can be shared and cached). `image` is a variant id or a "custom:" reference. A slot
// without a picture shows the color grass stadiums usually have there.
const previews = new Map();
export function loadPreviewImage(slot, image) {
  const key = `${slot}|${image}`;
  if (!previews.has(key)) {
    const promise = loadSlotImage(resolveFieldSlot(slot, { image })).then((img) => img ?? solidColor(STADIUM_GRASS_COLOR));
    promise.catch(() => previews.delete(key));
    previews.set(key, promise);
  }
  return previews.get(key);
}

export const variantIds = (slot) => FIELD_VARIANTS[slot].map((variant) => variant.id);
