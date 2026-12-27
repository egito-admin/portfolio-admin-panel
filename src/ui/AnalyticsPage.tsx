/**
 * Who visited the site and what they did, for Admin and Owner. The report draws itself
 * with plain DOM (src/analytics/report.ts), the way it did on the site, so this only gives
 * it a shadow root to live in and a way to read the visits.
 */
import { useEffect, useRef } from 'react';
import css from '../analytics/report.css?inline';
import { openReport } from '../analytics/report.ts';
import { loadVisits } from '../api.ts';
import { loadLinkedJobs } from '../jobs/visits.ts';

export function AnalyticsPage() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current!;
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
    const styles = document.createElement('style');
    styles.textContent = css;
    shadow.replaceChildren(styles);
    return openReport(shadow, loadVisits, loadLinkedJobs);
  }, []);
  return <div ref={host} className="analytics" />;
}
