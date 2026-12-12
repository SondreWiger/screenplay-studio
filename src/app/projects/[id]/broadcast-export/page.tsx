'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui';
import { PageTitle } from '@/components/projects/PageTitle';
import { TVOS_URL } from '@/lib/broadcast-export';

/** Where every old broadcast link lands since 4.0. */
export default function BroadcastExportPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6 md:p-10">
      <PageTitle>Broadcast moved to TVOS</PageTitle>
      <p className="text-surface-300">
        Rundowns, the prompter, wire desk, graphics, vision mixing, master control, streams and the other
        broadcast tools have left Screenplay Studio. TVOS, our live TV production system, does all of it now.
        Your script, schedule, documents and team are still here.
      </p>
      <div className="space-y-3 rounded-xl border border-surface-700 bg-surface-800/50 p-5">
        <h2 className="text-sm font-semibold text-white">Take your broadcast data with you</h2>
        <p className="text-sm text-surface-400">
          One JSON file with every story, rundown, source, contact and log this project had. Download it before the
          old broadcast data is deleted, 90 days after Screenplay Studio 4.0 ships.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/projects/${id}/broadcast-export`} download>
            <Button>Download broadcast data</Button>
          </a>
          {TVOS_URL && (
            <a href={TVOS_URL} target="_blank" rel="noreferrer">
              <Button variant="secondary">Open TVOS</Button>
            </a>
          )}
        </div>
      </div>
      <Link href={`/projects/${id}/script`} className="text-sm text-surface-400 hover:text-white">Go to the script →</Link>
    </div>
  );
}
