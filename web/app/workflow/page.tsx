import { Suspense } from 'react';
import type { Metadata } from 'next';
import { WorkflowView } from '@/components/WorkflowView';
import { LoadingGrid } from '@/components/States';

export const metadata: Metadata = { title: 'Workflow' };

/** One static page; the workflow is resolved client-side from ?id= via its metadata shard. */
export default function WorkflowPage() {
  return (
    <Suspense fallback={<div className="container detail"><LoadingGrid count={2} /></div>}>
      <WorkflowView />
    </Suspense>
  );
}
