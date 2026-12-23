import { expect, test } from 'vitest';
import { isClaude } from '../src/content/connect.ts';

test.each(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'])('%s is Claude', (address) => {
  expect(isClaude(address)).toBe(true);
});

test.each(['http://claude.ai/x', 'https://claude.ai.evil.com/x', 'https://evil.com/claude.ai', 'https://claude.ai@evil.com/', 'https://claude.ai:8443/', 'javascript:alert(1)//claude.ai', 'not an address', ''])('%s is not', (address) => {
  expect(isClaude(address)).toBe(false);
});
