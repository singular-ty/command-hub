# Offensive-security and cyber-defense fundamentals

## Engagement discipline
Written authorization and scope first (rules of engagement, targets, time windows, data handling). Work only
against owned or authorized targets; the hub's lab ladder enforces RFC1918 / *.lab.local scope.

## Kill chains and frameworks
- Lockheed Martin Cyber Kill Chain: recon → weaponize → deliver → exploit → install → C2 → actions.
- MITRE ATT&CK: tactics (why) → techniques/sub-techniques (how) → procedures (specific use). 14 enterprise
  tactics: Reconnaissance, Resource Development, Initial Access, Execution, Persistence, Privilege Escalation,
  Defense Evasion, Credential Access, Discovery, Lateral Movement, Collection, Command and Control, Exfiltration, Impact.
- MITRE D3FEND: defensive countermeasure taxonomy mapped to ATT&CK. Diamond Model: adversary, capability, infrastructure, victim.

## Methodology (OSCP/OSCE-style, lab use)
Enumerate thoroughly (services, versions, web content, shares), research versions against advisories, validate
in a lab, document every step with timestamps and evidence, report impact plus remediation.

## Blue-team staples
Asset inventory, patch SLAs, least privilege, MFA (phishing-resistant FIDO2), EDR, centralised logging
(Sysmon + Windows event forwarding, auditd), detection-as-code (Sigma), network segmentation, egress filtering,
backups (3-2-1, offline), incident response plan (prepare, identify, contain, eradicate, recover, lessons).

## Threat actors (orientation)
Nation-state clusters (e.g. APT28/APT29 Russia, APT41 China, Lazarus/Kimsuky DPRK, APT33/APT35 Iran), ransomware
ecosystems (affiliates + initial-access brokers), hacktivists, insiders. Use the MITRE ATT&CK pack for group
profiles and technique lists; attribute only by evidence level (AXIOS ladder).
