/**
 * What a game says that it shouldn't, above its write-up: names that have to stay private,
 * which stop it from being published, and words a company leaves out. Each place is
 * a button that goes to it, and from one to the next when there are several.
 */
import { useRef } from 'react';
import { companiesOf, whereIs, type FoundWord } from '../content/avoid.ts';
import { FIELD_LABEL } from './GameFields.tsx';
import type { WordCheck } from './useWords.ts';

interface Props {
  check: WordCheck;
  fields: Record<string, unknown>;
  body: string;
  onField: (field: string) => void;
  /** Goes to a word in the write-up. `nth` keeps counting up, past the last one. */
  onText: (word: string, nth: number) => void;
}

export function WordNotice({ check, fields, body, onField, onText }: Props) {
  /** How many times each word was gone to. */
  const visits = useRef(new Map<string, number>());
  const goTo = (word: string) => {
    const nth = visits.current.get(word) ?? 0;
    visits.current.set(word, nth + 1);
    onText(word, nth);
  };

  const places = ({ text, inName, path }: FoundWord) => {
    if (inName) return [<li key={path}>"{text}" in the file name {path.split('/').pop()}</li>];
    const where = whereIs(text, fields, body);
    return [
      ...where.fields.map((field) => (
        <li key={`${text} ${field}`}>
          <button type="button" onClick={() => onField(field)}>
            "{text}" in {FIELD_LABEL[field] ?? 'Details'}
          </button>
        </li>
      )),
      ...(where.inBody ? [
        <li key={text}>
          <button type="button" title={where.inBody > 1 ? 'Click again for the next one' : undefined} onClick={() => goTo(text)}>
            "{text}" in the write-up{where.inBody > 1 && ` (${where.inBody})`}
          </button>
        </li>,
      ] : []),
    ];
  };
  // The answer is from before the last keystrokes, so a word that was just taken out has no place anymore.
  const list = (from: string | null) => check.found.filter(({ company }) => company === from).flatMap(places);
  const names = list(null);
  const companies = companiesOf(check.found).map((company) => ({ company, words: list(company) })).filter(({ words }) => words.length);
  if (!names.length && !companies.length && !check.error) return null;

  return (
    <div className="word-notice" role="status">
      {names.length > 0 && (
        <div className="board-callout bad">
          <p>This has to stay private. The game can't be published until it's taken out.</p>
          <ul>{names}</ul>
        </div>
      )}
      {companies.map(({ company, words }) => (
        <div key={company} className="board-callout warn">
          <p>The rules for {company} leave these words out. Check that each one is fine here.</p>
          <ul>{words}</ul>
        </div>
      ))}
      {check.error && <p className="hint">The words to avoid couldn't be looked for: {check.error}</p>}
    </div>
  );
}
