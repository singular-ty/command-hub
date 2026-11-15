"use client"

import { useState, useEffect } from "react"
import { cn } from "@/lib/utils"

interface NetworkMapProps {
  type: "topology" | "threats" | "traffic"
}

interface NetworkNode {
  id: string
  type: "server" | "client" | "router" | "firewall" | "threat"
  x: number
  y: number
  name: string
  status: "normal" | "warning" | "critical"
  detail?: string
}

interface NetworkLink {
  source: string
  target: string
  status: "normal" | "warning" | "critical"
  /** measured Mbps on the link's interface */
  traffic?: number
  label?: string
}

export function NetworkMap({ type }: NetworkMapProps) {
  const [nodes, setNodes] = useState<NetworkNode[]>([])
  const [links, setLinks] = useState<NetworkLink[]>([])
  const [selectedNode, setSelectedNode] = useState<string | null>(null)
  const [hoveredNode, setHoveredNode] = useState<string | null>(null)

  const [feed, setFeed] = useState<{ state: "loading" | "ok" | "error"; message: string | null; generatedAt: string | null }>({
    state: "loading",
    message: "reading /api/live/topology",
    generatedAt: null,
  })

  // Real local topology: interfaces, default gateway, neighbor table, IDS detections (lib/live/topology.ts)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const r = await fetch(`/api/live/topology?type=${type}`, { cache: "no-store" })
        const body = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.status >= 400 || !body.ok) {
          setNodes([])
          setLinks([])
          setFeed({ state: "error", message: `topology unavailable: ${body.error || `HTTP ${r.status}`}`, generatedAt: null })
          return
        }
        setNodes(Array.isArray(body.nodes) ? body.nodes : [])
        setLinks(Array.isArray(body.links) ? body.links : [])
        const neighborCount = Array.isArray(body.neighbors) ? body.neighbors.length : 0
        setFeed({
          state: "ok",
          message:
            [
              `${neighborCount} neighbor${neighborCount === 1 ? "" : "s"}`,
              body.gateway ? `gw ${body.gateway.ip}` : "no default gateway",
              type === "threats" ? `${body.threatsRecorded ?? 0} IDS detections (medium+)` : null,
              body.note,
            ]
              .filter(Boolean)
              .join(" · ") || null,
          generatedAt: body.generatedAt || null,
        })
      } catch (e) {
        if (!cancelled) setFeed({ state: "error", message: e instanceof Error ? e.message : "network error", generatedAt: null })
      }
    }
    void load()
    const interval = setInterval(load, 5000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [type])

  const handleNodeClick = (nodeId: string) => {
    setSelectedNode(selectedNode === nodeId ? null : nodeId)
  }

  return (
    <div className="bg-dark-100/50 border border-dark-300 rounded-sm p-2 h-[300px] relative">
      <div className="absolute top-2 left-2 font-mono text-xs text-dark-600">
        {type.charAt(0).toUpperCase() + type.slice(1)} Network Map
        <div className={feed.state === "error" ? "text-accent-red-500" : "text-dark-500"}>
          {feed.message}
          {feed.generatedAt ? ` · ${new Date(feed.generatedAt).toLocaleTimeString()}` : ""}
        </div>
      </div>

      {/* Network visualization */}
      <svg width="100%" height="100%" className="network-map">
        {/* Draw links */}
        {links.map((link) => {
          const sourceNode = nodes.find((n) => n.id === link.source)
          const targetNode = nodes.find((n) => n.id === link.target)

          if (!sourceNode || !targetNode) return null

          // Calculate line thickness based on traffic
          const lineWidth = link.traffic ? Math.max(1, Math.min(5, 1 + Math.log10(1 + link.traffic * 10))) : 1

          return (
            <g key={`${link.source}-${link.target}`}>
              <line
                x1={`${sourceNode.x}%`}
                y1={`${sourceNode.y}%`}
                x2={`${targetNode.x}%`}
                y2={`${targetNode.y}%`}
                className={cn(
                  "transition-all duration-300",
                  link.status === "normal" && "stroke-dark-500",
                  link.status === "warning" && "stroke-dark-600",
                  link.status === "critical" && "stroke-accent-red-600",
                  (selectedNode === link.source || selectedNode === link.target) && "stroke-dark-800",
                )}
                strokeWidth={lineWidth}
                strokeDasharray={link.status === "warning" ? "5,5" : "none"}
              />

              {/* Traffic indicator */}
              {type === "traffic" && link.traffic !== undefined && (
                <text
                  x={`${(sourceNode.x + targetNode.x) / 2}%`}
                  y={`${(sourceNode.y + targetNode.y) / 2 - 2}%`}
                  className="fill-dark-600 text-[8px] font-mono"
                  textAnchor="middle"
                >
                  {link.label ? `${link.label} ` : ""}
                  {link.traffic} Mb/s
                </text>
              )}
            </g>
          )
        })}

        {/* Draw nodes */}
        {nodes.map((node) => (
          <g
            key={node.id}
            transform={`translate(${node.x}%, ${node.y}%)`}
            onClick={() => handleNodeClick(node.id)}
            onMouseEnter={() => setHoveredNode(node.id)}
            onMouseLeave={() => setHoveredNode(null)}
            className="cursor-pointer"
          >
            {/* Node shape based on type */}
            {node.type === "router" && (
              <rect
                x="-6"
                y="-6"
                width="12"
                height="12"
                className={cn(
                  "transition-all duration-300",
                  node.status === "normal" && "fill-dark-300 stroke-dark-500",
                  node.status === "warning" && "fill-dark-300 stroke-dark-600",
                  node.status === "critical" && "fill-dark-300 stroke-accent-red-600",
                  (selectedNode === node.id || hoveredNode === node.id) && "fill-dark-400 stroke-dark-800",
                )}
                strokeWidth="2"
              />
            )}

            {node.type === "server" && (
              <rect
                x="-5"
                y="-7"
                width="10"
                height="14"
                className={cn(
                  "transition-all duration-300",
                  node.status === "normal" && "fill-dark-300 stroke-dark-500",
                  node.status === "warning" && "fill-dark-300 stroke-dark-600",
                  node.status === "critical" && "fill-dark-300 stroke-accent-red-600",
                  (selectedNode === node.id || hoveredNode === node.id) && "fill-dark-400 stroke-dark-800",
                )}
                strokeWidth="2"
              />
            )}

            {node.type === "client" && (
              <circle
                r="4"
                className={cn(
                  "transition-all duration-300",
                  node.status === "normal" && "fill-dark-300 stroke-dark-500",
                  node.status === "warning" && "fill-dark-300 stroke-dark-600",
                  node.status === "critical" && "fill-dark-300 stroke-accent-red-600",
                  (selectedNode === node.id || hoveredNode === node.id) && "fill-dark-400 stroke-dark-800",
                )}
                strokeWidth="2"
              />
            )}

            {node.type === "firewall" && (
              <polygon
                points="0,-8 7,0 0,8 -7,0"
                className={cn(
                  "transition-all duration-300",
                  node.status === "normal" && "fill-dark-300 stroke-dark-500",
                  node.status === "warning" && "fill-dark-300 stroke-dark-600",
                  node.status === "critical" && "fill-dark-300 stroke-accent-red-600",
                  (selectedNode === node.id || hoveredNode === node.id) && "fill-dark-400 stroke-dark-800",
                )}
                strokeWidth="2"
              />
            )}

            {node.type === "threat" && (
              <polygon
                points="0,-8 5,-3 8,0 5,5 0,8 -5,5 -8,0 -5,-3"
                className={cn(
                  "transition-all duration-300",
                  "fill-dark-300 stroke-accent-red-600",
                  (selectedNode === node.id || hoveredNode === node.id) && "fill-dark-400 stroke-accent-red-500",
                )}
                strokeWidth="2"
              >
                <animate attributeName="opacity" values="0.6;1;0.6" dur="2s" repeatCount="indefinite" />
              </polygon>
            )}

            {/* Node label */}
            {(selectedNode === node.id || hoveredNode === node.id) && (
              <text y="-10" className="fill-dark-800 text-[8px] font-mono" textAnchor="middle">
                {node.name}
              </text>
            )}
          </g>
        ))}
      </svg>

      {/* Node details panel */}
      {selectedNode && (
        <div className="absolute bottom-2 left-2 right-2 bg-dark-100/80 backdrop-blur-sm border border-dark-300 p-2 rounded-sm text-xs">
          <div className="font-mono font-bold text-dark-800">{nodes.find((n) => n.id === selectedNode)?.name}</div>
          <div className="flex justify-between text-dark-600">
            <span>Type:</span>
            <span>{nodes.find((n) => n.id === selectedNode)?.type}</span>
          </div>
          <div className="flex justify-between text-dark-600">
            <span>Status:</span>
            <span
              className={cn(
                nodes.find((n) => n.id === selectedNode)?.status === "normal" && "text-dark-700",
                nodes.find((n) => n.id === selectedNode)?.status === "warning" && "text-dark-800",
                nodes.find((n) => n.id === selectedNode)?.status === "critical" && "text-accent-red-500",
              )}
            >
              {nodes.find((n) => n.id === selectedNode)?.status}
            </span>
          </div>
          {nodes.find((n) => n.id === selectedNode)?.detail && (
            <div className="text-dark-600 font-mono break-all">{nodes.find((n) => n.id === selectedNode)?.detail}</div>
          )}
          <div className="flex justify-between text-dark-600">
            <span>Connections:</span>
            <span>{links.filter((l) => l.source === selectedNode || l.target === selectedNode).length}</span>
          </div>
        </div>
      )}
    </div>
  )
}
