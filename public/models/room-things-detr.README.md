# What's in a room

`room-things-detr.onnx.0/.1` (one file in two halves; Cloudflare Pages takes files up to 25 MB): Facebook AI Research's DETR with a ResNet-50 backbone, trained for
panoptic segmentation on COCO. It names what a picture shows (couch, table, TV, counter, stairs...) and outlines it. Used by js/seen.js on the filming frames of a room,
on the user's own computer, to build its furniture as what it is. Licensed under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0).
The 8-bit conversion `model_quantized.onnx` of https://huggingface.co/Xenova/detr-resnet-50-panoptic
(sha256 93abfec8b8abd77329f203726b231ee5e5d4c2d52c881a74ab1c1134d888c41d), unchanged but for the split.
