/** A text box as tall as what's in it, so all of it can be read while it's written. */
import type { ComponentProps } from 'react';

export const GrowingText = ({ value, ...props }: ComponentProps<'textarea'> & { value: string }) => (
  // The same words behind the box give it its height, at any width (.growing-text in styles.css).
  <span className="growing-text" data-text={value}>
    <textarea rows={3} {...props} value={value} />
  </span>
);
