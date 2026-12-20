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
    choose: "Оберіть діалог",
    draft: "Чернетка",
    legacyMessages:
      "Щоб оновити повідомлення зі старої копії, відкрийте потрібний чат онлайн після розблокування.",
    lawyers: "Ви та адвокати справи",
    internal: "Лише адвокати справи",
    shared: "Адвокати та {name}",
    message: "Повідомлення",
    enqueue: "Додати до черги",
    queued: "Повідомлення збережено в зашифрованій черзі.",
    signing:
      "Чернетки не надсилаються. До черги додавайте лише готові повідомлення. Після відновлення зв’язку розблокуйте копію в налаштуваннях для перевірки доступу й отримувачів та надсилання черги.",
  },
  ru: {
    ...ru,
    changed: "Дело или получатели изменились. Проверьте ключи перед отправкой.",
    approve:
      "Дело № {number} или получатели изменились. Сверьте отпечатки действующих ключей:\n\n{fingerprints}\n\nОтправить сообщение для этих ключей?",
    dialog: "Участники диалога",
    choose: "Выберите диалог",
    draft: "Черновик",
    legacyMessages:
      "Чтобы обновить сообщения из старой копии, откройте нужный чат онлайн после разблокировки.",
    lawyers: "Вы и адвокаты дела",
    internal: "Только адвокаты дела",
    shared: "Адвокаты и {name}",
    message: "Сообщение",
    enqueue: "Добавить в очередь",
    queued: "Сообщение сохранено в зашифрованной очереди.",
    signing:
      "Черновики не отправляются. Добавляйте в очередь только готовые сообщения. Когда связь восстановится, разблокируйте копию в настройках для проверки доступа и получателей и отправки очереди.",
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
