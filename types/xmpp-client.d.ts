declare module "@xmpp/client" {
  export function client(opts: Record<string, string>): unknown
  export function xml(name: string, attrs?: Record<string, string>, ...children: unknown[]): unknown
}
