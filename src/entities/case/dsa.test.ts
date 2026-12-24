import assert from "node:assert/strict"
import { test } from "node:test"
import { parseDsaParties } from "./dsa.ts"

test("maps only exact roles, retaining compound labels and representatives", () => {
  assert.deepEqual(
    parseDsaParties(
      "Позивач (Заявник): ТОВ «А, Б»,  Відповідач (Боржник): ФОП А, представник позивача: Б",
    ),
    [
      { name: "ТОВ «А, Б»", type: "company", role: "other", customRole: "Позивач (Заявник)" },
      { name: "ФОП А", type: "fop", role: "other", customRole: "Відповідач (Боржник)" },
      { name: "Б", type: "other", role: "other", customRole: "представник позивача" },
    ],
  )
})

test("keeps repeated parties by role and removes normalized duplicates", () => {
  assert.deepEqual(
    parseDsaParties(" Позивач: А, позивач: А, ПОЗИВАЧ: Б, відповідач: А, третя  особа: В "),
    [
      { name: "А", type: "other", role: "plaintiff" },
      { name: "Б", type: "other", role: "plaintiff" },
      { name: "А", type: "other", role: "defendant" },
      { name: "В", type: "other", role: "third" },
    ],
  )
})

test("preserves internal role commas and avoids guessing identity or codes", () => {
  const label = "Особа, яка притягається до адмін. відповідальності"
  assert.deepEqual(
    parseDsaParties(
      `Кредитор: АТ "Тест" 12345678, ${label}: Тестовий Тест Тестович, Новий статус: Банк`,
    ),
    [
      { name: 'АТ "Тест" 12345678', type: "company", role: "other", customRole: "Кредитор" },
      { name: "Тестовий Тест Тестович", type: "person", role: "other", customRole: label },
      { name: "Банк", type: "other", role: "other", customRole: "Новий статус" },
    ],
  )
})

test("skips ambiguous fragments, blanks and placeholders without losing the next party", () => {
  assert.deepEqual(
    parseDsaParties("Без ролі, Позивач: А, Б, Заявник: , Боржник: ОСОБА_1, Свідок: ***, Відповідач: В"),
    [{ name: "В", type: "other", role: "defendant" }],
  )
  assert.deepEqual(parseDsaParties("Позивач: А: Б; Відповідач: В"), [])
  assert.deepEqual(parseDsaParties("Позивач: ФОП ОСОБА_2, Заявник: ТОВ «***»"), [])
  assert.deepEqual(parseDsaParties(""), [])
})

test("rejects rather than truncates values beyond UI limits", () => {
  const name = "А".repeat(160)
  const label = "Б".repeat(60)
  assert.deepEqual(parseDsaParties(`${label}: ${name}, ${label}Б: В, Позивач: ${name}А`), [
    { name, type: "other", role: "other", customRole: label },
  ])
})
