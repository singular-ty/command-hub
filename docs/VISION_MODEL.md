# Local VISION model (moondream2)

Installed on this Command Hub host into the local Ollama at `/workspace/tools/ollama`. `ollama pull` is blocked here, so the weights were downloaded from Hugging Face, SHA-256 verified, the text GGUF was quantized locally, and `ollama create` was used.

Designed / recorded by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## Files (do not commit the GGUF blobs)

Directory: `/workspace/tools/ollama/gguf`

| File | Bytes | SHA-256 | Provenance |
| --- | --- | --- | --- |
| `moondream2-mmproj-f16.gguf` | 909777984 | `4cc1cb3660d87ff56432ebeb7884ad35d67c48c7b9f6b2856f305e39c38eed8f` | Official `moondream/moondream2-gguf` on Hugging Face (LFS oid = SHA-256). Verified 2026-11-15. |
| `moondream2-text-model-f16.gguf` | 2839534976 | `4e17e9107fb8781629b3c8ce177de57ffeae90fe14adcf7b99f0eef025889696` | Same official repo. Verified 2026-11-15. |
| `moondream2-text-model-q4_k_m.gguf` | 919494048 | `281794214ce6044b5a3572e9b4e5176398dd8c9f2b2d7f99e2bf2ad44d9c4cea` | Quantized on this host from the verified F16 text GGUF with `/workspace/tools/ollama/lib/ollama/llama-quantize … Q4_K_M`. SHA computed after quantization. |

Modelfile used: `docs/vision/Modelfile.moondream2` (text Q4_K_M + official mmproj, `Question:` / `Answer:` template, stops `<|endoftext|>` and `Question:`).

```
export OLLAMA_MODELS=/workspace/tools/ollama/models
export OLLAMA_HOST=127.0.0.1:11434
cd /workspace/tools/ollama/gguf
sha256sum -c SHA256SUMS
/workspace/tools/ollama/bin/ollama create moondream2 -f Modelfile.moondream2
```

`ollama show moondream2` reports architecture phi2, 1.4B Q4_K_M, capability `vision`, CLIP projector 454.45M F16.

Without the template ending in `Answer:`, this build returned an empty completion (eval_count 1, immediate stop). The template is required.

## Live check (2026-11-15, America/New_York)

Fixture: `tests/fixtures/vision-red-square-blue-bar.png` (128×128, white field, red square, blue bar at the top).

Measured `/api/chat` reply from `moondream2` (not a stub):

> A white square with a red border is centered in the image, surrounded by a blue and white border.

The formal `tests/vision-live.test.ts` run produced that sentence (white, red, and blue were all named). An earlier `/api/chat` probe on the same fixture returned a similar sentence that named white and red only. Both are measured outputs, not stubs.

See `tests/vision-live.test.ts` and `docs/progress/TEST_MATRIX.md`.
