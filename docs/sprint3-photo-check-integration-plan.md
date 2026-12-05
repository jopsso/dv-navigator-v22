# Sprint 3 — Photo Check Sheet integration plan

Branch: feature/fomo-dashboard  
Base: main at b81fa3750fe428ec27248f6f573a7c5ddda0f537  
Scope: isolated /v2 experience and Photo Check integration. Existing routes and the current home remain the default.

## 1. Current repository facts

### Existing photo engine — reuse it, do not duplicate it

- app/photo/page.js contains inspectBrowserPhotoFile(file, onProgress, options) (around line 219) and the existing single-photo orchestration inspectPhoto(file) (around line 727).
- inspectBrowserPhotoFile loads lib/photo-checker.mjs and lib/dv-smart-photo-validator.mjs, decodes the real local image, runs analyzeDvSmartPhoto, and returns technicalReport, visualReport, analysisMode, and a diagnostic note.
- app/photo/page.js also contains the existing JPEG export path exportDvPhoto and delivery helper downloadDvPhoto. The exporter produces a square 600×600 JPEG, iterates JPEG quality until the file is at most PHOTO_MAX_BYTES (240 kB), then reruns the technical/visual audit.
- This analysis runs locally in the browser; it is not a server-side photo-upload API. The new sheet should call the same client-side engine through a shared adapter extracted from the existing Photo Workbench, not upload the image to Supabase or invent a second AI service.
- Findings must be derived from technicalReport.checks and visualReport.checks. Unknown/unavailable checks must be presented as “manual review” rather than fabricated failures or a pass.

### Existing Telegram Stars flow — reuse the server path

- POST /api/telegram/stars/invoice requires TELEGRAM_STARS_ENABLED=true, a bearer Supabase session, a Telegram-authenticated user mapped in telegram_accounts, accepted terms, and an active row in dv_products.
- That route creates a pending dv_payment_orders record and calls Telegram Bot API createInvoiceLink with currency XTR and a single price line.
- QuickPurchasePanel.js already demonstrates the client pattern: call the invoice route, then Telegram.WebApp.openInvoice(invoiceUrl, callback).
- POST /api/telegram/stars/webhook validates x-telegram-bot-api-secret-token; its pre-checkout branch calls validate_dv_stars_precheckout, and its successful_payment branch calls complete_dv_stars_order. The webhook, not the browser callback, is the authoritative record of payment.
- The current dv_plan_catalog has five plans; it has no standalone 149-Star one-photo export plan.
- The older dv_products seed contains photo_pass_7d for 129 Stars with tier photo_pass. Reusing that blindly is unsafe: lib/dv-plans.mjs maps legacy tier photo_pass to solo_season, which can grant broader plan access than a one-photo purchase should grant.

## 2. Safe frontend transfer

1. Keep the existing root app and production home untouched. Add the new experience at /v2; no automatic redirect or rollout to current users.
2. Add a scoped V2 shell that bypasses the legacy NativeShell tabs only for /v2 routes. Existing routes continue to render through the existing shell unchanged.
3. Transfer the onboarding, dashboard, and Photo Check Sheet components into the repository under components/dv/, with a route entry under app/v2/.
4. Keep Tailwind isolated: scope generated utilities under #dv-v2-root, disable Tailwind preflight so it cannot reset existing pages, and load only V2 utilities. Do not run a global Tailwind reset over the production app.
5. Add the scaffold's runtime/dev dependencies and regenerate package-lock.json before considering the branch deployable. Do not edit or delete the current lockfile manually.
6. The repository has no tracked .npmrc; npm is already configured for https://registry.npmjs.org/. The current environment's npm ping fails with DNS EAI_AGAIN, so this is a network/DNS resolution failure, not a bad project registry URL. Retry the standard registry when DNS is available; do not switch to an unknown mirror.

## 3. Photo Check state wiring

