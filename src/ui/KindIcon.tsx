/** The icon of a kind of company. One that isn't followed has a briefcase. */
import { faBriefcase } from '@fortawesome/free-solid-svg-icons/faBriefcase';
import { faGamepad } from '@fortawesome/free-solid-svg-icons/faGamepad';
import { faMicrochip } from '@fortawesome/free-solid-svg-icons/faMicrochip';
import { Icon } from './Sidebar.tsx';

export const KindIcon = ({ kind }: { kind?: string | null }) => <Icon of={kind === 'games' ? faGamepad : kind === 'ai' ? faMicrochip : faBriefcase} />;
