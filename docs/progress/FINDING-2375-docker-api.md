# FINDING-2375: Unauthenticated Docker Engine API on tcp/2375 (sandbox box)

| Field | Value |
|---|---|
| Finding ID | FINDING-2375-docker-api |
| Date | 2026-11-23, verified 12:36 ET (17:36 UTC) |
| Reported by | Grok Bot (assistant) for S3v3n / Singular/ty Defense Solutions |
| Label | **CO-DESIGNED / verified-by-assistant.** Every fact below was observed on the box in this pass; the evidence file and its sha256 are in §4. |
| Status | **Informational, accepted, no action on this sandbox.** The lesson is carried into the laptop hardening pass. |
| Classification | Not a vulnerability in Docker, not a CVE, and not evidence of an intrusion. It is a **configuration exposure**. |

## 1. Severity (contextual)

| Context | Severity | Why |
|---|---|---|
| **This sandbox box** | **Informational** | The listener is reachable only from inside the box and its private NAT segment (172.30.0.0/24). The box has no public inbound path: its only IPv4 address is RFC 1918, it has no global IPv6, and outbound traffic leaves through a shared, rotating Cloudflare WARP tunnel that cannot carry unsolicited inbound connections. We didn't install it and don't control it. |
| **Generic case:** any host with 2375 reachable from the internet or an untrusted LAN | **High / Critical** (CVSS 3.1 ≈ 9.8: AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H) | An unauthenticated Docker API is root-equivalent: anyone who can reach it can run a privileged container with `/` mounted and take over the host. |

## 2. Affected asset

- **Host:** the shared Grok Bot sandbox box: hostname `grok-bot-vm-450008193`, kernel 6.12.113+, interface `enp0s3` at 172.30.0.2/24, default gateway 172.30.0.1.
- **Service:** Docker Engine - Community **29.1.4**, API 1.52 (min 1.44), containerd v2.2.5, runc 1.3.6. Build time 2026-01-08T19:56:47Z (14:56 ET).
- **Socket:** `0.0.0.0:2375/tcp` LISTEN, backlog 5, owner **uid 0**, socket inode 5349 (created early at boot).
- **Ownership:** sandbox infrastructure.
  - The owning process is **not visible from this PID namespace, even with sudo** (`ss -tlnp` shows no process, and `ps` shows no `dockerd`).
  - Our shell history contains zero `docker` commands.
  - No agent installed Docker or ran it.
  - The `docker0` bridge (172.17.0.1/16) is DOWN/NO-CARRIER, so no containers are attached.

## 3. Description

The Docker Engine API is answering plain HTTP on tcp/2375 on all interfaces, with no TLS and no authentication. Docker's default is a local unix socket (`/var/run/docker.sock`). TCP exposure on 2375 is an explicit opt-in (`-H tcp://0.0.0.0:2375`), and Docker's own docs warn against it without TLS.

## 4. Evidence (verified 2026-11-23 12:36 ET)

Evidence file: `/workspace/deliverables/findings/evidence-2375-20261123T123610.txt` (repo copy: `docs/progress/evidence/`)
sha256: `82030bac98e2d6ffbc23e43e850d65015bbb6d6a865188dc8fb8acb40e0dacbc` (also in the matching `.sha256` file)

| Check | Result |
|---|---|
| `ss -tln 'sport = :2375'` | `LISTEN 0 5 0.0.0.0:2375` |
| `/proc/net/tcp` | `00000000:0947` state 0A (LISTEN), uid 0, inode 5349 |
| `GET http://127.0.0.1:2375/_ping` | `OK` |
| `GET http://127.0.0.1:2375/version` | `Docker Engine - Community 29.1.4, ApiVersion 1.52` |
| `GET http://172.30.0.2:2375/_ping` (LAN address) | `200`, so it is reachable from the local NAT segment |
| `ip -4 addr` | lo 127.0.0.1/8 · enp0s3 172.30.0.2/24 · docker0 172.17.0.1/16 (DOWN) |
| `ip -6 addr scope global` | none |
| `ip route` | default via 172.30.0.1; docker0 route `linkdown` |
| `curl -4 https://ifconfig.me` | shows as `2a09:bac1:76a0:fc8::3dc:51` (an earlier call showed `2a09:bac5:b107:26be::3dc:62`) |
| RDAP lookup of that range (RIPE) | `2a09:bac1::/32`, **CLOUDFLAREWARP**, registrant MNT-CLOUDFLARE |
| `curl -6` | fails (no IPv6 route) |

**One correction to the earlier summary:** the box *does* have outbound internet. A previous `ifconfig.me` check came back empty, but in this pass it returned a Cloudflare WARP egress address, and the address changed between calls. That is **outbound-only egress through a shared, rotating tunnel.** It does not create an inbound path to 2375: unsolicited connections to a WARP egress address are not forwarded to an individual client. The "not internet-reachable" conclusion stands, now on firmer evidence.

Only read-only, non-mutating endpoints were queried (`/_ping`, `/version`). No containers, images or exec calls were touched, and nothing offensive was run.

## 5. Exploitability and impact (generic case)

