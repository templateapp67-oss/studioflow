export type BookingListCursor = { startsAt: string; id: string };
export type BookingListPage<T> = { items: T[]; nextCursor: BookingListCursor | null; hasMore: boolean };

export interface BookingListAdapterDependencies<T> {
  pageSize?: number;
  fetchPage(input: { userId: string; cursor: BookingListCursor | null; limit: number }): Promise<T[]>;
  getCursor(item: T): BookingListCursor | null;
}

/** Deterministic composite-cursor adapter; fetchPage must retain the caller's RLS/ownership filter. */
export function createBookingListAdapter<T extends { id: string }>(dependencies: BookingListAdapterDependencies<T>) {
  const pageSize = Math.max(1, Math.min(100, Math.floor(dependencies.pageSize ?? 25)));
  return {
    async list(input: { userId: string; cursor?: BookingListCursor | null }): Promise<BookingListPage<T>> {
      const userId = String(input.userId ?? "").trim();
      if (!userId) throw new Error("A signed-in customer is required to load bookings.");
      const cursor = input.cursor ?? null;
      if (cursor && (!Number.isFinite(Date.parse(cursor.startsAt)) || !cursor.id.trim())) {
        throw new Error("The booking history cursor is invalid. Refresh the list and try again.");
      }
      const rows = await dependencies.fetchPage({ userId, cursor, limit: pageSize + 1 });
      const unique: T[] = [];
      const seen = new Set<string>();
      for (const row of rows) {
        if (!row || typeof row.id !== "string" || !row.id || seen.has(row.id)) continue;
        seen.add(row.id);
        unique.push(row);
      }
      const hasExtra = unique.length > pageSize;
      const items = unique.slice(0, pageSize);
      const tail = items.length ? dependencies.getCursor(items[items.length - 1]) : null;
      const advances = Boolean(tail && (!cursor || tail.id !== cursor.id || tail.startsAt !== cursor.startsAt));
      const hasMore = hasExtra && advances;
      return { items, nextCursor: hasMore ? tail : null, hasMore };
    },
  };
}
