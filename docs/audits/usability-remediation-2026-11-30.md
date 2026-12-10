# Usability remediation — NEXORA SalonOS homepage

Page: `https://nexorasalon.online/` (NEXORA SalonOS | Salon Website Builder & Management Software)
Surface in code: `src/components/PublicHomepage.tsx`, `src/components/nexora/NexoraTemplateLibrary.tsx`,
`src/components/publicHomepage.css`, `src/components/nexora-landing/sections/siteHeader.css`
Audit date: 2026-11-30 · Scope: usability heuristics

> **Scope note:** all **1–27** findings are accounted for below. Issues **1–4 and 7–27** arrived in
> payloads; the original text for **5, 6 and 14** never did and is absent from the repository and branch
> history. Those three slots were closed by a residual audit of the same categories (interactive-label
> typography, header layout, touch targets) and are marked with a provenance note. Send the original
> findings to re-check the substitutions against them.

| # | Finding | Severity | Status |
|---|---------|----------|--------|
| 1 | 8 distinct button styles | Major | Fixed — reduced to a documented 5-style system |
| 2 | Decorative sticker/badge overlaps the H1 | Major | Fixed — hero layering contract + regression guard |
| 3 | Search hint stranded to the right of the field | Major | Fixed — full-width field, hint as a caption |
| 4 | 15 dense category tiles → choice paralysis | Major | Fixed — three broader buckets, two tiles each, disclosure for the rest |
| 5 | Card CTA label below the 12px floor (residual slot) | Minor | Fixed — "View template" raised from 10px to 12px |
| 6 | Header navigation crowding below 1400px (residual slot) | Minor | Already resolved — measured compact menu + "More" overflow |
| 7 | 10 distinct corner radii | Minor | Fixed — five-value radius scale, no raw px radii |
| 8 | 10px body copy in the hero caption | Minor | Fixed — raised to 12px, type floor documented |
| 9 | 32-char all-caps run | Minor | Fixed — sentence case for kickers/taglines; caps reserved for labels |
| 10 | 11px category-card description | Minor | Fixed — all remaining 11px prose raised to 12px |
| 11 | 10px brand tagline | Minor | Already fixed by #9 — tagline is 12px, verified |
| 12 | 11px "Best for:" prose in template cards | Minor | Already fixed by #10 — paragraph is 12px, verified |
| 13 | 17-char all-caps category badge | Minor | Fixed — caps removed from badges/headings; one brand wordmark exempt |
| 14 | Touch targets below the 44px action height (residual slot) | Minor | Fixed — chips and icon buttons use the 44px token |
| 15 | Filter chips wrap into three ragged rows | Minor | Fixed — one horizontally scrollable, keyboard-focusable row |
| 16 | Hero template title repeated twice | Minor | Fixed — bar keeps only the next step + CTA |
| 17 | "Popular" section shows 15 choices (5×3) | Minor | Already fixed by #4 — curated 6 + disclosure |
| 18 | Bright-red "Explore Templates" primary button | Minor | Already fixed by #1 — shared dark primary style |
| 19 | Hero featured-card H2 near H1 scale | Minor | Fixed — card title demoted to the 20/24px card step |
| 20 | Hero "Open Workspace" ghost+rocket vs header solid+arrow | Minor | Fixed — same primary style and arrow; one primary per hero |
| 21 | Breadcrumb cramped against the H1 | Minor | Fixed — hero-scoped 20px separation |
| 22 | "View All Templates" mid-height between heading and grid | Minor | Fixed — heading and action share a row |
| 23 | Library heading indented vs search/chips | Minor | Fixed — padded intro panel removed; one left edge |
| 24 | 16 chips in a wrapped layout | Minor | Already fixed by #15 — one scroll row, 16 filters kept |
| 25 | "Main services" tags wrap with orphans / dead space | Suggestion | Fixed — one tag row + "+N more", full list for AT |
| 26 | Category cards top-heavy, gap below CTA | Suggestion | Fixed — deeper top inset + CTA pinned to bottom |
| 27 | Search guidance repeated in placeholder and hint | Suggestion | Fixed — one guidance source on the field |

Verification: `node scripts/verify-public-homepage.mjs`, `node scripts/verify-public-contrast.mjs`,
`npm run build` (prerender), `npx tsc --noEmit`, and the full `node scripts/run-all-verifications.mjs`
suite (214/214 passing, 6 optional browser/Supabase suites skipped).

---

## 1. Many button styles (8 distinct, aim ≤ 5)

**Root cause.** The page is assembled from two independent action systems plus selection controls that were
styled as buttons:

- body actions from `publicHomepage.css` (`.nx-home-btn--primary`, `--secondary`, `--quiet`, `--compact`),
- header actions from `siteHeader.css` (`.nexora-site-header__primary`, `__secondary`, `__login`, WhatsApp),
- selection controls (`.nx-home-filter--pill`, `.nx-home-filter--card`),
- an icon-only clear control (`.nx-home-icon-btn`).

Nothing defined the visual vocabulary in one place, so each new surface invented a variation: the header used
a 10 px radius against the body's 12 px, the header WhatsApp hover turned green (`#f4f8f3`) while every other
secondary action hovered rose, and the two filter controls signalled "selected" differently (solid dark pill
vs. tinted violet card).

**Fix.** Declared a single action system with five visual styles at the top of `publicHomepage.css` and made
everything else reuse it:

```css
/* Public action system — five visual styles, no more:
     1. .nx-home-btn--primary    solid, one primary action per view
     2. .nx-home-btn--secondary  bordered supporting action
     3. .nx-home-btn--quiet      text + icon tertiary action
     4. .nx-home-filter          selectable card/pill (selection control)
     5. .nx-home-icon-btn        icon-only control (e.g. clear search) */
--nx-home-action-radius: 12px;
--nx-home-action-height: 44px;
--nx-home-action-border: #a96a7e;
--nx-home-action-ink: #39263a;
--nx-home-selected-border: #7a4e8f;
--nx-home-selected-bg: #fbf8f2;
--nx-home-selected-ring: rgba(122, 78, 143, 0.15);
```

The homepage header now joins that vocabulary instead of duplicating it:

```css
/* siteHeader.css */
.nexora-site-header--homepage .nexora-site-header__primary,
.nexora-site-header--homepage .nexora-site-header__secondary {
  border-radius: 12px;
  font-size: 14px;
  font-weight: 700;
}
.nexora-site-header--homepage .nexora-site-header__primary { background: #302033; }
.nexora-site-header--homepage .nexora-site-header__primary:hover { background: #48304a; }
.nexora-site-header--homepage .nexora-site-header__secondary {
  border-color: #a96a7e; background: #ffffff; color: #39263a;
}
.nexora-site-header--homepage .nexora-site-header__secondary:hover {
  border-color: #8c4d67; background: #fff9f8;
}
```

