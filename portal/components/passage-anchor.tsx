'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Citations link to a passage as /knowledge/<doc>#p-<id> (briefs, explanations and chats keep such
 * links). A document shows its passages a page at a time, so when the linked passage is not on this
 * page, open the page that holds it; the server finds it from ?passage=.
 */
export function PassageAnchor({ docId }: { docId: string }) {
  const router = useRouter();
  useEffect(() => {
    const open = () => {
      const id = window.location.hash.match(/^#p-([\w-]+)$/)?.[1];
      if (!id || document.getElementById(`p-${id}`)) return;
      router.replace(`/knowledge/${docId}?passage=${encodeURIComponent(id)}#p-${id}`);
    };
    open();
    // A link to another passage of this document changes only the hash.
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [docId, router]);
  return null;
}
