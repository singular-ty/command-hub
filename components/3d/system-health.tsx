"use client"

import { useRef, useState, useEffect } from "react"
import { Canvas, useFrame } from "@react-three/fiber"
import { OrbitControls, Text } from "@react-three/drei"
import type * as THREE from "three"
import { useTheme } from "next-themes"

// Poll a hub live endpoint (real host data). Returns null until/unless it answers.
function useLiveJson<T>(url: string, everyMs = 5000): T | null {
  const [data, setData] = useState<T | null>(null)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const r = await fetch(url, { cache: "no-store" })
        const body = await r.json().catch(() => null)
        if (!cancelled) setData(r.status < 400 && body && body.ok ? (body as T) : null)
      } catch {
        if (!cancelled) setData(null)
      }
    }
    void load()
    const t = setInterval(load, everyMs)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [url, everyMs])
  return data
}

// Safe array creation helper
const createSafeArray = (length: number) => {
  const safeLength = Math.max(0, Math.floor(length) || 0)
  return new Array(safeLength)
}

// CPU Usage Visualization
const CpuUsage = ({ position = [0, 0, 0] }: { position?: [number, number, number] }) => {
  const [usage, setUsage] = useState<number[]>([])
  const meshRef = useRef<THREE.Mesh>(null)

  // Per-core utilisation from /api/live/sys (os.cpus() times; cumulative since boot)
  const sys = useLiveJson<{ cpu: { cores: number[] } }>("/api/live/sys")
  useEffect(() => {
    setUsage(sys ? sys.cpu.cores.slice(0, 16).map((c) => c / 100) : [])
  }, [sys])

  // Animation
  useFrame(({ clock }) => {
    if (meshRef.current) {
      meshRef.current.rotation.y = clock.getElapsedTime() * 0.2
    }
  })

  // Validate position
  const safePosition: [number, number, number] = [
    isNaN(position[0]) ? 0 : position[0],
    isNaN(position[1]) ? 0 : position[1],
    isNaN(position[2]) ? 0 : position[2],
  ]

  return (
    <group position={safePosition}>
      <Text position={[0, 2, 0]} fontSize={0.5} color="white" anchorX="center" anchorY="middle">
        CPU Usage
      </Text>

      <mesh ref={meshRef}>
        {usage.map((value, index) => {
          // Ensure value is valid
          const safeValue = isNaN(value) ? 0.5 : Math.max(0.1, Math.min(1, value))
          const angle = (index / usage.length) * Math.PI * 2
          const x = Math.cos(angle) * 1.5
          const z = Math.sin(angle) * 1.5

          return (
            <mesh key={index} position={[x, 0, z]}>
              <boxGeometry args={[0.3, safeValue * 2, 0.3]} />
              <meshStandardMaterial color={safeValue > 0.8 ? "#ef4444" : safeValue > 0.6 ? "#f59e0b" : "#22d3ee"} />
            </mesh>
          )
        })}
      </mesh>
    </group>
  )
}

// Memory Usage Visualization
const MemoryUsage = ({ position = [0, 0, 0] }: { position?: [number, number, number] }) => {
  const [memoryData, setMemoryData] = useState<{ used: number; total: number }>({ used: 0, total: 0 })

  // Used / total memory from /api/live/sys (/proc/meminfo)
  const sys = useLiveJson<{ memory: { usedMb: number; totalMb: number } }>("/api/live/sys")
  useEffect(() => {
    setMemoryData(sys ? { used: sys.memory.usedMb / 1024, total: sys.memory.totalMb / 1024 } : { used: 0, total: 0 })
  }, [sys])

  // Validate position
  const safePosition: [number, number, number] = [
    isNaN(position[0]) ? 0 : position[0],
    isNaN(position[1]) ? 0 : position[1],
    isNaN(position[2]) ? 0 : position[2],
  ]

  // Calculate percentage safely
  const percentage = memoryData.total > 0 ? memoryData.used / memoryData.total : 0
  const safePercentage = isNaN(percentage) ? 0 : Math.max(0, Math.min(1, percentage))

  return (
    <group position={safePosition}>
      <Text position={[0, 2, 0]} fontSize={0.5} color="white" anchorX="center" anchorY="middle">
        Memory Usage
      </Text>

      <mesh>
        {/* Total memory cylinder (outline) */}
        <cylinderGeometry args={[1, 1, 2, 32]} />
        <meshStandardMaterial color="#1e293b" wireframe={true} />
      </mesh>

      <mesh position={[0, (safePercentage - 1) * 1, 0]}>
        {/* Used memory cylinder (filled) */}
        <cylinderGeometry args={[1, 1, safePercentage * 2, 32]} />
        <meshStandardMaterial color={safePercentage > 0.8 ? "#ef4444" : safePercentage > 0.6 ? "#f59e0b" : "#22d3ee"} />
      </mesh>

      <Text position={[0, 0, 1.2]} fontSize={0.3} color="white" anchorX="center" anchorY="middle">
        {memoryData.total > 0 ? `${memoryData.used.toFixed(1)}/${memoryData.total.toFixed(1)} GB` : "no data"}
      </Text>
    </group>
  )
}