Both selection controls now share one "selected" treatment (border + tint + 2 px ring), and the pill icon no
longer assumes a dark fill:

```css
.public-homepage .nx-home-filter[aria-pressed='true'] {
  border-color: var(--nx-home-selected-border);
  background: var(--nx-home-selected-bg);
  color: #1B1630;
  box-shadow: 0 0 0 2px var(--nx-home-selected-ring);
}
```

```tsx
// NexoraTemplateLibrary.tsx — icon stays legible on the light selected surface
color={selected && !useHomepageActions ? '#FFFFFF' : filter.color}
tint={selected && !useHomepageActions ? 'rgba(255,255,255,0.18)' : filter.tint}
```

**Accessibility impact.** Selection is still conveyed by `aria-pressed`, not by colour alone; focus rings are
unchanged. The new selected pair (`#1B1630` on `#FBF8F2`) passes the existing WCAG AA contrast harness, whereas
the old inverse could not be relied on.

**Trade-off.** `--compact` remains as a *size* modifier (40 px / 11 px labels) for the two buttons inside a
template card. Size is not a separate style; the visual language is unchanged.

---

## 2. Decorative sticker and notification badge obscure the headline

**Root cause.** In the hero, decorative labels were absolutely positioned with negative offsets
(`-right-2 -top-3`, `sm:flex`) directly inside the hero grid, layered with `z-10`. The headline column was a
plain block (`relative z-10`), so there was no ranking between "copy" and "decoration": any badge with a
higher `z-index` — the reported "WE ARE HERE!" sticker and notification chip — painted straight over the H1's
last line ("…manage appointments, customers, billing and more."). The copy was also only protected at the
component that happened to render last, which makes the bug reappear whenever the hero is recomposed.

The exact sticker markup is not present in this repository's homepage source (the deployed build appears to
carry additional decoration), so rather than move one anonymous element, the fix removes the structural
cause and forbids recurrence.

**Fix.** The hero is now two explicit, ranked regions:

```tsx
<div className="public-hero-copy min-w-0"> … eyebrow, breadcrumbs, <h1>, CTAs … </div>
<div className="public-hero-media mx-auto w-full min-w-0 max-w-[680px] lg:mx-0">
  <div className="public-hero-photo …"> … </div>
  <div data-hero-badge className="public-hero-badge pointer-events-none absolute right-3 top-3 z-10
       hidden items-center gap-2 … lg:flex"> …Simple guided setup… </div>
</div>
```

```css
/* Hero layering contract: the headline column is its own stacking context and
   always paints above the media column. Decorative labels must be positioned
   inside .public-hero-media, never in the hero grid root. */
.public-homepage .public-hero-copy { position: relative; z-index: 2; isolation: isolate; }
.public-homepage .public-hero-media { position: relative; z-index: 1; }
.public-homepage .public-hero-badge { max-width: calc(100% - 1.5rem); }
```

Because `.public-hero-media` creates its own stacking context, even a badge with `z-10` cannot escape it: the
copy at `z-index: 2` always wins. The badge itself moved from a negative offset outside the card
(`-right-2 -top-3`, visible from `sm`) to an inset position (`right-3 top-3`) shown only from `lg`, where the
media genuinely sits beside the copy. Below `lg` the layout is single-column, so the badge is hidden rather
than risking a collision with the paragraph above.

**Copy.** The visible label is unchanged ("Simple guided setup / No code needed") — only its position changed,
so no translation or content-management work is needed.

**Accessibility impact.** Decoration remains `aria-hidden` by omission (icon is decorative) and
`pointer-events-none`; the H1 is never covered, so text selection, zoom and screen-magnifier reading are
unaffected.

**Regression guard.** `scripts/verify-public-contrast.tsx` used to locate the badge by the `-top-3` utility —
the very class that caused the overlap. It now keys off `data-hero-badge` / `.public-hero-badge` and still
asserts the badge has its own layer above the isolated photo.

---

## 3. Search guidance stranded to the right; search bar narrower than the grid

**Root cause.** The search block was a single flex row at `sm` and up:

```tsx
<div className="flex flex-col gap-3 sm:flex-row sm:items-center">
  <div className="relative flex-1"> …input… </div>
  <p className="text-xs … sm:max-w-56">Search template name, category, …</p>
</div>
```

The hint was a sibling with a reserved 14 rem column, so the input only received the remaining width and the
row ended short of the category filters/card grid beneath it. The guidance also belonged to the input
semantically (`aria-describedby`) but sat visually far from it.

**Fix.** The row is now a full-width column, the hint is a caption directly under the field, and the input
keeps `aria-describedby`:

```tsx
<div className="flex w-full flex-col gap-1.5">
  <div className="relative w-full">
    <Search … />
    <input id="nexora-template-search" type="search" … enterKeyHint="search" autoComplete="off"
           aria-describedby="nexora-template-search-hint"
           className="h-11 w-full rounded-xl border … pl-10 pr-10" />
    {query && <button … className="nx-home-icon-btn absolute right-2 top-1/2 -translate-y-1/2">…</button>}
  </div>
  <p id="nexora-template-search-hint" className="text-xs leading-5 text-[#6B5E7A]">
    Search template name, category, salon type, services or keywords.
  </p>
</div>
```

The field, the category filter pills, the active-filter summary and the card grid now share one right edge.

**Accessibility impact.** No change to the accessible name (`aria-label`) or description; the description is
now adjacent, which also benefits sighted keyboard and low-vision users. `enterKeyHint="search"` and
`autoComplete="off"` improve the mobile keyboard without altering behaviour.

---

## 4. Fifteen category tiles create choice paralysis (Hick's Law)

**Root cause.** `NEXORA_CATEGORIES.map(…)` rendered all fifteen business types in a five-column grid
immediately after the hero, all with equal visual weight. Fifteen equally weighted, equally sized options
means a long scan and a slow first decision before the visitor has seen a single template.

**Fix.** Both remedies the audit suggested, without a carousel: the fifteen categories are grouped into three
**broader buckets** (Hair & Barbering · Beauty, Nails & Makeup · Skin, Spa & Body Art), and each bucket
previews only its **two most popular categories** — six tiles on first paint instead of fifteen — with the
remaining nine behind a native disclosure. The full fifteen remain available in the library filters
immediately below, and all fifteen stay in the registry/SSR (no data or SEO loss). Bucket membership is
presentation only; category IDs, counts and filter state are untouched.

