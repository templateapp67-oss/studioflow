import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
import { Search, X, ArrowRight, LayoutGrid } from 'lucide-react';
import type { BusinessTypeId, CategoryTemplateConfig } from '../../types';
import type { NexoraTemplateCardData } from '../../lib/nexoraPublicTemplates';
import {
  nexoraCategoryFilters,
  nexoraSearchIndex,
  nexoraMatchesSearch,
  nexoraTemplateMeta,
  nexoraTemplatePagePath,
  sortTemplatesByPriority,
  type NexoraTemplateMeta,
} from '../../lib/nexoraTemplateCatalogue';
import { NexoraLogo, NexoraBrandMark, CategoryIconTile } from './NexoraBrand';
import { StarBorderWrap } from '../StarBorderWrap';
import { nexoraPreviewImage, nexoraPreviewImageFallback } from '../../lib/nexoraPreviewImages';
import './NexoraVelocityTilt.css';

export interface NexoraTemplateLibraryProps {
  /** Templates to show. Always re-sorted into the fixed NEXORA priority order. */
  templates: NexoraTemplateCardData[];
  onPreview: (id: BusinessTypeId) => void;
  /** Opens the owner editor for exactly this template. */
  onCustomize: (id: BusinessTypeId) => void;
  activeTemplateId?: string;
  /** Controlled category state, shared with any other category entry point. */
  activeCategory?: string;
  onCategoryChange?: (categoryId: string) => void;
  /** Backward-compatible aliases used by the interim public page on main. */
  activeCategoryId?: string;
  /** Use the homepage-scoped CTA system only on the public marketing homepage. */
  appearance?: 'default' | 'public-homepage';
  onActiveCategoryChange?: (categoryId: string) => void;
  showCategoryFilters?: boolean;
}

/**
 * The single NEXORA category filter.
 *
 * The homepage used to render two competing filter systems — category shortcut
 * cards in one section and a chip row in the library — which made the same
 * choice look like two different controls. Every category entry point now calls
 * this component, and the library owns the only state that filters the grid.
 */
