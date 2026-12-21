import { createTranslator } from "next-intl"
import uk from "@/messages/uk/offline.json"
import ru from "@/messages/ru/offline.json"

const messages = {
  uk: {
    ...uk,
    dialog: "Учасники діалогу",
    choose: "Оберіть діалог",
    draft: "Чернетка",
    legacyMessages: "Щоб оновити повідомлення, відкрийте потрібний чат онлайн.",
    lawyers: "Ви та адвокати справи",
    internal: "Лише адвокати справи",
    shared: "Адвокати та {name}",
    message: "Повідомлення",
    enterText: "Введіть текст повідомлення.",
    enqueue: "Надіслати пізніше",
    queued: "Повідомлення збережено для надсилання.",
    signing:
      "Коли з’явиться інтернет, ми перевіримо доступ і отримувачів та надішлемо відкладені повідомлення. Чернетки не надсилаються.",
  },
  ru: {
    ...ru,
    dialog: "Участники диалога",
    choose: "Выберите диалог",
    draft: "Черновик",
    legacyMessages: "Чтобы обновить сообщения, откройте нужный чат онлайн.",
    lawyers: "Вы и адвокаты дела",
    internal: "Только адвокаты дела",
    shared: "Адвокаты и {name}",
    message: "Сообщение",
    enterText: "Введите текст сообщения.",
    enqueue: "Отправить позже",
    queued: "Сообщение сохранено для отправки.",
    signing:
      "Когда появится интернет, мы проверим доступ и получателей и отправим отложенные сообщения. Черновики не отправляются.",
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