// Network Activity Visualization
const NetworkActivity = ({ position = [0, 0, 0] }: { position?: [number, number, number] }) => {
  const [networkData, setNetworkData] = useState<{
    points: Array<{ x: number; y: number; z: number; value: number }>
    status: "normal" | "high" | "critical"
  }>({
    points: [],
    status: "normal",
  })

  // One point per interface with measured Mbps (rx+tx) from /api/live/topology (/proc/net/dev deltas)
  const topo = useLiveJson<{ ifaces: Array<{ name: string; rxMbps: number | null; txMbps: number | null }> }>(
    "/api/live/topology?type=traffic",
  )
  useEffect(() => {
    const ifaces = (topo?.ifaces || []).filter((i) => i.name !== "lo" && i.rxMbps !== null && i.txMbps !== null).slice(0, 10)
    const count = ifaces.length
    const points = ifaces.map((i, idx) => {
      const angle = (idx / Math.max(1, count)) * Math.PI * 2
      return { x: Math.cos(angle) * 1.25, y: 0, z: Math.sin(angle) * 1.25, value: (i.rxMbps as number) + (i.txMbps as number) }
    })
    const peak = points.reduce((m, p) => Math.max(m, p.value), 0)
    const status: "normal" | "high" | "critical" = peak > 80 ? "critical" : peak > 50 ? "high" : "normal"
    setNetworkData({ points, status })
  }, [topo])

  // Animation
  const groupRef = useRef<THREE.Group>(null)

  useFrame(({ clock }) => {
    if (groupRef.current) {
      groupRef.current.rotation.y = clock.getElapsedTime() * 0.1
    }
  })

  // Validate position
  const safePosition: [number, number, number] = [
    isNaN(position[0]) ? 0 : position[0],
    isNaN(position[1]) ? 0 : position[1],
    isNaN(position[2]) ? 0 : position[2],
  ]

  // Status colors
  const statusColors = {
    normal: "#22d3ee",
    high: "#f59e0b",
    critical: "#ef4444",
  }

  return (
    <group position={safePosition}>
      <Text position={[0, 2, 0]} fontSize={0.5} color="white" anchorX="center" anchorY="middle">
        Network Activity
      </Text>

      <group ref={groupRef}>
        {/* Central node */}
        <mesh>
          <sphereGeometry args={[0.5, 16, 16]} />
          <meshStandardMaterial color={statusColors[networkData.status]} />
        </mesh>

        {/* Network points */}
        {networkData.points.map((point, index) => {
          // Ensure values are valid
          const safeX = isNaN(point.x) ? 0 : point.x
          const safeY = isNaN(point.y) ? 0 : point.y
          const safeZ = isNaN(point.z) ? 0 : point.z
          const safeValue = isNaN(point.value) ? 50 : point.value

          // Scale size based on value (safely)
          const size = Math.max(0.1, Math.min(0.4, safeValue / 250))

          return (
            <group key={index}>
              {/* Connection line */}
              <line>
                <bufferGeometry attach="geometry">
                  <bufferAttribute
                    attach="attributes-position"
                    args={[new Float32Array([0, 0, 0, safeX, safeY, safeZ]), 3]}
                  />
                </bufferGeometry>
                <lineBasicMaterial attach="material" color={statusColors[networkData.status]} />
              </line>

              {/* Endpoint */}
              <mesh position={[safeX, safeY, safeZ]}>
                <sphereGeometry args={[size, 8, 8]} />
                <meshStandardMaterial color={statusColors[networkData.status]} />
              </mesh>
            </group>
          )
        })}
      </group>

      <Text position={[0, -2, 0]} fontSize={0.3} color="white" anchorX="center" anchorY="middle">
        {`Status: ${networkData.status.toUpperCase()}`}
      </Text>
    </group>
  )
}

// Main component
export function SystemHealth() {
  const { theme } = useTheme()
  const isDark = theme === "dark"

  return (
    <div className="h-64 w-full rounded-md overflow-hidden">
      <Canvas
        camera={{ position: [0, 0, 15], fov: 50 }}
        gl={{ antialias: true }}
        onError={(e) => console.error("Canvas error:", e)}
      >
        <color attach="background" args={[isDark ? "#0f1729" : "#f8fafc"]} />
        <ambientLight intensity={0.5} />
        <pointLight position={[10, 10, 10]} intensity={1} />

        <CpuUsage position={[-5, 0, 0]} />
        <MemoryUsage position={[0, 0, 0]} />
        <NetworkActivity position={[5, 0, 0]} />

        <OrbitControls enableZoom={true} enablePan={true} enableRotate={true} />
      </Canvas>
    </div>
  )
}
