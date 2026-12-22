// A picture from the player's computer as a theme background: a data: URL the theme keeps (see
// themeBackground.js). Big pictures are shrunk and saved as JPEG; an animated GIF can't be (it would
// stop moving), so a big one is refused.
import { loadImage } from "../utils/loadImage.js";
import { MAX_BACKGROUND_BYTES, fitSize, isImageDataUrl } from "./themeBackground.js";

const MAX_INPUT_BYTES = 50 * 1024 * 1024;

const readAsDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const failure = (code) => Object.assign(new Error(code), { code });
// Bytes a base64 data: URL holds.
const dataBytes = (data) => Math.floor((data.length - data.indexOf(",") - 1) * 0.75);

// Throws an Error with code "notImage" or "tooBig".
export async function backgroundFromFile(file) {
  if (!file || !/^image\//.test(file.type)) throw failure("notImage");
  if (file.size > MAX_INPUT_BYTES) throw failure("tooBig");
  const data = await readAsDataUrl(file);
  if (!isImageDataUrl(data)) throw failure("notImage");
  let img;
  try {
    img = await loadImage(data);
  } catch {
    throw failure("notImage");
  }
  const width = img.naturalWidth || img.width, height = img.naturalHeight || img.height;
  if (!width || !height) throw failure("notImage");
  const size = fitSize(width, height);
  if (dataBytes(data) <= MAX_BACKGROUND_BYTES && size.width === width && size.height === height) return data;
  if (file.type === "image/gif") throw failure("tooBig");
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext("2d").drawImage(img, 0, 0, size.width, size.height);
  for (const quality of [0.9, 0.8, 0.65]) {
    const shrunk = canvas.toDataURL("image/jpeg", quality);
    if (dataBytes(shrunk) <= MAX_BACKGROUND_BYTES) return shrunk;
  }
  throw failure("tooBig");
}
