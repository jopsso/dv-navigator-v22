# DV Photo Checker 2.0 — model strategy and release gates

## Purpose

Build a modular, on-device preflight validator for U.S. Diversity Visa photographs. The validator provides screening signals and corrective guidance; it must never claim to guarantee acceptance. The Department of State retains the final decision.

## Current pipeline

| Area | Current implementation | 2.0 direction |
| --- | --- | --- |
| Face geometry | Pinned MediaPipe Tasks Vision Face Landmarker; model checksum verified before load | Keep as the stable geometry layer; evaluate replacements side by side rather than swapping blindly |
| Hair/head contour | MediaPipe Hair Segmenter | Keep as an optional segmentation signal; unknown/manual when confidence or mask coverage is inadequate |
| Person/background | MediaPipe Selfie Segmenter plus local pixel statistics | Add spatial background-uniformity diagnostics; calibrate before changing PASS/WARNING thresholds |
| Blur/sharpness | Whole-frame Laplacian variance | Add face-ROI and separate left/right eye-ROI Laplacian diagnostics |
| Exposure/lighting | Clipping ratios, face-side luminance difference, contrast | Preserve skin-tone-neutral decisions; add regional diagnostics, not absolute face-brightness rules |
| Accessories | Eye-glare heuristic; glasses and headwear remain manual review | Evaluate only models whose weight licenses permit this immigration-support use; do not treat "not detected" as "not present" |
| Export | Independent final-JPEG audit and explicit manual review | Preserve all technical, visual-warning and manual-review gates |

## Phase 1 implemented in this branch

- Added local Laplacian-variance measurements for the face, left-eye and right-eye regions.
- Added a 3×3 spatial background luminance spread derived only from background pixels. Confidence masks take priority over category-mask bytes; this is required for MediaPipe SelfieSegmenter, whose one-channel mask may be byte-encoded as 0/255 rather than class indexes 0/1. For the one-label `selfie` model, mask polarity is inferred from the face landmark and the four corner samples, and background confidence is derived as `1 - personConfidence`.
- Tightened segmented-background diagnostics to require brightness ≥195/255, p90–p10 luminance spread ≤28, mean saturation ≤10/255 and dark-pixel ratio ≤0.10. These are preflight warning thresholds based on the public State Department passport-photo examples below, not a calibrated DV acceptance classifier.
- Pixel-only fallback samples the four corners rather than treating hair and clothing along the entire border as background.
- Added a person-silhouette fallback for the top-of-head estimate when the dedicated hair mask misses fine, light or textured strands. This fallback is explicitly marked approximate, shown as a dotted crop guide, and remains manual-review only.
- Added a Playwright regression against eight public images labelled acceptable/unacceptable by the U.S. Department of State Passport Photos page. The images are fetched from the official source or an image mirror, with source URL and SHA-256 recorded; the images are not committed to the repository. This is a passport photo-quality test set, **not a DV-specific acceptance dataset**.
- Exposes the new eye sharpness signal as **unknown/manual review**, not an automatic pass or rejection. Its scale depends on input resolution, downsampling, camera sharpening and image content.
- Includes synthetic arithmetic fixtures for flat-vs-sharp regions and a broad background luminance gradient.
- No photo bytes, face crops, landmarks or derived measurements are sent to a remote inference service by these changes.
- Existing export eligibility and model-consent behavior remain unchanged.

Synthetic fixtures prove implementation and metric arithmetic only. They do not establish model accuracy, photo acceptance rates, or demographic parity.

### Official public-image regression results (CI run #46774693027, 2026-12-02)

