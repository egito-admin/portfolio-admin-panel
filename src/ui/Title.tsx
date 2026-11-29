import { Fragment } from 'react';
import { titleLines } from '../content/mdx.ts';

/** A game's title as the site shows it, line breaks included, but always as text (titleLines). */
export function Title({ title }: { title: string }) {
  return titleLines(title).map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ));
}
