# DV Smart Photo Checker — quality and release program

Last reviewed: 2026-12-02  
Rule snapshot: `DV-ENTRY-PHOTO-2026-12-02`

## Scope of this release

This work improves the existing upload, local analysis, crop editor, final JPEG audit, family export, and mobile browser workload. It does **not** add a live camera capture flow or camera permission prompts.

The tool prepares and audits an image. It does not decide whether the Department of State will accept it.

## Official DV-entry rule snapshot

The app pins a dated snapshot of the currently published rules and links users to the primary sources:

- [U.S. Department of State — Photo Requirements](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html)
- [Photo Composition Template](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html)
- [Digital Image Requirements](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/digital-image-requirements.html)
- [Photo Frequently Asked Questions](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/frequently-asked-questions.html)

The current DV-entry snapshot records: JPEG; exactly 600 × 600 pixels; at most 240 kB; compression ratio no more than 20:1; 24-bit color in sRGB; head height 50–69%; eye height 56–69% from the bottom edge; and a photo taken within six months that reflects the applicant's current appearance.

The composition helper targets a 60% head height and eye line 38% from the top as editing targets inside the published ranges. These are crop targets, not additional government rules. The head-height result remains unknown when the hairline is estimated or inferred only from a person silhouette.

The snapshot date means the pages were checked on that date; it does not claim that the Department published or revised the rules on that date. When the official pages change, update the snapshot version, dates, tests, and user-facing references together.

## Processing and mobile performance

- The original decoded image remains the source for the preview and crop/export operation.
- When its longest edge exceeds 2,400 pixels, local AI inference receives a temporary downscaled canvas copy. The original image is not resized in place, and the generated JPEG still uses the selected crop from the original.
- The temporary analysis canvas is released after inference.
- File metadata checks always use the original byte count and original decoded dimensions.
- Family processing remains sequential to avoid running multiple large model workloads at once.
- MediaPipe remains opt-in. If it is declined or unavailable, affected checks remain unknown/manual review instead of being silently treated as passed.
- Browser automation and device emulation are regression checks, not evidence of physical-device performance on every iPhone or Android model. Actual device timing and memory benchmarking remains a separate validation activity.

## Crop and image-editing boundary

The editor may crop, position, and encode the supplied image. It must not synthesize or replace the background, reshape facial features, change skin/hair/eye appearance, remove objects through generative fill, retouch, or otherwise change how the applicant looks. A crop that cannot safely preserve the face and required composition must be flagged for manual review rather than "fixed" with image synthesis.

The final audit analyzes the actual encoded JPEG again. Its composition measurements must be derived from the decoded final JPEG, not copied from the original-image analysis. When the hair mask and eye-line anchors disagree, the crop favors eye geometry and surfaces a manual-review warning.

## Model evaluation and the test corpus

There are three distinct evidence sources, and they must not be conflated:

1. **Official photo examples** are a limited regression corpus for specific visible cases such as background, shadows, pose, lighting, and head position. They are not a representative DV entry dataset and do not establish a real-world acceptance rate.
2. **Synthetic smoke fixtures** test the confusion-matrix calculations and validation logic only. Their numbers are not model-performance evidence.
3. **A future consented, human-labelled evaluation corpus** may be used to estimate model performance. No such representative corpus is assumed to exist until its provenance, consent, annotation procedure, and coverage have been reviewed.

The evaluation report includes sample size, model coverage, precision, recall/sensitivity, specificity, balanced accuracy, false-positive and false-negative rates, and 95% Wilson intervals. Default minimums are 100 eligible cases, at least 30 positive labels, and at least 30 negative labels for each overall or cohort result.

The report's `calibrationReadiness.ready` flag means that the configured numeric minimums are met across overall and cohort groups. It only permits a documented human review. It never tunes, enables, or changes production thresholds automatically. Until the sample minimums are met, group rates are descriptive only.

### Consent and data minimization for any future real corpus

- Obtain explicit consent from every adult participant and guardian consent for minors.
- Keep original photo bytes outside the evaluation dataset and outside the repository.
- Store only pseudonymous case IDs, annotation labels, explicitly supplied cohort metadata, predictions, and model-version identifiers.
- Do not infer ethnicity, skin tone, age, or other cohort attributes from a face. A self-reported skin-tone cohort is optional and must be explicitly provided; otherwise use the dataset's documented not-reported value.
- Do not place names, file paths, photo URLs, EXIF dumps, or other identifying metadata in the dataset.
- Document who labelled each case, how disagreements were resolved, and which rule/source version was used.

## Release gates

A Photo Checker change is not ready for production until:

- unit/smoke checks cover file signatures, file-size and compression boundaries, unknown model outputs, crop boundaries, official geometry bands, and final-output re-analysis;
- official example tests keep both acceptable controls and known negative controls, with explicit handling of unavailable upstream assets;
- Chromium E2E covers upload, preview/crop geometry, result hierarchy, and family access gating;
- the production build passes the full repository smoke suite;
- a single Preview for the exact release SHA reaches READY and has no new runtime errors;
- the same SHA is merged, and its automatic Production deployment reaches READY.

No camera feature, production model threshold, payment logic, or server-side photo upload is part of this release.
