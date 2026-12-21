// The player's auth key (player_auth_key): "idkey.<x>.<y>.<d>", an ECDSA P-256 key pair written as
// three base64url numbers of 43 characters. <x> is also the public auth that rooms see (the
// `auth` of a player, 43 characters); <d> is the private part, so the whole key is a secret:
// whoever has it can play as you.

const PART = "[A-Za-z0-9_-]{43}";
const AUTH_KEY_PATTERN = new RegExp(`^idkey\\.${PART}\\.${PART}\\.${PART}$`);

export const AUTH_KEY_LENGTH = 137;

export function isAuthKey(value) {
  return typeof value === "string" && AUTH_KEY_PATTERN.test(value);
}

// The auth string rooms see for this key, or null when it is not a valid key.
export function publicAuthOf(key) {
  return isAuthKey(key) ? key.split(".")[1] : null;
}

// A few characters of the public auth: enough to tell the auths of your profiles apart.
export function shortAuthOf(key, length = 8) {
  const auth = publicAuthOf(key);
  return auth ? auth.slice(0, length) : null;
}

// A pasted key, without the spaces and line breaks that copying it from somewhere may add.
export function cleanAuthKey(text) {
  return typeof text === "string" ? text.replace(/\s+/g, "") : "";
}
