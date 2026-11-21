import { describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { loadBoard, nextGridPosition, sanitizeBoard, saveBoard } from "@/lib/investigations/erd-store"

describe("erd board", () => {
  it("drops malformed nodes, duplicate ids, dangling links and bad photo urls", () => {
    const b = sanitizeBoard({
      nodes: [
        { id: "a", type: "person", title: "A", position: { x: 1, y: 2 }, photoUrl: "javascript:alert(1)", status: "target", priority: "high" },
        { id: "a", type: "place", title: "dup" },
        { id: "b", type: "bogus", metadata: { k: "v", obj: { x: 1 } } },
        null,
      ],
      connections: [
        { id: "c1", from: "a", to: "b", type: "knows", strength: 5 },
        { id: "c2", from: "a", to: "zzz" },
      ],
    })
    expect(b.nodes.map((n) => n.id)).toEqual(["a", "b"])
    expect(b.nodes[0].photoUrl).toBeUndefined()
    expect(b.nodes[1].type).toBe("data")
    expect(b.nodes[1].title).toBe("UNTITLED")
    expect(b.nodes[1].metadata).toEqual({ k: "v" })
    expect(b.connections).toHaveLength(1)
    expect(b.connections[0].strength).toBe(1)
  })
  it("places new nodes on a deterministic grid", () => {
    expect(nextGridPosition(0)).toEqual({ x: 100, y: 100 })
    expect(nextGridPosition(5)).toEqual({ x: 320, y: 260 })
    expect(nextGridPosition(5)).toEqual(nextGridPosition(5))
  })
  it("starts empty and round-trips through disk", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "erd-")), "board.json")
    const empty = loadBoard(f)
    expect(empty.exists).toBe(false)
    expect(empty.nodes).toEqual([])
    saveBoard({ nodes: [{ id: "n1", type: "item", title: "Laptop", position: { x: 0, y: 0 } }], connections: [] }, f)
    const back = loadBoard(f)
    expect(back.exists).toBe(true)
    expect(back.nodes[0].title).toBe("Laptop")
    expect(typeof back.updatedAt).toBe("string")
  })
})
