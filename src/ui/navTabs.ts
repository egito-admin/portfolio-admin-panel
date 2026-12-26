import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faBookOpen } from '@fortawesome/free-solid-svg-icons/faBookOpen';
import { faBriefcase } from '@fortawesome/free-solid-svg-icons/faBriefcase';
import { faChartLine } from '@fortawesome/free-solid-svg-icons/faChartLine';
import { faDesktop } from '@fortawesome/free-solid-svg-icons/faDesktop';
import { faFileLines } from '@fortawesome/free-solid-svg-icons/faFileLines';
import { faGamepad } from '@fortawesome/free-solid-svg-icons/faGamepad';
import { faImages } from '@fortawesome/free-solid-svg-icons/faImages';
import { faListCheck } from '@fortawesome/free-solid-svg-icons/faListCheck';
import { faTags } from '@fortawesome/free-solid-svg-icons/faTags';
import { faUserGroup } from '@fortawesome/free-solid-svg-icons/faUserGroup';
import { atLeast, type Role } from '../content/paths.ts';

interface Tab {
  path: string;
  label: string;
  icon: IconDefinition;
  /** Whether the top bar keeps it in its ... menu, and not beside the main pages. */
  isMore?: boolean;
  show: boolean;
}

/** The panel's pages each role can open, for the top bar and the phone editor's menu. */
export function navTabs(role: Role | null, changes: number): Tab[] {
  const tabs: Tab[] = [
    { path: '/', label: 'Mockup', icon: faDesktop, show: true },
    { path: '/analytics', label: 'Analytics', icon: faChartLine, show: atLeast(role, 'admin') },
    { path: '/cvs', label: 'Documents', icon: faFileLines, show: atLeast(role, 'admin') },
    { path: '/jobs', label: 'Jobs', icon: faBriefcase, show: atLeast(role, 'admin') },
    { path: '/games', label: 'Games', icon: faGamepad, isMore: true, show: true },
    { path: '/tags', label: 'Tags', icon: faTags, isMore: true, show: atLeast(role, 'admin') },
    { path: '/media', label: 'Media', icon: faImages, isMore: true, show: true },
    { path: '/context', label: 'Context', icon: faBookOpen, isMore: true, show: atLeast(role, 'admin') },
    { path: '/people', label: 'People', icon: faUserGroup, isMore: true, show: atLeast(role, 'moderator') },
    { path: '/changes', label: `Changes${changes ? ` (${changes})` : ''}`, icon: faListCheck, show: true },
  ];
  return tabs.filter((tab) => tab.show);
}
