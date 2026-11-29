# Shadow Brokers leak — what the tools did and how to defend (defensive study)

## Background
In 2016–2017 a group calling itself the Shadow Brokers published tooling attributed to the Equation Group
(widely linked to NSA TAO): exploit frameworks (FuzzBunch, DanderSpritz), implants (DoublePulsar), and
exploits for firewalls (EPICBANANA, EXTRABACON against Cisco ASA; others for Fortinet/Juniper) and Windows.

## Most consequential items
- EternalBlue (MS17-010): SMBv1 remote code execution. Reused by WannaCry (May 2017) and NotPetya (June 2017),
  and by many crimeware families after. Related: EternalRomance, EternalSynergy, EternalChampion (also MS17-010).
- DoublePulsar: kernel-mode backdoor implant delivered over SMB/RDP, used to load further payloads.
- EsteemAudit (RDP on XP/2003), EnglishmanDentist (Exchange 2007), ExplodingCan (IIS 6 WebDAV).
- Firewall exploits: EXTRABACON (SNMP on Cisco ASA, CVE-2016-6366), EPICBANANA (CVE-2016-6367).
ATT&CK mapping: T1210 Exploitation of Remote Services, T1190 Exploit Public-Facing Application,
T1569.002 Service Execution, T1021.002 SMB/Windows Admin Shares, T1486 Data Encrypted for Impact (WannaCry).

## Defending against this class
1. Patch: MS17-010 (March 2017) and all later SMB/RDP fixes; retire XP/2003/2008 or isolate them.
2. Disable SMBv1 everywhere (Windows feature "SMB 1.0/CIFS" off; Set-SmbServerConfiguration -EnableSMB1Protocol $false).
3. Never expose SMB (445/139), RDP (3389), SNMP (161) or management interfaces to the internet; put RDP behind a VPN/
   WireGuard + MFA; restrict SNMP to management VLANs with SNMPv3.
4. Segment: block east–west 445 between workstations; that stopped WannaCry-style worming in many networks.
5. Detection: IDS signatures for MS17-010 and DoublePulsar (Snort/Suricata ET rules), SMB Trans2 anomalies,
   unusual SESSION_SETUP with multiplex ID 82 / 65 responses, sudden SMB fan-out from one host.
6. Firewalls: keep ASA/FortiOS/Junos patched; disable unused SNMP; monitor for config changes.
7. Backups offline and tested (NotPetya was destructive, not real ransomware).

## For the hub
Map findings to the hub's ATT&CK Navigator; keep the lab range (C2 console, purple replay) on RFC1918 only.
The companion explains and hardens; it does not deploy these tools.
