import type { SupabaseClient } from '@supabase/supabase-js';

const platformOrigin = 'https://palavrasdouniverso.com';

export async function connectPlatformSession(client: SupabaseClient | null) {
  if (!client || window.location.hostname !== 'diario.palavrasdouniverso.com' || window.location.pathname.startsWith('/recuperar-senha')) return;
  return new Promise<void>(resolve => {
    const auth = client.auth;
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Conexão da conta Palavras do Universo';
    frame.src = `${platformOrigin}/auth/diario`;
    let finished = false;
    const cleanup = () => {
      finished = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', listener);
      frame.remove();
      resolve();
    };
    const listener = async (event: MessageEvent) => {
      if (finished || event.source !== frame.contentWindow || event.origin !== platformOrigin) return;
      const result = event.data;
      if (result?.type === 'pdu:session-ready') { void sendRequest(); return; }
      if (result?.type !== 'pdu:session-result' || result.nonce !== nonce) return;
      // Stop listening before consuming a one-use sign-in token.
      finished = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', listener);
      try {
        if (result.status === 'connected' && /^[a-f0-9]{32,128}$/i.test(result.tokenHash) && ['magiclink', 'signup'].includes(result.tokenType)) {
          const { error } = await auth.verifyOtp({ token_hash: result.tokenHash, type: result.tokenType });
          if (error) throw error;
        }
      } catch {
        const notice = document.querySelector<HTMLElement>('#auth-notice');
        if (notice) notice.textContent = 'Não foi possível conectar sua conta automaticamente. Use Entrar com Palavras do Universo para tentar novamente.';
      } finally { frame.remove(); resolve(); }
    };
    const timer = window.setTimeout(cleanup, 20000);
    window.addEventListener('message', listener);
    async function sendRequest() {
      if (finished) return;
      let currentEmail: string | undefined;
      try {
        const { data } = await auth.getUser();
        currentEmail = data.user?.email?.toLowerCase();
      } catch { /* The platform can establish a new session. */ }
      if (!finished) frame.contentWindow?.postMessage({ type: 'du:session-request', nonce, currentEmail }, platformOrigin);
    }
    frame.addEventListener('load', () => void sendRequest());
    document.body.append(frame);
  });
}
