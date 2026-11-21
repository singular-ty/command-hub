import { describe, it, expect } from "vitest"
import { parseProcNetDev, parseProcNetArp, parseIpNeighJson, buildTopology, neighborStatus, getTopology } from "@/lib/live/topology"

describe("terminal network map — real topology", () => {
  it("parses /proc/net/dev, /proc/net/arp and ip -j neigh", () => {
    const dev = "Inter-|   Receive\n face |bytes\n  eth0: 100 1 0 0 0 0 0 0 200 2 0 0 0 0 0 0\n"
    expect(parseProcNetDev(dev)).toEqual([{ name: "eth0", rxBytes: 100, txBytes: 200 }])
    const arp = "IP address       HW type     Flags       HW address            Mask     Device\n10.0.0.1 0x1 0x2 aa:bb:cc:dd:ee:ff * eth0\n"
    expect(parseProcNetArp(arp)[0]).toEqual({ ip: "10.0.0.1", dev: "eth0", mac: "aa:bb:cc:dd:ee:ff", state: "REACHABLE" })
    expect(parseIpNeighJson('[{"dst":"10.0.0.9","dev":"eth0","state":["FAILED"]}]')[0].state).toBe("FAILED")
    expect(parseIpNeighJson("garbage")).toEqual([])
  })

  it("status comes from neighbor state, not chance", () => {
    expect(neighborStatus("REACHABLE")).toBe("normal")
    expect(neighborStatus("STALE")).toBe("normal")
    expect(neighborStatus("INCOMPLETE")).toBe("warning")
    expect(neighborStatus("FAILED")).toBe("critical")
  })

  it("layout is deterministic and only contains real entities", () => {
    const input = {
      hostname: "h",
      ifaces: [{ name: "eth0", rxBytes: 1, txBytes: 1, rxMbps: 1.5, txMbps: 0.5, addrs: ["10.0.0.2/24"], state: "UP" }],
      gateway: { ip: "10.0.0.1", dev: "eth0" },
      neighbors: [
        { ip: "10.0.0.1", dev: "eth0", mac: "aa", state: "REACHABLE" },
        { ip: "10.0.0.7", dev: "eth0", mac: null, state: "FAILED" },
      ],
      threats: [{ id: "x", severity: "high", source: "api-auth", message: "denied" }],
    }
    const a = buildTopology(input, "threats")
    const b = buildTopology(input, "threats")
    expect(a).toEqual(b)
    expect(a.nodes.map((n) => n.id)).toEqual(["host", "gateway", "n-10.0.0.7", "t-x"])
    expect(a.links.find((l) => l.target === "gateway")?.traffic).toBe(2)
    expect(a.nodes.find((n) => n.id === "n-10.0.0.7")?.status).toBe("critical")
    expect(buildTopology(input, "topology").nodes.some((n) => n.type === "threat")).toBe(false)
  })

  it("reads this host's real interfaces and neighbor table", async () => {
    const t = await getTopology("traffic")
    expect(t.ok).toBe(true)
    expect(t.ifaces.length).toBeGreaterThan(0)
    expect(t.nodes[0].id).toBe("host")
    // second call yields measured rates
    await new Promise((r) => setTimeout(r, 300))
    const t2 = await getTopology("traffic")
    expect(t2.ifaces.some((i) => i.rxMbps !== null)).toBe(true)
  }, 20000)
})
