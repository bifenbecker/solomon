import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { setImmediate } from "node:timers/promises"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"
import { parseDsaParties } from "../../entities/case/dsa.ts"
import { parseParties, serializeParties } from "../../entities/case/parties.ts"

const source = buildSync({
  entryPoints: [import.meta.dirname + "/company.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  supported: { "dynamic-import": false },
  external: ["react", "@tanstack/react-query", "next-intl", "sonner", "@/shared/*"],
  write: false,
}).outputFiles[0].text

class ApiProblem extends Error {
  constructor(code: string, status: number) {
    super(code)
    Object.assign(this, { code, status })
  }
}

function mount(
  t: TestContext,
  codes: string[],
  post: (path: string, body: { code: string }) => unknown,
) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: Date.UTC(2026, 0) })
  const invalidateQueries = t.mock.fn()
  const refs: unknown[] = []
  let index = 0
  let cleanup: (() => void) | undefined
  const modules: Record<string, unknown> = {
    react: {
      useRef: (current: unknown) => (refs[index++] ??= { current }),
      useEffect: (effect: () => () => void) => (cleanup = effect()),
    },
    "@tanstack/react-query": { useQueryClient: () => ({ invalidateQueries }) },
    "next-intl": { useTranslations: () => String },
    sonner: { toast: {} },
    "@/shared/api": { ApiProblem, post },
    "@/shared/crypto": { seal: String, recipients: () => [] },
  }
  const module = { exports: {} as typeof import("./company") }
  runInNewContext(source, {
    module,
    Date,
    TextEncoder,
    require: (id: string) => modules[id],
    navigator: { onLine: true },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    window: {
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      addEventListener() {},
      removeEventListener() {},
    },
  })
  t.after(() => cleanup?.())
  async function advance(ms: number) {
    t.mock.timers.tick(ms)
    await setImmediate()
  }
  async function render(updatedAt: string, participants?: string) {
    cleanup?.()
    index = 0
    const text = serializeParties({
      legacy: "",
      items: codes.map((code) => ({ code, name: updatedAt, type: "company", role: "other" })),
    })
    module.exports.useCompanySync(
      { id: "case", updatedAt } as Parameters<typeof module.exports.useCompanySync>[0],
      text,
      participants ? parseDsaParties(participants) : undefined,
    )
    await advance(500)
  }
  return { render, advance, invalidateQueries }
}

test("imports participants into an empty case without company lookup and respects concurrent edits", async (t) => {
  const source = "Позивач: ТОВ «Приклад»"
  const patches: unknown[] = []
  const { render, advance, invalidateQueries } = mount(t, [], (path, body) => {
    assert.equal(path, "/api/cases/case")
    patches.push(body)
    if (patches.length === 1) throw new ApiProblem("case_changed", 409)
  })
  await render("old", source)
  assert.equal(invalidateQueries.mock.calls.length, 1)
  await render("new", source)
  assert.equal(patches.length, 1)
  await advance(5000)
  assert.equal(patches.length, 2)
  const patch = patches[1] as { updatedAt: string; parties: string; partiesVersion: number }
  assert.equal(patch.partiesVersion, 2)
  assert.equal(patch.updatedAt, "new")
  assert.deepEqual(parseParties(patch.parties).items, [
    { type: "company", name: "ТОВ «Приклад»", role: "plaintiff", dsa: true },
  ])
})

test("case_changed refreshes the query and rebuilds the patch from the concurrent edit", async (t) => {
  const patches: unknown[] = []
  const { render, advance, invalidateQueries } = mount(t, ["10000000"], (path, body) => {
    if (path === "/api/companies/lookup")
      return { code: body.code, name: "Company", checkedAt: new Date().toISOString() }
    patches.push(body)
    if (patches.length === 1) throw new ApiProblem("case_changed", 409)
  })
  await render("old")
  assert.equal(invalidateQueries.mock.calls[0]?.arguments[0].queryKey[0], "cases")
  await advance(3_600_000)
  assert.equal(patches.length, 1)
  await render("edited")
  await advance(60_000)
  assert.equal(patches.length, 2)
  const patch = patches[1] as { updatedAt: string; parties: string }
  assert.equal(patch.updatedAt, "edited")
  assert.equal(parseParties(patch.parties).items[0].name, "edited")
})

test("automatic sync resumes after the quota window despite a rerender and 30 missing codes", async (t) => {
  const codes = Array.from({ length: 31 }, (_, i) => String(10000000 + i))
  const calls: string[] = []
  let patches = 0
  const { render, advance } = mount(t, codes, (path, { code }) => {
    if (path !== "/api/companies/lookup") return patches++
    calls.push(code)
    if (calls.length === 31) throw new ApiProblem("rate_limit", 429)
    if (code !== codes[30]) throw new ApiProblem("not_found", 404)
    return { code, name: "Company", checkedAt: new Date().toISOString() }
  })
  await render("old")
  assert.deepEqual(calls, codes)
  await render("edited")
  await advance(299_500)
  assert.deepEqual(calls, codes)
  await advance(60_000)
  assert.deepEqual(calls, [...codes, codes[30]])
  assert.equal(patches, 1)
})
