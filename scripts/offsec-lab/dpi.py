"""Deep packet inspection over a pcap, stdlib only. Passive: reads bytes, emits findings.

Pipeline: libpcap -> Ethernet/IPv4/IPv6 -> TCP/UDP -> per-flow TCP reassembly (seq-ordered,
retransmit-deduped) -> protocol identification -> detection rules -> IOC extraction.

Rules are signatures, not proof of intent; every finding cites the flow + frame indexes so
an analyst can open the exact packets in Wireshark. ATT&CK ids are the closest technique.

Maturity: BUILT + TESTED on real loopback captures. Provenance: CO-DESIGNED.
"""
from __future__ import annotations

import ipaddress
import re
import struct
from collections import defaultdict
from dataclasses import dataclass, field, asdict
from pathlib import Path

from pcapio import read_pcap, LINKTYPE_ETHERNET

PORTSCAN_DISTINCT_PORTS = 5


@dataclass
class Packet:
    idx: int
    ts: float
    src: str
    dst: str
    proto: str           # tcp | udp | other
    sport: int = 0
    dport: int = 0
    flags: int = 0       # TCP flags byte
    seq: int = 0
    payload: bytes = b""


@dataclass
class Flow:
    key: tuple           # (client_ip, client_port, server_ip, server_port, proto)
    first_ts: float
    last_ts: float
    frames: list = field(default_factory=list)
    c2s: dict = field(default_factory=dict)   # seq -> bytes
    s2c: dict = field(default_factory=dict)
    syn_seen: bool = False

    def stream(self, direction: str) -> bytes:
        segs = self.c2s if direction == "c2s" else self.s2c
        return b"".join(segs[s] for s in sorted(segs))


@dataclass
class Finding:
    rule: str
    title: str
    severity: str
    attack: str
    src: str
    dst: str
    evidence: str
    frames: list


def parse_frame(idx: int, ts: float, data: bytes) -> Packet | None:
    if len(data) < 14:
        return None
    eth_type = struct.unpack("!H", data[12:14])[0]
    off = 14
    if eth_type == 0x8100 and len(data) >= 18:  # 802.1Q
        eth_type = struct.unpack("!H", data[16:18])[0]
        off = 18
    if eth_type == 0x0800:
        if len(data) < off + 20:
            return None
        ihl = (data[off] & 0x0F) * 4
        total = struct.unpack("!H", data[off + 2:off + 4])[0]
        proto = data[off + 9]
        src = str(ipaddress.IPv4Address(data[off + 12:off + 16]))
        dst = str(ipaddress.IPv4Address(data[off + 16:off + 20]))
        l4 = data[off + ihl: off + total] if total else data[off + ihl:]
    elif eth_type == 0x86DD:
        if len(data) < off + 40:
            return None
        plen = struct.unpack("!H", data[off + 4:off + 6])[0]
        proto = data[off + 6]
        src = str(ipaddress.IPv6Address(data[off + 8:off + 24]))
        dst = str(ipaddress.IPv6Address(data[off + 24:off + 40]))
        l4 = data[off + 40: off + 40 + plen]
    else:
        return None
    if proto == 6 and len(l4) >= 20:
        sport, dport, seq = struct.unpack("!HHI", l4[:8])
        doff = (l4[12] >> 4) * 4
        return Packet(idx, ts, src, dst, "tcp", sport, dport, l4[13], seq, l4[doff:])
    if proto == 17 and len(l4) >= 8:
        sport, dport = struct.unpack("!HH", l4[:4])
        return Packet(idx, ts, src, dst, "udp", sport, dport, 0, 0, l4[8:])
    return Packet(idx, ts, src, dst, "other")


