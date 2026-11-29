#!/usr/bin/env python3
"""Phase-2 QLoRA fine-tune of the companion on the PII-scrubbed corpus (local-data/companion/qlora/train.jsonl).

Status: PLANNED-runnable. Needs a CUDA GPU (RTX 5080 16 GB fits a 14B base in 4-bit with LoRA r=16, seq 2048) or a
pod from the companion pod pool, plus: pip install "unsloth" "trl>=0.9" "datasets" (or transformers+peft+bitsandbytes).
Refuses to run unless the redaction gate passed (scrub-report.json ok:true).

  python scripts/companion/train_qlora.py --base unsloth/Qwen2.5-Coder-14B-Instruct-bnb-4bit --out local-data/companion/lora
Then convert/merge the adapter to GGUF and `ollama create` a companion model (see docs/COMPANION.md).
"""
import argparse, json, os, sys

ap = argparse.ArgumentParser()
ap.add_argument("--data", default="local-data/companion/qlora/train.jsonl")
ap.add_argument("--report", default="local-data/companion/corpus/scrub-report.json")
ap.add_argument("--base", default="unsloth/Qwen2.5-14B-Instruct-bnb-4bit")
ap.add_argument("--out", default="local-data/companion/lora")
ap.add_argument("--epochs", type=float, default=1.0)
ap.add_argument("--seq", type=int, default=2048)
a = ap.parse_args()

rep = json.load(open(a.report))
if not rep.get("ok"):
    sys.exit("redaction gate did not pass — refusing to train")
if not os.path.exists(a.data):
    sys.exit("no dataset — run: node scripts/companion/build-corpus.mjs --qlora")

from unsloth import FastLanguageModel  # noqa: E402
from datasets import load_dataset  # noqa: E402
from trl import SFTTrainer  # noqa: E402
from transformers import TrainingArguments  # noqa: E402

model, tok = FastLanguageModel.from_pretrained(a.base, max_seq_length=a.seq, load_in_4bit=True)
model = FastLanguageModel.get_peft_model(model, r=16, lora_alpha=16, lora_dropout=0, target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], use_gradient_checkpointing="unsloth", random_state=42)
ds = load_dataset("json", data_files=a.data, split="train").map(lambda r: {"text": tok.apply_chat_template(r["messages"], tokenize=False)})
tr = SFTTrainer(model=model, tokenizer=tok, train_dataset=ds, dataset_text_field="text", max_seq_length=a.seq,
                args=TrainingArguments(output_dir=a.out, per_device_train_batch_size=2, gradient_accumulation_steps=4, num_train_epochs=a.epochs, learning_rate=2e-4, logging_steps=10, save_strategy="epoch", bf16=True, seed=42))
stats = tr.train()
model.save_pretrained(a.out)
tok.save_pretrained(a.out)
json.dump({"base": a.base, "rows": len(ds), "train_loss": stats.training_loss, "runtime_s": stats.metrics.get("train_runtime")}, open(os.path.join(a.out, "metrics.json"), "w"), indent=2)
print("saved", a.out, stats.metrics)
