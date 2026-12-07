# DV Navigator — Google AI Studio migration

The application is hosted on Next.js App Router. The original Google AI Studio React UI, custom SVG component library, bilingual RU/EN content, Telegram WebApp adapter, client-side photo processing, API routes and Supabase migrations are restored from a compressed transport bundle during the Next.js lifecycle.

## Stack
- Next.js App Router, React, TypeScript and Tailwind CSS
- Supabase server-side admin client; secrets remain server-only
- Telegram WebApp initData HMAC verification, Bot API and Stars webhook
- Gemini Vision with OpenRouter fallback; Groq fast chat and Gemini deep chat
- AdsGram server-side reward callback

## Privacy boundaries
- Passport scans are processed in the browser with Canvas and are never sent to an API route.
- Candidate photo bytes are sent only to the transient photo-audit endpoint and are not stored in DB or Storage.
- The public dvn-share-cards bucket accepts only server-generated PNG Story cards without passport or applicant photo data.
- Never put server secrets in NEXT_PUBLIC_* environment variables.

## Required server environment
NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, ADMIN_SETUP_SECRET, GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, ADSGRAM_S2S_SECRET.

Stars checkout remains disabled until bot credentials and the live payment flow have been verified.
