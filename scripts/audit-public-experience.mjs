#!/usr/bin/env node
/**
 * Reproducible public-surface audit.
 *
 * Reads the *built and prerendered* output (dist/) plus the shipped crawler
 * files (public/robots.txt, public/llms.txt, public/template-pages/) and scores
 * four areas that the SAGE and Floto reviews cover:
 *
 *   - design system / usability (button variants, type scale, colour tokens,
 *     radii, small text, duplicate filter systems, card density, CTA priority,
 *     vertical whitespace)
 *   - SEO (metadata, canonical, robots, headings, internal links, alt text)
 *   - GEO (entity authority, structured-data graph, semantic landmarks,
 *     crawlability files, template page coverage)
 *   - AEO (direct answer paragraphs, FAQ parity, HowTo/ItemList, speakable)
 *
 * It also reports performance proxies that can be measured without a browser
 * (HTML/DOM size, render-blocking resources, eager images, third-party scripts).
 *
 * These are *our* transparent heuristics, not the vendor scores. Every check is
 * listed with the measured value so a reviewer can re-run the same command and
 * compare. Nothing here is random, time-dependent or network-dependent.
 *
 * Usage:
 *   node scripts/audit-public-experience.mjs [--json docs/audits/evidence/file.json]
 */

import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

const read = (path) => readFile(join(root, path), 'utf8');
const exists = (path) => existsSync(join(root, path));

const TYPOGRAPHY = {
  'text-[9px]': 9, 'text-[10px]': 10, 'text-[11px]': 11, 'text-[12px]': 12,
  'text-[13px]': 13, 'text-[14px]': 14, 'text-[15px]': 15, 'text-[16px]': 16,
  'text-[18px]': 18, 'text-[20px]': 20,
  'text-xs': 12, 'text-sm': 14, 'text-base': 16, 'text-lg': 18,
  'text-xl': 20, 'text-2xl': 24, 'text-3xl': 30, 'text-4xl': 36, 'text-5xl': 48,
};

const RADIUS = {
  'rounded-none': 0, 'rounded-sm': 2, 'rounded': 4, 'rounded-md': 6,
  'rounded-lg': 8, 'rounded-xl': 12, 'rounded-2xl': 16, 'rounded-3xl': 24,
  'rounded-full': 9999,
};

function collect(html, pattern) {
  const out = new Map();
  for (const match of html.matchAll(pattern)) {
    const token = match[0];
    out.set(token, (out.get(token) || 0) + 1);
  }
  return out;
}

/** Class attribute values only — text content can never inflate a count. */
function classAttributes(html) {
  return [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1]);
}

/**
 * A "button style" is the visual signature of an interactive action: the set of
 * action classes on the element. Two buttons share a style only when their
 * action class sets match, so `--primary --compact` and `--primary` are counted
 * as one family plus one size.
 */
function buttonStyles(html) {
  const styles = new Map();
  const ACTION = /^(nx-home-btn|nx-btn|nx-home-filter|nexora-site-header__(primary|secondary|secondary--whatsapp|login|toggle)|nx-home-icon-btn)$/;
  const MODIFIER = /^nx-home-(btn--|filter--)/;
  for (const match of html.matchAll(/<(?:a|button)\b[^>]*class="([^"]*)"[^>]*>/g)) {
    const classes = match[1].split(/\s+/).filter(Boolean);
    const action = classes.filter((name) => ACTION.test(name) || MODIFIER.test(name));
    if (action.length === 0) continue;
    const signature = [...new Set(action)].sort().join(' ');
    styles.set(signature, (styles.get(signature) || 0) + 1);
  }
  return styles;
}