def build_flows(packets: list[Packet]) -> dict[tuple, Flow]:
    flows: dict[tuple, Flow] = {}
    for p in packets:
        if p.proto not in ("tcp", "udp"):
            continue
        fwd = (p.src, p.sport, p.dst, p.dport, p.proto)
        rev = (p.dst, p.dport, p.src, p.sport, p.proto)
        if fwd in flows:
            f, d = flows[fwd], "c2s"
        elif rev in flows:
            f, d = flows[rev], "s2c"
        else:
            # TCP: client is whoever sent the bare SYN; otherwise lower port = server guess
            if p.proto == "tcp" and (p.flags & 0x12) == 0x12:  # SYN-ACK first: sender is server
                key, d = rev, "s2c"
            elif p.proto == "tcp" and p.flags & 0x02:
                key, d = fwd, "c2s"
            elif p.dport < p.sport:
                key, d = fwd, "c2s"
            else:
                key, d = rev, "s2c"
            f = flows[key] = Flow(key, p.ts, p.ts)
        f.last_ts = p.ts
        f.frames.append(p.idx)
        if p.proto == "tcp" and (p.flags & 0x12) == 0x02:
            f.syn_seen = True
        if p.payload:
            segs = f.c2s if d == "c2s" else f.s2c
            seq = p.seq if p.proto == "tcp" else len(segs)
            segs.setdefault(seq, p.payload)  # retransmission dedupe
    return flows


# ---- protocol identification -------------------------------------------------------
def identify(flow: Flow) -> tuple[str, dict]:
    c, s = flow.stream("c2s"), flow.stream("s2c")
    meta: dict = {}
    m = re.match(rb"(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH) (\S+) HTTP/1\.[01]\r\n", c)
    if m:
        meta["method"], meta["path"] = m.group(1).decode(), m.group(2).decode("latin1")[:300]
        ua = re.search(rb"\r\nUser-Agent: ([^\r\n]+)", c, re.I)
        if ua:
            meta["user_agent"] = ua.group(1).decode("latin1")[:200]
        if re.search(rb"Docker/|Api-Version:", s) or re.match(r"/(v1\.\d+/)?(version|_ping|containers|images|exec|info)", meta["path"]):
            return "docker-api", meta
        return "http", meta
    if c.startswith(b"SSH-") or s.startswith(b"SSH-"):
        for side, buf in (("client", c), ("server", s)):
            if buf.startswith(b"SSH-"):
                meta[f"{side}_banner"] = buf.split(b"\r\n", 1)[0].decode("latin1")[:120]
        return "ssh", meta
    if len(c) > 5 and c[0] == 0x16 and c[1] == 0x03 and c[5] == 0x01:
        sni = tls_sni(c)
        if sni:
            meta["sni"] = sni
        return "tls", meta
    if re.match(rb"\*\d+\r\n\$\d+\r\n", c) or s.startswith((b"-NOAUTH", b"+PONG", b"-ERR")):
        meta["commands"] = [x.decode("latin1") for x in re.findall(rb"\$\d+\r\n([A-Za-z]+)\r\n", c)[:20]]
        return "redis", meta
    if flow.key[4] == "udp" and 53 in (flow.key[1], flow.key[3]):
        q = dns_qname(c[0:] if c else s)
        if q:
            meta["qname"] = q
        return "dns", meta
    if b"login: " in s:
        return "telnet", meta
    return "unknown", meta


def tls_sni(buf: bytes) -> str | None:
    try:
        p = 5 + 4 + 2 + 32
        p += 1 + buf[p]                                      # session id
        p += 2 + struct.unpack("!H", buf[p:p + 2])[0]         # cipher suites
        p += 1 + buf[p]                                      # compression
        end = p + 2 + struct.unpack("!H", buf[p:p + 2])[0]
        p += 2
        while p + 4 <= end:
            et, el = struct.unpack("!HH", buf[p:p + 4])
            if et == 0:
                n = struct.unpack("!H", buf[p + 7:p + 9])[0]
                return buf[p + 9:p + 9 + n].decode("ascii", "replace")
            p += 4 + el
    except (IndexError, struct.error):
        return None
    return None


