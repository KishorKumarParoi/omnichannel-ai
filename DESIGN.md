# AISOLN Company Landing Page — Design System

This document describes the visual and interaction system used by the company landing page in [`company-landing-page/`](company-landing-page/). Use it as the reference when extending the page or creating matching assets. The detailed logo geometry and export guidance live in [`company-landing-page/DESIGN.md`](company-landing-page/DESIGN.md).

## Product and audience

AISOLN presents itself as an AI native software studio and engineering partner. The page needs to establish technical credibility, make its services easy to scan, show working products, and lead prospective customers toward a project conversation. It serves founders and small to medium businesses considering custom software, AI, or automation.

## Visual direction

The visual language combines cool, quiet surfaces with a confident deep navy canvas. Layouts use clear geometric structure, strong alignment, restrained borders, and purposeful cobalt, mint, and amber accents. Product demos can feel more vivid than the editorial sections, while staying legible and controlled. Avoid generic gradients, dense decoration, and effects that compete with the content.

## Color tokens

The source of truth is `company-landing-page/src/index.css` (`@theme`). Prefer these tokens to new one-off colors.

| Token | Value | Use |
| --- | --- | --- |
| `surface` | `#FFFFFF` | Main light surface and cards |
| `surface-ice` | `#F4F9FD` | Hero and cool-tinted section backgrounds |
| `surface-sky` | `#EDF4FF` | Soft blue supporting surfaces |
| `surface-subtle` | `#E6EFFA` | Quiet fills and selected states |
| `border-subtle` | `#D8E3F0` | Light-surface separators and outlines |
| `navy-deep` | `#06283D` | Primary dark canvas and brand ink |
| `navy-panel` | `#0A3550` | Dark product cards |
| `navy-elevated` | `#104261` | Nested elements on navy panels |
| `border-dark` | `#194D6E` | Borders on dark surfaces |
| `brand` | `#0062FF` | Primary action and cobalt emphasis |
| `brand-hover` | `#0050D4` | Hover state for brand actions |
| `brand-ink` | `#0046BD` | Readable blue text on light surfaces |
| `mint` | `#09DD98` | AI, live, and positive status accents |
| `mint-ink` | `#047857` | Mint-associated text on light surfaces |
| `amber` | `#FFBD59` | Warm secondary highlight |
| `amber-ink` | `#92400E` | Amber-associated text on light surfaces |
| `ink-dark` | `#06283D` | Primary text on light surfaces |
| `text-muted` | `#475569` | Supporting body copy |
| `outline-variant` | `#B6CBE0` | Supporting copy and dividers on navy |

Use white or a verified high-contrast light token for text on navy. Do not rely on bright mint or amber as small text on white; use their darker ink tokens. Preserve visible borders and focus rings across both light and dark surfaces.

## Typography

- **Display and interface:** Poppins, using the project’s `font-display` and `font-sans` tokens.
- **Technical labels:** Geist Mono, via `font-mono`, commonly uppercase with expanded tracking.
- **Headings:** Mid-bold rather than extra-heavy. Use the existing `.heading-1` through `.heading-6` classes for responsive size, line height, and tracking.
- **Body:** Poppins with comfortable line spacing and muted color for secondary explanations.
- **Metadata:** Geist Mono, small, uppercase, and high contrast enough to remain readable.

Headings use balanced wrapping; paragraphs use pretty wrapping. Keep line lengths moderate and break long technical names safely on narrow screens.

## Layout and surfaces

- The page is a single responsive landing page with a shared top navigation and footer.
- Use a centered content container, consistent horizontal gutters, and a clear section rhythm. The hero uses a two-column layout at large widths and stacks on mobile.
- Light editorial sections use white and ice-blue surfaces. Product and technology content can use deep navy panels to create a focused demo area.
- Cards have rounded corners, restrained shadows, and fine borders. Keep nested card surfaces visually distinct without adding unnecessary layers.
- Use the existing section and component patterns before introducing new layout primitives.
- At small widths, collapse columns, allow controls to wrap, retain readable padding, and prevent demo panels from forcing horizontal overflow.

## Page hierarchy

The current order in `company-landing-page/src/App.tsx` is the intended narrative:

1. **Navigation:** Brand, section links, and a compact mobile drawer.
2. **Hero:** Studio promise, rotating capability phrase, primary project CTA, and product or credibility marks.
3. **Capability strip:** A fast summary of what the studio does.
4. **Services:** Clear engineering and AI capabilities, with paths into a relevant contact topic.
5. **Product Lab:** Interactive OmniVoice and Wedding Photo Finder demonstrations.
6. **Studio statement:** A visual pause and memorable brand point of view.
7. **Technology stack:** Categorized technologies and their role in the work.
8. **Approach and applications:** How AISOLN works and where the work applies.
9. **Philosophy and FAQ:** Reinforce the studio’s principles and answer common objections.
10. **Contact:** A focused inquiry form that can carry a selected service topic.
11. **Footer:** Secondary navigation and company details.

