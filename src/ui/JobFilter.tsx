/** Which of the jobs that are found count: words of their titles, the experience they ask for, and where they are. */
import { useEffect, useState } from 'react';
import type { WordsChange } from '../cv/words.ts';
import type { RulesChange } from '../jobs/api.ts';
import type { AnyKind, Field, SearchRules } from '../jobs/search.ts';
import { Choices } from './Choices.tsx';
import { Switch } from './Switch.tsx';
import { keys, WordList } from './WordList.tsx';

const PARTS = { games: 'Games companies', ai: 'AI companies', other: 'Other companies', core: 'Close matches', years: 'Experience', home: 'Place' } as const;
type Part = keyof typeof PARTS;

export function JobFilter({ rules, onChange }: { rules: SearchRules; onChange: (change: RulesChange) => void }) {
  const [part, setPart] = useState<Part>('games');
  const list = (key: 'home' | 'core' | 'senior' | 'high', label: string) => <WordList label={label} words={rules[key]} onChange={(work: WordsChange) => onChange((now) => ({ ...now, [key]: work(now[key]) }))} />;
  return (
    <>
      <Choices label="Part of the filter" chosen={part} onChoose={setPart} options={(Object.keys(PARTS) as Part[]).map((id) => ({ id, label: PARTS[id] }))} />
      {(part === 'games' || part === 'ai' || part === 'other') && <Titles key={part} kind={part} field={rules.fields[part]} onChange={onChange} />}
      {part === 'core' && (
        <section className="panel words">
          <h2>Close matches</h2>
          <p className="hint">The titles nearest to what I do. Any other title is only kept when the job is clearly possible.</p>
          {list('core', 'Close matches')}
        </section>
      )}
      {part === 'years' && (
        <section className="panel words">
          <h2>Experience</h2>
          <Years years={rules.years} onChange={(years) => onChange((now) => ({ ...now, years }))} />
          <h3>Flag as senior</h3>
          <p className="hint">Treated like any other job, with a warning on it.</p>
          {list('senior', 'Flag as senior')}
          <h3>Flag as far too senior</h3>
          <p className="hint">The same warning, marked as a serious one.</p>
          {list('high', 'Flag as far too senior')}
        </section>
      )}
      {part === 'home' && (
        <section className="panel words">
          <h2>Where the job can be done from</h2>
          <p className="hint">Every way a post can name home: the country, its cities, the region and the time zone. A job there, or remote from there, is clearly possible.</p>
          {list('home', 'Where the job can be done from')}
        </section>
      )}
      <p className="hint">With * at the end of a word, any ending counts, so design* finds designer and designing. Capitals and accents don't matter.</p>
    </>
  );
}

function Titles({ kind, field, onChange }: { kind: AnyKind; field: Field; onChange: (change: RulesChange) => void }) {
  const title = PARTS[kind];
  const change = (work: (field: Field) => Partial<Field>) => onChange((now) => ({ ...now, fields: { ...now.fields, [kind]: { ...now.fields[kind], ...work(now.fields[kind]) } } }));
  return (
    <section className="panel words">
      <h2>{title}</h2>
      {kind === 'other' && <p className="hint">The ones that aren't on the list of studios. They come from LinkedIn's alerts and the services.</p>}
      <h3>Only these titles</h3>
      <p className="hint">With none, every title counts.</p>
      <WordList label={`${title}, only these titles`} words={field.titles} onChange={(work) => change((now) => ({ titles: work(now.titles) }))} />
      <h3>Never these titles</h3>
      <WordList label={`${title}, never these titles`} words={field.not} onChange={(work) => change((now) => ({ not: work(now.not) }))} />
      <div className="setting">
        <Switch label="Keep close matches that may not be possible from Brazil" isOn={field.unsure} onChange={(unsure) => change(() => ({ unsure }))} />
        <small>They're the ones that don't say whether someone in Brazil can take them. An on-site one whose post doesn't mention a visa or a work permit still goes to Rejected by itself.</small>
      </div>
    </section>
  );
}

function Years({ years, onChange }: { years: number; onChange: (years: number) => void }) {
  const [text, setText] = useState(String(years));
  useEffect(() => setText(String(years)), [years]);
  const finish = () => {
    if (!/^\d{1,2}$/.test(text)) return setText(String(years));
    if (Number(text) !== years) onChange(Number(text));
  };
  return (
    <label className="field inline years">
      <span>Years of experience asked, above which the warning is a serious one</span>
      <input type="number" min={0} max={99} value={text} onChange={(event) => setText(event.target.value)} onBlur={finish} onKeyDown={keys(finish, () => setText(String(years)))} />
    </label>
  );
}
