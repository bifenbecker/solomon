import type { NextRequest } from "next/server"
import ukAuth from "../messages/uk/auth.json" with { type: "json" }
import ruAuth from "../messages/ru/auth.json" with { type: "json" }
import ukDevices from "../messages/uk/devices.json" with { type: "json" }
import ruDevices from "../messages/ru/devices.json" with { type: "json" }
import ukCases from "../messages/uk/cases.json" with { type: "json" }
import ruCases from "../messages/ru/cases.json" with { type: "json" }
import ukCalendar from "../messages/uk/calendar.json" with { type: "json" }
import ruCalendar from "../messages/ru/calendar.json" with { type: "json" }
import ukMaterials from "../messages/uk/materials.json" with { type: "json" }
import ruMaterials from "../messages/ru/materials.json" with { type: "json" }
import ukMcp from "../messages/uk/mcp.json" with { type: "json" }
import ruMcp from "../messages/ru/mcp.json" with { type: "json" }

function messages(ru: boolean) {
  const auth = ru ? ruAuth : ukAuth
  const devices = ru ? ruDevices : ukDevices
  const cases = ru ? ruCases : ukCases
  const calendar = ru ? ruCalendar : ukCalendar
  const materials = ru ? ruMaterials : ukMaterials
  const mcp = ru ? ruMcp : ukMcp
  const details: Record<string, string> = {
    invalid_login: auth.badLogin,
    auth_unavailable: ru
      ? "Сервис входа временно недоступен. Попробуйте войти позже."
      : "Сервіс входу тимчасово недоступний. Спробуйте увійти пізніше.",
    registration_failed: auth.registrationFailed,
    invalid_passkey: auth.keyError,
    key_limit: auth.keyLimit,
    change_failed: auth.changeFailed,
    confirmation_failed: devices.reauth,
    locked: ru ? "Приложение заблокировано." : "Застосунок заблоковано.",
    rate_limit: auth.limit,
    access_limit: auth.limit,
    logout_failed: ru
      ? "Выход не подтверждён. Проверьте соединение и выйдите ещё раз."
      : "Вихід не підтверджено. Перевірте з’єднання та вийдіть ще раз.",
    origin: ru
      ? "Адрес страницы не прошёл проверку. Откройте приложение по основному адресу в новой вкладке."
      : "Адреса сторінки не пройшла перевірку. Відкрийте застосунок за основною адресою у новій вкладці.",
    unauthorized: ru
      ? "Сеанс не подтверждён. Войдите снова или обновите разрешение."
      : "Сеанс не підтверджено. Увійдіть знову або оновіть дозвіл.",
    forbidden: ru
      ? "У вас нет прав на это действие. Проверьте доступ у ведущего адвоката."
      : "Ви не маєте прав на цю дію. Уточніть доступ у провідного адвоката.",
    not_found: ru
      ? "Запись удалена или недоступна. Обновите список."
      : "Запис видалено або він недоступний. Оновіть список.",
    invalid_input: ru
      ? "Проверьте обязательные поля и формат данных."
      : "Перевірте обов’язкові поля та формат даних.",
    invalid_json: ru
      ? "Запрос получен не полностью или содержит некорректный JSON. Повторите отправку."
      : "Запит отримано не повністю або він містить некоректний JSON. Повторіть надсилання.",
    too_large: ru
      ? "Размер данных превышает допустимый. Уменьшите объём и повторите отправку."
      : "Розмір даних перевищує дозволений. Зменште обсяг і повторіть надсилання.",
    session_changed: ru
      ? "Сеанс изменился. Обновите страницу и проверьте аккаунт."
      : "Сеанс змінився. Оновіть сторінку та перевірте акаунт.",
    revoked: devices.device_required,
    device_changed: calendar.devicesChanged,
    missing_keys: cases.noKeys,
    recipients_changed: materials.changed,
    storage_limit: materials.storageLimit,
    invalid_cipher: ru
      ? "Не удалось проверить зашифрованные данные. Проверьте ключи получателей."
      : "Не вдалося перевірити зашифровані дані. Перевірте ключі отримувачів.",
    conflict: ru
      ? "Сохранена другая версия сообщения. Проверьте чат перед повторной отправкой."
      : "Збережено іншу версію повідомлення. Перевірте чат перед повторним надсиланням.",
    case_changed: cases.caseChanged,
    case_exists: ru
      ? "Такое дело уже есть. Найдите его по номеру в картотеке."
      : "Така справа вже є. Знайдіть її за номером у картотеці.",
    fingerprints_changed: cases.keysChanged,
    request_changed: cases.requestChanged,
    history_pending: cases.historyPending,
    parties_version: ru
      ? "Обновите страницу перед изменением сторон дела."
      : "Оновіть сторінку перед зміною сторін справи.",
    parties_pending: ru
      ? `Закройте окно, нажмите «${cases.share}» и повторите передачу полномочий.`
      : `Закрийте вікно, натисніть «${cases.share}» і повторіть передачу повноважень.`,
    invalid_invite: cases.previewError,
    too_many_invites: ru
      ? "Достигнут лимит приглашений. Отзовите неиспользованные ссылки."
      : "Досягнуто ліміту запрошень. Відкличте невикористані посилання.",
    already_pending: ru
      ? "Заявка уже отправлена. Дождитесь решения ведущего адвоката."
      : "Запит уже надіслано. Дочекайтеся рішення провідного адвоката.",
    not_removable: ru
      ? "Нельзя удалить этого участника. Обновите список и проверьте его роль."
      : "Неможливо видалити цього учасника. Оновіть список та перевірте його роль.",
    not_lawyer: ru ? "Выберите действующего соавтора дела." : "Виберіть чинного співавтора справи.",
    transfer_required: ru
      ? "Сначала передайте ведение дела другому адвокату."
      : "Спочатку передайте ведення справи іншому адвокату.",
    registry_parties: ru
      ? "Сначала проверьте стороны и измените суд или производство в карточке дела."
      : "Спочатку перевірте сторони та змініть суд або провадження в картці справи.",
    registry_changed: ru
      ? "Реестр обновился. Заново выберите производство."
      : "Реєстр оновився. Виберіть провадження ще раз.",
    invalid_cursor: ru
      ? "Список изменился. Обновите страницу и повторите поиск."
      : "Список змінився. Оновіть сторінку та повторіть пошук.",
    event_changed: calendar.changed,
    duplicate_event: calendar.duplicate,
    invalid_event: ru ? "Проверьте тип события, дату и время." : "Перевірте тип події, дату й час.",
    apple_push_unavailable: calendar.applePushUnavailable,
    subscription_conflict: ru
      ? "Подписка уже используется. Отключите уведомления в браузере и подключите заново."
      : "Підписка вже використовується. Вимкніть сповіщення у браузері та підключіть знову.",
    mcp_duplicate: mcp.duplicate,
    mcp_limit: mcp.limit,
    mcp_unavailable: mcp.changed,
    internal: ru
      ? "Сервер не подтвердил операцию. Проверьте результат перед повторной попыткой."
      : "Сервер не підтвердив операцію. Перевірте результат перед повторною спробою.",
  }
  const fields: Record<string, string> = {
    phone: auth.badPhone,
    password: auth.passwordHint,
    firstName: `${auth.firstName}: ${auth.required}`,
    lastName: `${auth.lastName}: ${auth.required}`,
    consent: auth.requireConsent,
  }
  return { details, fields, devices }
}

const catalog = { uk: messages(false), ru: messages(true) }

export function problem(req: NextRequest, status: number, code: string, path?: PropertyKey) {
  const locale = req.cookies.get("locale")?.value === "ru" ? "ru" : "uk"
  const { details, fields, devices } = catalog[locale]
  const field =
    typeof path === "string" &&
    Object.hasOwn(fields, path) &&
    ["/api/auth/login", "/api/auth/register"].includes(req.nextUrl.pathname)
      ? path
      : undefined
  const summary = details[code] ?? devices[code as keyof typeof devices] ?? details.internal
  const detail = field ? fields[field] : summary
  const title = summary.split(". ", 1)[0].replace(/\.$/, "")
  return Response.json(
    {
      type: `urn:solomon:problem:${code}`,
      title,
      status,
      detail,
      instance: `urn:uuid:${crypto.randomUUID()}`,
      code,
      field,
      error: code,
    },
    {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Content-Language": locale,
        "Cache-Control": "private, no-store",
      },
    },
  )
}
