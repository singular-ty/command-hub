# AI Role Map

> **Source:** GPT conversation shared by the operator, 2026-11-15 (attachment pasted into Grok Bot chat).
> **Status of this document:** roles below are **design intent** — how each system is meant to behave. They are not claims that the behavior is implemented.
> Each role is tagged with its **current maturity** from `docs/progress/registry/project_registry.json` (DESIGNED → BUILT → TESTED → VALIDATED; plus IN PROGRESS / RETIRED). Tagged by Grok Bot 2026-11-15 ET.
> Physical-frequency, biological and quantum mechanisms named here carry CLAIM STATUS = HYPOTHESIS unless the registry says otherwise.

Yep. Here’s the clean breakdown by project / AI role / model layer / flow, so you can see which parts are actual AIs, which are orchestration layers, and which models plug into each system. 🧠⚙️

## 1. EchoNexus

**Current maturity:** `EchoNexus / Prime_42 / HSN-1` = **TESTED**


Type: Umbrella AI architecture
Role: The whole local-first AI operating environment

S3v3n
  ↓
EchoNexus
  ├─ NEX
  ├─ Heimdall
  ├─ GhostRelay
  ├─ CommandHub
  ├─ SignalFrame
  ├─ WhisperMesh
  ├─ SigPod
  ├─ RunPod Mesh
  ├─ MirrorNet
  ├─ Vault / VaultSync
  ├─ SHDL / ΣC²-L / C³-L
  └─ specialized AI tools

EchoNexus itself is not one model.

It is the system that connects all the AIs, models, memory, tools, and compute nodes.


---

## 2. NEX

**Current maturity:** `NEX` = **DESIGNED**


Type: Local AI assistant / agent identity
Role: Main day-to-day AI you interact with

NEX sits above the models.

YOU
 ↓
NEX
 ↓
Heimdall
 ↓
Model Router
 ├─ Mistral
 ├─ Mixtral
 ├─ LLaVA
 ├─ MiniCPM
 ├─ Phi-2
 └─ remote models through GhostRelay

NEX responsibilities

conversation
coding
research
local files
memory
tool use
model selection
task routing
context assembly

Models historically intended for NEX

Mistral-7B
Mixtral
GGUF models
Phi-2
LLaVA
MiniCPM-V
MiniCPM-o

NEX is the agent persona/control layer, not the underlying model.


---

## 3. Heimdall

**Current maturity:** `Heimdall / Heimdallr / Heimdal Bridge` = **TESTED**


Type: AI control/watchdog/router
Role: Watches services and decides where work goes

NEX
 ↓
Heimdall
 ├─ Ollama
 ├─ LM Studio
 ├─ GhostRelay
 ├─ RunPod
 ├─ tools
 └─ local services

Heimdall handles things like:

service health
node discovery
model availability
routing
policy checks
tool registry
job dispatch
provider status

Think of Heimdall as the air-traffic controller of EchoNexus.


---

## 4. GhostRelay

**Current maturity:** `GhostRelay` = **DESIGNED**


Type: AI provider router
Role: Chooses between local and remote AI providers

NEX / CommandHub
       ↓
   GhostRelay
       ↓
 ┌─────┼─────────────┐
 ↓     ↓             ↓
Ollama RunPod    remote APIs
                  ├─ Groq
                  ├─ Anthropic
                  ├─ OpenRouter
                  └─ OpenAI-compatible

Routing logic:

PRIVATE
→ local model

FAST
→ small local model / fast provider

DEEP
→ Mixtral / larger RunPod model

VISION
→ LLaVA / MiniCPM-V

GPU HEAVY
→ RunPod

GhostRelay is the model/provider gateway.


---

## 5. RunPod Mesh

**Current maturity:** `RunPod Mesh` = **TESTED**


Type: Remote AI compute fabric
Role: Gives EchoNexus extra GPU muscle

Historical idea:

EchoNexus
 ↓
Heimdall
 ↓
GhostRelay / SigPod
 ↓
RunPod Mesh
 ├─ RP-NODE-001
 ├─ RP-NODE-002
 ├─ RP-NODE-003
 └─ RP-NODE-N

Each Pod could specialize.

RP-NODE-001
→ large text model

RP-NODE-002
→ vision model

RP-NODE-003
→ Whisper/audio

RP-NODE-004
→ Stable Diffusion

RP-NODE-005
→ batch/training

RunPod runtimes

vLLM
ExLlama
CUDA
FastAPI
Ollama
GPTQ
Docker

Important design rule:

RunPod = compute

NOT:
memory
identity
control
system-of-record


