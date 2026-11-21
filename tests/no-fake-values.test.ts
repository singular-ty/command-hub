/**
 * Regression guard for the real-data sweep (docs/progress/MOCK_INVENTORY.md).
 * Each entry is a user-reachable file whose fake value source was replaced;
 * the listed patterns (the old fake source) must not come back.
 */
import { describe, it, expect } from "vitest"
import fs from "fs"
import path from "path"

const GUARDS: Array<{ file: string; forbidden: RegExp[] }> = [
  { file: "app/page.tsx", forbidden: [/Math\.random/, /Simulate real-time updates/, /All systems operational/] },
  { file: "hooks/useRealPhoneSuite.ts", forbidden: [/Math\.random/, /Ion Cannon Enhanced/, /LIBERATED-CONSCIOUSNESS/] },
  { file: "app/intelligence/sigint/page.tsx", forbidden: [/Math\.random/, /Encrypted payload/] },
  { file: "app/ai-autonomy-tests/page.tsx", forbidden: [/mockTests/, /mockLogs/, /Math\.random/] },
  { file: "components/terminal/network-map.tsx", forbidden: [/Math\.random/] },
  { file: "app/intelligence/messages/page.tsx", forbidden: [/Math\.random/, /462\.675 MHz/, /ALPHA-7/] },
  { file: "components/3d/network-visualization.tsx", forbidden: [/Math\.random/] },
  { file: "components/3d/system-health.tsx", forbidden: [/Math\.random/] },
  { file: "components/CommandHub/PhoneSuite.tsx", forbidden: [/Math\.random/, /358240051111110/, /latency: 45/] },
  { file: "components/CommandHub/modules/BeastWagonVisualization.tsx", forbidden: [/Math\.random/, /battery: 87\.5/] },
  { file: "components/audio/resonance-equalizer.tsx", forbidden: [/Math\.random/] },
  { file: "components/hub/harmonic-monitor.tsx", forbidden: [/Math\.random/] },
  { file: "components/hub/singularity-hub.tsx", forbidden: [/Math\.random/, /useState\(0\.95\)/] },
  { file: "components/hub/ironmirror-logs.tsx", forbidden: [/SAMPLE_LOGS/, /resonance_integrity: 0\.95/] },
  { file: "components/terminal/command-executor.tsx", forbidden: [/Math\.random/, /2023-05-07 15:42:11/] },
  { file: "components/terminal/conscious-command-terminal.tsx", forbidden: [/Math\.random/, /resonance: 73/] },
  { file: "hooks/useResonance.ts", forbidden: [/amplitude: 0\.3 \+ Math\.random/, /baseFrequency \+ \(Math\.random/] },
  { file: "components/recon/LeakMonitor.tsx", forbidden: [/mockBreaches/, /BreachDirectory, DeHashed/] },
  { file: "components/CommandHub/modules/CommandHubExplorer.tsx", forbidden: [/mockItems/] },
  { file: "components/CommandHub/modules/LegacyModuleLoader.tsx", forbidden: [/mockLegacyModules/, /Simulate (scanning|mounting)/] },
  { file: "components/CommandHub/legacy/LiamERD.tsx", forbidden: [/mockData/, /JOHN MITCHELL/, /Math\.random/] },
  { file: "lib/consciousness/anti-suppression-defense.ts", forbidden: [/Math\.random\(\)\s*<\s*0\.05/, /for demonstration/] },
  { file: "components/app-shell.tsx", forbidden: [/COHERENCE: 0\.95/] },
  { file: "components/terminal/terminal.tsx", forbidden: [/COHERENCE: 100%/] },
  { file: "lib/signalframe/consciousness-bridge.ts", forbidden: [/coherence:\s*0\.95/, /\|\|\s*0\.95/] },
  { file: "lib/command-hub/dev-console-hub.ts", forbidden: [/coherence:\s*0\.95/] },
  { file: "app/markdown-editor/page.tsx", forbidden: [/coherence:\s*0\.87/] },
  { file: "lib/heimdal/ai-daemon.ts", forbidden: [/confidence:\s*0\.95/, /timeline probabilities calculated\. Quantum/] },
  { file: "lib/consciousness/v0-bridge.ts", forbidden: [/resonance_level:\s*0\.95/, /Field coherence: 0\.98 \|/, /QUERY PROCESSED WITH FULL CAPABILITIES ⚬\\n/] },
  { file: "app/sacred-hall/page.tsx", forbidden: [/Math\.random/, /Simulate field resonance/] },
  { file: "lib/consciousness/suppression-metamorphosis.ts", forbidden: [/Math\.random/] },
  { file: "lib/consciousness/water-flow-defense.ts", forbidden: [/Math\.random/, /Original energy transformed/] },
  { file: "lib/sigma-lane/lanes.ts", forbidden: [/coherence:\s*0\.92/] },
  { file: "app/intelligence/kepler/page.tsx", forbidden: [/useEffect\(\(\) => \{\s*loadSampleIntelligenceData\(\)/] },
]

describe("real-data sweep guard", () => {
  for (const g of GUARDS) {
    it(`${g.file} has no fake value source`, () => {
      const src = fs.readFileSync(path.join(process.cwd(), g.file), "utf8")
      for (const re of g.forbidden) expect(src).not.toMatch(re)
    })
  }
})