- 5/5 ordinary State Department examples labelled acceptable (plain white, off-white, even lighting and head-size/position) passed the background check.
- 2/2 examples labelled unacceptable (textured brick and blue background) produced background warnings.
- The wheelchair headrest example is explicitly treated as a separate official exception; it currently triggers a background warning and therefore stays in manual review rather than being auto-passed.
- HairSegmenter identified the top of the head in all 8/8 samples. Measured head height was 53.97–62.53% of image height; all eight measurements fell within the configured 50–69% range.
- The selfie-mask diagnostic now resolves the observed 0/255 byte polarity using the nose region and frame corners, instead of assuming that byte values equal the metadata class indexes.
- Mobile browser emulation passed 2/2 (iPhone Safari and Pixel 7 Chromium profiles). Regular Browser E2E passed 32 tests; one optional accessory-model profile is skipped there because it runs in the dedicated model workflow.
- These checks were executed with Playwright emulation on hosted Linux runners, not physical iPhone/Android devices. The State Department samples are passport-photo quality examples and do not establish DV-specific accuracy, demographic parity, or acceptance guarantees.

## Accessories: licensing gate and model candidates

### Qualcomm FaceAttribNet — not integrated

The Qualcomm model card labels its original model BSD-3-Clause, but its deployment files point to a separate `DEPLOYMENT_MODEL_LICENSE.pdf`. The Qualcomm AI Model Hub License permits limited software-app distribution, but Section 2(c) prohibits use of the licensed software or derivatives for or in connection with listed applications including **migration, asylum and border control management** (and accessing essential private/public services and benefits).

DV Navigator is a consumer-facing helper for people preparing an immigration application. Whether every part of this specific photo-preflight feature falls within that contractual wording is a legal interpretation, not something the engineering team should assume. The conservative decision is therefore **do not integrate, bundle, or ship Qualcomm AI Hub compiled model artifacts unless Qualcomm gives written clarification/permission**. The W8A8 artifact that was prototyped on this branch has been removed from the app and its CI workflows. No Qualcomm model scores are used by Photo Checker.

Sources:
- Qualcomm AI Model Hub License, especially Section 2(c): https://apigwx-aws.qualcomm.com/qsc/public/v1/api/download/software/licenses/ai_model_hub/v1/LICENSE.pdf
- The model-card notice that deployable model files have a separate license: https://huggingface.co/qualcomm/Facial-Attribute-Detection/blob/main/LICENSE
- Qualcomm AI Hub FAQ on model licenses and app deployment: https://workbench.aihub.qualcomm.com/docs/hub/faq.html

### Separately published FaceAttribNet ONNX export — selected opt-in prototype

The selected candidate is the self-contained ONNX export published by `yakhyo/face-attribute`, not Qualcomm AI Hub's restricted W8A8 deployment artifact. The repository includes a BSD-3-Clause license that explicitly allows redistribution in binary form when the copyright notice, license conditions and disclaimer accompany the distribution. Its license file names both Qualcomm Technologies, Inc. and Yakhyokhuja Valikhujaev as copyright holders. UniFace's model attribution table also lists FaceAttribNet architecture and weights as BSD-3-Clause. This is the license basis used for the optional integration; it is not a legal opinion or an independent audit of upstream provenance.

- Release asset: `https://github.com/yakhyo/face-attribute/releases/download/weights/face_attrib_net.onnx` (release tag `weights`, source commit `6b10bc87e4350572eb101f18b624987bc1fdc080`).
- Audited release asset: 43,296,036 bytes (41.3 MiB), SHA-256 `1bf7c6453bec2fb28e0830f3a76dceb9ffd020124f87b28da5355940a7bc6e48`. The build audit pins both the exact byte count and digest and refuses a changed artifact.
- Model input: float32 `[1, 3, 128, 128]`, RGB NCHW, values [0, 1]. The model graph already includes its `(x - 0.5) / 0.50196078` normalization; callers must not normalize twice.
- Reference crop: face bounding box, aspect-preserving 128×128 centered letterbox, black padding. The original Python path uses OpenCV INTER_AREA when downscaling and INTER_LINEAR when upscaling. The browser implementation uses corresponding area-weighted and bilinear resampling in a local Worker pipeline; pixel-level parity against OpenCV still requires an explicit reference-image comparison.
- Outputs: five independent sigmoid probabilities in [0, 1] — left/right eye openness, eyeglasses, mask and sunglasses. They are independent heads, **not** a five-class softmax; do not use `argmax` or assume the values sum to 1.
- The model is trained on proprietary data; there is no independently adjudicated, representative DV-photo dataset or cohort-level false-positive/false-negative report.