---

## 6. SigPod

**Current maturity:** `SigPod (console + field module)` = **BUILT**


Type: GPU/RunPod management interface
Role: Control multiple AI compute sessions

Historical form:

Electron
+
FastAPI

Flow:

S3v3n
 ↓
SigPod
 ↓
RunPod Agent
 ↓
GPU nodes
 ↓
model/job execution

SigPod shows:

GPU
VRAM
model
node
job queue
status
logs
cost
runtime

Historical state file:

~/SigPod/sigpod.json

Used for job/session metadata across devices.


---

## 7. SignalFrame

**Current maturity:** `SignalFrame` = **TESTED**


Type: Multi-AI workspace
Role: Lets many AI/tool conversations exist simultaneously

Example:

SignalFrame
├─ Frame 1 → NEX
├─ Frame 2 → Code model
├─ Frame 3 → Vision AI
├─ Frame 4 → SoundCheck
├─ Frame 5 → RunPod job
└─ Frame 6 → System logs

Each frame can have:

independent memory
different model
different tools
different provider
different context

Key operations:

Mirror
Fork
Mute
Reveal
RAW
FILTERED

SignalFrame is the visible AI workspace.


---

## 8. WhisperMesh

**Current maturity:** `WhisperMesh` = **TESTED**


Type: AI event/message fabric
Role: Carries events between AI components

SignalFrame
 ↓
FrameBridge
 ↓
WhisperMesh
 ├─ BroadcastChannel
 ├─ SSE
 ├─ HTTP
 └─ WebSocket

Example events:

model.started
model.delta
model.complete

tool.started
tool.result

runpod.job.started
runpod.job.complete

soundcheck.complete

node.online
node.offline

WhisperMesh is not an AI model.

It is how the AI systems communicate.


---

## 9. FrameBridge

**Current maturity:** `FrameBridge` = **BUILT**


Type: AI API boundary
Role: Connects SignalFrame to WhisperMesh

SignalFrame UI
 ↓
FrameBridge
 ↓
WhisperMesh
 ↓
Heimdall
 ↓
AI/model/tool

It prevents the UI from directly knowing provider-specific logic.


---

## 10. MirrorNet

**Current maturity:** `MirrorNet` = **DESIGNED**


Type: Local AI knowledge environment
Role: Give local AI its own offline searchable "internet"

documents
web archives
JSON
Markdown
datasets
 ↓
MirrorNet index
 ↓
retrieval
 ↓
NEX / local model

Models using MirrorNet could include:

Mistral
Mixtral
MiniCPM
other GGUF models

Think:

AI browser
+
RAG
+
local archive

without requiring the public Internet.


---

## 11. Ghostlight.core

**Current maturity:** `Ghostlight.core` = **BUILT**


Type: Mobile/local AI platform
Role: Local AI/vault on GrapheneOS

Pixel
 ↓
GrapheneOS
 ↓
Ghostlight.core
 ├─ Termux
 ├─ proot Linux
 ├─ local tools
 ├─ small models
 ├─ whisper.cpp
 ├─ CommandHub PWA
 └─ GrapheneBridge

This is the phone-side AI environment.


---

## 12. GrapheneBridge

**Current maturity:** `GrapheneBridge` = **BUILT**


Type: Device bridge
Role: Connect phone to CommandHub

Pixel
 ↓
ADB / scrcpy / verified APK
 ↓
GrapheneBridge
 ↓
CommandHub

Historical functions:

device detection
APK push
scrcpy
camera route
CommandHub connection

Not itself an AI, but important to the AI ecosystem.


---

## 13. SoundCheck

**Current maturity:** `SoundCheck / SHDL-04 / HVC-AAP` = **TESTED**


Type: Specialized audio AI
Role: Synthetic speech / replay / human-likelihood analysis

audio
 ↓
SoundCheck
 ↓
feature extraction
 ↓
classifier
 ↓
result
 ↓
SignalFrame

Current classifier paths include:

RandomForest
LogisticRegression

Feature groups:

MFCC
pitch
spectral
phase
jitter/shimmer proxies
HNR
temporal
pause
high-frequency energy

Future flow:

SoundCheck
 ↓
WhisperMesh
 ↓
SignalFrame
 ↓
AXIOS


---

## 14. AXIOS

**Current maturity:** `AXIOS (Kernel v1) / VEDIC AXIOS` = **TESTED**


Type: Evidence/reasoning AI layer
Role: Judge evidence quality and contradictions

data
 ↓
AXIOS
 ↓
