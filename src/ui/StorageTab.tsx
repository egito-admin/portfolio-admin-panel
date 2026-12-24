/** What takes up space on GitHub and in Supabase, sorted by what it's for (content/storage.ts). Only the Owner and Admins see it, since it names the CVs. */
import { useEffect, useState } from 'react';
import { loadStored, repoSize, type Stored } from '../api.ts';
import { DATABASE_ROOM, FILES_ROOM, REPO_ROOM } from '../config.ts';
import { sizeLabel } from '../content/media.ts';
import { inSupabase, onGitHub, total, type StoredGroup } from '../content/storage.ts';
import { loadFiles } from '../cv/api.ts';
import type { CvFile } from '../cv/files.ts';
import { usePeople } from '../people.ts';
import { useWorkspace } from '../workspace.tsx';

export function StorageTab({ search, titleOf }: { search: string; titleOf: (folder: string) => string }) {
  const { content, schema, changes } = useWorkspace();
  const people = usePeople();
  const [kept, setKept] = useState<{ stored: Stored; cvFiles: CvFile[] } | null>(null);
  const [repo, setRepo] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uploads = changes.filter((change) => change.kind === 'file');
  const uploaded = uploads.map((change) => `${change.path} ${change.updatedAt}`).join('\n');
  // Read again after an upload is saved or committed, since that moves files. Not after each letter someone types in a post.
  useEffect(() => {
    let current = true;
    Promise.all([loadStored(), loadFiles()]).then(
      ([stored, cvFiles]) => current && (setKept({ stored, cvFiles }), setError(null)),
      (failure: Error) => current && setError(failure.message),
    );
    return () => {
      current = false;
    };
  }, [uploaded, people]);
  useEffect(() => {
    repoSize().then(setRepo);
  }, []);

  if (!content) return null;
  const github = onGitHub(content.sha, [...content.media, ...(schema?.media ?? [])], titleOf);
  const supabase = kept && inSupabase(kept.stored, people, kept.cvFiles, new Set(uploads.map((change) => change.path)));
  const wanted = search.trim().toLowerCase();
  const found = (groups: StoredGroup[]) =>
    groups.flatMap((group) => {
      const files = group.files.filter((file) => `${file.name} ${file.of ?? ''} ${group.label}`.toLowerCase().includes(wanted));
      return files.length ? [{ ...group, files, size: total(files) }] : [];
    });

  return (
    <>
      <section className="storage">
        <h2>GitHub</h2>
        <p className="hint">The pictures, clips and PDFs in the {content.branch} branch of the site's repo.</p>
        {repo !== null && <Room label="The whole repo, with every old version of its files" size={repo} room={REPO_ROOM} note="the most GitHub recommends" />}
        <Groups groups={found(github)} searching={wanted !== ''} />
        {!schema?.media && <p className="hint">The site's own files, like the hero's clips, aren't listed yet. They show up after the draft's next build.</p>}
      </section>
      <section className="storage">
        <h2>Supabase</h2>
        <p className="hint">Private files and the database. Wander's are here too, since both projects share the space.</p>
        {error && <p className="error">{error}</p>}
        {kept ? (
          <>
            <Room label="Files" size={total(kept.stored.files)} room={FILES_ROOM} note="on the free plan" />
            <Room label="The whole database, with the CVs' text and people's icons" size={kept.stored.database} room={DATABASE_ROOM} note="on the free plan" />
            <Groups groups={found(supabase!)} searching={wanted !== ''} />
          </>
        ) : (
          !error && <p className="hint">Reading what's stored…</p>
        )}
      </section>
    </>
  );
}

const Bar = ({ part }: { part: number }) => (
  <span className="storage-bar" aria-hidden="true">
    {part > 0 && <span style={{ width: `${Math.min(1, part) * 100}%` }} />}
  </span>
);

/** How full a place is. */
function Room({ label, size, room, note }: { label: string; size: number; room: { bytes: number; label: string }; note: string }) {
  return (
    <div className="storage-room">
      <span>{label}</span>
      <strong>
        {sizeLabel(size)} <small>of {room.label}, {note}</small>
      </strong>
      <Bar part={size / room.bytes} />
    </div>
  );
}

function Groups({ groups, searching }: { groups: StoredGroup[]; searching: boolean }) {
  if (!groups.length) return <p className="hint">{searching ? 'Nothing here matches.' : 'Nothing is stored here.'}</p>;
  const biggest = Math.max(...groups.map((group) => group.size), 1);
  return groups.map((group) => (
    <details key={`${group.label} ${searching}`} className="storage-group" open={searching}>
      <summary>
        <span className="storage-name">
          {group.label} <small>{group.files.length}</small>
        </span>
        <Bar part={group.size / biggest} />
        <span className="storage-size">{sizeLabel(group.size)}</span>
      </summary>
      <ul>
        {group.files.map((file, index) => (
          <li key={index}>
            <span className="storage-name">
              {file.href ? (
                <a href={file.href} {...(!file.href.startsWith('#') && { target: '_blank', rel: 'noreferrer' })}>
                  {file.name}
                </a>
              ) : (
                file.name
              )}{' '}
              {file.of && <small>{file.of}</small>}
            </span>
            <span className="storage-size">{sizeLabel(file.size)}</span>
          </li>
        ))}
      </ul>
    </details>
  ));
}
