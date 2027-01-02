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
}> = ({ filters, activeCategory, onSelect, rowRef, homepage = false }) => (
  <div
    ref={rowRef}
    role="group"
    aria-label="Filter templates by category"
    tabIndex={0}
    className="nx-home-filter-row flex gap-2 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)]"
  >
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
  const [searchOpen, setSearchOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filterRowRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen || typeof document === 'undefined') return;

    const handlePointerDown = (event: PointerEvent) => {
      const container = searchContainerRef.current;
      if (!container || (event.target && container.contains(event.target as Node))) return;
      if (!query.trim()) {
        setQuery('');
        setSearchOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [searchOpen, query]);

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
        <div className="flex w-full items-center justify-end lg:w-72">
          <div
            ref={searchContainerRef}
            data-nexora-template-search
            className={`relative ml-auto h-11 min-w-0 overflow-hidden rounded-xl border transition-[width,background-color,border-color,box-shadow] duration-300 ease-out motion-reduce:transition-none focus-within:border-[var(--nx-accent)] focus-within:ring-4 focus-within:ring-[rgba(122,78,143,0.12)] ${
              searchOpen
                ? 'w-full nx-border nx-surface shadow-sm md:w-80 lg:w-72'
                : 'w-11 border-transparent bg-transparent'
            }`}
          >
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open template search"
              aria-controls="nexora-template-search"
              aria-expanded={searchOpen}
              aria-hidden={searchOpen}
              tabIndex={searchOpen ? -1 : 0}
              className={`nx-home-icon-btn absolute inset-y-0 left-0 z-10 transition-opacity duration-200 motion-reduce:transition-none ${
                searchOpen ? 'pointer-events-none opacity-0' : 'opacity-100'
              }`}
            >
              <Search size={18} aria-hidden="true" />
            </button>
            <Search
              size={16}
              aria-hidden="true"
              className={`pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 nx-muted transition-opacity duration-200 motion-reduce:transition-none ${
                searchOpen ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <label htmlFor="nexora-template-search" className="sr-only">Search templates</label>
            <input
              ref={searchInputRef}
              id="nexora-template-search"
              type="search"
              role="searchbox"
              value={query}
              disabled={!searchOpen}
              tabIndex={searchOpen ? 0 : -1}
              aria-hidden={!searchOpen}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                if (query.trim()) {
                  setQuery('');
                  return;
                }
                setSearchOpen(false);
              }}
              placeholder="Search templates, categories or styles..."
              aria-label="Search templates, categories or styles"
              enterKeyHint="search"
              autoComplete="off"
              className={`h-11 w-full rounded-xl bg-transparent py-2 pl-10 pr-11 nx-t-body nx-ink outline-none transition-opacity duration-200 motion-reduce:transition-none ${
                searchOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            />
            {searchOpen && query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear template search"
                className="nx-home-icon-btn absolute right-0 top-1/2 -translate-y-1/2"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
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
