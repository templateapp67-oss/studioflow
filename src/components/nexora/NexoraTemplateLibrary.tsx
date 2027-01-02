import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import './NexoraTemplateLibrary.css';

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
  const [pill, setPill] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    const row = localRowRef.current;
    if (!row) return;
    const measure = () => {
      const active = row.querySelector<HTMLButtonElement>('[data-category-filter][aria-pressed="true"]');
      if (!active) {
        setPill(null);
        return;
      }
      const next = {
        left: active.offsetLeft,
        top: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      };
      setPill((current) => current
        && current.left === next.left
        && current.top === next.top
        && current.width === next.width
        && current.height === next.height
        ? current
        : next);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(row);
    row.querySelectorAll('[data-category-filter]').forEach((button) => observer?.observe(button));
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [activeCategory, filters]);

  const assignRowRef = useCallback((node: HTMLDivElement | null) => {
    localRowRef.current = node;
    if (rowRef) (rowRef as { current: HTMLDivElement | null }).current = node;
  }, [rowRef]);

  return (
    <div
      ref={assignRowRef}
      role="group"
      aria-label="Filter templates by category"
      tabIndex={0}
      data-tab-pill-glide
      className="nx-home-filter-row nx-template-filter-row relative flex gap-2 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)]"
    >
      <span
        className="nx-template-filter-indicator"
        aria-hidden="true"
        style={pill ? {
          opacity: 1,
          width: pill.width,
          height: pill.height,
          transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
        } : { opacity: 0 }}
      />
      {filters.map((filter) => {
        const selected = filter.id === activeCategory;
        return (
          <button
            key={filter.id}
            type="button"
            aria-pressed={selected}
            data-category-filter={filter.id}
            onClick={() => onSelect(filter.id)}
            className={`nx-home-filter nx-home-filter--pill shrink-0 nx-t-small ${selected ? 'font-bold' : 'font-semibold'} ${
              homepage ? '' : 'text-[var(--nx-ink-body)]'
            }`}
          >
            <span className="nx-t-caption font-bold nx-muted" aria-hidden="true">{filter.count}</span>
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
  const setActiveCategory = useCallback((categoryId: string) => {
    setInternalCategory(categoryId);
    onCategoryChange?.(categoryId);
    onActiveCategoryChange?.(categoryId);
  }, [onCategoryChange, onActiveCategoryChange]);
  const [query, setQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const filterRowRef = useRef<HTMLDivElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreSearchFocusRef = useRef(false);

  const ordered = useMemo(() => sortTemplatesByPriority(templates), [templates]);
  const searchIndex = useMemo(
    () => new Map(ordered.map((template) => [template.id, nexoraSearchIndex(nexoraTemplateMeta(template.id)!, template)])),
    [ordered],
  );
  const filters = useMemo(() => nexoraCategoryFilters(ordered), [ordered]);

  const visible = useMemo(
    () => ordered.filter((template) => {
      const meta = nexoraTemplateMeta(template.id);
      if (activeCategory !== 'all' && meta?.categoryId !== activeCategory) return false;
      return nexoraMatchesSearch(searchIndex.get(template.id) || '', query);
    }),
    [ordered, activeCategory, query, searchIndex],
  );

  const activeFilter = filters.find((filter) => filter.id === activeCategory) || filters[0];
  const trimmedQuery = query.trim();
  const selectCategory = (id: string) => {
    setActiveCategory(id);
    listRef.current?.scrollIntoView?.({ block: 'nearest' });
  };

  useEffect(() => {
    const row = filterRowRef.current;
    const chip = row?.querySelector<HTMLElement>('[data-category-filter][aria-pressed="true"]');
    if (!row || !chip || typeof window === 'undefined') return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const left = chip.offsetLeft - (row.clientWidth - chip.clientWidth) / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [activeCategory]);

  useEffect(() => {
    if (searchExpanded) {
      searchInputRef.current?.focus();
      return;
    }
    if (restoreSearchFocusRef.current) {
      restoreSearchFocusRef.current = false;
      searchTriggerRef.current?.focus();
    }
  }, [searchExpanded]);

  useEffect(() => {
    if (!searchExpanded) return;
    const handlePointerDown = (event: PointerEvent) => {
      const container = searchContainerRef.current;
      if (container?.contains(event.target as Node)) return;
      if (!query.trim()) setSearchExpanded(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [searchExpanded, query]);

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (query.trim()) {
      setQuery('');
      return;
    }
    restoreSearchFocusRef.current = true;
    setSearchExpanded(false);
  };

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
        <div
          ref={searchContainerRef}
          data-nexora-search
          data-search-expanded={searchExpanded ? 'true' : 'false'}
          onKeyDown={handleSearchKeyDown}
          className={`flex w-full flex-col gap-1.5 transition-[width] duration-200 ease-out motion-reduce:transition-none ${searchExpanded ? 'lg:w-72' : 'lg:w-11'}`}
        >
          {!searchExpanded ? (
            <button
              ref={searchTriggerRef}
              type="button"
              aria-label="Open template search"
              aria-expanded="false"
              onClick={() => setSearchExpanded(true)}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border nx-border nx-surface nx-ink transition-colors hover:bg-[var(--nx-surface-tint)] hover:border-[var(--nx-border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)] lg:w-11"
            >
              <Search size={17} aria-hidden="true" />
              <span className="nx-t-small font-semibold lg:sr-only">Search templates</span>
            </button>
          ) : (
            <div id="nexora-template-search-panel" role="search" className="flex w-full flex-col gap-1.5">
              <label htmlFor="nexora-template-search" className="nx-t-small font-semibold nx-ink">Search templates</label>
              <div className="relative w-full">
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 nx-muted" />
                <input
                  ref={searchInputRef}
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
                <button
                  type="button"
                  onClick={() => {
                    if (query) {
                      setQuery('');
                      return;
                    }
                    restoreSearchFocusRef.current = true;
                    setSearchExpanded(false);
                  }}
                  aria-label={query ? 'Clear template search' : 'Close template search'}
                  className="nx-home-icon-btn absolute right-0 top-1/2 -translate-y-1/2"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {showCategoryFilters && (
        <NexoraCategoryFilters
          filters={filters}
          activeCategory={activeCategory}
          onSelect={selectCategory}
          rowRef={filterRowRef}
          homepage={useHomepageActions}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="nx-t-small font-bold nx-ink">Categories</p>
        <p className="nx-t-small nx-muted" role="status" aria-live="polite">
          <span className="font-bold nx-accent">{activeFilter.label}</span> · showing {visible.length} of {ordered.length} templates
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
}> = ({ template, meta, isActive = false, onPreview, onCustomize }) => {
  const articleId = `nexora-template-${meta.templateNumber}`;

  return (
    <article
      id={articleId}
      data-template-id={template.id}
      data-template-rank={meta.priorityRank}
      aria-labelledby={`${articleId}-title`}
      className={`group flex flex-col overflow-hidden rounded-2xl border nx-surface motion-safe:transition-shadow motion-safe:duration-200 hover:shadow-lg ${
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
