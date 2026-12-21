// Exported profiles carry their avatar picture (the settings only keep a reference to the picture
// stored on this computer), so the profile is complete on another computer too.
import { isAvatarRef, loadAvatarBlob, migrateAvatarSetting } from "../avatar/avatarStore.js";

const avatarOf = (data) => data?.renderer?.playerAvatarTexturePath;
const withAvatar = (data, avatar) => ({ ...data, renderer: { ...data.renderer, playerAvatarTexturePath: avatar } });

export function profileFileName(name) {
  const safe = String(name ?? "").replace(/[\\/:*?"<>|]+/g, "_").trim() || "profile";
  return `${safe}.nhc-profile.json`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// The settings to write in the file: the avatar as a data: URL.
export async function embedAvatar(data) {
  const avatar = avatarOf(data);
  if (!isAvatarRef(avatar)) return data;
  const blob = await loadAvatarBlob(avatar);
  return withAvatar(data, blob ? await blobToDataUrl(blob) : null);
}

// The settings read from a file: its avatar goes into the avatar store, as the app does with the
// avatars older versions kept in the settings (they would take too much of the space there).
export async function storeAvatar(data) {
  const avatar = avatarOf(data);
  if (typeof avatar !== "string" || !avatar.startsWith("data:")) return data;
  try {
    return withAvatar(data, await migrateAvatarSetting(avatar));
  } catch (e) {
    console.warn("Could not keep the avatar of the imported profile", e);
    return withAvatar(data, null);
  }
}