1. Extract the browser photo-inspection routine used by app/photo/page.js into a shared client utility with a stable typed result. Both the current Photo Workbench and the V2 sheet call that same utility.
2. State 1 validates MIME/size locally and creates a revocable object URL for preview. No image bytes leave the device.
3. State 2 invokes the real local photo inspection and subscribes to its real progress messages. The scan beam is presentation only. A short minimum transition can prevent UI flicker, but the UI must not imply that analysis is still running after it has completed or fabricate model activity.
4. State 3 maps actual technical/visual report entries to findings. “Unknown” and model-unavailable criteria remain manual-review items. Never hardcode three failures. If there are no warnings, say that the checked dimensions/file parameters passed; do not state that the photo is officially approved.
5. State 4 can show the blurred preview as a paywall teaser, but the actual export must come from the existing exporter after the payment entitlement/credit is confirmed.
6. Local object URLs must be revoked when replacing a photo, closing the sheet, or unmounting.

## 4. Telegram Stars architecture for the 149-Star one-photo export

### Do not reuse the existing photo_pass entitlement

A one-photo purchase must not silently become a solo_season plan. Implement a separate one-use export-credit model.

Proposed additive design:

- Add a dedicated product record photo_export_single_149 (149 XTR) in dv_products.
- Keep the payment linked to the existing dv_payment_orders ledger and existing invoice-creation route, with product-specific server validation.
- Extend the payment completion RPC in an additive migration so successful payment creates exactly one row in a service-role-only dv_photo_export_credits ledger (unique order reference, user ID, one use, paid/available/reserved/consumed state). Do not insert a broad photo_pass entitlement for this purchase.
- Update pre-checkout validation to verify the exact product, XTR currency, exact 149-Star amount, account ownership, order pending status, and that the user is not already entitled to photo export via an active plan/Admin.
- Add an authenticated status/claim endpoint. It must return only the current user's credit and atomically reserve a single unused credit. A second request must not reuse it.
- In Mini App, call the existing invoice route, open the returned URL with Telegram.WebApp.openInvoice, and treat invoiceClosed(status === 'paid') only as a UI signal. Poll the authenticated order/credit status until the webhook/RPC has committed the credit. Cancelled/failed invoices must not create credits.
- After the server confirms the reserved credit, run the existing exportDvPhoto/JPEG audit and deliver the resulting local File through the existing downloadDvPhoto share/download helper. Mark the credit consumed only after a valid audited JPEG has been generated. Handle export failure idempotently so a paid user does not lose the one-time entitlement.
- Admin/full-plan/paid users who already have photo export should not see or be charged the one-shot paywall.

### Telegram Stars event sequence

authenticated Mini App → create invoice → openInvoice → pre_checkout_query → answerPreCheckoutQuery → successful_payment webhook → complete order + issue one-use credit → client confirms credit → local JPEG export → native share/download

The browser must never create entitlements or mark an order paid. Only the server webhook and database RPC do that.

## 5. Photo compliance and truthful copy

- Allowed export work: crop, resize, JPEG encoding, color-space/metadata checks and file-size compression, followed by a fresh audit.
- Do not retouch faces or alter a person's appearance. Do not replace/remove the background or promise a “white-background correction”; the tool should check whether the photographed background is plain white/off-white and report a warning if it is not.
- Use copy such as: “Unlock compliant-format export — crop, 600×600 JPEG, ≤240 KB.” Avoid “guaranteed to pass” / “official validator approved”. The Department of State retains final discretion, and its guidance says not to digitally enhance or alter photos to change appearance.
- The under-240-KB claim must be shown only after the actual output blob has passed the size check.

## 6. Acceptance sequence

1. Complete dependency resolution and lockfile on the standard npm registry.
2. Run production build and current photo/payment smoke tests.
3. Verify current root/home and /photo are unchanged.
4. Verify /v2 onboarding/dashboard with mobile viewports.
5. Verify file selection, actual local analysis, real report mapping, and memory cleanup.
6. Verify invoice creation in a controlled Telegram Stars test configuration; no real charge in local/browser preview.
7. Verify webhook pre-checkout and successful-payment handling against a test bot and test account.
8. Verify a paid credit is single-use, export audit passes, and a real JPEG is delivered.
9. Only then open a PR for review. Do not merge to main or change production as part of this sprint branch preparation.