Anyone who can reach an unauthenticated 2375 can do the equivalent of `docker -H tcp://HOST:2375 run --privileged -v /:/host …`:

- root on the host filesystem;
- persistence through cron or ssh keys;
- credential theft (cloud keys, `~/.ssh`);
- lateral movement;
- cryptomining.

This is heavily exploited in the wild:

- **Graboid** (2019), a cryptojacking worm, spread to 2,000+ exposed Docker engines.
- **Kinsing** (2020) used aggressive daily internet-wide scans of exposed 2375.
- Unit 42's **Docker honeypot** recorded 850 attacks in two months of 2021, >75% of them cryptojacking.
- **Commando Cat** (2024) created containers with the host root bind-mounted (`/:/hs`), exfiltrated cloud credentials, and installed miners and backdoors.

Exposed 2375 hosts are indexed by Shodan and Censys within hours of going up.

MITRE ATT&CK: T1190 (initial access), T1610 Deploy Container, T1611 Escape to Host, T1609 Container Administration Command, T1496 Resource Hijacking.

## 6. Reproduction (authorized hosts only: your own, or in scope)

```bash
curl -s http://HOST:2375/_ping        # "OK" means the API is open
curl -s http://HOST:2375/version      # engine/API version, unauthenticated
ss -tln 'sport = :2375'               # on the host: is it bound to 0.0.0.0?
```

Do not run these against hosts you are not authorized to test (18 U.S.C. § 1030).

## 7. Why it is benign *here*

1. **No inbound route from the internet.**
   - The only IPv4 address is RFC 1918 (172.30.0.2) behind a NAT gateway.
   - There is no global IPv6 address.
   - Outbound traffic goes through Cloudflare WARP, which is outbound-only and shared.
2. **Reachable only from the box and its private segment,** which is the sandbox provider's own infrastructure.
3. **It is the platform's plumbing,** not something we installed or run, and no container networking is active (docker0 is down).
4. **No signs of abuse.**
   - Nothing unexpected is attached; docker0 has no carrier.
   - There is no unknown inbound session; the earlier scan was our own WRAITH self-scan, which never touched 3140/8790/8791.
   - Our history has zero docker commands.

So there is no intruder, nothing to chase, and no CVE. The residual risk is that the sandbox provider's network segment trusts itself, which belongs to them. If you want, that one line could go to the platform as a hygiene note; nothing has been sent.

## 8. Remediation (for any host we control, including the new laptop)

1. **Don't expose the API over TCP.** Use the default unix socket (`/var/run/docker.sock`, root or `docker` group only). Remove `-H tcp://…` and any `"hosts"` entry from `/etc/docker/daemon.json` or the systemd unit.
2. **If remote access is genuinely needed:** use port **2376 with mutual TLS** (`"tlsverify": true`, plus `tlscacert`, `tlscert`, `tlskey`) per Docker's "Protect the Docker daemon socket", or use SSH (`DOCKER_HOST=ssh://user@host`). Never use 2375 in clear text.
3. **Bind to loopback** if a TCP listener is unavoidable: `tcp://127.0.0.1:2375`.
4. **Firewall:** default-deny inbound, and explicitly block 2375/2376 from non-admin networks (Windows Defender Firewall on the laptop; nftables/ufw on Linux).
5. **Rootless Docker** or **Docker Desktop's** default named pipe on Windows. Leave "Expose daemon on tcp://localhost:2375 without TLS" **OFF**; it is a Docker Desktop setting and the laptop harden pass will check it.
6. **Monitor:** alert on any new listener on 2375/2376. The new honeypot module ships a Docker-API lure with rules DPI-003/003a for exactly this traffic, inside authorized lab scopes.

**Laptop hardening carry-over:** step 2 of the laptop plan (Harden) will assert that no Docker TCP listener exists, that Docker Desktop's "expose on 2375" setting is off, and that a firewall rule blocks inbound 2375/2376.

## 9. References

- CIS Docker Benchmark v1.8.0 §2.8, "Ensure TLS authentication for Docker daemon is configured" (§2.7 in v1.6/v1.7, §2.6 in v1.2). Rationale: "anyone with access to that port … could have full access to the Docker daemon and therefore in turn to the host system."
- Docker docs, "Protect the Docker daemon socket": https://docs.docker.com/engine/security/protect-access/ and https://docs.docker.com/engine/security/https/
- Unit 42, Graboid (2019): https://unit42.paloaltonetworks.com/graboid-first-ever-cryptojacking-worm-found-in-images-on-docker-hub/
- Unit 42, Docker honeypot (2021): https://unit42.paloaltonetworks.com/docker-honeypot/
- Aqua Security Kinsing advisory (2020), summarized by Dark Reading: https://www.darkreading.com/cyberattacks-data-breaches/misconfigured-containers-again-targeted-by-cryptominer-malware
- Trend Micro, Commando Cat (2024): https://www.trendmicro.com/en/research/24/f/commando-cat-a-novel-cryptojacking-attack-.html
- MITRE ATT&CK T1610 / T1611 / T1609 / T1496: https://attack.mitre.org/

*For S3v3n's records. Not emailed or sent anywhere.*
