# EchoPulse test fixtures — public sample files (real data)

Retrieved 2026-11-15 ~02:50 EST (UTC-5). SHA-256 recorded at download; tests re-verify.

| File | Source URL | License | SHA-256 |
|---|---|---|---|
| dhcp.pcap | https://gitlab.com/wireshark/wireshark/-/raw/master/test/captures/dhcp.pcap | Wireshark test captures (GPL-2.0 project) | 2471b5420bdac826eecf8f61a2bbb4a3eb20dbfab7c02ff2be502f349f368214 |
| dns_port.pcap | https://gitlab.com/wireshark/wireshark/-/raw/master/test/captures/dns_port.pcap | same | 78c3c00e4cb155118468e540a6151ca222fa50edd626daf1582d25e3d79626a1 |
| tls12-dsb.pcapng | https://gitlab.com/wireshark/wireshark/-/raw/master/test/captures/tls12-dsb.pcapng | same | d6034147bd02a206cca5d335d11c1292e7ed44a42d58f342c05bbd31318f81d8 |
| dns+icmp.pcapng | gunzip of https://gitlab.com/wireshark/wireshark/-/raw/master/test/captures/dns+icmp.pcapng.gz (gz sha256 c266c5eca471de11bc85600f4cf75d02c54f2879f8164d15b4bbb8986a72005d) | same | 4842dc0bae96aa364d13d013a8b6149c49a60f332cdfd4485ae7c4cd6fa1bea7 |
| dtmf9.wav | https://upload.wikimedia.org/wikipedia/commons/4/43/DTMF_tone_9_for_5_seconds.wav (Commons page "File:DTMF tone 9 for 5 seconds.wav"; Commons SHA-1 fb240242fcf93887086483ad25892f7a3fc96400 matched) | CC BY-SA 4.0, author Tdav23 | 849500a2a3cb02301ee65f3525fce7a8194b0901df2b97dad78f7d7860cf9348 |
| slim.sigmf-data / slim.sigmf-meta | https://data.camras.nl/slim/iq/slim_2024-01-19_15_15_34_437.200MHz_1.00Msps_ci16_le.chan0.sigmf-{data,meta} (Dwingeloo Radio Telescope, SLIM lander, 437.2 MHz, 1 Msps ci16_le) | CC BY 4.0, CAMRAS | data 841543aa29e4d2bf2771dc3e53c110f97637709e4f244ca534676fd26e5486e2 / meta a114a51ae872dbf9149ea97a113561a0188af54ac2b7348d97c490101c42f155 |
| usgs_2.5_week.csv | https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.csv (snapshot; feed changes over time) | USGS public domain | 3310cc396dba3ed082cc1aed8765fa0a4a81671a97728a8bf68b5467db782b4b |
| Apache_2k.log | https://raw.githubusercontent.com/logpai/loghub/master/Apache/Apache_2k.log | loghub research dataset (see logpai/loghub license) | c7efa3eb686e3a96bd2f8f4457b2a7887e9cf2f3649327f1b4e87af841363ce8 |

Known answers from the source itself:
- DTMF key "9" is defined as 852 Hz + 1477 Hz (ITU-T Q.23).
- SLIM capture center frequency 437.2 MHz and 1 Msps come from the SigMF metadata.

Synthetic signals used in tests are generated in the test code and labeled **TEST SIGNAL**; they are never stored as observations.