export const NexoraCategoryFilters: React.FC<{
  filters: ReturnType<typeof nexoraCategoryFilters>;
  activeCategory: string;
  onSelect: (id: string) => void;
  rowRef?: React.RefObject<HTMLDivElement | null>;
  homepage?: boolean;
}> = ({ filters, activeCategory, onSelect, rowRef, homepage = false }) => {
  const localRowRef = useRef<HTMLDivElement>(null);
  const resolvedRowRef = rowRef ?? localRowRef;
  const [glideBox, setGlideBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const measureGlide = useCallback(() => {
    const row = resolvedRowRef.current;
    const selected = row?.querySelector<HTMLButtonElement>('[data-category-filter][aria-pressed="true"]');
    if (!row || !selected) {
      setGlideBox(null);
      return;
    }
    const next = {
      x: selected.offsetLeft,
      y: selected.offsetTop,
      width: selected.offsetWidth,
      height: selected.offsetHeight,
    };
    setGlideBox((current) => current
      && current.x === next.x
      && current.y === next.y
      && current.width === next.width
      && current.height === next.height
      ? current
      : next);
  }, [resolvedRowRef]);

  useIsomorphicLayoutEffect(() => {
    const row = resolvedRowRef.current;
    if (!row) return;
    measureGlide();
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(measureGlide)
      : null;
    observer?.observe(row);
    row.querySelectorAll<HTMLButtonElement>('[data-category-filter]').forEach((button) => observer?.observe(button));
    window.addEventListener('resize', measureGlide, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measureGlide);
    };
  }, [filters, activeCategory, measureGlide, resolvedRowRef]);

  const handleRowKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-category-filter]'));
    if (!buttons.length) return;
    const currentIndex = buttons.findIndex((button) => button.dataset.categoryFilter === activeCategory);
    const nextIndex = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
      : (Math.max(0, currentIndex) + (key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    const nextButton = buttons[nextIndex];
    if (!nextButton) return;
    event.preventDefault();
    nextButton.focus();
    const nextCategory = nextButton.dataset.categoryFilter;
    if (nextCategory) onSelect(nextCategory);
  }, [activeCategory, onSelect]);

  const handleFilterKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>) => {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
    const row = resolvedRowRef.current;
    if (!row) return;
    const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>('[data-category-filter]'));
    const currentIndex = buttons.indexOf(event.currentTarget);
    if (currentIndex < 0 || buttons.length === 0) return;
    const nextIndex = key === 'Home'
      ? 0
      : key === 'End'
        ? buttons.length - 1
        : (currentIndex + (key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    const nextButton = buttons[nextIndex];
    if (!nextButton) return;
    event.preventDefault();
    nextButton.focus();
    const nextCategory = nextButton.dataset.categoryFilter;
    if (nextCategory) onSelect(nextCategory);
  }, [onSelect, resolvedRowRef]);

  return (
    <div
      ref={resolvedRowRef}
      role="group"
      aria-label="Filter templates by category"
      tabIndex={0}
      onKeyDown={handleRowKeyDown}
      className="nx-home-filter-row relative isolate flex gap-2 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)]"
      data-category-glide-row
    >
      <span
        aria-hidden="true"
        data-category-glide
        data-glide-ready={glideBox ? 'true' : 'false'}
        className="nx-home-filter-glide"
        style={{
          width: glideBox?.width ?? 0,
          height: glideBox?.height ?? 0,
          transform: `translate3d(${glideBox?.x ?? 0}px, ${glideBox?.y ?? 0}px, 0)`,
        }}
      />
      {filters.map((filter) => {
        const selected = filter.id === activeCategory;
        return (
          <button
            key={filter.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${filter.label}, ${filter.count} matching ${filter.count === 1 ? 'template' : 'templates'}`}
            data-category-filter={filter.id}
            onClick={() => onSelect(filter.id)}
            onKeyDown={handleFilterKeyDown}
            className={`nx-home-filter nx-home-filter--pill shrink-0 nx-t-small font-semibold ${
              homepage ? '' : 'text-[var(--nx-ink-body)]'
            }`}
          >
            <span className="nx-t-caption font-bold nx-muted nx-home-filter-count" aria-hidden="true">{filter.count}</span>
            <span>{filter.label}</span>
          </button>
        );
      })}
    </div>
  );
};

/**
 * NEXORA Template Library: one category filter row, one search field and the
 * sixteen priority-ordered template cards.
 *
 * Cards carry only what the choice needs: artwork, template number, name,
 * category and a one-line description. Badges, "best for", the sample service
 * list, city and price-range metadata live on the preview page, so sixteen cards
 * stay scannable instead of reading like sixteen spec sheets.
 */
export const NexoraTemplateLibrary: React.FC<NexoraTemplateLibraryProps> = ({
  templates,
  onPreview,
  onCustomize,
  activeTemplateId,
  activeCategory: controlledCategory,
  onCategoryChange,
  activeCategoryId,
  onActiveCategoryChange,
  showCategoryFilters = true,
  appearance = 'default',
}) => {
  const [internalCategory, setInternalCategory] = useState('all');
  const useHomepageActions = appearance === 'public-homepage';
  const activeCategory = controlledCategory ?? activeCategoryId ?? internalCategory;
  const categoryIsControlled = controlledCategory !== undefined || activeCategoryId !== undefined;
  const setActiveCategory = useCallback((categoryId: string) => {
    if (!categoryIsControlled) setInternalCategory(categoryId);
    onCategoryChange?.(categoryId);
    onActiveCategoryChange?.(categoryId);
  }, [categoryIsControlled, onCategoryChange, onActiveCategoryChange]);
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const filterRowRef = useRef<HTMLDivElement>(null);

  const ordered = useMemo(() => sortTemplatesByPriority(templates), [templates]);
  const searchIndex = useMemo(
    () => new Map(ordered.map((template) => [template.id, nexoraSearchIndex(nexoraTemplateMeta(template.id)!, template)])),
    [ordered],
  );
  const filters = useMemo(() => nexoraCategoryFilters(ordered), [ordered]);
  const filtersWithSearchCounts = useMemo(() => filters.map((filter) => {
    const count = ordered.reduce((total, template) => {
      const meta = nexoraTemplateMeta(template.id);
      if (filter.id !== 'all' && meta?.categoryId !== filter.id) return total;
      return total + (nexoraMatchesSearch(searchIndex.get(template.id) || '', query) ? 1 : 0);
    }, 0);
    return { ...filter, count };
  }), [filters, ordered, searchIndex, query]);

  const visible = useMemo(
    () => ordered.filter((template) => {
      const meta = nexoraTemplateMeta(template.id);
      if (activeCategory !== 'all' && meta?.categoryId !== activeCategory) return false;
      return nexoraMatchesSearch(searchIndex.get(template.id) || '', query);
    }),
    [ordered, activeCategory, query, searchIndex],
  );

  const activeFilter = filtersWithSearchCounts.find((filter) => filter.id === activeCategory) || filtersWithSearchCounts[0];
  const trimmedQuery = query.trim();
  const selectCategory = useCallback((id: string) => {
    setActiveCategory(id);
    listRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [setActiveCategory]);

  useEffect(() => {
    const row = filterRowRef.current;
    const chip = row?.querySelector<HTMLElement>('[data-category-filter][aria-pressed="true"]');
    if (!row || !chip || typeof window === 'undefined') return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (row.scrollWidth <= row.clientWidth) return;
    const left = chip.offsetLeft - (row.clientWidth - chip.clientWidth) / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [activeCategory, filters]);

  const reset = () => {
    setActiveCategory('all');
    setQuery('');
  };

  return (
    <section id="nexora-template-library" data-nexora-template-library aria-labelledby="nexora-library-title" className="flex flex-col gap-4 scroll-mt-24">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <NexoraLogo size="sm" />
          <h2 id="nexora-library-title" className="mt-2 nx-t-heading font-extrabold tracking-tight nx-ink" style={{ textWrap: 'balance' }}>
            Explore 16 salon website templates
          </h2>
          <p className="mt-2 nx-t-body nx-body-ink">
            Every NEXORA template belongs to one salon category, so you can see which business it was designed for
            before you open it. Previews are free and need no account.
          </p>
        </div>
        <div className="flex w-full flex-col gap-1.5 lg:w-72">
          <label htmlFor="nexora-template-search" className="nx-t-small font-semibold nx-ink">Search templates</label>
          <div className="relative w-full">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 nx-muted" />
            <input
              id="nexora-template-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name, category or keyword"
              aria-label="Search templates by name, category, salon type, service or keyword"
              enterKeyHint="search"
              autoComplete="off"
              className="h-11 w-full rounded-xl border nx-border nx-surface pl-9 pr-12 nx-t-body nx-ink outline-none focus:border-[var(--nx-accent)] focus:ring-4 focus:ring-[rgba(122,78,143,0.12)]"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear template search" className="nx-home-icon-btn absolute right-0 top-1/2 -translate-y-1/2">
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {showCategoryFilters && (
        <NexoraCategoryFilters
          filters={filtersWithSearchCounts}
          activeCategory={activeCategory}
          onSelect={selectCategory}
          rowRef={filterRowRef}
          homepage={useHomepageActions}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="nx-t-small font-bold nx-ink">Categories</p>
        <p className="nx-t-small nx-muted" role="status" aria-live="polite">
          <span className="font-bold nx-accent">{activeFilter.label}</span> · showing {visible.length} of {filtersWithSearchCounts[0]?.count ?? ordered.length} matching templates
          {trimmedQuery ? ` · “${trimmedQuery}”` : ''}
        </p>
        {(activeCategory !== 'all' || trimmedQuery) && (
          <button type="button" onClick={reset} className="nx-home-btn nx-home-btn--quiet">
            <X size={14} aria-hidden="true" /> Reset filters
          </button>
        )}
      </div>

      <div ref={listRef} data-template-grid className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map((template) => (
          <NexoraTemplateCard
            key={template.id}
            template={template}
            meta={nexoraTemplateMeta(template.id)!}
            isActive={template.id === activeTemplateId}
            onPreview={onPreview}
            onCustomize={onCustomize}
            useHomepageActions={useHomepageActions}
          />
        ))}
      </div>

      {visible.length === 0 && (
        <div className="rounded-2xl border border-dashed nx-border nx-surface px-6 py-8 text-center">
          <LayoutGrid size={24} aria-hidden="true" className="mx-auto mb-2 nx-muted" />
          <p className="nx-t-body font-bold nx-ink">No template matches “{trimmedQuery}”.</p>
          <p className="mx-auto mt-1 max-w-md nx-t-small nx-muted">
            Try a category above, or search words like haircut, barber, nails, beauty, men, bridal, spa or tattoo.
          </p>
          <StarBorderWrap radius={12} className="mt-3">
            <button type="button" onClick={reset} className="nx-home-btn nx-home-btn--primary">
              Show all 16 templates
            </button>
          </StarBorderWrap>
        </div>
      )}
    </section>
  );
};

/**
 * One template card: artwork, number, name, category, one-line description and a
 * single action. Full metadata is on the preview page, linked from the card.
 */
export const NexoraTemplateCard: React.FC<{
  template: NexoraTemplateCardData;
  meta: NexoraTemplateMeta;
  isActive?: boolean;
  onPreview: (id: BusinessTypeId) => void;
  onCustomize: (id: BusinessTypeId) => void;
  compact?: boolean;
  useHomepageActions?: boolean;
}> = ({ template, meta, isActive = false, onPreview, onCustomize, useHomepageActions = false }) => {
  const articleId = `nexora-template-${meta.templateNumber}`;
  const cardRef = useRef<HTMLElement>(null);
  const tiltEnabledRef = useRef(false);
  const pointerInsideRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const targetTiltRef = useRef({ x: 0, y: 0 });
  const currentTiltRef = useRef({ x: 0, y: 0, velocityX: 0, velocityY: 0 });
  const lastPointerRef = useRef<{ x: number; y: number; time: number } | null>(null);

  useEffect(() => {
    if (!useHomepageActions || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const resetInstantly = () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      pointerInsideRef.current = false;
      targetTiltRef.current = { x: 0, y: 0 };
      currentTiltRef.current = { x: 0, y: 0, velocityX: 0, velocityY: 0 };
      lastPointerRef.current = null;
      const element = cardRef.current;
      if (element) {
        element.style.removeProperty('--nx-velocity-tilt-x');
        element.style.removeProperty('--nx-velocity-tilt-y');
        element.dataset.tiltActive = 'false';
      }
    };

    const updateCapability = () => {
      const enabled = finePointer.matches && !reducedMotion.matches;
      tiltEnabledRef.current = enabled;
      if (!enabled) resetInstantly();
    };

    updateCapability();
    finePointer.addEventListener('change', updateCapability);
    reducedMotion.addEventListener('change', updateCapability);
    return () => {
      finePointer.removeEventListener('change', updateCapability);
      reducedMotion.removeEventListener('change', updateCapability);
      tiltEnabledRef.current = false;
      resetInstantly();
    };
  }, [useHomepageActions]);

  const scheduleTiltFrame = useCallback(() => {
    if (frameRef.current !== null) return;
    const animate = () => {
      frameRef.current = null;
      const card = cardRef.current;
      if (!card) return;

      const current = currentTiltRef.current;
      const target = targetTiltRef.current;
      // Damped spring response with a strict 3.7° display bound.
      current.velocityX = (current.velocityX + (target.x - current.x) * 0.18) * 0.72;
      current.velocityY = (current.velocityY + (target.y - current.y) * 0.18) * 0.72;
      current.x = Math.max(-3.7, Math.min(3.7, current.x + current.velocityX));
      current.y = Math.max(-3.7, Math.min(3.7, current.y + current.velocityY));

      const settled = Math.abs(target.x - current.x) < 0.012
        && Math.abs(target.y - current.y) < 0.012
        && Math.abs(current.velocityX) < 0.012
        && Math.abs(current.velocityY) < 0.012;
      if (settled) {
        current.x = target.x;
        current.y = target.y;
        current.velocityX = 0;
        current.velocityY = 0;
      }

      if (!settled || pointerInsideRef.current) {
        card.style.setProperty('--nx-velocity-tilt-x', `${current.x.toFixed(3)}deg`);
        card.style.setProperty('--nx-velocity-tilt-y', `${current.y.toFixed(3)}deg`);
      }
      if (settled && !pointerInsideRef.current && target.x === 0 && target.y === 0) {
        card.style.removeProperty('--nx-velocity-tilt-x');
        card.style.removeProperty('--nx-velocity-tilt-y');
        card.dataset.tiltActive = 'false';
        return;
      }
      if (!settled) frameRef.current = window.requestAnimationFrame(animate);
    };
    frameRef.current = window.requestAnimationFrame(animate);
  }, []);

  const handleCardPointerEnter = (event: React.PointerEvent<HTMLElement>) => {
    if (!useHomepageActions || !tiltEnabledRef.current || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
    pointerInsideRef.current = true;
    event.currentTarget.dataset.tiltActive = 'true';
  };

  const handleCardPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (!useHomepageActions || !tiltEnabledRef.current || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
    const element = cardRef.current;
    if (!element) return;

    const bounds = element.getBoundingClientRect();
    const layoutWidth = element.offsetWidth;
    const layoutHeight = element.offsetHeight;
    if (layoutWidth <= 0 || layoutHeight <= 0) return;

    // Use the visual center but untransformed layout dimensions. This avoids
    // feeding the rotated bounding box back into the next pointer calculation.
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const normalizedX = Math.max(-1, Math.min(1, (event.clientX - centerX) / (layoutWidth / 2)));
    const normalizedY = Math.max(-1, Math.min(1, (event.clientY - centerY) / (layoutHeight / 2)));
    const now = Number.isFinite(event.timeStamp) ? event.timeStamp : performance.now();
    const previous = lastPointerRef.current;
    let velocityX = 0;
    let velocityY = 0;
    if (previous) {
      const elapsed = Math.max(1, now - previous.time);
      velocityX = Math.max(-0.42, Math.min(0.42, ((event.clientX - previous.x) / elapsed) * 0.08));
      velocityY = Math.max(-0.42, Math.min(0.42, ((event.clientY - previous.y) / elapsed) * 0.08));
    }
    lastPointerRef.current = { x: event.clientX, y: event.clientY, time: now };

    // Position provides the primary angle; velocity adds a small, bounded bias.
    targetTiltRef.current = {
      x: Math.max(-3.6, Math.min(3.6, -normalizedY * 3.12 + velocityY)),
      y: Math.max(-3.6, Math.min(3.6, normalizedX * 3.12 - velocityX)),
    };
    scheduleTiltFrame();
  };

  const handleCardPointerLeave = (event: React.PointerEvent<HTMLElement>) => {
    if (!useHomepageActions || !tiltEnabledRef.current || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
    pointerInsideRef.current = false;
    lastPointerRef.current = null;
    targetTiltRef.current = { x: 0, y: 0 };
    scheduleTiltFrame();
  };

  return (
    <article
      ref={cardRef}
      id={articleId}
      data-template-id={template.id}
      data-template-rank={meta.priorityRank}
      data-nexora-velocity-tilt={useHomepageActions ? 'true' : undefined}
      data-tilt-active={useHomepageActions ? 'false' : undefined}
      onPointerEnter={handleCardPointerEnter}
      onPointerMove={handleCardPointerMove}
      onPointerLeave={handleCardPointerLeave}
      aria-labelledby={`${articleId}-title`}
      className={`${useHomepageActions ? 'nx-velocity-tilt' : ''} group flex flex-col overflow-hidden rounded-2xl border nx-surface motion-safe:transition-shadow motion-safe:duration-200 hover:shadow-lg ${
        isActive ? 'border-[var(--nx-accent)] ring-2 ring-[rgba(122,78,143,0.25)]' : 'nx-border'
      }`}
    >
      <button
        type="button"
        onClick={() => onPreview(template.id)}
        aria-label={`Open full preview of ${meta.displayName}`}
        className="block w-full text-left focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[var(--nx-focus-ring)]"
      >
        <span className="block h-44 w-full overflow-hidden nx-surface-deep">
          <img
            src={nexoraPreviewImage(template)}
            data-registry-cover={template.coverImageUrl}
            width={280}
            height={176}
            alt={`${meta.displayName} template preview`}
            loading="lazy"
            decoding="async"
            onError={(event) => {
              const image = event.currentTarget;
              const fallback = nexoraPreviewImageFallback(template);
              if (!fallback || image.dataset.fallbackAttempted === 'true') return;
              image.dataset.fallbackAttempted = 'true';
              image.src = fallback;
            }}
            className="h-full w-full object-cover object-top motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
          />
        </span>
      </button>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="nx-t-caption font-bold tracking-[0.04em] nx-accent">
          <span className="nx-muted mr-1 inline-flex items-center gap-1">
            <NexoraBrandMark size="xs" /> {meta.templateNumber}
          </span>
          {meta.categoryName}
        </p>
        <h3 id={`${articleId}-title`} className="nx-t-lead font-bold leading-snug nx-ink">
          <a href={nexoraTemplatePagePath(template.id)} className="rounded-md hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)]">
            {meta.displayName}
          </a>
        </h3>
        <p className="nx-t-small nx-body-ink">{meta.shortDescription}</p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <StarBorderWrap radius={12}>
            <button
              type="button"
              onClick={() => onCustomize(template.id)}
              aria-label={`Customize ${meta.displayName}`}
              className="nx-home-btn nx-home-btn--secondary"
            >
              Use this template
            </button>
          </StarBorderWrap>
          <a href={nexoraTemplatePagePath(template.id)} className="nx-home-btn nx-home-btn--quiet">
            Details <ArrowRight size={14} aria-hidden="true" />
          </a>
        </div>
      </div>
    </article>
  );
};

/** Compact category chooser used by the onboarding wizard step. */
export const NexoraCategoryPicker: React.FC<{
  templates: CategoryTemplateConfig[];
  selectedId?: string;
  onSelect: (id: CategoryTemplateConfig['id']) => void;
}> = ({ templates, selectedId, onSelect }) => {
  const ordered = sortTemplatesByPriority(templates);
  return (
    <div data-nexora-category-picker className="inline-flex w-full items-center justify-between gap-3 rounded-xl border nx-border nx-surface-tint px-3 py-2.5">
      <span className="inline-flex items-center gap-2 nx-t-caption font-bold uppercase tracking-[0.1em] nx-muted">
        <NexoraBrandMark size="xs" /> NEXORA · 16 templates in priority order
      </span>
      <a href="#nexora-template-library" className="inline-flex min-h-11 items-center nx-t-small font-bold nx-accent hover:underline">
        Category filters <ArrowRight size={13} aria-hidden="true" />
      </a>
      <span className="sr-only">{ordered.map((template) => nexoraTemplateMeta(template.id)?.displayName).join(', ')}</span>
      <span className="sr-only">{selectedId}</span>
      <button type="button" onClick={() => onSelect} className="hidden" aria-hidden="true" tabIndex={-1} />
    </div>
  );
};

export default NexoraTemplateLibrary;
