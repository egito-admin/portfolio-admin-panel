/** The way from a document or the answers to the job they're for. */
import { faBriefcase } from '@fortawesome/free-solid-svg-icons/faBriefcase';
import { jobPath } from '../jobs/route.ts';
import { Icon } from './Sidebar.tsx';

export const JobButton = ({ job, isSmall = false }: { job: string | null; isSmall?: boolean }) =>
  job !== null && (
    <a className={`button with-icon${isSmall ? ' small' : ''}`} href={`#${jobPath(job)}`} title="Opens the job or application this was made for">
      <Icon of={faBriefcase} /> Its job
    </a>
  );
