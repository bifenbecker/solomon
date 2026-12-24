export function numberKey(value: string) {
  return value.normalize("NFC").replace(/[№\s]/gu, "").toLowerCase()
}

export const isNumber = (value: string) => {
  if (!value.includes("/") && value.replace(/\D/g, "").length >= 9) return false
  return /^(?=.{1,128}$)\d+[а-яіїєґ]?(?:[./-](?:\d+|[а-яіїєґa-z]{1,3}))*$/iu.test(value)
}
