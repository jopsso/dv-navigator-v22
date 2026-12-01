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
| Accessories | Eye-glare heuristic only; glasses/headwear remain manual review | Evaluate a local glasses classifier and a separate headwear detector. Do not treat "not detected" as "not present" |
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

### Glasses candidate — FrameFind

Project documentation describes an eye-region ONNX classifier (112×112 input, approximately 6.1 MiB) with a browser WASM path. Its published timing is model-only on a Linux x86_64 CPU; it is not end-to-end browser timing. The public material does not provide a sufficiently described, independently adjudicated DV-photo test set or false-positive/false-negative rates by cohort.

Decision: treat it as an experimental candidate. Before enabling it in the user-facing verdict:
1. Pin the package/runtime and model asset to immutable versions.
2. Record a SHA-256 checksum and verify it before inference.
3. Verify the model-weight licence and redistribution terms separately from the SDK source licence.
4. Benchmark Safari/iOS, mid-range Android and desktop WASM paths.
5. Evaluate transparent prescription glasses, sunglasses, glare, reflections, eye makeup, shadows, different frames, hair occlusion and varied skin tones.
6. Until validation gates are met, a low score or unavailable model must remain **unknown/manual**, never "no glasses".

Candidate reference: https://github.com/moraxh/FrameFind

### Headwear candidate — YOLOS headwear fine-tune

A public Hugging Face model card describes classes for face, glasses, hat, mask, headband and head covering, based on YOLOS-small and Fashionpedia. The inspected model card does not declare a model licence, does not describe a DV-specific validation set and does not provide an inference-provider deployment.

Decision: research-only. Do not ship its weights or make production verdicts until the licence is clear, an efficient browser-compatible export is reproducible, and the model is evaluated on portraits rather than fashion/product imagery. A detected head covering is not an automatic failure: the DV rules include a narrow daily religious-use exception. The tool must explain the exception and route uncertain cases to manual review.

Candidate reference: https://huggingface.co/Genereux-akotenou/yolos-headwear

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

- **Stage 2 — accessory inference prototype:** add an opt-in, local glasses-model adapter behind a feature gate; no automatic PASS until the evaluation gates above are met.
- **Stage 3 — headwear and face-occlusion research:** establish weights licence, browser export, model taxonomy and religious-exception UX. Prefer a model with explicit "unknown" handling.
- **Stage 4 — quality calibration:** collect a consented, independently labelled dataset; calibrate blur/lighting/background thresholds and evaluate demographic and device cohorts.
- **Stage 5 — mobile performance:** move expensive inference off the main thread where supported, use resource budgets, sequential model execution and graceful fallback.

## Non-goals

- No cloud upload or server-side inference of personal photos.
- No automatic decision that an applicant is eligible for a visa or that a consular officer will accept the image.
- No auto-retouching, face alteration, background replacement or image generation.
- No production PASS from an unvalidated accessory or quality classifier.
