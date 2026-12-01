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
| Accessories | Eye-glare heuristic plus optional, feature-flagged FaceAttribNet diagnostic; manual glasses check remains required | Calibrate only after representative DV evaluation. Headwear remains manual/research-only. Do not treat "not detected" as "not present" |
| Export | Independent final-JPEG audit and explicit manual review | Preserve all technical, visual-warning and manual-review gates |

## Phase 1 implemented in this branch

- Added local Laplacian-variance measurements for the face, left-eye and right-eye regions.
- Added a 3×3 spatial background luminance spread derived only from pixels classified as background by the existing person mask.
- Exposes the new eye sharpness signal as **unknown/manual review**, not an automatic pass or rejection. Its scale depends on input resolution, downsampling, camera sharpening and image content.
- Includes synthetic arithmetic fixtures for flat-vs-sharp regions and a broad background luminance gradient.
- No photo bytes, face crops, landmarks or derived measurements are sent to a remote inference service by these changes.
- Existing export eligibility and model-consent behavior remain unchanged.

Synthetic fixtures prove implementation and metric arithmetic only. They do not establish model accuracy, photo acceptance rates, or demographic parity.

## Accessories: model candidates and decision

### Eyewear candidate — Qualcomm Facial-Attribute-Detection

The strongest documented glasses candidate found so far is Qualcomm's **Facial-Attribute-Detection**:
- The model card declares a BSD-3-Clause model licence.
- It exposes five face attributes: left-eye openness, right-eye openness, eyeglasses, face mask and sunglasses.
- The floating-point reference input is 128×128 RGB in NCHW layout with values in [0, 1]. The pinned W8A8 ONNX export exposes a quantized `uint8` input; Qualcomm release metadata declares the input quantization scale as approximately 1/255. The browser worker therefore supplies RGB channel bytes in the [0, 255] range.
- The immutable `v0.67.0` W8A8 archive is 21,402,101 bytes; it contains a 211,871-byte ONNX graph and a 43,366,400-byte external tensor file. The graph SHA-256 is `438a3692c4cb1a5756053bc5d6991f56a7038a081d780b853faf8b069fa1392f`; external tensor SHA-256 is `6c1bdb0339a3533b329de28c719b9e50cfa92724727312d36a3a441ce6014830`; archive SHA-256 is `d260a841e31008e46a0d0c33353ae15ab0bf16030ea4b01a902ee7d536c56860`. This is a relatively large browser artifact, not a lightweight 12 MB download.
- Qualcomm reports sub-millisecond NPU timings on supported Snapdragon/Qualcomm devices. Those measurements are not browser-WASM, iPhone Safari, generic Android CPU or end-to-end photo-checker timings.
- The training set is proprietary, and the public materials do not provide the representative DV-photo false-positive/false-negative and demographic-cohort evaluation needed for an automatic verdict.

Implementation status: the local prototype runs in a dedicated browser Worker with self-hosted ONNX Runtime Web 1.31.1/WASM CPU. CI successfully created a session and ran one inference with the graph and external tensor file; the W8A8 output is `uint8` and is dequantized using Qualcomm release metadata (output scale 1/256) into five 0–1 diagnostic scores. Output order is `left_eye_open`, `right_eye_open`, `eyeglasses`, `mask`, `sunglasses`. Face crop geometry comes from local MediaPipe landmarks and the browser canvas resize/letterbox path still needs equivalence testing against Qualcomm's reference preprocessing. The model is disabled by default via `NEXT_PUBLIC_DV_PHOTO_ACCESSORY_MODEL_ENABLED`; asset downloads are skipped unless that flag or the dedicated validation workflow is enabled. It is also skipped on constrained mobile devices. The `accessories` review remains `unknown` and maps to the existing manual glasses check; it cannot turn a low score into an absence-of-glasses verdict, reject a person, or bypass export checks. The artifact is not yet a production release: validate model-binary licensing/attribution, exact preprocessing equivalence, real-device latency/memory on iPhone Safari and Android WebView, and false-positive/false-negative rates against a representative, consented, independently labelled DV-photo set. Until those gates pass, all accessory conclusions remain manual review.

