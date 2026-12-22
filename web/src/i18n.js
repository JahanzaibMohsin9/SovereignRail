// Languages for the pages that households and shops use. The English text is
// its own key, so a page reads normally and a missing phrase stays readable.
import ar from "./lang/ar.js";
import es from "./lang/es.js";
import fr from "./lang/fr.js";

export const languages = {
  en: "English",
  es: "Español",
  fr: "Français",
  ar: "العربية",
};
const phrases = { ar, es, fr };
// Western digits in every language, so amounts match cards and receipts.
const locales = { en: "en-GB", es: "es", fr: "fr", ar: "ar-u-nu-latn" };

let current = "en";
export const setLanguage = (lang) => {
  current = Object.hasOwn(languages, lang) ? lang : "en";
};
export const language = () => current;
export const locale = (lang = current) => locales[lang];
export const direction = (lang = current) => (lang === "ar" ? "rtl" : "ltr");
/** Marks a phrase that is kept in a table and translated when it is shown. */
export const phrase = (text) => text;

/** Keeps an amount or a code in reading order inside right-to-left text. */
export const isolate = (value, lang = current) =>
  direction(lang) === "rtl" ? "\u2066" + value + "\u2069" : String(value);

export function say(text, values = {}, lang = current) {
  const found = phrases[lang]?.[text] || text;
  return String(found).replace(/\{(\w+)\}/g, (all, name) =>
    Object.hasOwn(values, name) ? values[name] : all,
  );
}

const memory = "language";
/** A card's link can name its language. Otherwise the last choice counts. */
export function preferred(asked) {
  const saved = localStorage.getItem(memory);
  const device = (navigator.languages || []).map((l) => l.slice(0, 2));
  return (
    [asked, saved, ...device].find((l) => l && Object.hasOwn(languages, l)) ||
    "en"
  );
}
export const remember = (lang) => localStorage.setItem(memory, lang);
