import { describe, expect, it } from 'vitest';
import { blockedAddress } from './tool.service';

describe('blockedAddress', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '::1',
    '[::1]',
    '::ffff:7f00:1',
    'fc00::1',
    'fe80::1',
  ])('blocks private and loopback address %s', address => {
    expect(blockedAddress(address)).toBe(true);
  });

  it('allows a public IPv6 address', () => {
    expect(blockedAddress('2606:4700:4700::1111')).toBe(false);
  });
});
