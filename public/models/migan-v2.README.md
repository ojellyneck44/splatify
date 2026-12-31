# Floor & wall inpainting (MI-GAN)

`migan-v2.onnx.0/.1` (one file in two halves; Cloudflare Pages takes files up to 25 MB): MI-GAN (`migan_pipeline_v2.onnx`),
a lightweight mobile-friendly inpainting network. Used optionally by `js/migan.js` on the user's own device (WebGPU when
available, WASM fallback) to fill remaining blank/occluded patches on room floors and walls when geometric patch tiling
has no clean source. People and object scans never download it.

Source: https://huggingface.co/andraniksargsyan/migan (`migan_pipeline_v2.onnx`)
SHA-256: `6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b`
License: MIT (https://github.com/Picsart-AI-Research/MI-GAN/blob/main/LICENSE)
Unchanged except split into two halves.
