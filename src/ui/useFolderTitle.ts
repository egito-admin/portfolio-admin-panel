/** What a folder of the media library is called: its game's title, or Shared. */
import { pageTitle } from '../content/mdx.ts';
import { pagePath, SHARED } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';

export function useFolderTitle() {
  const { textOf, branchText } = useWorkspace();
  return (folder: string) => (folder === SHARED ? 'Shared' : (pageTitle(textOf(pagePath(folder)) ?? branchText(pagePath(folder))) ?? folder));
}