Runtime pins and binary integrity:
- FaceAttribNet W8A8 release archive: `https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/face_attrib_net/releases/v0.67.0/face_attrib_net-onnx-w8a8.zip`
- Archive SHA-256: `d260a841e31008e46a0d0c33353ae15ab0bf16030ea4b01a902ee7d536c56860`
- ONNX graph SHA-256: `438a3692c4cb1a5756053bc5d6991f56a7038a081d780b853faf8b069fa1392f`
- External tensor SHA-256: `6c1bdb0339a3533b329de28c719b9e50cfa92724727312d36a3a441ce6014830`
- ONNX Runtime Web: `1.31.1`, MIT licence; the app downloads the WASM-only module and matching WASM glue/binary into same-origin public assets only when the experimental feature flag or dedicated validation workflow enables it.
- The exact Qualcomm `DEPLOYMENT_MODEL_LICENSE.pdf` terms for the W8A8 binary still need legal review; the model-card/source-code licence alone is not sufficient evidence to redistribute the compiled weight artifact.

References:
- Qualcomm model card: https://huggingface.co/qualcomm/Facial-Attribute-Detection
- Architecture and original Qualcomm model: https://github.com/qualcomm/ai-hub-models/blob/main/src/qai_hub_models/models/face_attrib_net/model.py
- Browser preprocessing, model tensor and output ordering: https://github.com/yakhyo/face-attribute/blob/main/models/onnx_model.py
- BSD-3-Clause code/model repository license: https://github.com/yakhyo/face-attribute/blob/main/LICENSE
- ONNX Runtime Web 1.31.1 browser compatibility and WASM backend: https://www.npmjs.com/package/onnxruntime-web
- ONNX Runtime/Web export and chipset timing caveats: https://aihub.qualcomm.com/models/face_attrib_net

### Smaller alternative — FrameFind

FrameFind is a community ONNX glasses classifier for a 112×112 eye crop (roughly 6.1 MiB). It is worth keeping as a lightweight comparison baseline, but the public material does not provide a well-described, independently adjudicated DV-photo test set or false-positive/false-negative rates by cohort. Its published timing is model-only on Linux x86_64, not browser end-to-end timing.

Decision: benchmark only; do not make its output an automatic production verdict.

Candidate reference: https://github.com/moraxh/FrameFind

### Headwear candidate — LwDETR Objects365 and YOLOS headwear

Two research options are documented:

1. **LwDETR tiny (Objects365)** — Apache-2.0 model card with generic classes including `Hat`, `Glasses`, `Head Phone` and `Mask`. This is a generic object detector, not a specialized portrait/headwear model. Its config uses a 1024-pixel image size, and the public card does not provide DV-photo validation or browser/WASM performance data. It can serve as a permissively licensed baseline for experiments, not a production decision.
   - https://huggingface.co/stevenbucaille/lwdetr_tiny_30e_objects365

2. **YOLOS headwear fine-tune** — a public model card describes classes for face, glasses, hat, mask, headband and head covering, based on YOLOS-small/Fashionpedia. The inspected model card does not declare a model-weights licence, does not describe an independently adjudicated DV-photo validation set and does not provide browser-ready ONNX assets.
   - https://huggingface.co/Genereux-akotenou/yolos-headwear

Decision: LwDETR is a possible research baseline if its full weight files and preprocessing path can be pinned and benchmarked. YOLOS headwear is research-only until the weights licence is explicit. Neither model can decide that religious headwear is disallowed; a detected head covering must be routed to the daily-religious-use/face-visibility/shadow exception review.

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

- **Stage 2 — accessory inference prototype:** implemented on this branch and CI-verified with ONNX Runtime Web/WASM. It is feature-flagged and unknown-only; next step is reference-preprocessing validation, controlled device benchmarks and a consented/adjudicated DV-photo dataset. No automatic PASS/FAIL until the evaluation gates above are met.
- **Stage 3 — headwear and face-occlusion research:** establish weights licence, browser export, model taxonomy and religious-exception UX. Prefer a model with explicit "unknown" handling.
- **Stage 4 — quality calibration:** collect a consented, independently labelled dataset; calibrate blur/lighting/background thresholds and evaluate demographic and device cohorts.
- **Stage 5 — mobile performance:** move expensive inference off the main thread where supported, use resource budgets, sequential model execution and graceful fallback.

## Non-goals

- No cloud upload or server-side inference of personal photos.
- No automatic decision that an applicant is eligible for a visa or that a consular officer will accept the image.
- No auto-retouching, face alteration, background replacement or image generation.
- No production PASS from an unvalidated accessory or quality classifier.
