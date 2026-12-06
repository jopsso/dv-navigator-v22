# DV Navigator — Tailwind interface system

## Product interface

The primary application entry uses the DV Navigator Readiness Dashboard design supplied in the Sprint 2 UI scaffold, adapted to the production application. The original demonstration has been replaced with real profile persistence, real preparation progress, and the production Photo Check engine.

## Design language

The application entry and onboarding use a dark midnight canvas, white content surfaces, cool blue/cyan/violet accents, restrained borders, rounded cards, and high-contrast text. The layout is mobile-first and adapts to a two-column dashboard on wider screens.

The experience is organized around:

- A short branded splash and a three-step profile setup.
- A readiness overview with a progress ring driven by the five actual preparation stages.
- A five-stage preparation list, where each action opens the existing production section.
- A Photo Lab entry point connected to the real photo-analysis and JPEG-export pipeline.
- Program status, official updates, and quick access to the working sections.

The dashboard is not an eligibility decision. Its percentage represents completion of preparation tasks in the application, not the probability of selection or a government assessment.

## Front-end stack

- Next.js App Router and React.
- Tailwind CSS 3.4.17 with Preflight disabled so it does not reset existing production forms and route-specific controls.
- Framer Motion for short state transitions and progress animation.
- Lucide React for consistent interface icons.
- Manrope for typography, with system fallbacks.
- The shared single-page shell keeps a single scroll surface, Telegram safe-area spacing, a compact return-to-dashboard control on internal routes, and the existing paywall host.

## Source boundaries

SplashOnboarding and ReadinessDashboard own the new entry interface.

The onboarding writes only the selected country of birth, education level, passport-readiness boolean, and completion timestamp to the signed-in user's user_profiles row. It does not collect a passport number or document scan.

PhotoCheckEngine and PhotoCheckSheet remain the production Photo Check implementation. They reuse real image inspection reports, the audited JPEG exporter, Telegram-aware delivery, and the existing paid-credit / entitlement checks. A visual redesign must not replace these with the scaffold's illustrative demo data or mock payment flow.

## Existing application modules

Eligibility, documents, preparation, library, news, assistant, winner center, profile, premium, legal/support, and admin routes remain functional modules. Their route-specific behavior, Supabase integration, access control, and payment logic are retained while their presentation can be migrated to the shared Tailwind system in subsequent UI work.

## Technical constraints

- Keep Supabase authentication, RLS, migrations, audit logic, entitlements, Telegram Stars verification, and official-source checks unchanged during visual cleanup.
- Keep payment flags disabled until the Telegram test checkout and webhook have been verified.
- Keep Tailwind Preflight disabled.
- Preserve reduced-motion and focus-visible accessibility behavior.
- Do not use prototype-only values, hardcoded progress, sample country lists, or simulated analysis in production.
