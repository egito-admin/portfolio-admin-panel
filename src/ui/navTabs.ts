import { atLeast, type Role } from '../content/paths.ts';

/** The panel's pages each role can open, for the top bar and the phone editor's menu. */
export function navTabs(role: Role | null, changes: number) {
  return [
    { path: '/', label: 'Portfolio', show: true },
    { path: '/games', label: 'Games', show: true },
    { path: '/tags', label: 'Tags', show: atLeast(role, 'admin') },
    { path: '/media', label: 'Media', show: true },
    { path: '/cvs', label: 'CVs and letters', show: atLeast(role, 'admin') },
    { path: '/context', label: 'Context', show: atLeast(role, 'admin') },
    { path: '/analytics', label: 'Analytics', show: atLeast(role, 'admin') },
    { path: '/people', label: 'People', show: atLeast(role, 'moderator') },
    { path: '/changes', label: `Changes${changes ? ` (${changes})` : ''}`, show: true },
  ].filter((tab) => tab.show);
}
