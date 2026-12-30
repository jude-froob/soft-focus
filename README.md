# Soft Focus

A photo editor for portraits that runs in the browser. It finds the people in a photo, blurs the background, and has looks and light and colour sliders. Photos are never uploaded: all the work happens on the device.

## Putting it online

It is a plain website with no build step. In GitHub, open Settings > Pages, choose "Deploy from a branch", then the main branch and the root folder.

After changing any file, change `VERSION` in `sw.js`, so that devices that already have the app fetch the new one.

## What is in here

| File | What it does |
| --- | --- |
| `index.html` | The page and its controls |
| `blur.js` | Blur, light and colour, on the graphics chip |
| `looks.js` | The sliders and the named looks |
| `areas.js` | Circles, lines, brushes and the people as areas with settings of their own |
| `worker.js` | Finds the people in a photo |
| `sw.js` | Keeps a copy on the device so it works offline |
| `curves.js` | The graph with lines for light, red, green and blue |
| `eraser.js`, `eraser-worker.js` | The Erase tab, and the part that fills in what was erased |

## Other people's work used here

| File | From | Licence |
| --- | --- | --- |
| `portrait.onnx` | [MODNet](https://github.com/ZHKKKe/MODNet) by Zhanghan Ke and others, converted to 16-bit ONNX by [Xenova](https://huggingface.co/Xenova/modnet) | Apache 2.0 |
| `people.onnx` | RTMDet-Ins tiny from [MMDetection](https://github.com/open-mmlab/mmdetection) by OpenMMLab, converted to 16-bit ONNX in [ptmaker-seg-rtmdet](https://www.npmjs.com/package/ptmaker-seg-rtmdet) | Apache 2.0 |
| `eraser.onnx` | big-lama from [LaMa](https://github.com/advimman/lama) by Samsung Research, rebuilt as a simpler 512 x 512 ONNX graph with 8-bit weights | Apache 2.0 |
| `ort.mjs`, `ort.wasm` | [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 by Microsoft | MIT |
| `font.woff2` | [Instrument Sans](https://github.com/Instrument/instrument-sans) | SIL Open Font License 1.1 |

The full licences are in `licences/`.
