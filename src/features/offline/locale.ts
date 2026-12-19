import { createTranslator } from "next-intl"
import uk from "@/messages/uk/offline.json"
import ru from "@/messages/ru/offline.json"

const messages = {
  uk: {
    ...uk,
    changed: "Справа або отримувачі змінилися. Перевірте ключі перед надсиланням.",
    approve:
      "Справа № {number} або отримувачі змінилися. Звірте відбитки чинних ключів:\n\n{fingerprints}\n\nНадіслати повідомлення для цих ключів?",
    dialog: "Учасники діалогу",
    lawyers: "Ви та адвокати справи",
    internal: "Лише адвокати справи",
    shared: "Адвокати та {name}",
    message: "Повідомлення",
    enqueue: "Додати до черги",
    queued: "Повідомлення збережено в зашифрованій черзі.",
    signing:
      "Після відновлення зв’язку розблокуйте копію в налаштуваннях. Повідомлення буде підписано та надіслано після перевірки доступу й отримувачів.",
  },
  ru: {
    ...ru,
    changed: "Дело или получатели изменились. Проверьте ключи перед отправкой.",
    approve:
      "Дело № {number} или получатели изменились. Сверьте отпечатки действующих ключей:\n\n{fingerprints}\n\nОтправить сообщение для этих ключей?",
    dialog: "Участники диалога",
    lawyers: "Вы и адвокаты дела",
    internal: "Только адвокаты дела",
    shared: "Адвокаты и {name}",
    message: "Сообщение",
    enqueue: "Добавить в очередь",
    queued: "Сообщение сохранено в зашифрованной очереди.",
    signing:
      "Когда связь восстановится, разблокируйте копию в настройках. Сообщение будет подписано и отправлено после проверки доступа и получателей.",
  },
}

export function translate(locale: string) {
  return createTranslator({ locale, messages: locale === "ru" ? messages.ru : messages.uk })
}

export function dateTime(locale: string, value: string | number) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Europe/Kyiv",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value))
}
