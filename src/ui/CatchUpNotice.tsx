/**
 * A bar saying the draft's newest commit is still building, so the tags and write-up
 * styles in use are from the commit before. It comes and goes by itself: the workspace
 * looks again every 20 seconds while a build runs, and a build takes under a minute.
 * Past BUILD_WAIT it stops looking, and says the build may have failed instead.
 */
import { useEffect, useState } from 'react';
import { BUILD_WAIT, useWorkspace } from '../workspace.tsx';

export function CatchUpNotice() {
  const { buildingSince, schema } = useWorkspace();
  const [, setNow] = useState(0);

  // Redrawn now and then, so the message changes once the wait gets long.
  useEffect(() => {
    if (buildingSince === null) return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [buildingSince]);

  if (buildingSince === null) return null;
  const long = Date.now() - buildingSince > BUILD_WAIT;
  return (
    <p className="notice-bar" role="status">
      {!schema
        ? "The draft hasn't been built for the panel yet, so there are no tags or write-up styles. The next commit to draft builds it, and they appear about a minute later."
        : long
        ? "The draft's newest commit still hasn't finished building, and its build may have failed (the Changes page shows the result). Until it builds, tags and write-up styles are from the commit before."
        : "The draft is building its newest commit. Tags and write-up styles catch up by themselves in about a minute."}
    </p>
  );
}