def dns_qname(buf: bytes) -> str | None:
    try:
        p, labels = 12, []
        while buf[p]:
            labels.append(buf[p + 1:p + 1 + buf[p]].decode("ascii", "replace"))
            p += 1 + buf[p]
        return ".".join(labels) or None
    except IndexError:
        return None


# ---- detection rules ----------------------------------------------------------------
SCANNER_UA = re.compile(rb"(nmap|masscan|zgrab|censys|shodan|nuclei|sqlmap|nikto|gobuster|dirbuster|python-requests|go-http-client|curl/)", re.I)
DOCKER_ABUSE = re.compile(rb"/(v1\.\d+/)?(containers/create|containers/[^/\s]+/(exec|start|attach)|exec/[^/\s]+/start|images/create|build)\b")
DOWNLOAD_EXEC = re.compile(rb"((wget|curl)\s[^\r\n|;]{1,300}(\|\s*(ba)?sh|;\s*chmod\s\+x|-O-?\s*\|))|(chmod\s\+x\s/tmp/)", re.I)
EXPLOIT_STR = re.compile(rb"(\.\./\.\./|/etc/passwd|\$\{jndi:|<script>|union\s+select|/bin/sh\s+-i|\bnc\s+-e\b)", re.I)
MINER = re.compile(rb"(stratum\+tcp://|xmrig|minexmr|nicehash|cryptonight)", re.I)
URL = re.compile(rb"\b(?:https?|stratum\+tcp)://[A-Za-z0-9.\-]{3,253}(:\d{1,5})?(/[^\s\"'<>|;]{0,200})?")
IPV4 = re.compile(rb"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b")


def defang(s: str) -> str:
    return s.replace("http", "hxxp").replace(".", "[.]")


def run_rules(flows: dict[tuple, Flow]) -> tuple[list[Finding], dict]:
    findings: list[Finding] = []
    iocs = {"urls": set(), "ips": set(), "user_agents": set(), "sni": set()}
    syn_ports: dict[str, set] = defaultdict(set)
    syn_frames: dict[str, list] = defaultdict(list)
    for key, f in flows.items():
        cip, cport, sip, sport, proto = key
        c = f.stream("c2s")
        kind, meta = identify(f)
        f.kind, f.meta = kind, meta  # type: ignore[attr-defined]
        src, dst = f"{cip}:{cport}", f"{sip}:{sport}"
        if proto == "tcp" and f.syn_seen:
            syn_ports[cip].add(sport)
            syn_frames[cip].append(f.frames[0])

        def add(rule, title, sev, attack, ev):
            findings.append(Finding(rule, title, sev, attack, src, dst, ev[:300], f.frames[:20]))

        m = SCANNER_UA.search(c)
        if m:
            add("DPI-002", "Scanner / automation tool fingerprint", "low", "T1595 Active Scanning", m.group(0).decode("latin1"))
        m = DOCKER_ABUSE.search(c)
        if m:
            add("DPI-003", "Docker Engine API abuse attempt (container create/exec)", "high",
                "T1610 Deploy Container / T1609 Container Administration Command", m.group(0).decode("latin1"))
        elif kind == "docker-api":
            add("DPI-003a", "Docker Engine API probe", "medium", "T1046 Network Service Discovery", meta.get("path", ""))
        m = DOWNLOAD_EXEC.search(c)
        if m:
            add("DPI-004", "Download-and-execute payload", "high", "T1105 Ingress Tool Transfer", m.group(0).decode("latin1"))
        if re.search(rb"\bAUTH\s", c, re.I) or re.search(rb"Authorization: Basic ", c) or (kind == "telnet" and c):
            add("DPI-005", "Credential attempt", "medium", "T1110 Brute Force", kind)
        m = EXPLOIT_STR.search(c)
        if m:
            add("DPI-006", "Exploit / injection string", "high", "T1190 Exploit Public-Facing Application", m.group(0).decode("latin1"))
        m = MINER.search(c)
        if m:
            add("DPI-007", "Crypto-miner indicator", "high", "T1496 Resource Hijacking", m.group(0).decode("latin1"))
        if kind == "tls" and meta.get("sni"):
            add("DPI-008", "TLS ClientHello SNI observed", "info", "-", meta["sni"])
            iocs["sni"].add(meta["sni"])
        for x in URL.finditer(c):
            iocs["urls"].add(x.group(0).decode("latin1"))
        for ip in IPV4.findall(c):
            iocs["ips"].add(ip.decode())
        if meta.get("user_agent"):
            iocs["user_agents"].add(meta["user_agent"])
    for cip, ports in syn_ports.items():
        if len(ports) >= PORTSCAN_DISTINCT_PORTS:
            findings.append(Finding("DPI-001", "Port scan (SYNs to many distinct ports)", "medium",
                                    "T1046 Network Service Discovery", cip, f"{len(ports)} ports",
                                    ",".join(map(str, sorted(ports)))[:300], syn_frames[cip][:20]))
    sev_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    findings.sort(key=lambda x: (sev_order[x.severity], x.rule))
    return findings, {k: sorted(v) for k, v in iocs.items()}


