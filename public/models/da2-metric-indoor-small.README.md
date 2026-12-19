Depth Anything V2 Metric Indoor Small: https://huggingface.co/depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf
(Apache-2.0, as Depth-Anything-V2-Small; https://github.com/DepthAnything/Depth-Anything-V2). Distances in metres, up to 20 m, trained on Hypersim.

da2-metric-indoor-small-q4.onnx.0 and .1 are one ONNX file in two pieces (Cloudflare Pages serves files under 25 MB); js/depth.js joins them.
Made on 2026-12-19 from the Hugging Face weights: transformers AutoModelForDepthEstimation, torch.onnx.export (opset 17, dynamic height and
width, input `pixel_values` normalised with ImageNet's mean and spread, output `depth`), then onnxruntime's MatMul4BitsQuantizer (block 32,
symmetric). Against full precision on a room frame: median 1.3% apart, 95th percentile 9.6%. Used by js/roomsolve.js to place a room's cameras.
