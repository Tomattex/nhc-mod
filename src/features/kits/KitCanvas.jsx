import { useEffect, useRef, useState } from "react";
import grassUrl from "../../assets/images/grass.png";
import concreteUrl from "../../assets/images/concrete.png";
import { loadImage } from "../../utils/loadImage.js";
import { imagePattern, prepareCanvas } from "../../utils/canvas.js";
import { drawKitDisc } from "./drawKit.js";

const BACKGROUNDS = { grass: grassUrl, hockey: concreteUrl };
const backgroundImages = {};
function loadBackground(name) {
  if (!backgroundImages[name]) {
    backgroundImages[name] = loadImage(BACKGROUNDS[name]);
    backgroundImages[name].catch(() => { delete backgroundImages[name]; });
  }
  return backgroundImages[name];
}

// A kit drawn as a player disc. `size` is the canvas size in CSS px. With a `background`
// ("grass" or "hockey") the disc is shown on that field texture, zoomed like the game at `zoom`.
export default function KitCanvas({ kit, size, label = "", background = null, zoom = null, className = "" }) {
  const ref = useRef(null);
  const [bgImage, setBgImage] = useState(null);

  useEffect(() => {
    if (!background) return undefined;
    let cancelled = false;
    loadBackground(background).then((img) => { if (!cancelled) setBgImage({ name: background, img }); }, () => {});
    return () => { cancelled = true; };
  }, [background]);

  const stripes = kit.stripes.join(",");
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, size, size);
    const scale = zoom ?? (size / 2 - 1) / 15;
    const image = background && bgImage?.name === background ? bgImage.img : null;
    if (image) {
      // The field texture as the game repeats it (each image px is 2 game units).
      ctx.fillStyle = imagePattern(ctx, image, { scale: 2 * scale });
      ctx.fillRect(0, 0, size, size);
    }
    drawKitDisc(ctx, kit, {
      x: size / 2,
      y: size / 2,
      radius: 15 * scale,
      scale,
      label,
      lineWidth: size < 30 ? 1.5 : 2,
    });
  // Redrawn only when what it shows changes (`kit` is often a new object with the same colors).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit.angle, kit.text, stripes, size, label, background, bgImage, zoom]);

  return <canvas ref={ref} className={className} style={{ width: size, height: size }} />;
}
