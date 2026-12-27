# Time card reader

A web app that reads AMA5200 punch cards on the phone itself, lets a person check and edit the times, and works out hours and pay.

- `docs/` is the whole app, served by GitHub Pages. Open the link once, then add it to the Home Screen.
- `tests/rules.test.mjs` checks pairing, dates and pay: `node --test tests/rules.test.mjs`
- After changing any file in `docs/`, change `VERSION` in `docs/service-worker.js` so phones fetch the update. Change `VERSION` in `docs/js/main.js` to match.
- `docs/lib/ort-wasm-simd-threaded.mjs` has one change from the original: the memory limit is 512 MB instead of 4 GB, because iPhones can refuse to reserve 4 GB.

Card photos are never uploaded. Saved cards stay in the browser on that phone.

Uses the PaddleOCR PP-OCRv6 small reading model (Apache 2.0, from the RapidOCR package) and ONNX Runtime Web (MIT).
