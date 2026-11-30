import { describe, expect, test } from '@jest/globals';
import { callbackHref } from '../lib/auth-confirm';

const href = (search) => callbackHref(new URLSearchParams(search));

describe('where the confirm page’s button goes', () => {
  test('a link with its code goes on to the callback, the path asked for kept', () => {
    expect(href('?code=abc&next=%2Fnhl')).toBe('/auth/callback?code=abc&next=%2Fnhl');
    expect(href('?code=abc')).toBe('/auth/callback?code=abc');
  });
  test('an expired or used link goes to sign-in with the note and the path asked for', () => {
    expect(href('?next=%2Fnhl&error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toBe('/auth/login?error=auth&next=%2Fnhl');
    expect(href('?error_code=otp_expired')).toBe('/auth/login?error=auth');
  });
  test('the page opened by hand goes to a plain sign-in', () => {
    expect(href('')).toBe('/auth/login');
    expect(href('?next=%2Fnba')).toBe('/auth/login?next=%2Fnba');
  });
});