classification
 ├─ OBSERVED
 ├─ DOCUMENTED
 ├─ CORRELATED
 ├─ INFERRED
 └─ PREDICTED

AXIOS could sit after tools:

SoundCheck
 ↓
AXIOS

OSINT
 ↓
AXIOS

SignalFrame research
 ↓
AXIOS

AXIOS is basically the evidence-analysis brain.


---

## 15. SHDL / ΣC²-L / C³-L

**Current maturity:** `SHDL (Singular/ty Harmonic Defense Layer)` = **DESIGNED**; `ΣC²-L` = **DESIGNED**; `C³-L / ΣC³-L` = **DESIGNED**; `SHDL runtime` = **IN PROGRESS**


Type: AI constraint and integrity architecture

Flow:

AI request
 ↓
ΣC²-L
 ↓
C³-L
 ↓
RFTL
 ↓
model
 ↓
HAM-6
 ↓
FDCE

ΣC²-L

Global constraint/policy envelope.

goal constraints
memory consistency
scope boundaries
drift monitoring

C³-L

Cognitive Channel Constraint Layer.

task lane assignment
context isolation
allowed tools
allowed memory
drift threshold

RFTL

Resonant Focus Tuning Layer.

In software terms:

temperature
model
tool permissions
context strategy
verification level

HAM-6

Six-axis integrity monitor.

Possible software mapping:

Goal
Memory
Input
Output
Tools
Transport

FDCE

Field Drift Containment Engine.

detect drift
 ↓
isolate
 ↓
recenter
 ↓
verify
 ↓
release


---

## 16. Photon-Qudit Gate

**Current maturity:** `Photon-Qudit Gate` = **DESIGNED**


Type: Experimental photonic/signal extension
Role: Multi-state optical encoding / verification

ΣC³-L
 ↓
λ-tier
 ↓
wavelength
+
phase
+
timing
 ↓
Photon-Qudit Gate

Potential state:

Q = wavelength + phase + timing + intensity

This is downstream of the constraint/signal architecture, not required for the core local AI stack.


---

## 17. SIGIL2VEC

**Current maturity:** `SIGIL2VEC` = **BUILT**


Type: Symbol embedding AI
Role: Convert symbols/glyphs to vectors

glyph
 ↓
preprocessing
 ↓
embedding model
 ↓
vector
 ↓
FAISS / Qdrant / pgvector
 ↓
similarity search

Then:

SIGIL2VEC
 ↓
NEX
 ↓
context

Text SIGIL2VEC already exists separately from the planned image pipeline.


---

## 18. GlyphSnap

**Current maturity:** `GlyphSnap` = **DESIGNED**


Type: Visual capture frontend
Role: Feed drawn/uploaded symbols into SIGIL2VEC

draw/upload
 ↓
GlyphSnap
 ↓
SIGIL2VEC
 ↓
vector
 ↓
search/index


---

## 19. Σ3D-SYMTRAIN

**Current maturity:** `Σ3D-SYMTRAIN` = **BUILT**


Type: Experimental symbolic/spatial training project

Flow:

symbols
 ↓
3D environment
 ↓
NVIDIA Omniverse
 ↓
synthetic training data
 ↓
vision / multimodal models

Potential AI models:

MiniCPM-V
LLaVA
other visual models

Main idea:

AI learns relationships
not just text tokens
but spatial/symbolic structures


---

## 20. NVIDIA Omniverse

**Current maturity:** not tracked in project_registry.json (external tool / overview section)


Type: Simulation runtime
Role: 3D training/synthetic environments

Not itself your AI.

It supports:

Σ3D-SYMTRAIN
simulation
synthetic datasets
spatial reasoning
visual training


---

## 21. TransformerLab

**Current maturity:** not tracked in project_registry.json (external tool / overview section)


Type: AI model experimentation environment

Flow:

model
 ↓
TransformerLab
 ↓
test / tune / compare
 ↓
deploy
 ↓
LM Studio / vLLM / RunPod

Useful for testing models before putting them into NEX/GhostRelay.


---

## 22. Vault / Ghostlight Vault

**Current maturity:** `Ghostlight Vault` = **VALIDATED**


Type: AI memory/provenance system

conversation
projects
logs
research
files
 ↓
Vault
 ↓
retrieval
 ↓
NEX / AXIOS / CommandHub

This is the long-term knowledge system.


---

## 23. VaultSync

**Current maturity:** `VaultSync` = **DESIGNED**


Type: Memory synchronization layer

Obsidian
 ↓
VaultSync
 ↔
T7
 ↔
selected Git repos
 ↔
local AI

