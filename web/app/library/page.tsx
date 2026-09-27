import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LibraryView } from '@/components/LibraryView';
import { LoadingGrid } from '@/components/States';

export const metadata: Metadata = { title: 'Library' };

export default function LibraryPage() {
  return (
    <Suspense fallback={<div className="container" style={{ paddingTop: 32 }}><LoadingGrid count={9} /></div>}>
      <LibraryView />
    </Suspense>
  );
}