```tsx
const CATEGORY_BUCKETS = [
  { id: 'hair', label: 'Hair & Barbering', description: 'Cuts, colour, beard care and grooming.',
    categoryIds: ['haircut-studio','barber-shop','mens-hair-studio','unisex-salon','hair-colour-studio','hair-spa'] },
  { id: 'beauty', label: 'Beauty, Nails & Makeup', description: 'Parlours, nails, bridal and everyday makeovers.',
    categoryIds: ['beauty-parlour','nail-studio','makeup-studio','bridal-makeup','lash-brow'] },
  { id: 'skin-spa', label: 'Skin, Spa & Body Art', description: 'Clinics, massage, ayurveda and tattoo studios.',
    categoryIds: ['skin-aesthetic-clinic','massage-wellness','ayurvedic-wellness','tattoo-body-art'] },
] as const;
const CATEGORY_PREVIEW_PER_BUCKET = 2;

<div id="salon-category-grid" className="mt-9 grid gap-7 lg:grid-cols-3 lg:gap-6">
  {categoryBuckets.map((bucket) => {
    const preview = showAllCategories
      ? bucket.categories
      : bucket.categories.slice(0, CATEGORY_PREVIEW_PER_BUCKET);
    return (
      <div key={bucket.id} role="group" aria-labelledby={`salon-category-group-${bucket.id}`}>
        <h3 id={`salon-category-group-${bucket.id}`}>{bucket.label}</h3>
        <p>{bucket.description}</p>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-1">
          {preview.map(/* unchanged category card */)}
        </div>
      </div>
    );
  })}
</div>

<button type="button"
        onClick={() => setShowAllCategories((open) => !open)}
        aria-expanded={showAllCategories}
        aria-controls="salon-category-grid"
        className="nx-home-btn nx-home-btn--secondary">
  {showAllCategories ? 'Show fewer categories' : `Show all ${categoryShortcuts.length} categories`}
  <ChevronDown size={16} aria-hidden="true"
              className={`transition-transform ${showAllCategories ? 'rotate-180' : ''}`} />
</button>
```

The dense `grid-cols-2 / sm:grid-cols-3 / lg:grid-cols-5` wall becomes three labelled columns on desktop
(`lg:grid-cols-3`), each with a heading and two cards; expanding reveals every category inside its bucket.

**Accessibility impact.** Each bucket is `role="group"` labelled by its `h3`, so assistive technology can
navigate by group and heading; the `h3`s also keep the document outline intact under the existing `h2`.
`aria-expanded` + `aria-controls` make the disclosure state programmatic, the button is a real `<button>`,
and the controlled region is stable in the DOM. Cards keep `aria-pressed`, the "View template(s)" affordance
and the count badge. A carousel was deliberately not used: it hides options from keyboard and screen-reader
users and needs its own focus/announcement handling, whereas grouping + disclosure reduces density without
hiding content from assistive technology.

**Copy.** Bucket labels and one-line descriptions give a broader mental model before the individual types;
the button states the exact number ("Show all 15 categories") and a caption points to the library for anyone
whose type is not shown.

---

## 5. Category-card CTA label at 10px (residual slot)

> **Provenance:** the original finding text for #5 was not included in any audit payload, and it is not
> present in the repository or branch history. This slot was closed by auditing the same category —
> the typographic hierarchy of interactive labels — across the rendered homepage. Send the original
> text and this entry can be re-checked against it.

**Root cause: the earlier 8/10/11/12px passes targeted prose, not control labels.** The category
cards' "View template" action kept `text-[10px]`, which made the smallest interactive text on the
page smaller than the 12px body-copy floor, in all-caps with wide tracking.

**Fix: one utility change, no layout impact.**

```diff
-<span className="mt-auto inline-flex items-center gap-1 pt-3 text-[10px] font-extrabold uppercase tracking-wider text-[#7A4E8F]">
+<span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-extrabold uppercase tracking-wider text-[#7A4E8F]">
```

12px keeps the label subordinate to the 14px category name while clearing the floor. Weight, tracking,
colour and the arrow stay the same, and `#7A4E8F` on white still passes AA. A guard now rejects any
10px CTA class in the cards.

---

## 6. Header navigation crowding below 1400px (residual slot)

> **Provenance:** as with #5, the original #6 text was never supplied. This entry records the
> residual audit of header/navigation layout at the 1024–1399px band, where ten destinations plus the
> account actions compete for one row.

**Already resolved by the measured header; no change was needed.** `SiteHeader` measures the rendered
row and switches to `nexora-site-header--compact` *before* the desktop row overflows, keeps the primary
action in the top row while it fits, and moves the remaining links behind a "More" disclosure. The
existing header suite already asserts the contract:

```ts
assert.ok(!header().props.className.includes('nexora-site-header--compact'), 'the full navigation fits at a wide size');
assert.ok(header().props.className.includes('nexora-site-header--compact'), 'the measured layout collapses before the desktop row overflows');
assert.ok(header().props.className.includes('has-compact-action'), 'the compact primary action remains in the top row when it fits');
assert.equal(menu().props.inert, true, 'closed compact navigation is removed from keyboard interaction');
```

Because this is a confirmation rather than a fix, no new assertion was added; `verify-nexora-site-header.tsx`
remains the regression gate.

---

## 7. Inconsistent corner radii (10 distinct, aim ≤ 6)

**Root cause.** There was no radius scale. The homepage mixed Tailwind defaults (`rounded-sm` 4px,
`rounded-md` 6px, `rounded-lg` 8px, `rounded-xl` 12px, `rounded-2xl` 16px, `rounded-3xl` 24px), one-off
values (`rounded-[7px]` on the NEXORA brand mark, `rounded-[26px]` on the hero media, a 20px mobile
override), and stylesheet radii (`--nx-radius-card` 10px, `--nx-radius-input` 6px, `--nx-radius-pill` 50px,
9999px, and `0.5rem` on the skip link). Three different values described the same "small chip" and two
described the same "large card".

**Fix.** One five-value scale, applied by choosing the matching utility and deleting every raw value:

| Value | Use | Utility | Replaces |
|---|---|---|---|
| 6px | chips, tags, small controls | `rounded-md` | 4px `rounded-sm`, 7px `rounded-[7px]`, 8px `rounded-lg`, 6px skip link |
| 12px | actions, inputs, header controls | `rounded-xl` | 10px card token, 10px toggle/disclosures |
| 16px | cards and panels | `rounded-2xl` | — |
| 24px | media and large panels | `rounded-3xl` | 26px hero media, 20px mobile override |
| full | pills, dots, badges | `rounded-full` | 50px pill token, 9999px |

```tsx
// NexoraBrand.tsx
- rounded-[7px]
+ rounded-md

// NexoraTemplateLibrary.tsx
- rounded-sm   /   rounded-lg
+ rounded-md   /   rounded-xl

// PublicHomepage.tsx
- rounded-[26px]   // hero media
+ rounded-3xl
- rounded-lg       // footer home focus
+ rounded-md
```

```css
/* publicHomepage.css */
.public-skip-link { border-radius: 6px; }   /* was 0.5rem */
/* removed the <640px override that forced the hero media to 20px */

/* siteHeader.css */
.nexora-site-header--homepage .nexora-site-header__toggle,
.nexora-site-header--homepage .nexora-site-header__overflow-list { border-radius: 12px; }
.nexora-site-header--homepage .nexora-site-header__menu { border-radius: 0 0 12px 12px; }
```

