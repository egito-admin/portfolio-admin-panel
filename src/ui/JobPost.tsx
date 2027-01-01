/** The post as it was saved, since links die. It's long, so it's read once someone opens it. */
import { useEffect, useState } from 'react';
import { loadPost } from '../jobs/api.ts';

export function PostFold({ job }: { job: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details className="job-text job-fold" onToggle={(event) => event.currentTarget.open && setIsOpen(true)}>
      <summary>Job post</summary>
      {isOpen && <PostText job={job} />}
    </details>
  );
}

export function PostText({ job, none = "Its text wasn't saved." }: { job: string; none?: string }) {
  const [post, setPost] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let isHere = true;
    loadPost(job).then(
      (text) => isHere && setPost(text),
      (failure: Error) => isHere && setError(failure.message),
    );
    return () => {
      isHere = false;
    };
  }, [job]);
  if (error) return <p className="error">{error}</p>;
  if (post === null) return <p className="hint">Loading…</p>;
  return post ? (
    <div className="job-post" tabIndex={0}>
      {post}
    </div>
  ) : (
    <p className="hint">{none}</p>
  );
}
