/**
 * Taking back what Claude did, one action or many. Whole things, like a new CV or a name, go back
 * in the database, all of them or none. Texts are put back here, as an edit like any other, so
 * what people wrote around Claude's words stays. Whatever someone changed since is shown first,
 * and never written over without a yes.
 */
import { useRef, useState, type ReactNode } from 'react';
import { keep, loadTexts, markReverted, readClaude, revertWhole, type Conflict } from './claude.ts';
import { detailsOf, fileOf, isRevertible, kindName, textKey, undoClaude, verbOf, type Action, type ClaudeEdit, type Kept } from './content/claude.ts';
import { undoFile } from './content/undoFile.ts';
import { loadCv, openText } from './cv/api.ts';
import { loadAnswer, restoreAnswer } from './jobs/answers.ts';
import { useConfirm } from './ui/Confirm.tsx';
import { useWorkspace } from './workspace.tsx';

/** What Claude wrote in one text, and what's there now. */
interface TextPlan {
  actions: Action[];
  edits: ClaudeEdit[];
  kept: Kept[];
  /** Something of Claude's is still in the text as it left it. */
  isLeft: boolean;
  /** Why it can't be put back, if so. */
  stuck: string | null;
}

const keyOf = (action: Action) => `${fileOf(action) === null ? 'cv' : 'file'} ${textKey(action)}`;

const sayAction = (action: Action) => `${verbOf(action)}${action.action === 'details' || action.action === 'layout' ? ' of' : ''} the ${kindName(action)} "${action.name}"`;

/** What someone has there now, in the words of the panel. */
function sayConflict(conflict: Conflict, { name, before, after }: Action): string {
  if (conflict.what === 'content') return `"${name}" has things that people wrote after Claude. They'd go with it.`;
  if (conflict.what === 'file') return `Someone put another file in the place of "${name}" after Claude. That one is thrown away too.`;
  if (conflict.what === 'delete') return `"${name}" isn't in the trash anymore.`;
  const said = (values: Record<string, unknown> | null) => new Map(detailsOf(values).map(({ label, value }) => [label, value]));
  const [old, claudes] = [said(before), said(after)];
  const changed = detailsOf(conflict.now).filter(({ label, value }) => claudes.has(label) && claudes.get(label) !== value);
  return changed.map(({ label, value }) => `${label} of "${name}": it was "${old.get(label)}", Claude made it "${claudes.get(label)}", and now it's "${value}".`).join(' ');
}