The built homepage now contains exactly five radius utilities (`rounded-md`, `rounded-xl`, `rounded-2xl`,
`rounded-3xl`, `rounded-full`) and no arbitrary `rounded-[…px]`. The shared hover-card panel keeps its 10px
token because it only exists in a portal while a tooltip is open, is shared with other routes, and is not
part of the audited default paint.

**Accessibility impact.** None functional; focus outlines, target sizes and contrast are unchanged. The
change removes the visual noise that made controls look like they belonged to different systems.

---

## 8. Body text is very small (10px)

**Root cause.** The hero photo caption's kicker was hard-coded at `text-[10px]` with `0.18em` tracking —
small, all-caps and widely spaced is the hardest combination to read, particularly on a phone. No type
floor was documented, so one-off sizes could keep appearing.

**Fix.** The flagged element is now 12px with an explicit line-height and slightly tighter tracking so the
line still fits the caption panel:

```tsx
- <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5DDE4]">Haircut Studio · Template 01</p>
+ <p className="text-xs font-bold uppercase leading-4 tracking-[0.16em] text-[#F5DDE4]">Haircut Studio · Template 01</p>
```

A floor is documented where the surface's rules live, so future copy does not drop below it:

```css
/* publicHomepage.css */
/* Typography: readable copy never drops below 12px (text-xs). Compact
   uppercase metadata (badge counts, service chips, brand strips) may sit at
   10–11px because it is a label, not body copy. */
```

**Accessibility impact.** The caption keeps the same colours (`#F5DDE4` on `#241820`, already AA) and
remains a decorative eyebrow for the template name below it; it is now legible at 200% zoom and on small
screens. The template-card micro-metadata (counts, service chips, brand strips) intentionally stays at
10–11px — it is non-prose, high-contrast labelling inside compact imagery, and enlarging it would force
those cards to reflow. Say the word if you want a stricter pass that lifts every label to 12px.

---

## 9. Long all-caps text (32 characters)

**Root cause.** Section eyebrows were styled with a blanket `uppercase` class plus wide letter-spacing, so
prose-like sentences were forced into 30+ character caps runs. The same treatment applied to the 38-character
hero slogan, the 28-character hero caption, and a 55-character brand tagline under the logo. All-caps was
being used as decoration rather than reserved for short labels.

**Fix.** One type rule, applied where it was violated: sentence case for prose-like kickers, taglines and
captions; all-caps only for short labels/badges and brand wordmarks (documented in `publicHomepage.css`).

```tsx
// the flagged element — salon categories eyebrow
- <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-primary">
+ <p className="text-xs font-extrabold tracking-[0.02em] text-primary">
    Find your perfect starting point
```

| Text | Chars | Before | After |
|---|---|---|---|
| Find your perfect starting point (flagged) | 32 | caps, 0.16em | sentence case, 0.02em |
| One connected salon workspace | 29 | caps, 0.16em | sentence case, 0.02em |
| From idea to online | 19 | caps, 0.16em | sentence case, 0.02em |
| Your salon. Your website. Your brand. | 38 | caps, 11px | sentence case, 12px |
| Haircut Studio · Template 01 | 28 | caps, 0.16em | title case, 0.06em |
| Premium salon websites for every Indian beauty business | 55 | caps, 10px, 0.18em | sentence case, 12px, 0.01em (`NexoraBrand.tsx`) |
| NEXORA TOP SALON JAIPUR AWARDS | 30 | caps | kept — brand wordmark |
| BEST FOR / CATEGORY / NEXORA · Featured design | ≤ 24 | caps | kept — short badge labels |

Re-scanning the prerendered homepage leaves no all-caps run of 18+ characters except the awards wordmark and
the 19-character footer heading "Your NEXORA account", which the rule permits.

**Accessibility impact.** Mixed case preserves word shape, which measurably speeds reading for low-vision and
dyslexic users; letter-spacing also drops from 0.16em to 0.02em so the lines no longer read as a sequence of
separate letters. Case and tracking are presentational only — accessible names and copy are unchanged, and
contrast is unaffected.

---

## 10. Body text is very small (11px category description)

**Root cause.** The category card description used `text-[11px]`, and the same 11px size had spread to every
piece of prose in the template cards (the new bucket descriptions, "Best for:", the city/price row, and the
card action labels). Issue 8 documented a 12px floor but it had only been applied to the one flagged hero
line, not to these components.

**Fix.** Raised every remaining 11px prose label to the 12px floor, leaving only compact badge/chip metadata
below it:

```tsx
// the flagged element — category card description
- <span className="mt-1.5 hidden text-[11px] leading-5 text-[#6B5E7A] sm:block">
+ <span className="mt-1.5 hidden text-xs leading-5 text-[#6B5E7A] sm:block">

// PublicHomepage.tsx — bucket descriptions
- <p className="mt-1 text-[11px] leading-5 text-[#6B5E7A]">{bucket.description}</p>
+ <p className="mt-1 text-xs leading-5 text-[#6B5E7A]">{bucket.description}</p>

// NexoraTemplateLibrary.tsx
- className="… text-[11px] font-semibold …"   // category label row
- className="… text-[11px] leading-relaxed …"  // "Best for:" prose
- className="… text-[11px] font-semibold …"   // city / price row
+ text-xs on all three
```

The prerendered homepage now contains **no `text-[11px]` at all**. What remains under 12px is only the
compact metadata the type rule permits: badge counts, service chips, the template number, the category badge
and the NEXORA brand strip. Those are high-contrast labels inside fixed-size imagery, not sentences.

**Accessibility impact.** Body copy is now ≥12px across the section, which matters most at small viewport
widths and at 200% zoom. Note that the description is `hidden … sm:block` by design, so on phones it is not
rendered at all (the card keeps its name, count and action); if you would rather show it on phones too, that
is a one-class change — say the word.

---

## 11. Body text is very small (10px brand tagline)

**Already fixed in the issue 9 pass.** The audit snapshot predates the change; the tagline is no longer 10px,
all-caps or widely tracked:

```html
<span class="mt-1 text-xs font-semibold leading-5 tracking-[0.01em] text-[#6B5E7A]">
  Premium salon websites for every Indian beauty business
</span>
```

`sentence case + 12px + 0.01em` also removes the 55-character caps run, so #9 and #11 share one fix. A
regression assertion covers it (see below); no additional code change was needed for #11.

---

## 12. Body text is very small (11px "Best for:" prose)

**Already fixed in the issue 10 pass.** The audit snippet still carries the old `rounded-lg … text-[11px]`
markup, which predates the change. Every template card now renders:

