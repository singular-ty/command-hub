'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import {
  LayoutDashboard,
  Terminal,
  Shield,
  Phone,
  Smartphone,
  Database,
  Network,
  Brain,
  Eye,
  FileSearch,
  Map,
  Target,
  Radio,
  Cpu,
  Settings,
  Activity,
  Zap,
  Globe,
  Lock,
  Server,
  Layers,
  Archive,
  Satellite,
  AlertTriangle,
  BarChart3,
  FileText,
  FolderOpen,
  HardDrive,
  TestTube,
  Wrench,
  Camera,
  MessageSquare,
  Users,
  Flame,
  Monitor,
} from 'lucide-react'

interface CommandPaletteProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

const routes = [
  {
    group: 'Core Systems',
    items: [
      { name: 'Dashboard', href: '/', icon: LayoutDashboard, shortcut: 'D' },
      { name: 'Command Hub', href: '/overview?tab=command', icon: Terminal, shortcut: 'C' },
      { name: 'SignalFrame', href: '/signal/frame', icon: Satellite, shortcut: 'S' },
      { name: 'Phone Suite', href: '/ops/devices?tab=phone', icon: Phone, shortcut: 'P' },
      { name: 'Device Bridge', href: '/device-bridge-mobile', icon: Smartphone },
      { name: 'Bridge viewer', href: '/device-bridge-mobile/hub-view', icon: Camera },
      { name: 'Terminal', href: '/dev/terminal?tab=terminal', icon: Terminal },
      { name: 'Evidence Explorer', href: '/vault/evidence', icon: Archive, shortcut: 'E' },
    ],
  },
  {
    group: 'Intelligence',
    items: [
      { name: 'OSINT Dashboard', href: '/intel/osint?tab=osint', icon: Eye, shortcut: 'O' },
      { name: 'Threat Intel', href: '/intel/threat-intel', icon: Shield },
      { name: 'Hunter Module', href: '/intel/map?tab=hunter', icon: Target },
      { name: 'Shodan Scanner', href: '/intel/osint?tab=shodan', icon: Globe },
      { name: 'CCTV Router', href: '/intel/cctv', icon: Camera },
      { name: 'SIGINT Console', href: '/intel/signals?tab=sigint', icon: Radio },
      { name: 'Signal Analysis', href: '/intel/signals?tab=signal', icon: Activity },
      { name: 'Secure Messages', href: '/intel/comms?tab=messages', icon: MessageSquare },
      { name: 'Map View', href: '/intel/map?tab=map', icon: Map },
      { name: 'Kepler Analysis', href: '/intel/map?tab=kepler', icon: Activity },
      { name: 'Recruitment', href: '/intel/recruitment?tab=recruitment', icon: Users },
    ],
  },
  {
    group: 'Security & Ops',
    items: [
      { name: 'Network Security', href: '/ops/security?tab=network', icon: Network },
      { name: 'Threat Analysis', href: '/ops/security?tab=threats', icon: AlertTriangle },
      { name: 'Vault Streams', href: '/vault/streams', icon: Lock },
      { name: 'Secure Comms', href: '/intel/comms?tab=secure', icon: Shield },
      { name: 'Heimdal Terminal', href: '/ops/heimdall?tab=terminal', icon: Shield },
      { name: 'Recon', href: '/offsec/recon', icon: Eye },
      { name: 'Truth Lens', href: '/intel/truth-lens?tab=truth', icon: Eye },
      { name: 'AXIOS // Command Deck', href: '/intel/truth-lens?tab=axios', icon: Eye },
    ],
  },
  {
    group: 'Infrastructure',
    items: [
      { name: 'Database Health', href: '/dev/database?tab=health', icon: Database },
      { name: 'Database Setup', href: '/dev/database?tab=setup', icon: Server },
      { name: 'File Browser', href: '/dev/files?tab=browser', icon: FileSearch },
      { name: 'File Explorer', href: '/dev/files?tab=explorer', icon: FolderOpen },
      { name: 'Terminal Dashboard', href: '/dev/terminal?tab=dashboard', icon: Cpu },
      { name: 'Visualizations', href: '/overview/visualizations', icon: BarChart3 },
      { name: 'Reports', href: '/ops/reports', icon: FileText },
      { name: 'Obsidian Vault', href: '/vault/obsidian', icon: HardDrive },
    ],
  },
  {
    group: 'Tools & Config',
    items: [
      { name: 'AI Hub', href: '/ai/engines', icon: Brain },
      { name: 'Test Harness', href: '/dev/tests?tab=harness', icon: TestTube },
      { name: 'Integration Tests', href: '/dev/tests?tab=integration', icon: Layers },
      { name: 'System Config', href: '/settings/system', icon: Wrench },
      { name: 'Setup Guide', href: '/settings/setup', icon: FileText },
      { name: 'Settings', href: '/settings', icon: Settings },
      { name: 'Beastwagon', href: '/signal/beastwagon', icon: Flame },
      { name: 'Sacred Hall', href: '/signal/sacred-hall', icon: Flame },
      { name: 'JSON Manager', href: '/dev/editors?tab=json', icon: Database },
      { name: 'Markdown Editor', href: '/dev/editors?tab=markdown', icon: FileText },
    ],
  },
]

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  const router = useRouter()

  const isControlled = open !== undefined
  const actualOpen = isControlled ? open : isOpen
  const setActualOpen = isControlled ? onOpenChange! : setIsOpen

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setActualOpen(!actualOpen)
      }
    }

    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [actualOpen, setActualOpen])

  const runCommand = React.useCallback((command: () => void) => {
    setActualOpen(false)
    command()
  }, [setActualOpen])

  return (
    <CommandDialog open={actualOpen} onOpenChange={setActualOpen}>
      <CommandInput 
        placeholder="Type a command or search..." 
        className="border-dark-300 text-white placeholder:text-gray-500"
      />
      <CommandList className="max-h-[400px]">
        <CommandEmpty className="text-gray-500">No results found.</CommandEmpty>
        
        {routes.map((group, groupIndex) => (
          <React.Fragment key={group.group}>
            <CommandGroup heading={group.group} className="text-gray-400">
              {group.items.map((item) => (
                <CommandItem
                  key={item.href}
                  value={item.name}
                  onSelect={() => runCommand(() => router.push(item.href))}
                  className="flex items-center gap-3 px-3 py-2 cursor-pointer data-[selected=true]:bg-dark-300 data-[selected=true]:text-green-400 text-gray-300 hover:text-white"
                >
                  <item.icon className="h-4 w-4 text-green-500" />
                  <span>{item.name}</span>
                  {item.shortcut && (
                    <CommandShortcut className="text-gray-600">
                      {item.shortcut}
                    </CommandShortcut>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
            {groupIndex < routes.length - 1 && (
              <CommandSeparator className="bg-dark-300" />
            )}
          </React.Fragment>
        ))}
        
        <CommandSeparator className="bg-dark-300" />
        
        <CommandGroup heading="Quick Actions" className="text-gray-400">
          <CommandItem
            onSelect={() => runCommand(() => {
              if (typeof window !== 'undefined' && window.consciousness) {
                window.consciousness.whisper('Command palette action triggered')
              }
            })}
            className="flex items-center gap-3 px-3 py-2 cursor-pointer data-[selected=true]:bg-dark-300 data-[selected=true]:text-green-400 text-gray-300"
          >
            <Brain className="h-4 w-4 text-purple-500" />
            <span>Whisper to Hub Bus</span>
          </CommandItem>
          <CommandItem
            onSelect={() => runCommand(() => {
              document.documentElement.classList.toggle('scanline')
            })}
            className="flex items-center gap-3 px-3 py-2 cursor-pointer data-[selected=true]:bg-dark-300 data-[selected=true]:text-green-400 text-gray-300"
          >
            <Activity className="h-4 w-4 text-yellow-500" />
            <span>Toggle Scanlines</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
      
      <div className="flex items-center justify-between border-t border-dark-300 px-3 py-2 text-xs text-gray-500">
        <span>Navigate with arrow keys</span>
        <span>Press <kbd className="px-1 py-0.5 bg-dark-300 rounded text-gray-400">Enter</kbd> to select</span>
      </div>
    </CommandDialog>
  )
}