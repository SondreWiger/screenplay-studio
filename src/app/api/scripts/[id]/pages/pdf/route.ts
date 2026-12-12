import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { printableScript, PagesError } from '@/lib/pager/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/scripts/:id/pages/pdf[?changed=1]
 * The script as paged by the one pager. With changed=1 on a locked script:
 * only the pages changed since the last issued set, with revision header and asterisks.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { supabase } = supabaseForRequest(req);
    const { data } = await supabase.auth.getUser();
    if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
    const onlyChanged = req.nextUrl.searchParams.get('changed') === '1';
    const { pdf, title } = await printableScript(supabase, params.id, onlyChanged);
    const name = `${title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'script'}.pdf`;
    return new NextResponse(Buffer.from(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"` },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: e instanceof PagesError ? e.status : 500 });
  }
}
