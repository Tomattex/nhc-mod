// Country names for the flag codes of the room list.
import countries from "../../components/settingsTabs/MiscComponents/countries.json";
import { getLanguage } from "../../i18n/index.js";

const ENGLISH_NAMES = new Map(countries.map((country) => [country.abbr.toLowerCase(), country.name]));
const LOCALES = { english: "en", spanish: "es", portuguese: "pt-BR", turkish: "tr" };
const displayNames = new Map();

// The country's name in the app's language (the English one of the flag list when the browser
// does not know it, e.g. "eng"), or its code.
export function countryName(code) {
  const locale = LOCALES[getLanguage()] ?? "en";
  try {
    if (!displayNames.has(locale)) displayNames.set(locale, new Intl.DisplayNames([locale], { type: "region" }));
    const name = /^[a-z]{2}$/.test(code) ? displayNames.get(locale).of(code.toUpperCase()) : null;
    if (name && name.toUpperCase() !== code.toUpperCase()) return name;
  } catch {
    // no Intl.DisplayNames, or a code it does not know
  }
  return ENGLISH_NAMES.get(code) ?? code.toUpperCase();
}
