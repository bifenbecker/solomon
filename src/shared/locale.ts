export function browserLocale() {
  return document.cookie.split("; ").includes("locale=ru") ? "ru" : "uk"
}
