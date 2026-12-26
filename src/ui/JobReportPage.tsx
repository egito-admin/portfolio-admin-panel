/** The Analytics page's tab for the job search, for the Owner and Admins. The report draws itself, like the visits' one (AnalyticsPage.tsx). */
import { useEffect, useRef } from 'react';
import css from '../analytics/report.css?inline';
import { loadMembers } from '../api.ts';
import { loadJobs, loadMissCounts } from '../jobs/api.ts';
import { openJobReport, type JobData } from '../jobs/report.ts';
import { useNews } from '../news.ts';

async function load(): Promise<JobData> {
  const [jobs, misses, members] = await Promise.all([loadJobs(), loadMissCounts(), loadMembers()]);
  return { jobs, misses, names: new Map(members.map(({ userId, displayName }) => [userId, displayName])) };
}

export function JobReportPage() {
  const host = useRef<HTMLDivElement>(null);
  const report = useRef<ReturnType<typeof openJobReport> | null>(null);
  useEffect(() => {
    const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' });
    const styles = document.createElement('style');
    styles.textContent = css;
    shadow.replaceChildren(styles);
    const opened = (report.current = openJobReport(shadow, load));
    return () => opened.close();
  }, []);
  useNews('jobs', () => report.current?.refresh());
  return <div ref={host} className="analytics" />;
}
