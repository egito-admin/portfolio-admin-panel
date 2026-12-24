/** Claude's mark in its color, from Font Awesome's brand icons. */
import { faClaude } from '@fortawesome/free-brands-svg-icons/faClaude';
import { CLAUDE_COLOR } from '../content/colors.ts';

const [width, height, , , path] = faClaude.icon;

export const ClaudeIcon = () => (
  <svg className="claude-icon" style={{ color: CLAUDE_COLOR }} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <path fill="currentColor" d={path as string} />
  </svg>
);
