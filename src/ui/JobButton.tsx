/** The way from a document or the answers to the job they're for, and what attaches a document that has none. */
import { faBriefcase } from '@fortawesome/free-solid-svg-icons/faBriefcase';
import type { CvDocument } from '../cv/api.ts';
import { jobPath } from '../jobs/route.ts';
import { Icon } from './Sidebar.tsx';

/** For a document in its editor. A layout goes with no job, and neither does what's in the trash. */
export const DocumentJob = ({ cv, onAttach }: { cv: Pick<CvDocument, 'job' | 'kind' | 'status'>; onAttach: () => void }) =>
  cv.job === null && cv.kind === 'cv' && cv.status !== 'trashed' ? (
    <button type="button" className="with-icon" aria-label="Attach to a job" title="Attaches this to one of your jobs, so it shows in that job's window" onClick={onAttach}>
      <Icon of={faBriefcase} />
      <span>
        Attach<span className="when-wide"> to a job</span>
      </span>
    </button>
  ) : (
    <JobButton job={cv.job} />
  );

export const JobButton = ({ job, isSmall = false }: { job: string | null; isSmall?: boolean }) =>
  job !== null && (
    <a className={`button with-icon${isSmall ? ' small' : ''}`} href={`#${jobPath(job)}`} title="Opens the job or application this was made for">
      <Icon of={faBriefcase} /> Its job
    </a>
  );
