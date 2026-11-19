import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { createPlatformSessionHandler } from './handler.ts';

const platformUrl = 'https://matykrddzfjcswqjanly.supabase.co';
const platformKey = "sb_publishable_iA4fb1K2O8vP4Kq2lF-Ifg_D2nOn6mx";
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(createPlatformSessionHandler({
  async authenticate(token) {
    const response = await fetch(`${platformUrl}/auth/v1/user`, {
      headers: { apikey: platformKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error('Platform authentication unavailable');
    return response.json();
  },
  async claim(id) {
    const { data, error } = await admin.rpc('claim_diary_platform_session', { platform_user_id: id });
    if (error) throw new Error('Session limit unavailable');
    return data === true;
  },
  async issue(email) {
    const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (error || !data.properties?.hashed_token) throw new Error('Session unavailable');
    const tokenType = data.properties.verification_type;
    if (tokenType !== 'magiclink' && tokenType !== 'signup') throw new Error('Unexpected token type');
    return { tokenHash: data.properties.hashed_token, tokenType };
  },
}));
