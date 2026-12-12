import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { BROADCAST_TABLES, BROADCAST_CHILD_TABLES } from '@/lib/broadcast-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/:id/broadcast-export
 * Every row of the project's old broadcast tables as one JSON download.
 * Read as the signed-in user, so row-level security decides what's included.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const { supabase } = supabaseForRequest(req);
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const { data: project } = await supabase.from('projects').select('id, title, project_type').eq('id', params.id).maybeSingle();
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

  const tables: Record<string, unknown[]> = {};
  const errors: Record<string, string> = {};
  await Promise.all(BROADCAST_TABLES.map(async (t) => {
    try {
      tables[t] = await fetchAll(() => supabase.from(t).select('*').eq('project_id', params.id).order('created_at'));
    } catch (e) {
      tables[t] = [];
      errors[t] = e instanceof Error ? e.message : 'read failed';
    }
  }));
  for (const c of BROADCAST_CHILD_TABLES) {
    const ids = (tables[c.parent] as { id: string }[]).map((r) => r.id);
    tables[c.table] = [];
    for (let i = 0; i < ids.length; i += 200) {
      try {
        tables[c.table].push(...await fetchAll(() => supabase.from(c.table).select('*').in(c.key, ids.slice(i, i + 200)).order('created_at')));
      } catch (e) {
        errors[c.table] = e instanceof Error ? e.message : 'read failed';
      }
    }
  }

  const body = JSON.stringify({
    format: 'screenplay-studio/broadcast-export@1',
    exported_at: new Date().toISOString(),
    project,
    tables,
    ...(Object.keys(errors).length ? { errors } : {}),
  }, null, 2);
  const name = `${(project.title || 'project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'project'}-broadcast.json`;
  return new NextResponse(body, {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${name}"` },
  });
}
