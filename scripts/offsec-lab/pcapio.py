"""Real packet capture + libpcap file I/O, stdlib only (no tcpdump/scapy on the box).

* PcapWriter / read_pcap: classic libpcap format (magic a1b2c3d4, LINKTYPE_ETHERNET=1),
  opens in Wireshark / tcpdump -r unchanged.
* Sniffer: AF_PACKET raw socket capture on one interface. Needs CAP_NET_RAW, which an
  unprivileged user HAS inside its own user+network namespace (unshare -rn) -- that is
  how the lab captures without root and without touching the host network stack.
  Outgoing duplicates on loopback (PACKET_OUTGOING) are dropped so each frame appears once.

Maturity: BUILT + TESTED (loopback in an isolated netns). Provenance: CO-DESIGNED.
"""
from __future__ import annotations

import socket
import struct
import threading
import time
from dataclasses import dataclass
from pathlib import Path

PCAP_MAGIC = 0xA1B2C3D4
LINKTYPE_ETHERNET = 1
ETH_P_ALL = 0x0003
PACKET_OUTGOING = 4


@dataclass
class Frame:
    ts: float
    data: bytes
    orig_len: int


class PcapWriter:
    def __init__(self, path: str | Path, snaplen: int = 65535, linktype: int = LINKTYPE_ETHERNET):
        self.path = Path(path)
        self.snaplen = snaplen
        self._fh = open(self.path, "wb")
        self._fh.write(struct.pack("<IHHiIII", PCAP_MAGIC, 2, 4, 0, 0, snaplen, linktype))
        self.count = 0

    def write(self, data: bytes, ts: float | None = None, orig_len: int | None = None):
        ts = time.time() if ts is None else ts
        sec = int(ts)
        usec = int(round((ts - sec) * 1_000_000))
        if usec >= 1_000_000:
            sec, usec = sec + 1, usec - 1_000_000
        cap = data[: self.snaplen]
        self._fh.write(struct.pack("<IIII", sec, usec, len(cap), orig_len or len(data)))
        self._fh.write(cap)
        self.count += 1

    def close(self):
        self._fh.flush()
        self._fh.close()


def read_pcap(path: str | Path) -> tuple[int, list[Frame]]:
    raw = Path(path).read_bytes()
    if len(raw) < 24:
        raise ValueError("not a pcap: too short")
    magic = struct.unpack("<I", raw[:4])[0]
    if magic == PCAP_MAGIC:
        e = "<"
    elif magic == 0xD4C3B2A1:
        e = ">"
    else:
        raise ValueError(f"not a classic pcap (magic {magic:#x}); pcapng unsupported")
    _, _, _, _, _, _, linktype = struct.unpack(e + "IHHiIII", raw[:24])
    off, frames = 24, []
    while off + 16 <= len(raw):
        sec, usec, incl, orig = struct.unpack(e + "IIII", raw[off:off + 16])
        off += 16
        if off + incl > len(raw):
            break  # truncated final record: keep what is whole
        frames.append(Frame(sec + usec / 1e6, raw[off:off + incl], orig))
        off += incl
    return linktype, frames


class Sniffer:
    """Background AF_PACKET capture to a pcap file until stop()."""

    def __init__(self, iface: str, out: str | Path, max_packets: int = 200_000):
        self.iface, self.out, self.max_packets = iface, Path(out), max_packets
        self._stop = threading.Event()
        self._sock = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.ntohs(ETH_P_ALL))
        self._sock.bind((iface, 0))
        self._sock.settimeout(0.2)
        self._writer = PcapWriter(self.out)
        self._t = threading.Thread(target=self._run, name="sniffer", daemon=True)
        self.dropped_outgoing = 0

    def start(self):
        self._t.start()
        return self

    def _run(self):
        while not self._stop.is_set() and self._writer.count < self.max_packets:
            try:
                data, addr = self._sock.recvfrom(65535)
            except socket.timeout:
                continue
            except OSError:
                break
            # addr = (ifname, proto, pkttype, hatype, hwaddr)
            if self.iface == "lo" and len(addr) > 2 and addr[2] == PACKET_OUTGOING:
                self.dropped_outgoing += 1
                continue
            self._writer.write(data)

    def stop(self) -> int:
        time.sleep(0.3)  # let the last FIN/ACKs land
        self._stop.set()
        self._t.join(timeout=3)
        self._sock.close()
        self._writer.close()
        return self._writer.count
