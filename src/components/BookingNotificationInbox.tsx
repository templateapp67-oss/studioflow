import { SearchField } from './search/Search';
import { matchSearch } from '../lib/search';
import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Notification = {
  id: string;
  title: string;
  message: string;
  link: string | null;
  read_at: string | null;
};

const pageSize = 20;

function internalLink(link: string | null) {
  if (!link?.startsWith('/') || link.startsWith('//') || /[\\\s]/.test(link)) return null;
  const url = new URL(link, window.location.origin);
  return url.origin === window.location.origin ? link : null;
}

export function BookingNotificationInbox({
  userId,
  onNavigate,
  iconOnly = false,
}: {
  userId: string;
  onNavigate?: (link: string) => void;
  iconOnly?: boolean;
}) {
  const [rows, setRows] = useState<Notification[]>([]);
  const [search,setSearch]=useState('');
  const shown=rows.filter(row=>matchSearch(search,row.title,row.message));
  const [unread, setUnread] = useState(0);
  const [limit, setLimit] = useState(pageSize);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [readError, setReadError] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    let pending: AbortController | undefined;
    const load = async () => {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const result = await Promise.all([
        supabase.from('in_app_notifications').select('id,title,message,link,read_at')
          .eq('owner_id', userId).order('created_at', { ascending: false })
          .order('id', { ascending: false }).limit(limit + 1).abortSignal(request.signal),
        supabase.from('in_app_notifications').select('id', { count: 'exact', head: true })
          .eq('owner_id', userId).is('read_at', null).abortSignal(request.signal),
      ]).catch(() => null);
      if (!active || request.signal.aborted) return;
      setReady(true);
      if (!result || result.some(response => response.error)) {
        setError(true);
        return;
      }
      setError(false);
      setRows(result[0].data || []);
      setUnread(result[1].count || 0);
    };

    const filter = { schema: 'public', table: 'in_app_notifications', filter: `owner_id=eq.${userId}` };
    const channel = supabase.channel(`booking-inbox:${userId}:${crypto.randomUUID()}`)
      .on('postgres_changes', { ...filter, event: 'INSERT' }, () => void load())
      .on('postgres_changes', { ...filter, event: 'UPDATE' }, () => void load())
      .subscribe(status => { if (status === 'SUBSCRIBED') void load(); });
    const onFocus = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const poll = setInterval(onFocus, 60_000);
    void load();

    return () => {
      active = false;
      pending?.abort();
      clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [userId, limit, refresh]);

  async function markRead(row: Notification) {
    if (row.read_at) return;
    setReadError(false);
    try {
      const { error } = await supabase.from('in_app_notifications')
        .update({ read_at: new Date().toISOString() }).eq('id', row.id)
        .eq('owner_id', userId).is('read_at', null)
        .abortSignal(AbortSignal.timeout(4000));
      if (error) throw error;
      setRefresh(value => value + 1);
    } catch {
      setReadError(true);
    }
  }

  return (
    <details className="relative text-left">
      <summary aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2">
        <Bell aria-hidden="true" size={18} /> {!iconOnly && 'Notifications'}
        {unread > 0 && <span aria-hidden="true" className="rounded-full bg-violet-700 px-2 text-white">{unread}</span>}
      </summary>
      <section aria-label="Notification inbox"
        className="absolute right-0 z-30 mt-1 max-h-[55vh] w-[min(22rem,calc(100vw-2rem))] overflow-auto rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-lg">
        {!ready && <p role="status">Loading notifications…</p>}
        {error && <p role="status">Could not load notifications. <button type="button" className="underline" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
        {readError && <p role="status">Could not mark as read. Try again.</p>}
        {ready && !error && rows.length === 0 && <p>No notifications yet.</p>}
        {rows.length>0 && <SearchField label="Search notifications" value={search} onChange={setSearch} count={shown.length}/>}
        <ul className="divide-y divide-slate-200">
          {shown.slice(0, limit).map(row => {
            const link = internalLink(row.link);
            return <li key={row.id} className="py-2">
              {link ? <a className="block min-h-11" href={link} onClick={async event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                  void markRead(row);
                  return;
                }
                event.preventDefault();
                const disclosure = event.currentTarget.closest('details');
                await markRead(row);
                if (disclosure) disclosure.open = false;
                if (onNavigate) onNavigate(link);
                else window.location.assign(link);
              }}><strong>{row.title}</strong><p>{row.message}</p></a>
                : <><strong>{row.title}</strong><p>{row.message}</p></>}
              {!row.read_at && <button type="button" className="min-h-11 text-sm underline" onClick={() => void markRead(row)}>Mark as read</button>}
            </li>;
          })}
        </ul>
        {shown.length > limit && <button type="button" className="min-h-11 underline" onClick={() => setLimit(value => value + pageSize)}>Load more</button>}
      </section>
    </details>
  );
}