Implementation status: a browser Worker + ONNX Runtime Web 1.31.1/WASM path is wired behind `NEXT_PUBLIC_DV_PHOTO_ACCESSORY_MODEL_ENABLED=true`. The flag is off by default; normal app builds skip downloading both the ~41 MB model and runtime files. When enabled, the model and WASM runtime are served from the app's own origin, while the user's photo pixels and derived tensor remain local. The model runs only after the existing MediaPipe consent path, a single face and valid landmarks. It is skipped when a reported device-memory budget is 3 GB or less; when Safari does not expose device memory, the model requires at least four reported logical cores. If both signals are unavailable, it fails closed. The runtime uses one WASM thread. The five values are shown only as advisory detail in the existing accessory checklist; the checklist status remains `unknown`, and only the applicant's manual review resolves it. It cannot auto-pass or auto-reject, change policy eligibility, or bypass export gates.

The BSD-3-Clause notice is included at `public/model-notices/face-attribute-BSD-3-Clause.txt` and must accompany any distribution. The self-hosted ONNX Runtime Web 1.31.1 runtime has a separate MIT notice at `public/model-notices/onnxruntime-web-MIT.txt`; its version-specific third-party notices are referenced from the upstream ONNX Runtime release. The exact asset checksum is captured and pinned by the dedicated Photo Model Validation CI workflow. Before enabling the flag in Production, still complete OpenCV-vs-browser preprocessing parity and testing on physical devices. Current iPhone Safari and Pixel Chromium results are Playwright browser emulations, not measurements from physical phones; the E2E sends a synthetic 128×128 tensor directly to the Worker and verifies resource gating, model loading and inference, not photo-based eyewear accuracy or the camera-to-tensor pipeline. A completed emulated run (#96, 2026-12-01) recorded model load/inference of 2.216 s/1.013 s in the iPhone Safari profile (request 3.245 s; total worker 3.292 s) and 1.1931 s/0.2473 s in the Pixel Chromium profile (request 1.4506 s; total worker 1.4992 s). The regular Browser E2E workflow run #400 completed with 32 passed and one skipped; the skipped optional mobile-model test is run by the dedicated Photo Model Validation workflow. These are synthetic-tensor Worker measurements from Linux Playwright browser emulation, not physical-device or camera-to-tensor benchmarks; timings vary between hosted runs and are diagnostic only. The model is about 43.3 MB. DV-specific false-positive/false-negative evaluation on consented, independently labelled data remains mandatory.

References:
- Repository and exact ONNX release asset: https://github.com/yakhyo/face-attribute
- BSD-3-Clause binary redistribution terms: https://github.com/yakhyo/face-attribute/blob/main/LICENSE
- UniFace model attribution (FaceAttribNet weights listed BSD-3-Clause): https://yakhyo.github.io/uniface/license-attribution/
- Model size, attributes and independent sigmoid-head details: https://yakhyo.github.io/blog/2026/07/face-attribute-detection-faceattribnet/

### FrameFind glasses classifier — candidate only

FrameFind documents a browser-oriented glasses classifier with a 112×112 eye-region input and a roughly 6.11 MiB ONNX model. Its repository code is MIT-licensed, but the model is hosted separately on the project's CDN and the inspected repository does not provide a distinct model-weight license file. **Do not bundle the model until the model-weight license is confirmed by its author.**

Its published benchmark is model-only on Linux x86_64, not a browser end-to-end benchmark on mobile devices. The public material does not provide an independently adjudicated DV-photo dataset or false-positive/false-negative rates by cohort.

References:
- Project and model details: https://github.com/moraxh/FrameFind
- Project MIT license: https://github.com/moraxh/FrameFind/blob/main/LICENSE
- Model/benchmark overview: https://framefind.moraxh.dev/

Decision: the separately published BSD-3-Clause FaceAttribNet ONNX export is integrated only as an opt-in diagnostic. The eye-glare heuristic and manual accessory checklist remain authoritative; no model score changes a checklist status or export verdict. FrameFind remains excluded until its separate model-weight license is confirmed.

## DV policy logic

The model output must be translated into policy-aware advice, not simplistic object-based rejection:
- Eyeglasses and sunglasses are generally not allowed in new visa photos, except rare documented medical circumstances.
- Hats/head coverings may be allowed when worn daily for a religious purpose, the full face is visible, and the covering does not cast shadows on the face.
- A hearing device normally worn by the applicant may be worn.
- Headphones and wireless hands-free devices are not acceptable.
- The face should be sharp and in focus; background should be plain white/off-white and free from shadows, texture, lines and objects.

Official references:
- https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html
- https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/frequently-asked-questions.html
- https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/digital-image-requirements.html

## Quality model strategy

Avoid using a generic face-recognition quality score as a direct DV acceptance score. Such scores may rank similarity/recognition utility rather than conformance to official photo composition rules. If a face-image-quality model is trialled, report it as a separate diagnostic and retain transparent signals for blur, clipping, uneven light and noise. Calibrate thresholds against the intended DV-photo task.

## Validation and release gates

1. Use only participant-consented images; use guardian consent where required.
2. Keep the dataset independent from model training where possible. Store labels and pseudonymous sample IDs, not raw photo URLs or images in CI artifacts.
3. Use independent human adjudication for background, glasses, headwear, eye visibility, blur, lighting and official composition criteria.
4. Report TP, FP, FN, TN, precision, recall, FPR, FNR and 95% Wilson intervals, including denominator counts.
5. Require at least 100 samples per cohort and at least 30 positive plus 30 negative examples before making cohort-level claims. Under-sampled cohorts remain descriptive only.
6. Include cohorts for skin tone (self-reported/optional), hair texture/style, religious head coverings, age bands, camera type, lighting, image quality, glasses type and partial occlusion.
7. Add device benchmarks for iPhone/iPad Safari, constrained Android and desktop; sequential execution and cancellation must remain available.
8. Verify model downloads with immutable URLs, exact byte limits and SHA-256 before inference.
9. Keep the image on-device. Model hosting providers may receive ordinary network request metadata; disclose that separately from image processing.
10. Unknown, low-confidence, missing-model, unsupported-device and out-of-distribution cases must remain manual review. They must not count as passed.
11. Do not let a manual checkbox override an automatic warning or a technical export failure.
12. Run the same final-image audit after crop/export; an original-image verdict does not certify the exported JPEG.

The existing evaluation harness is in `scripts/photo-model-evaluation.mjs`; its synthetic smoke fixtures are not evidence of model accuracy.

## Next implementation stages

- **Stage 2 — accessory inference:** an opt-in BSD-3-Clause FaceAttribNet export is integrated as unknown-only advisory diagnostics. Qualcomm AI Hub deployment binaries remain excluded. Finish browser/OpenCV preprocessing parity, real iPhone/Android measurements and DV-specific validation before any Production feature-flag enablement.
- **Stage 3 — headwear and face-occlusion research:** establish weights licence, browser export, model taxonomy and religious-exception UX. Prefer a model with explicit "unknown" handling.
- **Stage 4 — quality calibration:** collect a consented, independently labelled dataset; calibrate blur/lighting/background thresholds and evaluate demographic and device cohorts.
- **Stage 5 — mobile performance:** move expensive inference off the main thread where supported, use resource budgets, sequential model execution and graceful fallback.

## Non-goals

- No cloud upload or server-side inference of personal photos.
- No automatic decision that an applicant is eligible for a visa or that a consular officer will accept the image.
- No auto-retouching, face alteration, background replacement or image generation.
- No production PASS from an unvalidated accessory or quality classifier.
