# DV Navigator — Stage 9 Design Vision

## Product direction

A calm, premium, source-first immigration companion. The interface should feel dependable and modern without resembling a government portal or implying government affiliation. The product prioritizes clarity, evidence, and the next useful action over decoration.

## Design principles

1. **Trust before novelty.** Official-source provenance, verification dates, privacy boundaries, and informational disclaimers remain visible.
2. **Quiet hierarchy.** Strong page titles, readable body copy, generous spacing, restrained green accents, and subtle borders.
3. **Mobile-first TMA.** Preserve Telegram safe areas, a five-destination bottom bar, thumb-sized controls, and optional haptic navigation feedback.
4. **Progressive disclosure.** Keep detailed eligibility logic, source lists, and legal explanations available without overwhelming the first screen.
5. **Accessible motion.** Use short transitions only for feedback; honor `prefers-reduced-motion` and visible keyboard focus.
6. **Preserve behavior.** Redesign must not change eligibility rules, checker outcomes, authentication, payment entitlements, published-news controls, AI quotas, or privacy promises.

## Core tokens

| Token | Value | Purpose |
| --- | --- | --- |
| Ink | `#172820` | Primary text |
| Ink soft | `#30443a` | Secondary headings |
| Muted | `#6d7d72` | Supporting text |
| Forest | `#174b3a` | Primary brand/action |
| Forest 2 | `#236449` | Interactive accent |
| Mint | `#eaf3eb` | Selected/soft surfaces |
| Sand | `#f5f0e5` | Warm highlight |
| Canvas | `#f6f8f5` | App background |
| Surface | `#ffffff` | Cards and forms |
| Border | `#e4eae3` | Quiet separation |
| Success | `#26734b` | Positive state |
| Warning | `#946c2f` | Caution state |
| Danger | `#a64e49` | Error state |

Typography uses the existing Manrope family with the system font stack as fallback. Radius scale: 14 / 20 / 26 px. Motion is short and subtle; no information is communicated by animation alone.

## Screen-by-screen direction

- **Home:** personal next step first, supporting status and recent official updates second.
- **Tools:** six clear entry points, concise descriptions, no unnecessary badges.
- **Eligibility:** retain the existing three-step wizard and explanatory context; strengthen progress, input clarity, and result hierarchy.
- **Photo and documents:** make file boundaries and limitations explicit; keep local-only processing and no-upload assurances prominent.
- **AI assistant:** present source provenance and privacy limits before the composer; visually distinguish questions, answers, and linked sources.
- **News:** preserve editorial verification dates, cycle filters, and direct source links.
- **Profile:** keep account state, access entitlement, and settings distinct and easy to scan.

## Implementation

The Stage 9 visual layer lives in `app/design-system.css`, imported immediately after the baseline `app/globals.css`. Keep new design tokens and overrides here rather than appending to the legacy stylesheet.

## Technical constraints

- Keep the current Next.js App Router, React, plain CSS architecture, and existing class-based components.
- Do not introduce Tailwind or Framer Motion merely for visual parity.
- Keep Telegram WebApp APIs optional so the standard browser fallback continues to work.
- No immigration news is auto-published by this redesign.
- Do not surface payment purchase flows as active unless their provider configuration is explicitly enabled and verified.
