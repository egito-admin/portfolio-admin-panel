/** The sizes of the uploads waiting to be committed, by path. GitHub only knows the committed files' sizes. */
import { useEffect, useState } from 'react';
import { uploadSize } from '../api.ts';
import { useWorkspace } from '../workspace.tsx';

export function useUploadSizes(): ReadonlyMap<string, number> {
  const { changes } = useWorkspace();
  const [sizes, setSizes] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let current = true;
    const paths = changes.filter((change) => change.kind === 'file').map((change) => change.path);
    Promise.all(paths.map(async (path) => [path, await uploadSize(path)] as const)).then((found) => {
      if (current) setSizes(new Map(found.flatMap(([path, size]) => (size === null ? [] : [[path, size]]))));
    });
    return () => {
      current = false;
    };
  }, [changes]);
  return sizes;
}
