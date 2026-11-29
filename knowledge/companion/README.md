# Companion knowledge packs

Curated, source-attributed knowledge for the hub companion. Every pack is a marketplace add-in
(`modules/companion-knowledge-*`) and is passed through the PII scrubber before it is indexed
(`lib/companion-ai/core/corpus.mjs`). Packs are written as study notes from public knowledge;
they are reference material, not verified claims, and the companion is told to say so.

Defensive scope: the SS7 and Shadow Brokers notes explain how those attacks and leaked tools work
so the operator's own phone system and hosts can be defended. They contain no exploit code,
no operational attack steps, and no targeting guidance.