def analyze(pcap_path: str | Path) -> dict:
    linktype, frames = read_pcap(pcap_path)
    if linktype != LINKTYPE_ETHERNET:
        raise ValueError(f"unsupported linktype {linktype}")
    packets = [p for i, fr in enumerate(frames) if (p := parse_frame(i, fr.ts, fr.data))]
    flows = build_flows(packets)
    findings, iocs = run_rules(flows)
    flow_rows = [{
        "client": f"{k[0]}:{k[1]}", "server": f"{k[2]}:{k[3]}", "proto": k[4],
        "kind": getattr(f, "kind", "?"), "meta": getattr(f, "meta", {}),
        "frames": len(f.frames), "bytes_c2s": len(f.stream("c2s")), "bytes_s2c": len(f.stream("s2c")),
        "first_ts": f.first_ts, "last_ts": f.last_ts,
    } for k, f in flows.items()]
    return {
        "pcap": str(pcap_path), "frames": len(frames), "parsed": len(packets),
        "flows": flow_rows, "findings": [asdict(x) for x in findings],
        "iocs": iocs, "iocs_defanged": {k: [defang(v) for v in vs] for k, vs in iocs.items() if k != "user_agents"},
        "severity_counts": {s: sum(1 for x in findings if x.severity == s) for s in ("high", "medium", "low", "info")},
    }


def render_markdown(report: dict) -> str:
    out = [f"# DPI report — {Path(report['pcap']).name}", "",
           f"Frames: {report['frames']} · parsed: {report['parsed']} · flows: {len(report['flows'])} · "
           f"findings: {len(report['findings'])} {report['severity_counts']}", "",
           "Signatures, not proof of intent. Frame numbers are 1-based in Wireshark (add 1).", "",
           "| Sev | Rule | Title | Src → Dst | Evidence | ATT&CK |", "|---|---|---|---|---|---|"]
    for f in report["findings"]:
        ev = f["evidence"].replace("|", "\\|").replace("\n", " ")[:90]
        out.append(f"| {f['severity']} | {f['rule']} | {f['title']} | {f['src']} → {f['dst']} | `{ev}` | {f['attack']} |")
    out += ["", "## Flows", "", "| Client | Server | Kind | Frames | C→S bytes | S→C bytes | Meta |", "|---|---|---|---|---|---|---|"]
    for r in report["flows"]:
        out.append(f"| {r['client']} | {r['server']} | {r['kind']} | {r['frames']} | {r['bytes_c2s']} | {r['bytes_s2c']} | {str(r['meta'])[:80].replace('|', '/')} |")
    out += ["", "## IOCs (defanged)", ""]
    for k, vs in report["iocs_defanged"].items():
        out.append(f"- **{k}**: {', '.join(vs) if vs else '—'}")
    return "\n".join(out) + "\n"
