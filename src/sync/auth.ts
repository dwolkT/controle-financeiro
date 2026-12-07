// Login com conta Microsoft pessoal (OAuth 2.0 + PKCE, app público, sem segredo).
// Sempre por redirecionamento: pop-up não funciona no app instalado no iPhone e no iPad.
// Permissão mínima: só a pasta do próprio app no OneDrive (Files.ReadWrite.AppFolder).
import type { Owner } from '../domain/types';

export const CLIENT_ID = (import.meta.env.VITE_MSAL_CLIENT_ID as string | undefined) || '';
const FAKE = import.meta.env.VITE_E2E_FAKE_AUTH === '1';   // só no build de teste (e2e); nunca no publicado
export const SCOPES = ['Files.ReadWrite.AppFolder', 'User.Read'];
export const syncAvailable = () => !!CLIENT_ID;

type Msal = import('@azure/msal-browser').PublicClientApplication;
type Account = import('@azure/msal-browser').AccountInfo;
let pca: Msal | null = null;
let msal: typeof import('@azure/msal-browser') | null = null;

export interface SignedIn { owner: Owner; username: string }

const toOwner = (acc: Account): SignedIn => {
  const oid = String(acc.idTokenClaims?.oid ?? acc.localAccountId ?? acc.homeAccountId.split('.')[0]).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return { owner: { user_id: `usr_${oid}`, display_name: acc.name?.split(' ')[0] || acc.username.split('@')[0] }, username: acc.username };
};

/** Conclui um login que voltou do redirecionamento e devolve a conta conectada (ou null). */
export async function initAuth(): Promise<SignedIn | null> {
  if (!CLIENT_ID) return null;
  if (FAKE) {
    const u = localStorage.getItem('cf.e2e.user');
    return u ? { owner: { user_id: `usr_${u}`, display_name: 'Teste' }, username: `${u}@teste` } : null;
  }
  msal = await import('@azure/msal-browser');
  pca = new msal.PublicClientApplication({
    auth: {
      clientId: CLIENT_ID,
      authority: 'https://login.microsoftonline.com/consumers',
      redirectUri: new URL(import.meta.env.BASE_URL, location.origin).href,
    },
    cache: { cacheLocation: 'localStorage' },   // mantém o login entre aberturas do app instalado
  });
  await pca.initialize();
  const res = await pca.handleRedirectPromise();
  const acc = res?.account ?? pca.getActiveAccount() ?? pca.getAllAccounts()[0] ?? null;
  if (acc) pca.setActiveAccount(acc);
  return acc ? toOwner(acc) : null;
}

export async function login() {
  if (FAKE) { localStorage.setItem('cf.e2e.user', localStorage.getItem('cf.e2e.next') ?? 'e2e0000001'); location.reload(); return; }
  await pca!.loginRedirect({ scopes: SCOPES, prompt: 'select_account' });
}

export async function logout() {
  if (FAKE) { localStorage.removeItem('cf.e2e.user'); location.reload(); return; }
  const account = pca!.getActiveAccount() ?? undefined;
  // sai só deste app neste aparelho (não desconecta a conta Microsoft do navegador)
  await pca!.clearCache({ account });
  location.reload();
}

export class LoginRequired extends Error {}

export async function getToken(): Promise<string> {
  if (FAKE) return `token-de-teste-${localStorage.getItem('cf.e2e.user')}`;
  if (!pca || !msal) throw new LoginRequired('Entre com a conta Microsoft para sincronizar.');
  const account = pca.getActiveAccount();
  if (!account) throw new LoginRequired('Entre com a conta Microsoft para sincronizar.');
  try {
    return (await pca.acquireTokenSilent({ scopes: SCOPES, account })).accessToken;
  } catch (e) {
    if (e instanceof msal.InteractionRequiredAuthError) throw new LoginRequired('A sessão da conta Microsoft expirou. Entre de novo.');
    throw e;
  }
}