export function useRevert(): { dialog: ReactNode; busy: boolean; error: string | null; revert: (actions: Action[]) => Promise<void>; takeBack: (actions: Action[]) => Promise<boolean> } {
  const [dialog, confirm] = useConfirm();
  const ws = useWorkspace();
  const latest = useRef(ws);
  latest.current = ws;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** A page or a setting as it's saved this moment. */
  const fileNow = async (path: string) => {
    await latest.current.readAgain(path);
    return latest.current.sharedOf(path).text;
  };

  const plan = async (actions: Action[], isRestored: boolean): Promise<TextPlan> => {
    const [first] = actions as [Action];
    const { item, name, kind } = first;
    const path = fileOf(first);
    const edits = await loadTexts(actions);
    const against = (now: string): TextPlan => {
      const { text, kept } = path === null ? undoClaude(now, edits) : undoFile(path, now, edits);
      return { actions, edits, kept, isLeft: text !== now, stuck: null };
    };
    const stuck = (why: string): TextPlan => ({ actions, edits, kept: [], isLeft: false, stuck: `"${name}" ${why}` });
    if (path !== null) {
      const now = await fileNow(path);
      // A deleted game comes back first when that's reverted too.
      if (now === undefined) return isRestored ? { actions, edits, kept: [], isLeft: true, stuck: null } : stuck("doesn't exist anymore, so its text stays as it is.");
      return against(now);
    }
    if (kind === 'answer') {
      const answer = await loadAnswer(item);
      return answer ? against(answer.answer) : stuck("was deleted, so there's nothing to put back.");
    }
    const cv = await loadCv(item);
    if (!cv) return stuck('was deleted for good.');
    if (cv.frozenAt) return stuck('was sent since, so its text stays as they have it.');
    if (cv.status === 'trashed' && !isRestored) return stuck('is in the trash. Restore it first to put its text back.');
    return against(cv.content);
  };

  const putBack = async ({ actions, edits }: TextPlan) => {
    const [first] = actions as [Action];
    const { item, name, kind } = first;
    const path = fileOf(first);
    if (path !== null) {
      const now = await fileNow(path);
      if (now === undefined) throw new Error(`"${name}" doesn't exist anymore`);
      const { text } = undoFile(path, now, edits);
      if (text !== now) await latest.current.saveText(path, text, now);
    } else if (kind === 'answer') {
      const answer = await loadAnswer(item);
      if (!answer) throw new Error(`"${name}" was deleted`);
      const { text } = undoClaude(answer.answer, edits);
      if (text !== answer.answer) await restoreAnswer(answer, text);
    } else {
      const cv = await loadCv(item);
      if (!cv) throw new Error(`"${name}" was deleted for good`);
      const live = await openText(cv);
      const { text } = undoClaude(live.text, edits);
      if (text !== live.text) await live.replace(text);
    }
    await markReverted(actions);
  };

  /** Takes back whole things, asking only about what someone changed since. False when they'd rather not. */
  const takeBack = async (whole: Action[]) => {
    const conflicts = await revertWhole(whole);
    if (!conflicts.length) return true;
    const anyway = await confirm({
      title: 'Someone changed this after Claude',
      body: (
        <>
          <ul>{conflicts.map((conflict) => <li key={conflict.action}>{sayConflict(conflict, whole.find(({ id }) => id === conflict.action)!)}</li>)}</ul>
          <p>Nothing was reverted yet. Going ahead replaces what's there now with how it was before Claude.</p>
        </>
      ),
      action: 'Revert anyway',
    });
    if (anyway) await revertWhole(whole, true);
    return anyway;
  };

  const work = async (chosen: Action[]) => {
    const actions = chosen.filter(isRevertible);
    const whole = actions.filter((action) => !action.isText);
    // The text of something new goes with it.
    const made = new Set(whole.filter(({ action }) => action === 'create').map(keyOf));
    const restored = new Set(whole.filter(({ action }) => action === 'delete').map(keyOf));
    const texts = Map.groupBy(actions.filter((action) => action.isText && !made.has(keyOf(action))), keyOf);
    const plans = await Promise.all([...texts].map(([key, of]) => plan(of, restored.has(key))));
    const stuck = plans.flatMap((one) => one.stuck ?? []);
    const doable = plans.filter((one) => !one.stuck);
    if (!whole.length && !doable.length) throw new Error(stuck.join(' ') || "There's nothing left to revert");
    const kept = doable.flatMap((one) => one.kept.map((piece) => ({ name: one.actions[0]!.name, ...piece })));

    /** People changed all of it since. */
    const isOver = !whole.length && kept.length > 0 && doable.every((one) => !one.isLeft);

    const [only] = actions;
    const yes = await confirm({
      title: isOver ? 'Nothing left to revert' : actions.length === 1 ? 'Revert this?' : `Revert ${actions.length} things Claude did?`,
      body: (
        <>
          {isOver ? null : actions.length === 1 ? <p>{sayAction(only!)}. It goes back to how it was before that.</p> : <ul>{actions.map((action) => <li key={action.id}>{sayAction(action)}</li>)}</ul>}
          {whole.some(({ action, kind }) => action === 'create' && (kind === 'cv' || kind === 'layout')) && <p>What Claude created goes to the trash, where you can still restore it.</p>}
          {whole.some(({ action, kind }) => action === 'create' && kind === 'post') && <p>A game Claude created is taken out, with what it wrote in it. It was never published.</p>}
          {whole.some(({ action, kind }) => action === 'create' && kind === 'answer') && <p>An answer Claude added is deleted, with its question. It can't be brought back.</p>}
          {whole.some(({ action, kind }) => action === 'create' && kind === 'media') && <p>A picture or a clip Claude added is deleted. You still have the one you attached.</p>}
          {stuck.map((why) => <p key={why}>{why}</p>)}
          {kept.length > 0 && (
            <div className="claude-conflict">
              <p>
                <strong>Someone changed {kept.length === 1 ? 'this' : 'these'} after Claude, so {kept.length === 1 ? 'it stays' : 'they stay'} as {kept.length === 1 ? 'it is' : 'they are'} now:</strong>
              </p>
              {kept.map((piece, index) => (
                <dl key={index}>
                  <dt>Claude wrote{doable.length > 1 && ` in "${piece.name}"`}</dt>
                  <dd>{piece.claude || '(an empty line)'}</dd>
                  <dt>Now it says</dt>
                  <dd>{piece.now || '(nothing)'}</dd>
                </dl>
              ))}
            </div>
          )}
        </>
      ),
      action: isOver ? 'Leave it as it is' : kept.length || stuck.length ? 'Revert the rest' : 'Revert',
    });
    if (!yes) return;
    setBusy(true);
    if (isOver) return keep(doable.flatMap((one) => one.actions));
    // A picture goes last, once no text has it anymore.
    const [pictures, others] = [whole.filter(({ kind }) => kind === 'media'), whole.filter(({ kind }) => kind !== 'media')];
    if (!(await takeBack(others))) return;
    for (const one of doable) await putBack(one);
    await takeBack(pictures);
  };

  const revert = async (actions: Action[]) => {
    setError(null);
    await work(actions).catch((failure: Error) => setError(failure.message));
    setBusy(false);
    // Also when it stopped halfway, since part of it can be done.
    await readClaude();
  };
  return { dialog, busy, error, revert, takeBack: (actions) => takeBack(actions).finally(readClaude) };
}