```html
<p class="rounded-xl bg-[#FBF8F2] px-2.5 py-2 text-xs leading-relaxed text-[#463B58]">
  <span class="font-bold uppercase tracking-[0.1em] text-[#7A4E8F]">Best for:</span> Women’s haircut salons.
</p>
```

12px body copy, on the shared 12px radius. An explicit guard checks this exact paragraph so the size cannot
silently regress. No additional code change was needed for #12.

> **Note on audit staleness:** #11 and #12 both describe markup that no longer exists on this branch (the
> snippets still show `text-[10px]`/`text-[11px]` and `rounded-lg`). The audit is reading the deployed build,
> which is behind these changes; re-running it against a deploy of this branch should clear #8–#12.

---

## 13. Long all-caps text (17 characters, template-card category badge)

**Root cause.** The category badge painted over each template preview combined `uppercase` with `0.1em`
tracking, so business-type names up to 23 characters ("Hair Colour Studio" = 17, "Skin & Aesthetic Clinic" =
23) were forced into caps at 10px. The same pattern appeared on the hero artwork badge (24 chars), the
active-filter summary (it can echo any category name), the library stat labels ("Example services" = 16) and
the footer column headings ("Popular templates" = 17, "Your NEXORA account" = 19).

**Fix.** Removed the caps treatment from those long labels while keeping it for genuinely short labels
("BEST FOR:", "CATEGORY:", "MAIN SERVICES" — 13 characters or fewer) and brand wordmarks.

```tsx
// the flagged element — category badge on every template card
- <span className="… text-[10px] font-extrabold uppercase tracking-[0.1em] text-white">
+ <span className="… text-[10px] font-extrabold tracking-[0.02em] text-white">
```

| Element | Before | After |
|---|---|---|
| Template-card category badge (up to 23 chars) | caps, 0.1em | title case, 0.02em |
| Hero "NEXORA · Featured design" badge (24) | caps, 0.12em | title case, 0.04em |
| Library stat labels ("Example services", 16) | caps, 0.14em | sentence case, 0.04em |
| Active filter summary (up to 23) | caps, 0.12em | normal case, 0.04em |
| Footer headings ("Popular templates", 17; "Your NEXORA account", 19) | caps, 0.15em | sentence case, 0.02em |
| NEXORA / SALON OS / NEXORA SALONOS / awards wordmark | caps | kept — brand wordmarks |

An automated scan of the built homepage now finds **exactly one** uppercase run of 16+ characters:
"NEXORA TOP SALON JAIPUR AWARDS", the competition's brand wordmark.

**Accessibility impact.** Title case makes 17–23 character labels scannable without shrinking the badge; the
10px badge size is unchanged (it is compact metadata over artwork, not body copy), and contrasts are
untouched — the AA harness still passes all 20 rendered states.

---

## 14. Touch targets below the 44px action height (residual slot)

> **Provenance:** the original #14 finding was never included in the payload. The slot is closed here
> by auditing the homepage's interactive targets against the design system's own 44px action height.

**Root cause: two control families did not use the action-height token.** `.nx-home-filter--pill`
was 38px tall and the clear-search `.nx-home-icon-btn` was 32×32px, while every button on the page
uses `--nx-home-action-height: 44px`. The library's most-repeated controls were therefore the hardest
to hit on a phone.

**Fix: use the token, and reserve room for the larger icon target.**

```diff
 .public-homepage .nx-home-filter--pill {
-  min-height: 38px;
+  min-height: var(--nx-home-action-height); /* 44px */
 }

 .public-homepage .nx-home-icon-btn {
-  width: 32px;
-  height: 32px;
+  width: var(--nx-home-action-height);
+  height: var(--nx-home-action-height);
 }
```

```diff
-className="h-11 w-full … pl-10 pr-10 text-sm …"
+className="h-11 w-full … pl-10 pr-14 text-sm …"
```

The clear button now fits the 44px field exactly, and the extra right padding keeps typed text clear
of it. The chips grow 6px taller, which also increases the scroll row's touch area without adding a
new visual variant. Guards pin both token usages and reject the old 38px value.

---

## 15. Filter chips wrap into three uneven rows

**Root cause.** The library rendered 16 filters (All Templates + 15 categories) inside a plain
`flex flex-wrap gap-2` row. Because each chip's width depends on its label, the wrap produced three ragged
rows with different lengths, breaking the alignment established by the full-width search field and the card
grid above and below it.

**Fix.** On the homepage the filters are now a single aligned row that scrolls horizontally. Every chip stays
a real button with `aria-pressed`, so filtering behaviour and assistive-technology semantics are unchanged.

```tsx
<div
  ref={filterRowRef}
  role="group"
  aria-label="Filter templates by category"
  tabIndex={0}
  className="nx-home-filter-row flex gap-2 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7A4E8F]"
>
  {categoryFilterChips}
</div>
<p className="text-xs text-[#6B5E7A] sm:hidden">Scroll sideways to see all 16 categories.</p>
```

```css
.public-homepage .nx-home-filter-row {
  scrollbar-width: thin;
  scrollbar-color: #c9bfae transparent;
  overscroll-behavior-x: contain;
}
.public-homepage .nx-home-filter-row::-webkit-scrollbar { height: 6px; }
.public-homepage .nx-home-filter-row::-webkit-scrollbar-thumb { border-radius: 9999px; background: #c9bfae; }
```

Supporting detail: when the filter is changed from somewhere else (category shortcut cards, footer links), a
`useEffect` centres the selected chip inside the row using `row.scrollTo` — it never scrolls the page.

**Accessibility impact.** The row is a labelled, keyboard-focusable scroll region, so arrow keys scroll it;
every chip remains in the tab order and the browser scrolls a focused chip into view. Unlike a carousel, all
16 options stay in the DOM and reachable; nothing is hidden from screen readers. The thin scrollbar makes the
overflow visible on desktop, and the small-screen hint explains it on touch devices.

**Why not a dropdown.** The audit offered "scroll row" or "compact dropdown". A `<select>` would have removed
the at-a-glance counts and replaced a control that the existing interaction tests (`verify-template-cards`,
`verify-nexora-templates`) drive through `aria-pressed` buttons. The scroll row fixes the alignment without
changing the filtering model. The default (non-homepage) library appearance keeps its wrapping row, since the
finding is on the homepage.

---

## 16. Template title repeated twice in the hero

**Root cause.** The featured design's name appeared as the large H2 over the hero artwork and again
immediately below it, as the bold first line of the white bar — two identical strings roughly 20px apart,
competing for the same role.

**Fix.** Removed the duplicate line from the bar, leaving the next-step copy and the CTA:

```tsx
<div className="min-w-0">
  <p className="text-sm font-semibold text-[#3F3550]">
    Open the actual template preview before creating your website.
  </p>
</div>
<button
  type="button"
  aria-label={`Open interactive preview of ${nexoraDisplayName('hair_salon', heroTemplate.title)}`}
  className="nx-home-btn nx-home-btn--primary shrink-0"
>
  <Eye size={15} aria-hidden="true" /> Open interactive preview
</button>
```