Historically also tied into RunPod jobs through selected project artifacts.


---

## 24. CodeForge

**Current maturity:** `CodeForge / Kairos Forge` = **DESIGNED**


Type: AI infrastructure deployment system

project/module
 ↓
CodeForge
 ↓
build
package
deploy
 ↓
desktop
phone
RunPod
CommandHub

Not necessarily an AI itself.

It is the deployment/automation layer.


---

## 25. GhostSignal / GhostReferral

**Current maturity:** `GhostSignal / GhostReferral` = **DESIGNED**


Type: OSINT / intelligence-analysis AI concept

Flow:

entities
 ↓
OSINT collection
 ↓
relationship mapping
 ↓
GhostSignal
 ↓
AXIOS
 ↓
SignalFrame

Possible use:

people
domains
companies
events
relationships
referrals


---

## 26. Model hierarchy

**Current maturity:** not tracked in project_registry.json (external tool / overview section)


This is the simplest way to understand all actual model names.

TEXT AI
├─ Mistral-7B
├─ Mixtral
├─ GGUF models
└─ larger RunPod-hosted LLMs

CODE AI
├─ Phi-2
└─ later coding models through adapters

VISION AI
├─ LLaVA
└─ MiniCPM-V 4.5

MULTIMODAL AI
└─ MiniCPM-o 2.6

AUDIO / SPEECH
└─ Whisper.cpp

IMAGE GENERATION
└─ Stable Diffusion

MODEL SERVERS / RUNTIMES
├─ Ollama
├─ LM Studio
├─ llama.cpp
├─ vLLM
├─ ExLlama
└─ GPTQ/CUDA

SIMULATION / TRAINING
├─ NVIDIA Omniverse
└─ TransformerLab


---

## 27. Device → AI mapping

**Current maturity:** not tracked in project_registry.json (external tool / overview section)


EchoNexus_Prime_42
ASUS Z790 + RTX 4070
│
├─ NEX
├─ Ollama
├─ LM Studio
├─ Mistral
├─ Mixtral
├─ LLaVA
├─ Stable Diffusion
├─ CommandHub
├─ SignalFrame
├─ Heimdall
└─ GhostRelay


P16 Gen 2
│
├─ dev environment
├─ NEX client
├─ SigPod
├─ local models
└─ RunPod control


Heimdallr_P14
│
├─ Heimdall
├─ security/control
├─ monitoring
└─ recovery


Pixel 10 Pro / Max
│
├─ Ghostlight.core
├─ Termux
├─ whisper.cpp
├─ small local models
├─ CommandHub PWA
└─ GrapheneBridge


EchoComm Pi
│
└─ relay / WhisperMesh node


T7 Shield
│
├─ models
├─ datasets
├─ MirrorNet
├─ vaults
└─ backups


RunPod
│
├─ Mixtral
├─ large LLMs
├─ LLaVA / MiniCPM
├─ Whisper
├─ Stable Diffusion
└─ GPU batch jobs


---

## 28. Full AI flow

**Current maturity:** not tracked in project_registry.json (external tool / overview section)


This is the entire system in one picture:

S3v3n
                             │
                             ▼
                        CommandHub
                             │
              ┌──────────────┼──────────────┐
              ▼              ▼              ▼
         SignalFrame       SigPod      GrapheneBridge
              │              │              │
              ▼              │              ▼
             NEX             │        Mobile Nodes
              │              │
              ▼              │
           Heimdall          │
              │              │
       ┌──────┼───────┐      │
       ▼      ▼       ▼      │
    Local  GhostRelay Tools  │
     AI       │              │
      │       ▼              │
      │    RunPod Mesh ◄─────┘
      │       │
      └───────┼──────────────┐
              │              │
              ▼              ▼
        Model Registry   Artifact Store
              │              │
              └──────┬───────┘
                     ▼
                WhisperMesh
                     │
       ┌─────────────┼─────────────┐
       ▼             ▼             ▼
     Vault        MirrorNet       AXIOS
       │
       ▼
   long-term
    memory

Then specialized AIs plug into that:

SoundCheck
SIGIL2VEC
GlyphSnap
GhostSignal
Σ3D-SYMTRAIN
SHDL

The cleanest mental model is this:

NEX thinks and interacts.
Heimdall controls.
GhostRelay routes.
Models actually infer.
RunPod provides muscle.
SignalFrame displays.
WhisperMesh carries events.
Vault remembers.
MirrorNet knows.
AXIOS evaluates.
SHDL constrains.
SigPod manages compute.
CommandHub owns the whole battlefield.

That’s the holistic AI map.
