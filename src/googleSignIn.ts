/**
 * Google Identity Services, the library that draws Google's sign-in button, and the nonce
 * each sign-in needs. GoogleButton.tsx puts them together.
 */
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(config: { client_id: string; nonce: string; callback: (response: { credential: string }) => void }): void;
          renderButton(parent: HTMLElement, options: { theme?: 'outline' | 'filled_blue' | 'filled_black'; size?: 'large' | 'medium' | 'small'; locale?: string }): void;
        };
      };
    };
  }
}

const SCRIPT = 'https://accounts.google.com/gsi/client';

let loading: Promise<void> | null = null;

/** Loads the library once. After a failure the next call tries again. */
export function loadGoogle(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("Google's sign-in didn't load. Check your connection or ad blocker, then reload the page."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** What a sign-in hands to Supabase: Google's ID token, and the nonce that proves it was asked for here. */
export interface GoogleCredential {
  token: string;
  nonce: string;
}

/**
 * A random value for one sign-in attempt. Google gets its SHA-256 and puts it in the
 * token, and Supabase gets the value itself and checks the two match, so a token taken
 * from somewhere else is refused.
 */
export async function createNonce(): Promise<{ raw: string; hashed: string }> {
  const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hashed = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))));
  return { raw, hashed };
}
