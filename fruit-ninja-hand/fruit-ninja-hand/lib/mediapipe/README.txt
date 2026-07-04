MediaPipe Hand Landmarker — required files
===========================================

This game uses Google's MediaPipe Tasks Vision Hand Landmarker for hand
tracking. I could not download these files for you inside this sandbox
(no internet access here), but grabbing them yourself takes about a
minute and then the whole game runs 100% offline, forever, with no
further network calls.

You need exactly 3 things, placed in this folder (lib/mediapipe/):

1. vision_bundle.mjs
   The MediaPipe Tasks Vision JS library (ES module build).
   Download from:
   https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs
   Save it here as: lib/mediapipe/vision_bundle.mjs

2. A "wasm" folder containing the WASM runtime
   Download these two files from the same package and put them in
   lib/mediapipe/wasm/:
   https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm/vision_wasm_internal.js
   https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm/vision_wasm_internal.wasm
   (There may also be a vision_wasm_nosimd_internal.* pair — grab those
   too if present, for compatibility with older browsers.)

3. hand_landmarker.task (the trained model, ~7.5MB)
   Download from:
   https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task
   Save it here as: lib/mediapipe/hand_landmarker.task

Folder layout once done:

  lib/mediapipe/
    vision_bundle.mjs
    hand_landmarker.task
    wasm/
      vision_wasm_internal.js
      vision_wasm_internal.wasm

After that, just open index.html (or serve the folder with any static
file server — some browsers block camera access and ES module imports
on a plain file:// URL, so "python3 -m http.server" or similar is
recommended) and you're playing, with zero network requests after the
first load.

Note on the GPU delegate: handtracker.js requests delegate: 'GPU' for
best performance. If your browser/GPU combination has trouble with it,
open js/handtracker.js and change delegate: 'GPU' to delegate: 'CPU'.
