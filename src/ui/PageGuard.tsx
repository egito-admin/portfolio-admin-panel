/**
 * What's shown in the place of a page that failed while it was drawn. Without it, React takes
 * the whole panel off the screen. Another page, or the same one after a reload, starts anew.
 */
import { Component, type ReactNode } from 'react';
import { CopyButton } from './CopyButton.tsx';

interface Props {
  /** The address that's open. Going to another one leaves the failure behind. Left out around the whole panel, where no menu is left to go by. */
  at?: string;
  /** Puts back what the page would have brought itself, like the menu. */
  around?: (message: ReactNode) => ReactNode;
  children: ReactNode;
}

interface State {
  at?: string;
  failure: { error: unknown } | null;
}

export class PageGuard extends Component<Props, State> {
  state: State = { at: this.props.at, failure: null };

  static getDerivedStateFromError = (error: unknown): Partial<State> => ({ failure: { error } });
  static getDerivedStateFromProps = ({ at }: Props, state: State): State | null => (at === state.at ? null : { at, failure: null });

  render() {
    const { failure } = this.state;
    if (!failure) return this.props.children;
    const message = <Failed error={failure.error} isWhole={this.props.at === undefined} />;
    return this.props.around?.(message) ?? message;
  }
}

/** The first page, loaded anew. Only the address after # changes, which by itself loads nothing. */
const startOver = () => {
  window.location.hash = '/';
  window.location.reload();
};

function Failed({ error, isWhole }: { error: unknown; isWhole: boolean }) {
  const what = error instanceof Error ? error.message : String(error);
  return (
    <div className="gate" role="alert">
      <h1>{isWhole ? 'The panel' : 'This page'} stopped working</h1>
      <p>What was already saved is still there. Reload it to try again{isWhole ? ', or start over from the first page' : ', or go to another page'}.</p>
      <p className="error">{what}</p>
      <div className="row">
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          Reload
        </button>
        {isWhole && (
          <button type="button" onClick={startOver}>
            Start over
          </button>
        )}
        <CopyButton about="what went wrong" text={`${window.location.hash}\n${error instanceof Error ? (error.stack ?? what) : what}`} label="Copy the error" />
      </div>
    </div>
  );
}
