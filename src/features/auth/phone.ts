let Formatter: typeof import("libphonenumber-js/max").AsYouType | undefined

async function loadFormatter() {
  try {
    return (Formatter ??= (await import("libphonenumber-js/max")).AsYouType)
  } catch {
    return undefined
  }
}

function dialString(raw: string) {
  const number = raw.replace(/[\s().\u2010-\u2015-]/g, "")
  if (number.startsWith("00")) return `+${number.slice(2)}`
  if (/^[3-9]\d{0,8}$/.test(number) && !number.startsWith("380")) return number
  return /^[1-9]/.test(number) ? `+${number}` : number
}

export function phoneValue(raw: string, international = false) {
  const value = dialString(raw)
  if (international && /^[1-9]/.test(value)) return `+${value}`
  return value.startsWith("0") ? `+38${value}` : value
}

export async function resolvePhone(value: string) {
  const bare = /^[3-9]\d{8}$/.test(value)
  if (!bare && !/^\+[1-9]\d{1,14}$/.test(value)) return "badPhone"
  const Phone = await loadFormatter()
  if (!Phone) return bare ? "ambiguousPhone" : value
  const valid = (number: string) => {
    const phone = new Phone()
    phone.input(number)
    return !phone.validateLength() && phone.isValid()
  }
  if (!bare) return valid(value) ? value : "badPhone"
  const local = `+380${value}`
  const international = `+${value}`
  if (valid(local)) return valid(international) ? "ambiguousPhone" : local
  return valid(international) ? international : "badPhone"
}

function caretPosition(raw: string, value: string, position: number, forward: boolean) {
  if (position === 0 && !forward) return 0
  let remaining = raw.slice(position).replace(/\D/g, "").length
  let caret = value.length
  while (remaining && caret > 0) if (/\d/.test(value[--caret])) remaining--
  if (!forward) while (caret > 0 && !/[\d+]/.test(value[caret - 1])) caret--
  return caret
}

export function formatPhone(input: HTMLInputElement, event?: Event) {
  if (!Formatter) {
    void loadFormatter().then((Phone) => {
      if (Phone && input.isConnected) formatPhone(input)
    })
  }
  const raw = input.value
  const number = phoneValue(raw.replace(/(?!^)\+/g, ""))
  const start = input.selectionStart ?? raw.length
  const end = input.selectionEnd ?? start
  const overLimit = number.length > 16
  const phone = Formatter && !overLimit && /^\+\d+$/.test(number) ? new Formatter() : undefined
  const value = raw === "0" ? raw : (phone?.input(number) ?? number).replace(/^\+/, "")
  if (
    event instanceof InputEvent &&
    event.inputType === "insertText" &&
    event.data?.length === 1 &&
    start > 0 &&
    (overLimit ||
      phone?.validateLength() === "TOO_LONG" ||
      (number.startsWith("+380") && number.length > 13 && phone && !phone.isValid()))
  ) {
    input.setRangeText("", start - 1, start, "end")
    formatPhone(input)
    return
  }
  if (value === raw) return
  const forward = event instanceof InputEvent && event.inputType === "deleteContentForward"
  input.value = value
  input.setSelectionRange(
    caretPosition(raw, value, start, forward),
    caretPosition(raw, value, end, forward),
  )
}
