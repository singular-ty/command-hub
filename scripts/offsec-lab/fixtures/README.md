# offsec-lab fixtures: provenance

| File | sha256 | What it is |
|---|---|---|
| `lab-capture-2026-11-23.pcap` | `f07a8a0b6845b88bd5dbe58bf86677fdb7050b78fac30d4032a99af2afe8c5ce` | A **real** AF_PACKET capture on `lo` inside an isolated user+network namespace (`unshare -rn`). Made by `lab.py selftest` on 2026-11-23 at 12:33 ET: `lab_visitor.py` replayed its scripted 2375-hunter/scanner playbook against our own `honeypot.py`. 147 frames. |
| `lab-sessions-2026-11-23.jsonl` | `b871909f028e1b7ae81debc088e97ae594291670cb127cf86fe71a1f7595fe0b` | The honeypot session log from that same run. |

The traffic is synthetic in one sense only: we generated it ourselves, against ourselves, in a namespace with no route out. The packets are real kernel packets, not hand-built bytes. Every payload host uses the reserved `.invalid` TLD (RFC 6761), so none of them resolve. No third party appears anywhere in this capture.

You can open the pcap in Wireshark, or run `tcpdump -r lab-capture-2026-11-23.pcap`.