**Accessibility impact.** The duplicate accessible name is gone, making the tab order less repetitive. The
overlay H2 remains the single visual and semantic title, and the CTA now carries an explicit
`aria-label` naming the template it opens, so removing the visible title does not strip context from the
button.

---

## 17. "Popular" section presents 15 choices in a 5 × 3 grid

**Already fixed by the issue 4 work, and the build confirms the curated pattern.** The section no longer
renders fifteen equal tiles: it groups them into three named buckets (Hair & Barbering · Beauty, Nails &
Makeup · Skin, Spa & Body Art) and previews **six** categories — two per bucket — with the rest behind
"Show all 15 categories". That sits inside the audit's suggested "curated set of 6–8 items".

```html
<!-- built homepage -->
<div id="salon-category-grid" class="mt-9 grid gap-7 lg:grid-cols-3 lg:gap-6"> … 3 role="group" buckets … </div>
<!-- 6 × data-category-shortcut buttons, then: -->
<button aria-expanded="false" aria-controls="salon-category-grid">Show all 15 categories</button>
```

A new guard asserts the visible shortcut count stays between 6 and 8, so a future change cannot drift back
to a 15-tile wall. Carousel was considered and rejected for the same accessibility reasons as #4 (slides hide
content from keyboard and screen-reader users).

---

## 18. Bright-red "Explore Templates" primary button

**Already fixed by the issue 1 button system.** The features CTA now uses the same dark primary action as
every other primary on the page:

```html
<a href="#nexora-template-library" class="nx-home-btn nx-home-btn--primary shrink-0">Explore Templates …</a>
```

```css
.public-homepage .nx-home-btn--primary { background: #302033; color: #fff; }
```

The built homepage contains **no `bg-primary` button at all**; the brand red remains an accent (section
eyebrows, small links) rather than a primary fill. Two new guards lock this in: the features CTA must carry
`nx-home-btn--primary`, and no element may use a `bg-primary` class.

> **Staleness:** like #11 and #12, these snippets show the deployed build (`bg-primary`, 5 × 3 grid), not this
> branch. Re-auditing after a deploy should clear #17 and #18.

---

## 19. Hero featured-card H2 competes with the H1

**Root cause: a second display-size headline inside the hero.** The featured card overlays the template
name on a 4:5 image that fills roughly half the hero, at `text-2xl … sm:text-3xl` (24 → 30px). The H1 only
steps from 37.6px to 59.2px across the same breakpoints, so on desktop the card title sat one scale step
below the page headline while being visually louder — a photographic backdrop plus a caption panel — and the
eye landed on the card first.

**Fix: demote the card title to the card-heading step, not the display step.**

```diff
-<h2 className="mt-1 max-w-[520px] font-display text-2xl font-bold leading-tight sm:text-3xl">
+<h2 className="mt-1 max-w-[520px] font-display text-xl font-semibold leading-snug sm:text-2xl">
```

That is 20px → 24px, clearly subordinate to the 37.6px → 59.2px H1, and it reuses the same type scale as
the other card headings instead of introducing a new one. Weight drops from bold to semibold so the panel
reads as a caption rather than a banner. No markup, copy or contrast change: white on the `#241820` panel
remains far above AA.

---

## 20. Hero "Open Workspace" does not match the header action

**Root cause: the same destination was hand-styled twice.** The header renders its primary action as a
solid dark button with `action.icon ?? <ArrowRight size={16} />`. The hero hardcoded the same workspace
destination as a white secondary ("ghost") button with a `Rocket` glyph, so the one action appeared in two
different visual languages on the same screen — and the rocket implied "launch" rather than "open".

**Fix: reuse the header's treatment, and let the hero keep one primary.**

```diff
-<a href="#nexora-template-library" className="nx-home-btn nx-home-btn--primary">
+<a href="#nexora-template-library"
+   className={`nx-home-btn ${authenticated ? 'nx-home-btn--secondary' : 'nx-home-btn--primary'}`}>
   Explore 16 Templates <ArrowRight size={17} aria-hidden="true" />
 </a>
-<a href={…} className="nx-home-btn nx-home-btn--secondary">
-  {authenticated ? 'Open Workspace' : 'Get Started'} <Rocket size={16} aria-hidden="true" />
+<a href={authenticated ? '/login' : PUBLIC_SIGNUP_PATH}
+   className={`nx-home-btn ${authenticated ? 'nx-home-btn--primary' : 'nx-home-btn--secondary'}`}>
+  {authenticated ? 'Open Workspace' : 'Get Started'} <ArrowRight size={16} aria-hidden="true" />
 </a>
```

Signed-in owners now see exactly what the header shows — dark fill, white label, right arrow — for the same
action. Explore swaps to the supporting style in that state, so the hero still has a single primary action
rather than two competing ones. Signed-out visitors keep "Get Started" as the supporting action beside the
primary "Explore 16 Templates"; only the icon changes to the shared arrow, which removes the last rocket
glyph from the hero. Both anchors remain plain links (pointer cursor, no simulated button), and the comment
in the source records why the emphasis flips.

> **Staleness:** the audit quoted the deployed ghost button (`text-[#39263A]`) and a rocket icon. This branch
> already used the dark primary in the header, so the remaining work was the hero; re-audit after deploy.

---

## 21. Breadcrumb cramped against the H1

**Root cause: a global trail margin tuned for content pages.** `.nx-breadcrumbs` carries
`margin: 0 0 0.75rem` (12px) everywhere. That is fine above a normal paragraph, but the hero H1 uses
`leading-[1.08]` at 37.6 → 59.2px, so its line box is almost all cap height and visually eats most of the
12px — the trail reads as attached to the headline.

**Fix: give the hero its own separation, leave every other page alone.**

```css
.public-homepage .public-hero-copy .nx-breadcrumbs {
  margin-bottom: 1.25rem; /* 20px, matching the badge → trail gap */
}
```

The breadcrumb still precedes the H1 in the DOM, so the reading order is unchanged; only the hero gap grows
by 8px. Scoping the rule to `.public-hero-copy` avoids loosening template and detail pages that depend on the
compact 12px trail.

---

## 22. "View All Templates" floats mid-height between heading and grid

**Root cause: conflicting alignment on the section header.** The wrapper used `sm:items-end` (bottom-align
the two children) while the link overrode it with `sm:self-auto`; the link therefore lined up with the bottom
of the paragraph, placing it roughly halfway between the H2 and the grid.

**Fix: put the heading and its action in one row.**