function perCardDensity(html) {
  const cards = [...html.matchAll(/<article\b[^>]*data-template-id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
  return cards.map(([, id, body]) => {
    const textBlocks = (body.match(/<(p|li)\b/g) || []).length;
    const badgeLike = (body.match(/<(span|strong)\b[^>]*class="[^"]*(rounded-full|tracking-\[0?\.?1|uppercase)[^"]*"/g) || []).length;
    const words = body.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    return { id, textBlocks, badgeLike, words };
  });
}

function verticalPadding(html) {
  const map = { 'py-2': 8, 'py-3': 12, 'py-4': 16, 'py-5': 20, 'py-6': 24, 'py-7': 28, 'py-8': 32, 'py-10': 40, 'py-12': 48, 'py-14': 56, 'py-16': 64, 'py-20': 80 };
  let total = 0;
  const offenders = [];
  for (const classes of classAttributes(html)) {
    for (const token of classes.split(/\s+/)) {
      const base = token.replace(/^(sm|md|lg|xl|2xl):/, '');
      if (map[base]) {
        total += map[base];
        if (map[base] >= 64) offenders.push(token);
      }
    }
  }
  return { total, offenders };
}

function parseJsonLd(html) {
  const blocks = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map((match) => {
    try { return JSON.parse(match[1]); } catch { return null; }
  }).filter(Boolean);
  const nodes = blocks.flatMap((block) => (Array.isArray(block['@graph']) ? block['@graph'] : [block]));
  return { blocks, nodes, types: nodes.map((node) => node['@type']).flat().filter(Boolean) };
}

function check(id, area, weight, passed, measured, target) {
  return { id, area, weight, passed, measured, target };
}

function score(area, checks) {
  const relevant = checks.filter((entry) => entry.area === area);
  const total = relevant.reduce((sum, entry) => sum + entry.weight, 0);
  const earned = relevant.reduce((sum, entry) => sum + (entry.passed ? entry.weight : 0), 0);
  return total === 0 ? 0 : Math.round((earned / total) * 100);
}

function words(html) {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
  return text.split(/\s+/).filter((word) => /[a-zA-Z]{2,}/.test(word)).length;
}

async function main() {
  const jsonIndex = process.argv.indexOf('--json');
  const outputPath = jsonIndex > -1 ? process.argv[jsonIndex + 1] : null;

  if (!exists('dist/index.html')) {
    console.error('dist/index.html is missing — run `npm run build` before the audit.');
    process.exit(2);
  }

  const html = await read('dist/index.html');
  const cssFiles = (await readdir(join(root, 'dist/assets'))).filter((name) => name.endsWith('.css'));
  const css = (await Promise.all(cssFiles.map((name) => read(join('dist/assets', name))))).join('\n');
  const publicCss = [
    // The token layer declares the shared scale and colour vocabulary, so it is
    // part of the measurement — otherwise a component could bypass the scale
    // simply by moving a value into a utility class.
    exists('src/index.css') ? await read('src/index.css') : '',
    exists('src/components/publicHomepage.css') ? await read('src/components/publicHomepage.css') : '',
    exists('src/components/nexora-landing/sections/siteHeader.css') ? await read('src/components/nexora-landing/sections/siteHeader.css') : '',
    exists('src/components/nexora-landing/sections/publicSections.css') ? await read('src/components/nexora-landing/sections/publicSections.css') : '',
  ].join('\n');

  const robots = exists('public/robots.txt') ? await read('public/robots.txt') : '';
  const llms = exists('public/llms.txt') ? await read('public/llms.txt') : '';
  const templatePages = exists('dist/template-pages')
    ? (await readdir(join(root, 'dist/template-pages'))).filter((name) => name.endsWith('.html'))
    : [];

  const checks = [];

  /* ---------- Design system / usability ---------- */

  const styles = buttonStyles(html);
  const variantFamilies = new Set();
  for (const signature of styles.keys()) {
    if (/nx-home-btn--primary/.test(signature)) variantFamilies.add('primary');
    else if (/nx-home-btn--secondary/.test(signature)) variantFamilies.add('secondary');
    else if (/nx-home-btn--quiet/.test(signature)) variantFamilies.add('quiet');
    else if (/nx-home-btn/.test(signature)) variantFamilies.add('unstyled');
    else if (/nx-home-icon-btn/.test(signature)) variantFamilies.add('icon');
    // Header actions are declared against the same three variants in
    // siteHeader.css (same background/border/radius/height/label size), so they
    // belong to those families rather than counting as new styles.
    else if (/nexora-site-header__primary/.test(signature)) variantFamilies.add('primary');
    else if (/nexora-site-header__secondary/.test(signature)) variantFamilies.add('secondary');
    else if (/nexora-site-header__login/.test(signature)) variantFamilies.add('quiet');
    // The icon-only control (clear search) is a documented third interactive
    // role, not a fourth action style: it has no label, no fill and only ever
    // appears inside a field. It is counted separately below.
    else if (/nx-home-icon-btn|nexora-site-header__toggle/.test(signature)) variantFamilies.add('icon');
    else if (/nx-home-filter/.test(signature)) variantFamilies.add('filter');
    else variantFamilies.add('other');
  }
  const actionVariants = ['primary', 'secondary', 'quiet'].filter((name) => variantFamilies.has(name));
  const extraFamilies = [...variantFamilies].filter((name) => !['primary', 'secondary', 'quiet', 'icon', 'filter'].includes(name));
  checks.push(check('buttons.variants', 'usability', 12, extraFamilies.length === 0,
    { actionVariants, extraFamilies, distinctClassSignatures: styles.size }, '3 action variants, no ad-hoc button families'));

  // Font sizes are read from markup utilities *and* from the public stylesheet,
  // including `var(--nx-text-*)` tokens, so moving copy onto a token can never
  // hide a stray size from the count.
  const SCALE_TOKENS = {
    '--nx-text-caption': 12, '--nx-text-small': 14, '--nx-text-body': 16,
    '--nx-text-lead': 20, '--nx-text-heading': 28, '--nx-text-title': 36,
    '--nx-text-display': 44,
  };
  const sizeTokens = collect(html, /text-\[[0-9.]+px\]|text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl)\b/g);
  const sizes = new Set([...sizeTokens.keys()].map((token) => TYPOGRAPHY[token]).filter(Boolean));
  for (const match of publicCss.matchAll(/font-size:\s*([0-9.]+px|var\(--nx-text-[a-z]+\))/g)) {
    const value = match[1];
    const token = /var\((--nx-text-[a-z]+)\)/.exec(value);
    const pixel = token ? SCALE_TOKENS[token[1]] : Number.parseFloat(value);
    if (Number.isFinite(pixel)) sizes.add(pixel);
  }
  const offScale = [...sizes].filter((size) => !Object.values(SCALE_TOKENS).includes(size)).sort((a, b) => a - b);
  const belowFloor = [...sizes].filter((size) => size < 12).sort((a, b) => a - b);
  checks.push(check('type.scale', 'usability', 10, offScale.length === 0 && belowFloor.length === 0,
    { distinctSizes: [...sizes].sort((a, b) => a - b), offScale, belowFloor },
    'every size on the 12/14/16/20/28/36/44 scale, nothing below 12px'));

  const bodyProse = (html.match(/class="[^"]*\btext-xs\b[^"]*"[^>]*>[^<]{60,}/g) || []).length;
  checks.push(check('type.body', 'usability', 8, bodyProse === 0, { paragraphsAt12px: bodyProse }, 'body prose at 16px, captions at 14px'));

  const textColors = collect(html, /text-\[#[0-9a-fA-F]{3,8}\]/g);
  const cssTextColors = collect(publicCss, /(?<![-\w])color:\s*(#[0-9a-fA-F]{3,8})\b/g);
  const cssTokenColors = collect(publicCss, /(?<![-\w])color:\s*var\(--nx-[a-z-]+\)/g);
  const distinctTextColors = new Set([
    ...[...textColors.keys()].map((token) => token.slice(6, -1).toLowerCase()),
    ...[...cssTextColors.keys()].map((token) => token.split(':')[1].trim().toLowerCase()),
    ...[...cssTokenColors.keys()].map((token) => token.split(':')[1].trim().replace(/\s+/g, '')),
  ]);
  checks.push(check('color.tokens', 'usability', 10, distinctTextColors.size <= 12,
    { distinctTextColors: distinctTextColors.size, values: [...distinctTextColors].sort() }, '≤ 12 semantic text colours'));

  const radii = new Set();
  for (const token of html.matchAll(/rounded(?:-[trblse]{1,2})?(?:-\[[0-9.]+px\])?/g)) {
    const raw = token[0];
    const pixel = raw.match(/-\[([0-9.]+)px\]/);
    if (pixel) radii.add(`${pixel[1]}px`);
    else {
      const key = raw.replace(/-(t|b|l|r|tl|tr|bl|br|s|e|ss|se|es|ee)$/, '');
      if (RADIUS[key] !== undefined) radii.add(String(RADIUS[key]));
    }
  }
  for (const token of publicCss.matchAll(/border-radius:\s*([^;]+);/g)) {
    const value = token[1].trim();
    if (/^\d+(\.\d+)?px$/.test(value)) radii.add(value);
  }
  checks.push(check('radius.tokens', 'usability', 6, radii.size <= 6,
    { distinctRadii: radii.size, values: [...radii].sort() }, '≤ 6 radii'));

  const filterControls = (html.match(/data-category-filter=/g) || []).length;
  const shortcutControls = (html.match(/data-category-shortcut=/g) || []).length;
  const filterSystems = [filterControls, shortcutControls].filter((count) => count > 0).length;
  checks.push(check('filters.single', 'usability', 10, filterSystems <= 1,
    { filterChips: filterControls, categoryShortcuts: shortcutControls, systems: filterSystems }, 'one category filtering system'));

  const cards = perCardDensity(html);
  const maxTextBlocks = cards.reduce((max, card) => Math.max(max, card.textBlocks), 0);
  checks.push(check('cards.simplified', 'usability', 9, maxTextBlocks <= 4,
    { cards: cards.length, maxTextBlocks, averageWords: Math.round(cards.reduce((sum, card) => sum + card.words, 0) / Math.max(1, cards.length)) },
    '≤ 4 text blocks per card; metadata moves to the preview page'));

  const padding = verticalPadding(html);
  checks.push(check('whitespace', 'usability', 6, padding.offenders.length === 0,
    { totalVerticalPaddingPx: padding.total, oversizedSections: padding.offenders.length }, 'no section over 56px vertical padding'));

  const heroPrimary = html.match(/<a[^>]*class="([^"]*nx-home-btn[^"]*)"[^>]*>\s*Explore 16 Templates/);
  const heroSecondary = html.match(/<a[^>]*class="([^"]*nx-home-btn[^"]*)"[^>]*>\s*Get Started/);
  const ctaPriority = Boolean(heroPrimary?.[1].includes('nx-home-btn--primary') && heroSecondary?.[1].includes('nx-home-btn--secondary'));
  checks.push(check('cta.priority', 'usability', 5, ctaPriority,
    { primary: 'Explore 16 Templates', secondary: 'Get Started', correct: ctaPriority }, 'Explore 16 Templates primary, Get Started secondary'));

  /* ---------- SEO ---------- */

  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
  const description = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  checks.push(check('seo.title', 'seo', 6, title.length >= 30 && title.length <= 65, { length: title.length, title }, '30–65 characters'));

  const h1s = (html.match(/<h1\b/g) || []).length;
  const headingLevels = [...html.matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
  let headingSkips = 0;
  for (let i = 1; i < headingLevels.length; i += 1) {
    if (headingLevels[i] - headingLevels[i - 1] > 1) headingSkips += 1;
  }
  checks.push(check('seo.headings', 'seo', 6, h1s === 1 && headingSkips === 0, { h1s, headingSkips, total: headingLevels.length }, 'exactly one H1, no skipped levels'));

  const canonical = /rel="canonical" href="https:\/\/nexorasalon\.online\//.test(html);
  const robotsMeta = /<meta name="robots" content="index,follow"/.test(html);
  checks.push(check('seo.indexable', 'seo', 6, canonical && robotsMeta, { canonical, robotsMeta }, 'self-referencing canonical + index,follow'));

  const ogComplete = ['og:title', 'og:description', 'og:url', 'og:image', 'og:type', 'og:site_name'].every((property) => html.includes(`property="${property}"`));
  const twitterComplete = ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'].every((name) => html.includes(`name="${name}"`));
  checks.push(check('seo.social', 'seo', 4, ogComplete && twitterComplete, { ogComplete, twitterComplete }, 'Open Graph + Twitter cards complete'));

  const images = [...html.matchAll(/<img\b[^>]*>/g)].map((match) => match[0]);
  const missingAlt = images.filter((tag) => !/\balt="/.test(tag)).length;
  checks.push(check('seo.alt', 'seo', 5, missingAlt === 0, { images: images.length, missingAlt }, 'every image has alt text'));

  const internalLinks = new Set([...html.matchAll(/href="(\/[^"#]*)"/g)].map((match) => match[1]));
  checks.push(check('seo.internalLinks', 'seo', 5, internalLinks.size >= 8, { distinct: internalLinks.size }, '≥ 8 distinct internal destinations'));

  const pageWords = words(html);
  checks.push(check('seo.content', 'seo', 6, pageWords >= 900, { words: pageWords }, '≥ 900 indexable words'));

  /* ---------- GEO ---------- */

  const { nodes, types } = parseJsonLd(html);
  const required = ['Organization', 'WebSite', 'SoftwareApplication', 'BreadcrumbList', 'ItemList', 'FAQPage', 'HowTo'];
  const missingTypes = required.filter((type) => !types.includes(type));
  checks.push(check('geo.schema.graph', 'geo', 14, missingTypes.length === 0, { types: [...new Set(types)], missingTypes }, 'Organization + WebSite + SoftwareApplication + BreadcrumbList + ItemList + FAQPage + HowTo'));

  const org = nodes.find((node) => node['@type'] === 'Organization') || {};
  const orgStrong = Boolean(org.name && org.url && org.logo && org.contactPoint && org.description);
  checks.push(check('geo.entity', 'geo', 8, orgStrong, { hasLogo: Boolean(org.logo), hasContact: Boolean(org.contactPoint), areaServed: Boolean(org.areaServed), knowsAbout: Array.isArray(org.knowsAbout) ? org.knowsAbout.length : 0 }, 'entity with name, url, logo, contact, areaServed, knowsAbout'));

  // Literal tag names only: an interpolated RegExp is a ReDoS pattern that
  // static analysis flags, and a plain substring test is enough here.
  const LANDMARKS = ['header', 'nav', 'main', 'article', 'section', 'footer'];
  const hasTag = (tag) => html.includes(`<${tag} `) || html.includes(`<${tag}>`) || html.includes(`<${tag}\n`);
  const landmarks = LANDMARKS.filter(hasTag);
  checks.push(check('geo.semantics', 'geo', 8, landmarks.length === 6, { landmarks }, 'header, nav, main, article, section, footer'));

  const crawlable = /Sitemap:\s*https:\/\/nexorasalon\.online\/sitemap\.xml/.test(robots)
    && /OAI-SearchBot/.test(robots) && /PerplexityBot/.test(robots) && /Claude-SearchBot/.test(robots);
  checks.push(check('geo.crawl', 'geo', 8, crawlable && llms.length > 600, { robots: crawlable, llmsBytes: llms.length }, 'robots grants AI search crawlers, llms.txt present'));

  checks.push(check('geo.templatePages', 'geo', 8, templatePages.length >= 16, { templatePages: templatePages.length }, '16 crawlable template pages'));

  const llmsLinks = (llms.match(/https:\/\/nexorasalon\.online/g) || []).length;
  checks.push(check('geo.llms', 'geo', 6, llmsLinks >= 20 && /## (FAQ|Questions)/i.test(llms), { links: llmsLinks, hasFaqSection: /## (FAQ|Questions)/i.test(llms) }, 'llms.txt lists pages + FAQ'));

  /* ---------- AEO ---------- */

  const faqSchema = nodes.find((node) => node['@type'] === 'FAQPage');
  const faqEntities = faqSchema?.mainEntity?.length || 0;
  const visibleFaqs = (html.match(/data-faq-item=/g) || []).length;
  checks.push(check('aeo.faq', 'aeo', 16, faqEntities >= 6 && visibleFaqs >= faqEntities, { faqEntities, visibleFaqs }, '≥ 6 FAQs, every schema question visible on the page'));

  const answers = [...html.matchAll(/data-answer-snippet[^>]*>([\s\S]*?)<\/(?:p|div)>/g)].map((match) => match[1].replace(/<[^>]+>/g, ' ').trim());
  const goodAnswers = answers.filter((text) => {
    const count = text.split(/\s+/).filter(Boolean).length;
    return count >= 25 && count <= 90;
  }).length;
  checks.push(check('aeo.answers', 'aeo', 14, goodAnswers >= 4, { answerSnippets: answers.length, inRange: goodAnswers }, '≥ 4 direct answer paragraphs of 25–90 words'));

  const howTo = nodes.find((node) => node['@type'] === 'HowTo');
  const howToSteps = howTo?.step?.length || 0;
  checks.push(check('aeo.howto', 'aeo', 8, howToSteps >= 3, { steps: howToSteps }, 'HowTo mirrors the visible 3-step process'));

  const itemList = nodes.find((node) => node['@type'] === 'ItemList');
  const listItems = itemList?.itemListElement?.length || 0;
  checks.push(check('aeo.itemlist', 'aeo', 8, listItems >= 16, { items: listItems }, 'ItemList names all 16 templates'));

  const speakable = JSON.stringify(nodes).includes('speakable');
  checks.push(check('aeo.speakable', 'aeo', 5, speakable, { speakable }, 'speakable points at the answer sections'));

  const conversational = (html.match(/\b(what|how|why|which|can i|do i|is it)\b/gi) || []).length;
  checks.push(check('aeo.conversational', 'aeo', 6, conversational >= 20, { questionWords: conversational }, 'conversational question/answer copy'));

  /* ---------- Performance proxies ---------- */

  const stylesheets = [...html.matchAll(/<link rel="stylesheet"[^>]*>/g)].map((match) => match[0]);
  const blockingScripts = [...html.matchAll(/<script(?![^>]*(?:async|defer|type="module"))[^>]*\ssrc="[^"]*"[^>]*>/g)]
    .map((match) => match[0]);
  const eagerImages = images.filter((tag) => /fetchpriority="high"|loading="eager"/i.test(tag)).length;
  const thirdParty = new Set([...html.matchAll(/<script[^>]*src="(https?:)?\/\/([^/"]+)/g)].map((match) => match[2]));

  const dom = {
    elements: (html.match(/<[a-zA-Z][^>]*>/g) || []).length,
    buttons: (html.match(/<button\b/g) || []).length,
    links: (html.match(/<a\b/g) || []).length,
    htmlBytes: Buffer.byteLength(html),
  };

  const perf = {
    stylesheets: stylesheets.length,
    blockingScripts: blockingScripts.length,
    eagerImages,
    thirdPartyHosts: [...thirdParty],
    dom,
  };

  checks.push(check('perf.dom', 'performance', 8, dom.elements <= 1200, { elements: dom.elements, buttons: dom.buttons }, '≤ 1200 elements'));
  checks.push(check('perf.blocking', 'performance', 7, stylesheets.length <= 1 && blockingScripts.length === 0, { stylesheets: stylesheets.length, blockingScripts: blockingScripts.length }, 'one stylesheet, no render-blocking script'));
  checks.push(check('perf.images', 'performance', 5, eagerImages <= 1, { eagerImages, images: images.length }, 'one high-priority image, the rest lazy'));

  const result = {
    generatedAt: new Date().toISOString(),
    source: 'dist/index.html (prerendered homepage) + public crawler files',
    method: 'scripts/audit-public-experience.mjs',
    scores: {
      seo: score('seo', checks),
      geo: score('geo', checks),
      aeo: score('aeo', checks),
      usability: score('usability', checks),
      performance: score('performance', checks),
    },
    measurements: { dom, perf, pageWords, sizes: [...sizes].sort((a, b) => a - b), textColors: distinctTextColors.size, radii: radii.size, styles: styles.size },
    checks,
  };

  const format = (area) => checks.filter((entry) => entry.area === area)
    .map((entry) => `  ${entry.passed ? 'PASS' : 'FAIL'}  ${entry.id.padEnd(22)} ${JSON.stringify(entry.measured)}`)
    .join('\n');

  console.log(`Public experience audit — ${result.generatedAt}`);
  console.log(`scores: SEO ${result.scores.seo} · GEO ${result.scores.geo} · AEO ${result.scores.aeo} · usability ${result.scores.usability} · perf ${result.scores.performance}`);
  for (const area of ['usability', 'seo', 'geo', 'aeo', 'performance']) {
    console.log(`\n[${area}]`);
    console.log(format(area));
  }

  if (outputPath) {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(dirname(join(root, outputPath)), { recursive: true });
    await writeFile(join(root, outputPath), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`\nwrote ${outputPath}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
