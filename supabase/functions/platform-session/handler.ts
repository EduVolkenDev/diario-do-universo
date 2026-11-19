type Identity = { id: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean };
type Dependencies = {
  authenticate: (token: string) => Promise<Identity | null>;
  claim: (id: string) => Promise<boolean>;
  issue: (email: string) => Promise<{ tokenHash: string; tokenType: string }>;
};
const origins = new Set(['https://palavrasdouniverso.com', 'https://www.palavrasdouniverso.com']);

export function createPlatformSessionHandler(dependencies: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get('origin') ?? '';
    const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' });
    const reply = (body: object, status = 200) => Response.json(body, { status, headers });
    if (!origins.has(origin)) return reply({ error: 'Origin denied' }, 403);
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'authorization, content-type, apikey');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply({ error: 'Method denied' }, 405);
    const authorization = request.headers.get('authorization') ?? '';
    if (!authorization.startsWith('Bearer ') || authorization.length > 16000) return reply({ error: 'Authentication required' }, 401);
    try {
      const user = await dependencies.authenticate(authorization.slice(7));
      if (!user?.email || !user.email_confirmed_at || user.is_anonymous) return reply({ error: 'Verified platform account required' }, 401);
      if (!await dependencies.claim(user.id)) return reply({ error: 'Please retry shortly' }, 429);
      const token = await dependencies.issue(user.email.trim().toLowerCase());
      return reply(token);
    } catch {
      console.error('platform_session_exchange_failed');
      return reply({ error: 'Platform sign-in temporarily unavailable' }, 503);
    }
  };
}