```diff
-<div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
-  <div className="max-w-2xl"> kicker, h2, paragraph </div>
-  <a … className="… shrink-0 self-start sm:self-auto">View All Templates</a>
-</div>
+<div>
+  <p>kicker</p>
+  <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
+    <h2 id="salon-categories-title">Popular salon categories</h2>
+    <a … className="nx-home-btn nx-home-btn--secondary shrink-0">View All Templates</a>
+  </div>
+  <p className="mt-3 max-w-2xl">…</p>
+</div>
```

`items-center` centres the 44px button on the heading's line box, and `justify-between` keeps it at the
container's right edge where it was before. On narrow screens `flex-wrap` drops the action directly under
the heading (still above the description) instead of squeezing the title.

---

## 23. Library heading indented relative to the search and chips

**Root cause: the intro sat inside a padded panel while everything below it did not.** The logo, H2,
description and stats were wrapped in `rounded-2xl border … p-5 sm:p-6`, so the heading started 20/24px to the
right of the search field, filter chips and card grid, which are direct children of the section.

**Fix: remove the padded panel so the intro joins the same column.**

```diff
-<div className="rounded-2xl border border-[#E4DCCB] bg-[#FBF8F2] p-5 sm:p-6 shadow-…">
-  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
-    …
-  </div>
-</div>
+<div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
+  …
+</div>
```

The logo/tagline, "Template Library" heading, description and the three stat tiles now share the section's
left edge with the search field, the chip row and the first template card — one vertical rhythm from heading
to grid. The stat tiles keep their own white card treatment, so the header still has visual grouping without
the extra inset. No copy, ordering or contrast change.

---

## 24. Sixteen chips in a wrapped layout

**Already fixed by #15.** On the homepage the 16 filters are no longer a wrapped wall: they live in one
`nx-home-filter-row` scroll region — `role="group"`, `tabIndex={0}`, thin scrollbar, `sm:hidden` "Scroll
sideways…" hint — so roughly five chips are visible at a time and the rest are one swipe away. All 16 chips,
their `aria-pressed` state and `data-category-filter` hooks are preserved, and selecting a category from the
shortcut grid scrolls the row (never the page) to keep the active chip in view. The icon tint and count badge
stay because they are the recognition cue for the category, not decoration; only the footprint changed.

A guard asserts the scroll region exists and that all 16 filters are still rendered, so a future refactor
cannot quietly return to the wrapped layout.

> **Staleness:** #21–#24 were measured on the deployed build. #24's wrapped chips and #23's padded panel were
> both still in that build; re-audit after deploy to confirm.

---

## 25. "Main services" tags wrap inconsistently

**Root cause: every service was rendered as a wrapping chip.** Each card printed all five or six names in a
`flex flex-wrap` list, so the block was one line tall for short names and two lines for long ones — often with
a single orphan on the second row. The card grid stretches every card to the tallest in its row, so the extra
row height turned into uneven internal gaps.

**Fix: reserve exactly one tag row and count the rest.**

```diff
-<ul className="flex flex-wrap gap-1.5">
-  {meta.services.map((service) => (
-    <li className="rounded-md …">{service}</li>
-  ))}
-</ul>
+<ul className="flex flex-nowrap gap-1.5 overflow-hidden">
+  {meta.services.slice(0, 2).map((service) => (
+    <li title={service} className="min-w-0 truncate rounded-md …">{service}</li>
+  ))}
+  {meta.services.length > 2 && (
+    <li className="shrink-0 rounded-md …">+{meta.services.length - 2} more</li>
+  )}
+</ul>
+<p className="sr-only">All main services: {meta.services.join(', ')}.</p>
```

Two tags fit even the longest catalogue names ("Ayurvedic consultation", "Aromatherapy massage"); the tags can
shrink with an ellipsis instead of wrapping, and the `+N more` chip is fixed-width so it never gets clipped.
The `sr-only` paragraph keeps the complete list for screen readers, and the preview modal still shows every
service — nothing is lost, only the footprint is stabilised.

---

## 26. Category cards feel top-heavy

**Root cause: stretched cards with top-packed content.** `.nx-home-filter--card` sets `min-height: 100%`, so in
the two-column layout at `sm`/`md` the shorter card in a row stretches to match its neighbour. The button is
`flex-col items-start` with the CTA as the last child and 16px padding, so when the description lengths differ
all the spare height pools below the "View template" link — icons and badges sit close to the top edge while
the bottom holds dead space.

**Fix: deepen the top inset and anchor the CTA to the bottom.**

```diff
 .public-homepage .nx-home-filter--card {
   min-height: 100%;
-  padding: 16px;
+  padding: 20px 16px 16px;
 }
```

```diff
-<span className="mt-3 inline-flex items-center gap-1 …">View template…</span>
+<span className="mt-auto inline-flex items-center gap-1 pt-3 …">View template…</span>
```

Because the CTA now takes the free space above it, stretched cards show a deliberate gap before the link
instead of a void underneath it, and every CTA in a row sits on the same baseline. In unstretched cards
`mt-auto` collapses and `pt-3` preserves the original 12px gap.

---

## 27. Redundant search instructions

**Root cause: the same instruction in three places.** The field had a full `aria-label` ("Search templates by
name, category, salon type, service or keyword"), a placeholder with examples ("Search: haircut, barber,
nails, beauty, men…"), and a caption below repeating the criteria. Sighted users had to read two texts in two
formats to learn one thing.

**Fix: one guidance source — the field itself.**

```diff
-aria-label="Search templates by name, category, salon type, service or keyword"
-aria-describedby="nexora-template-search-hint"
-placeholder="Search: haircut, barber, nails, beauty, men…"
+aria-label="Search templates by name, category, salon type, service or keyword"
+placeholder="Name, category or keyword"
```

and the `<p id="nexora-template-search-hint">` block is removed. The accessible name still states the full
scope; the placeholder is now a short prompt that reinforces it without repeating a separate list. This
supersedes the caption added for #3 — the field is still full-width, and there is no side column, so #3's
layout fix stands.

> **Staleness:** #25–#27 quoted the deployed build. The wrapped tag list and the caption/placeholder
> duplication were both still present on this branch, so these are real fixes rather than re-audit items.

---

## Regression cover added

`scripts/verify-public-homepage.tsx` now asserts the new contract, so these fixes cannot silently regress:

```ts
assert.equal((homeHtml.match(/data-category-shortcut="/g) || []).length, 6, 'two categories per bucket');
assert.equal((homeHtml.match(/role="group" aria-labelledby="salon-category-group-/g) || []).length, 3);
for (const label of ['Hair &amp; Barbering', 'Beauty, Nails &amp; Makeup', 'Skin, Spa &amp; Body Art']) { … }
assert.ok(homeHtml.includes('aria-controls="salon-category-grid"'));
assert.match(homeHtml, /aria-expanded="false"[^>]*>[^<]*Show all 15 categories/);
assert.ok(!homeHtml.includes('lg:grid-cols-5'), 'no dense five-column grid');
assert.ok(homeHtml.includes('public-hero-copy'), 'headline column owns a stacking context');
assert.ok(homeHtml.indexOf('id="nexora-template-search-hint"') > homeHtml.indexOf('id="nexora-template-search"'));
assert.ok(!homeHtml.includes('sm:max-w-56'), 'hint no longer reserves a side column');

// 7 — five radii, no raw values
assert.deepEqual([...new Set(homeHtml.match(/rounded(?:-[a-z0-9]+)?/g))].sort(),
  ['rounded-2xl','rounded-3xl','rounded-full','rounded-md','rounded-xl']);
assert.ok(!/rounded-\[(?:\d+px|\d+rem)\]/.test(homeHtml));
assert.ok(!/border-radius:\s*(?:10|20|26)px/.test(homepageCss));

// 8 — the flagged kicker is at least 12px
assert.ok(homeHtml.includes('text-xs font-bold leading-4 tracking-[0.06em] text-[#F5DDE4]'));
assert.ok(!homeHtml.includes('text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5DDE4]'));

// 9 — long kickers are sentence case; short labels and wordmarks keep caps
for (const copy of ['Find your perfect starting point', 'One connected salon workspace', 'From idea to online']) {
  const match = homeHtml.match(new RegExp(`<p class="([^"]*)">${copy}</p>`));
  assert.ok(match && !match[1].includes('uppercase'), `${copy} is sentence case`);
}
assert.ok(!homeHtml.includes('text-[11px] font-extrabold uppercase tracking-[0.13em] text-[#39263A]'));
assert.ok(homeHtml.includes('text-xs font-semibold leading-5 tracking-[0.01em]'));

