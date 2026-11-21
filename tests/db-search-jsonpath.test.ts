/**
 * JSONPath / text-search unit tests for the DB Search Suite.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import { jsonPathQuery, jsonTextSearch } from "@/lib/db-search/jsonpath"

const sample = {
  users: [
    { id: 1, email: "a@example.com", role: "admin", active: true },
    { id: 2, email: "b@example.com", role: "user", active: false },
    { id: 3, email: "c@example.com", role: "user", active: true },
  ],
  meta: { version: 2, tags: ["alpha", "beta"] },
}

describe("jsonPathQuery", () => {
  it("returns root for $", () => {
    const r = jsonPathQuery(sample, "$")
    expect(r.matches).toHaveLength(1)
    expect(r.matches[0].path).toBe("$")
    expect(r.matches[0].value).toEqual(sample)
  })
  it("selects nested keys and array indices", () => {
    expect(jsonPathQuery(sample, "$.users[0].email").matches[0].value).toBe("a@example.com")
    expect(jsonPathQuery(sample, "$.meta.version").matches[0].value).toBe(2)
  })
  it("expands [*] and filters", () => {
    const emails = jsonPathQuery(sample, "$.users[*].email")
    expect(emails.matches.map((m) => m.value)).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com",
    ])
    const admins = jsonPathQuery(sample, '$.users[?(@.role=="admin")]')
    expect(admins.matches).toHaveLength(1)
    expect((admins.matches[0].value as { id: number }).id).toBe(1)
    const active = jsonPathQuery(sample, "$.users[?(@.active)]")
    expect(active.matches).toHaveLength(2)
  })
  it("supports recursive descent and slices", () => {
    const emails = jsonPathQuery(sample, "$..email")
    expect(emails.matches).toHaveLength(3)
    const slice = jsonPathQuery(sample, "$.users[0:2]")
    expect(slice.matches).toHaveLength(2)
  })
  it("respects limit / truncated", () => {
    const r = jsonPathQuery(sample, "$.users[*]", 1)
    expect(r.matches).toHaveLength(1)
    expect(r.truncated).toBe(true)
  })
  it("rejects empty / bad expressions", () => {
    expect(() => jsonPathQuery(sample, "")).toThrow(/empty_expression/)
    expect(() => jsonPathQuery(sample, "$.users[")).toThrow()
  })
})

describe("jsonTextSearch", () => {
  it("finds substring matches in values and keys", () => {
    const r = jsonTextSearch(sample, "example.com")
    expect(r.matches.length).toBeGreaterThanOrEqual(3)
    const role = jsonTextSearch(sample, "admin")
    expect(role.matches.some((m) => m.value === "admin")).toBe(true)
  })
  it("rejects empty needle", () => {
    expect(() => jsonTextSearch(sample, "  ")).toThrow(/empty_needle/)
  })
})
