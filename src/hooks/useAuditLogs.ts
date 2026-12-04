import { useCallback, useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AuditLogEntry } from '../types/admin';

const PAGE_STEP = 50;

/**
 * Lazy-loaded, paginated Firestore listener for `/auditLogs`.
 * Only subscribes when `enabled` is true (e.g., when Admin opens Settings),
 * ensuring zero Firestore reads on normal workspace startup.
 */
export function useAuditLogs(enabled: boolean) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageLimit, setPageLimit] = useState(PAGE_STEP);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setLogs([]);
      setHasMore(false);
      setLoading(false);
      return;
    }

    setLoading(true);
    const q = query(
      collection(db, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(pageLimit + 1)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs;
        setHasMore(docs.length > pageLimit);
        const sliced = docs.slice(0, pageLimit).map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditLogEntry, 'id'>),
        }));
        setLogs(sliced);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'auditLogs');
      }
    );

    return () => unsub();
  }, [enabled, pageLimit]);

  const loadMore = useCallback(() => {
    setPageLimit((prev) => Math.min(500, prev + PAGE_STEP));
  }, []);

  return {
    auditLogs: logs,
    loadingAuditLogs: loading,
    hasMoreAuditLogs: hasMore,
    loadMoreAuditLogs: loadMore,
  };
}
