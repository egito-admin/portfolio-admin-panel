/** The sizes of the uploads waiting to be committed, by path. GitHub only knows the committed files' sizes. */
import { useEffect, useState } from 'react';
import { uploadSize } from '../api.ts';
import { useWorkspace } from '../workspace.tsx';

export function useUploadSizes(): ReadonlyMap<string, number> {
  const { changes } = useWorkspace();
  const [sizes, setSizes] = useState<ReadonlyMap<string, number>>(new Map());
  // Each upload with its version, so the sizes aren't asked for again after each letter someone types in a post.
  const uploads = JSON.stringify(changes.filter((change) => change.kind === 'file').map((change) => [change.path, change.updatedAt]));
  useEffect(() => {
    let current = true;
    const paths = (JSON.parse(uploads) as [string, string][]).map(([path]) => path);
    Promise.all(paths.map(async (path) => [path, await uploadSize(path)] as const)).then((found) => {
      if (current) setSizes(new Map(found.flatMap(([path, size]) => (size === null ? [] : [[path, size]]))));
    });
    return () => {
      current = false;
    };
  }, [uploads]);
  return sizes;
}
