# Stage C — Photo AI quality and fairness validation

## Scope and honest status

Stage C introduces fixed model/runtime versions, SHA-256 verification before model initialization, browser-cache-first model loading, a reduced-resource mode, explicit fallback behavior, a progress indicator, and a consent-gated evaluation report tool.

This change does **not** establish model accuracy, demographic parity, or government acceptance rates. No representative, consented, independently adjudicated photo corpus is included with the code. The synthetic examples in automated tests verify metric arithmetic and safety rules only; they are not evidence of model accuracy.

## Consent and dataset governance

1. Obtain explicit, documented consent from every participant for use of their photo in AI evaluation. Obtain a parent or legal guardian's permission before collecting any photo of a child or infant, and follow applicable law and institutional review requirements.
2. Do not scrape, export, or reuse photos from DV applicants, user accounts, production uploads, support tickets, or other application records without explicit permission for this separate evaluation purpose.
3. Keep the original photo corpus in a restricted evaluation environment with access controls, an owner, a retention period, and a deletion procedure. The application repository and CI artifacts must not contain photographs.
4. Assign pseudonymous case IDs. The report tool accepts annotation metadata and boolean predictions only. It rejects unknown fields, including raw photo URLs, file paths, and embedded image content.
5. Record the exact application engine and each model/runtime version for every run. Freeze the test-set split before tuning thresholds; keep a separate holdout set for final evaluation.
6. Have two trained reviewers independently label each criterion without seeing model output. Resolve disagreements with a third reviewer. Distinguish "not assessable" from "issue absent"; do not silently translate missing labels into a pass.
7. Avoid collecting names, applicant identifiers, document numbers, or other direct identifiers in the evaluation manifest. Demographic cohorts should be optional, minimized, access-controlled, and reported only where sample sizes protect participants.

## Required diversity dimensions

Report each rule separately across these dimensions and important intersections:

- Lighting: even, low light, backlit, uneven light, shadows and clipping.
- Camera: modern and older iPhone/Android devices, webcams, differing sensor and lens quality.
- Skin tone: participant self-reported cohort for evaluation only. Do not infer skin tone from image pixels, and never use absolute skin/face luminance as a pass/fail rule.
- Hair: straight, wavy, curly, coily, tightly textured, shaved, sparse, gray/white and other styles.
- Head coverings: no covering, hats and religious head coverings. Where a covering is permitted and the hairline cannot be measured, the model must return unknown/manual review rather than warning or rejection.
- Age: adults, children and infants, with guardian consent for minors. Do not assume adult face landmarks or expression behavior transfer reliably to infants.
- Face visibility: glasses, lens reflections, glare, partial occlusion, hearing aids, and allowed exceptions.
- Image quality: original camera JPEGs, multiple compression levels, recompressed/social-media images, blur, noise, and other imperfect inputs.

A cohort gap is meaningful only when the groups have comparable gold-label definitions, adequate samples, and sufficient positive and negative examples. Review intersectional groups where feasible; one-dimensional averages can conceal failure modes.

## Metrics and proposed release review

Run the evaluator with:

`npm run evaluate:photo-model -- ./consented-photo-evaluation.json`

For every rule/algorithm it reports TP, FP, FN, TN, positive and negative denominators, false-positive rate (`FP / (FP + TN)`), false-negative rate (`FN / (FN + TP)`), 95% Wilson confidence intervals, gold-label exclusions, unavailable model predictions, and model coverage. Rates are calculated only where both the gold label and model output are available; low coverage is separately visible and should not be hidden by a good error rate.

The default minimum is 100 labeled cases per cohort, including at least 30 positive and 30 negative gold labels for the criterion. A group below these minimums is descriptive only; do not describe its rate as reliable or comparable. Evaluate each criterion separately, because a single aggregate score can hide a weak sub-algorithm.

Proposed internal pilot gate (not a U.S. Department of State rule or published government standard): no adequately sampled cohort should exceed 5% false-positive or false-negative rate, and the largest adequately sampled cohort gap should not exceed 3 percentage points. An under-sampled or failed criterion must remain advisory/unknown and must not be used by itself to block a user's photo. Revisit the proposed thresholds with the evaluation lead after the first properly powered pilot.

## Input format

Use JSON with `schemaVersion: 1`, a dataset version, explicit top-level consent attestations, exact `modelVersions`, and a list of cases. Each case requires a pseudonymous ID, `consent: true`, all cohort dimensions listed by the evaluator, and matching `labels` and `predictions` maps. Gold labels may be `true`, `false`, or `null` (`null` means not assessable); predictions may be `true`, `false`, or `null` (`null` means the model did not produce an output). Do not include photo bytes, image URLs, file paths, names, account IDs, or other direct identifiers.

Example shape (placeholders only, not a real dataset):

```json
{
  "schemaVersion": 1,
  "datasetVersion": "consented-pilot-001",
  "consent": {
    "allParticipantsConsented": true,
    "guardianConsentForMinors": true
  },
  "modelVersions": {
    "tasksVision": "1.2.3",
    "faceLandmarker": "1",
    "hairSegmenter": "1",
    "selfieSegmenter": "1"
  },
  "cases": [
    {
      "id": "case-0001",
      "consent": true,
      "cohorts": {
        "lighting": "backlit",
        "camera": "older-phone",
        "skinToneSelfReported": "deep",
        "hairStyle": "coily",
        "headCovering": "religious-allowed",
        "ageBand": "adult",
        "faceOcclusion": "glasses-glare",
        "jpegQuality": "strong"
      },
      "labels": { "background": true, "eye-glare": false },
      "predictions": { "background": false, "eye-glare": false }
    }
  ]
}
```

## Runtime, offline behavior and privacy

The browser loads exact MediaPipe Tasks Vision `1.2.3`, fixed version-1 model URLs, and verifies SHA-256 before model initialization only after a user explicitly enables the MediaPipe option. If the user declines, MediaPipe is not imported or initialized and only on-device pixel heuristics run; model-dependent criteria remain unknown. Model downloads prefer the browser HTTP cache (`force-cache`) so repeat visits can reuse already cached resources. This is best-effort cache-assisted behavior, not a guarantee that the complete AI pipeline works offline: the JavaScript/WebAssembly runtime and models must already be cached. If the CDN or a model is unavailable, the available pixel heuristics still run and unavailable model-dependent criteria remain unknown. On iPhone/iPad, devices reporting at most four CPU cores, Android devices reporting at most 4 GB of memory, or other devices reporting at most 2 GB of memory, hair/background segmentation is skipped to reduce memory pressure, heat and CPU usage; those checks require manual review.

Synchronous MediaPipe IMAGE-mode inference can block the browser's UI thread. This release reduces peak memory by running segmentation stages sequentially and downscaling pixel analysis, but it does not yet move all inference into a Web Worker. A dedicated worker and device-level timing/heap benchmarks remain follow-up engineering work before describing this as a fully optimized mobile inference pipeline.

Photo bytes remain in the browser during Photo Checker analysis and are not uploaded to DV Navigator servers for analysis. The browser still makes network requests to download the runtime and model files. CDN/model hosts can observe normal request metadata such as IP address and browser information. MediaPipe's SDK privacy notice states that performance and API usage metrics may be sent to Google; the input image itself is processed on-device and is not sent to Google. The Photo Checker requires a separate explicit user opt-in before importing or running MediaPipe, and offers a pixel-only alternative when the user declines. The user-facing UI and privacy policy disclose both facts.
