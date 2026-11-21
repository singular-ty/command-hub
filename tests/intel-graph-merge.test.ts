/** Intel graph merge / cross-link / layout tests. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, it, expect } from "vitest"
import { crossLink, emptyGraph, mergeInto, removeNode, setLane, neighbors } from "@/lib/intel-graph/merge"
import { classifySelector, nodeId } from "@/lib/intel-graph/model"
import { layout3d } from "@/lib/intel-graph/layout3d"

describe("mergeInto", () => {
  it("merges the same canonical entity from different sources into one node", () => {
    let g = emptyGraph()
    g = mergeInto(g, [{ type: "email", value: "Ada@Example.com", source: "db-search-json", props: { a: "1" } }]).graph
    const r = mergeInto(g, [{ type: "email", value: "ada@example.com ", source: "osint", props: { b: "2" } }])
    expect(r.graph.nodes).toHaveLength(1)
    expect(r.mergedNodes).toBe(1)
    expect(r.graph.nodes[0].sources).toEqual(["db-search-json", "osint"])
    expect(r.graph.nodes[0].props).toMatchObject({ a: "1", b: "2" })
    expect(r.graph.nodes[0].id).toBe("email:ada@example.com")
  })
  it("drops edges to unknown nodes, self-loops and duplicates", () => {
    const g = mergeInto(emptyGraph(), [
      { type: "domain", value: "a.com", source: "manual" },
      { type: "domain", value: "b.com", source: "manual" },
    ]).graph
    const r = mergeInto(g, [], [
      { source: "domain:a.com", target: "domain:b.com", label: "x", origin: "manual" },
      { source: "domain:a.com", target: "domain:b.com", label: "x", origin: "manual" },
      { source: "domain:a.com", target: "domain:a.com", label: "x", origin: "manual" },
      { source: "domain:a.com", target: "domain:nope.com", label: "x", origin: "manual" },
    ])
    expect(r.addedEdges).toBe(1)
  })
})

describe("crossLink", () => {
  it("derives email→domain and literal mention edges with word boundaries", () => {
    let g = mergeInto(emptyGraph(), [
      { type: "email", value: "ops@acme.io", source: "db-search-json" },
      { type: "domain", value: "acme.io", source: "tumbleweed" },
      { type: "domain", value: "cme.io", source: "manual" },
      { type: "note", value: "memo", source: "manual", props: { body: "contact ops@acme.io today" } },
    ]).graph
    g = crossLink(g).graph
    const ids = g.edges.map((e) => `${e.source}>${e.label}>${e.target}`)
    expect(ids).toContain("email:ops@acme.io>at domain>domain:acme.io")
    expect(ids).toContain("note:memo>mentions>email:ops@acme.io")
    expect(ids.some((x) => x.endsWith(">domain:cme.io"))).toBe(false)
  })
})

describe("lanes / removal / neighbors", () => {
  it("moves lanes and removes nodes with their edges", () => {
    let g = mergeInto(emptyGraph(), [
      { type: "ip", value: "10.0.0.1", source: "manual" },
      { type: "domain", value: "x.lab", source: "manual" },
    ], [{ source: "domain:x.lab", target: "ip:10.0.0.1", label: "A", origin: "manual" }]).graph
    g = setLane(g, "ip:10.0.0.1", "confirmed")!
    expect(g.nodes.find((n) => n.id === "ip:10.0.0.1")!.lane).toBe("confirmed")
    expect(setLane(g, "nope", "lead")).toBeNull()
    expect(neighbors(g, "domain:x.lab").nodes).toHaveLength(2)
    g = removeNode(g, "ip:10.0.0.1")
    expect(g.nodes).toHaveLength(1)
    expect(g.edges).toHaveLength(0)
  })
})

describe("classifySelector / layout3d", () => {
  it("classifies selectors", () => {
    expect(classifySelector("a@b.co")).toBe("email")
    expect(classifySelector("8.8.8.8")).toBe("ip")
    expect(classifySelector("https://x.com/a")).toBe("url")
    expect(classifySelector("example.org")).toBe("domain")
    expect(classifySelector("s3v3nlabs")).toBe("username")
    expect(nodeId("phone", "+1 (555) 010-0000")).toBe("phone:+15550100000")
  })
  it("is deterministic and finite", () => {
    const nodes = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}` }))
    const edges = nodes.slice(1).map((n, i) => ({ source: nodes[i].id, target: n.id }))
    const a = layout3d(nodes, edges)
    const b = layout3d(nodes, edges)
    expect([...a.values()]).toEqual([...b.values()])
    for (const p of a.values()) for (const c of p) expect(Number.isFinite(c)).toBe(true)
  })
})
