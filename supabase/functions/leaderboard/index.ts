import { handleLeaderboardRequest } from '../../../server/api.ts';
import acceptance from './acceptance-config.json' with { type: 'json' };

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
Deno.serve((request: Request) => {
  if (url !== 'https://detgnlgsdehntggaakxn.supabase.co' || !serviceKey) {
    return Response.json({ ok: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: true } }, { status: 503 });
  }
  return handleLeaderboardRequest(request, { url, serviceKey,
    ...(acceptance.hash ? { acceptance } : {}),
    observe: event => console.info(JSON.stringify({ event: 'fh_api', region: Deno.env.get('SB_REGION'), ...event })),
  });
});