Preserve the primary CTA path from hero to contact. Service and product interactions should clarify the user’s interest and make the contact section easier to complete.

## Motion and interaction

Motion should explain change, add a small amount of tactility, or give the page a distinctive branded moment. It must not obstruct reading or interaction.

- **Section reveals:** `RevealSection` in `MotionPrimitives.tsx` uses a short upward fade once an element enters the viewport. Keep content visible when reduced motion is requested.
- **Hero word rotation:** `RotatingText` in the hero cycles capability words with a staggered character slide. Keep the surrounding headline stable and preserve a readable static phrase for reduced motion.
- **Dot grid:** `DotGrid` is a subtle, pointer-responsive WebGL texture behind hero content. Keep it decorative, low contrast, clipped to the hero, and absent under reduced motion. It must never intercept pointer input.
- **Magnetic CTA:** `Magnet` adds a small pointer-following pull around the primary CTA. Keep the displacement modest, maintain the original hit target, and disable it for reduced motion or unsupported input contexts.
- **Spotlight cards:** `SpotlightCard` adds a soft pointer-following highlight to product and technology panels. The effect is supplementary; text and borders must remain readable without it.
- **Controls:** Tabs, dialogs, navigation, and form controls use their existing component behavior, keyboard handling, and visible focus treatment. Provide clear active states and do not make hover the only cue.

Use the project’s reduced-motion preference handling for every nonessential continuous or entrance animation. Keep transitions short and interruptible. Avoid animating layout properties when a transform or opacity communicates the change.

## Components and implementation

- **Framework:** React, TypeScript, and Vite.
- **Styling:** Tailwind CSS 4 theme tokens and utility classes in `src/index.css`.
- **UI primitives:** Base UI and the local shadcn-style components under `src/components/ui/`.
- **Motion:** `motion/react` plus local primitives in `src/components/`.
- **Page composition:** `src/App.tsx` composes sections; section-level content belongs in its own component. Reusable copy and demo data belongs in `src/data/landingData.ts` where practical.
- **Icons and product marks:** Use the existing icon package and `TechLogos.tsx` marks. Keep product identities consistent with the parent AISOLN palette and geometry documented in the logo specification.

Prefer semantic elements, descriptive accessible names, keyboard-operable controls, and explicit focus indicators. Decorative visual effects should be hidden from assistive technology. Keep interactive targets comfortably tappable on mobile.

## Product Lab guidance

The Product Lab is a product demonstration, not a static gallery. Keep channel and scenario selectors understandable, show a coherent sample conversation or workflow, and make each product’s outcome apparent. Use dark panels for demo content with readable metadata, clear message hierarchy, and one obvious action. Keep motion effects behind or around the demo content so they do not reduce scanability.

Product brand accents:

- **AISOLN (Keystone Prism):** standalone three-plane Bauhaus ascending `A` in deep navy (`#06283D`) with a Signal Mint (`#09DD98`) upper-right keystone plane (white + mint on dark/app tiles).
- **OmniVoice.chat (Harmonic Triad):** cobalt-led (`#0062FF`) three-layer concentric orbital acoustic arcs with a Signal Mint (`#09DD98`) inner harmonic arc and center core (white + mint inside `#0062FF` app tiles).
- **Wedding Photo Finder:** mint-led identity with navy viewfinder details.

## Accessibility and responsive behavior

- Respect `prefers-reduced-motion` and provide a complete non-animated experience.
- Keep heading order semantic and ensure section navigation points to valid IDs.
- Maintain strong contrast for body copy, selected tabs, status labels, and focus rings on both surface families.
- Make tabs, menus, dialogs, and forms fully keyboard accessible; do not use color or animation as the sole state indicator.
- Provide meaningful image alternatives when imagery conveys information. Mark purely decorative backgrounds and ornaments as hidden from assistive technology.
- Test narrow screens for overflow, awkward headline breaks, and controls that become difficult to reach.

## Adding or changing a section

1. Follow the page narrative and reuse the existing section spacing, typography, and surface tokens.
2. Keep one primary message and one dominant action per section.
3. Add responsive behavior and accessible states alongside the default state.
4. If motion is added, honor reduced motion and ensure the section remains complete without animation.
5. Update this document when a new reusable visual or interaction pattern becomes part of the system.