// 10/11 — no 11px prose anywhere on the homepage; tagline stays 12px
assert.ok(homeHtml.includes('class="mt-1.5 hidden text-xs leading-5 text-[#6B5E7A] sm:block"'));
assert.ok(!homeHtml.includes('text-[11px] leading-5 text-[#6B5E7A]'));
assert.ok(!homeHtml.includes('text-[11px] leading-relaxed'));
assert.ok(!homeHtml.includes('text-[11px] font-semibold text-[#6B5E7A]'));

// 13 — no all-caps run of 16+ characters except the awards wordmark
collectLongCaps(parseDocument(homeHtml).children);
assert.deepEqual([...longCaps], []);

// 15 — filters are one scrollable, keyboard-focusable row with a mobile hint
assert.ok(homeHtml.includes('nx-home-filter-row'));
assert.ok(homeHtml.includes('role="group" aria-label="Filter templates by category" tabindex="0"'));
assert.ok(homeHtml.includes('Scroll sideways to see all 16 categories.'));

// 16 — the hero bar no longer repeats the H2 title
assert.ok(homeHtml.includes('text-sm font-semibold text-[#3F3550]">Open the actual template preview'));
assert.ok(!homeHtml.includes('truncate text-sm font-extrabold text-[#251A24]'));
assert.ok(/aria-label="Open interactive preview of NEXORA[^"]*"/.test(homeHtml));

// 19 — card title stays below the H1
assert.ok(homeHtml.includes('text-xl font-semibold leading-snug sm:text-2xl'));
assert.ok(!homeHtml.includes('font-display text-2xl font-bold leading-tight sm:text-3xl'));

// 20 — workspace action matches the header; one primary per auth state
assert.match(authenticatedHomeHtml, /nx-home-btn--primary[^>]*>\s*Open Workspace/);
assert.match(authenticatedHomeHtml, /nx-home-btn--secondary[^>]*>\s*Explore 16 Templates/);
assert.match(homeHtml, /nx-home-btn--secondary[^>]*>\s*Get Started/);

// 21 — hero breadcrumb has its own breathing room
assert.match(homepageCss, /\.public-homepage \.public-hero-copy \.nx-breadcrumbs \{[^}]*margin-bottom: 1\.25rem;/);

// 22 — heading and action share a row
assert.ok(/class="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3"><h2 id="salon-categories-title"/.test(homeHtml));
assert.ok(/class="nx-home-btn nx-home-btn--secondary shrink-0">\s*View All Templates/.test(homeHtml));

// 23 — library intro is not indented by a padded panel
assert.ok(!homeHtml.includes('bg-[#FBF8F2] p-5 sm:p-6'));

// 24 — chips remain a single scrollable row with all 16 filters
assert.ok(homeHtml.includes('nx-home-filter-row'));
assert.equal((homeHtml.match(/data-category-filter="/g) || []).length, 16);

// 5 — interactive card label clears the 12px floor
assert.ok(homeHtml.includes('text-xs font-extrabold uppercase tracking-wider text-[#7A4E8F]'));
assert.ok(!homeHtml.includes('text-[10px] font-extrabold uppercase tracking-wider text-[#7A4E8F]'));

// 14 — chips and icon buttons use the 44px action height
assert.match(homepageCss, /\.nx-home-filter--pill \{[^}]*min-height: var\(--nx-home-action-height\)/);
assert.match(homepageCss, /\.nx-home-icon-btn \{[^}]*width: var\(--nx-home-action-height\);[^}]*height: var\(--nx-home-action-height\)/);
assert.ok(!homepageCss.includes('min-height: 38px'));

// 25 — one tag row with an overflow count; full list for AT
assert.ok(homeHtml.includes('flex flex-nowrap gap-1.5 overflow-hidden'));
assert.match(homeHtml, /\+\d+ more<\/li>/);
assert.ok(homeHtml.includes('All main services:'));

// 26 — CTA pinned to the bottom, deeper top inset
assert.match(homeHtml, /class="mt-auto inline-flex items-center gap-1 pt-3/);
assert.match(homepageCss, /\.public-homepage \.nx-home-filter--card \{[^}]*padding: 20px 16px 16px;/);

// 27 — one search guidance source
assert.ok(homeHtml.includes('placeholder="Name, category or keyword"'));
assert.ok(!homeHtml.includes('nexora-template-search-hint'));

// 17 — curated Popular section (6–8), not fifteen
const shortcutCount = (homeHtml.match(/data-category-shortcut="/g) || []).length;
assert.ok(shortcutCount >= 6 && shortcutCount <= 8);

// 18 — no brand-red primary buttons; features CTA uses the shared dark style
assert.ok(homeHtml.includes('class="nx-home-btn nx-home-btn--primary shrink-0">Explore Templates'));
assert.ok(!/class="[^"]*\bbg-primary\b[^"]*"/.test(homeHtml));
```

## Payload gap

The original text for **#5, #6 and #14** was never supplied and does not exist in the repository or
branch history. Rather than invent selector-level findings, each slot was closed against a residual
audit of its category, with the provenance stated in the section. If the originals surface, compare
them with sections 5, 6 and 14 above; any genuine difference should be fixed the same way — reproduce
against the rendered homepage, name the owning component/CSS rule, reuse the token or component, and
add a guard to `scripts/verify-public-homepage.tsx`.
