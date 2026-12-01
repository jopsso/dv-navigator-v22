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
- Added a 3×3 spatial background luminance spread derived only from pixels classified as background by the existing person mask.
- Exposes the new eye sharpness signal as **unknown/manual review**, not an automatic pass or rejection. Its scale depends on input resolution, downsampling, camera sharpening and image content.
- Includes synthetic arithmetic fixtures for flat-vs-sharp regions and a broad background luminance gradient.
- No photo bytes, face crops, landmarks or derived measurements are sent to a remote inference service by these changes.
- Existing export eligibility and model-consent behavior remain unchanged.

Synthetic fixtures prove implementation and metric arithmetic only. They do not establish model accuracy, photo acceptance rates, or demographic parity.

## Accessories: licensing gate and model candidates

### Qualcomm FaceAttribNet — not integrated

The Qualcomm model card labels its original model BSD-3-Clause, but its deployment files point to a separate `DEPLOYMENT_MODEL_LICENSE.pdf`. The Qualcomm AI Model Hub License permits limited software-app distribution, but Section 2(c) prohibits use of the licensed software or derivatives for or in connection with listed applications including **migration, asylum and border control management** (and accessing essential private/public services and benefits).

DV Navigator is a consumer-facing helper for people preparing an immigration application. Whether every part of this specific photo-preflight feature falls within that contractual wording is a legal interpretation, not something the engineering team should assume. The conservative decision is therefore **do not integrate, bundle, or ship Qualcomm AI Hub compiled model artifacts unless Qualcomm gives written clarification/permission**. The W8A8 artifact that was prototyped on this branch has been removed from the app and its CI workflows. No Qualcomm model scores are used by Photo Checker.

Sources:
- Qualcomm AI Model Hub License, especially Section 2(c): https://apigwx-aws.qualcomm.com/qsc/public/v1/api/download/software/licenses/ai_model_hub/v1/LICENSE.pdf
- The model-card notice that deployable model files have a separate license: https://huggingface.co/qualcomm/Facial-Attribute-Detection/blob/main/LICENSE
- Qualcomm AI Hub FAQ on model licenses and app deployment: https://workbench.aihub.qualcomm.com/docs/hub/faq.html

### Independent FaceAttribNet export — candidate only

The separate `yakhyo/face-attribute` repository publishes a self-contained ONNX export and states BSD-3-Clause for its code and weights. Its documentation describes a 128×128 RGB face crop and five independent attributes: left/right eye openness, eyeglasses, mask and sunglasses. This is distinct from the Qualcomm AI Hub W8A8 compiled artifact above.

It is a possible future candidate because the repository explicitly publishes a BSD-3-Clause license for its ONNX export/weights. Before use, pin and independently verify the release artifact and license notices; reproduce its reference preprocessing exactly; then test latency/memory on iPhone Safari, Android WebView and desktop. The full ONNX is approximately 41 MB, so mobile download/performance may still make it unsuitable. No classifier should change an automatic verdict until the DV-specific evaluation gates below are met.

References:
- Repository and ONNX export details: https://github.com/yakhyo/face-attribute
- BSD-3-Clause license: https://github.com/yakhyo/face-attribute/blob/main/LICENSE
- Author's model/weights license and size notes: https://yakhyo.github.io/blog/2026/07/face-attribute-detection-faceattribnet/

### FrameFind glasses classifier — candidate only

FrameFind documents a browser-oriented glasses classifier with a 112×112 eye-region input and a roughly 6.11 MiB ONNX model. Its repository code is MIT-licensed, but the model is hosted separately on the project's CDN and the inspected repository does not provide a distinct model-weight license file. **Do not bundle the model until the model-weight license is confirmed by its author.**

Its published benchmark is model-only on Linux x86_64, not a browser end-to-end benchmark on mobile devices. The public material does not provide an independently adjudicated DV-photo dataset or false-positive/false-negative rates by cohort.

References:
- Project and model details: https://github.com/moraxh/FrameFind
- Project MIT license: https://github.com/moraxh/FrameFind/blob/main/LICENSE
- Model/benchmark overview: https://framefind.moraxh.dev/

Decision: retain the eye-glare heuristic and manual accessory checklist. Do not add any accessory classifier until its exact model-weight license is verified and the model passes the evaluation and device gates below.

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

- **Stage 2 — accessory inference:** deferred. Qualcomm AI Hub deployment artifacts are excluded pending written license clarification; independent BSD/MIT model candidates remain research-only until binary licensing, device benchmarks and DV-specific validation are complete.
- **Stage 3 — headwear and face-occlusion research:** establish weights licence, browser export, model taxonomy and religious-exception UX. Prefer a model with explicit "unknown" handling.
- **Stage 4 — quality calibration:** collect a consented, independently labelled dataset; calibrate blur/lighting/background thresholds and evaluate demographic and device cohorts.
- **Stage 5 — mobile performance:** move expensive inference off the main thread where supported, use resource budgets, sequential model execution and graceful fallback.

## Non-goals

- No cloud upload or server-side inference of personal photos.
- No automatic decision that an applicant is eligible for a visa or that a consular officer will accept the image.
- No auto-retouching, face alteration, background replacement or image generation.
- No production PASS from an unvalidated accessory or quality classifier.
