/** Where what Claude changed in a text is shown: on the comparison screen of its card, or on the request's own page when it has none on the board. */
import { useCallback } from 'react';
import { cardPath } from '../content/cardRoute.ts';
import { claudePath, isCompared, textKey, type Action, type ClaudeRequest } from '../content/claude.ts';
import { editCard } from '../content/groups.ts';
import { useWorkspace } from '../workspace.tsx';

export function useChangesPath() {
  const { cvEdits } = useWorkspace();
  return useCallback(
    (request: string, { kind, item }: Pick<Action, 'kind' | 'item'>) => (cvEdits.some(({ id }) => id === item) ? cardPath({ id: editCard(item), request }) : `${claudePath(request)}?${textKey({ kind, item })}`),
    [cvEdits],
  );
}

/** The same for a whole request, which has a page of its own when it changed more than one text. */
export function useRequestPath() {
  const changesPath = useChangesPath();
  return ({ id, done }: Pick<ClaudeRequest, 'id' | 'done'>) => {
    const texts = [...new Map(done.filter(isCompared).map((action) => [textKey(action), action])).values()];
    return texts.length === 1 && texts.length === new Set(done.map(textKey)).size ? changesPath(id, texts[0]!) : claudePath(id);
  };
}
