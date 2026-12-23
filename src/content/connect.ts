/** Claude's own sites, where it asks for connectors to send people back to. */
const CLAUDE_HOSTS = ['claude.ai', 'claude.com'];

/** Whether an address an app asked to be sent back to belongs to Claude. */
export function isClaude(address: string): boolean {
  const url = URL.parse(address);
  return url?.protocol === 'https:' && CLAUDE_HOSTS.includes(url.host);
}
