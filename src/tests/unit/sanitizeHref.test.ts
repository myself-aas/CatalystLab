import { describe, expect, it } from 'vitest';
import { sanitizeHref } from '../../lib/sanitizeHref';

describe('sanitizeHref', () => {
  it('allows site-relative paths', () => {
    expect(sanitizeHref('/best/usb-c-hubs-under-50')).toBe('/best/usb-c-hubs-under-50');
    expect(sanitizeHref('/')).toBe('/');
  });

  it('allows http and upgrades it to https', () => {
    expect(sanitizeHref('http://example.com/x')).toBe('https://example.com/x');
    expect(sanitizeHref('https://example.com/y?a=b')).toBe('https://example.com/y?a=b');
  });

  it('allows mailto', () => {
    expect(sanitizeHref('mailto:tips@catalystlab.tech')).toBe('mailto:tips@catalystlab.tech');
  });

  it('rejects javascript:, data: and protocol-relative URLs', () => {
    expect(sanitizeHref('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeHref('  JaVaScRiPt:alert(1) ')).toBeUndefined();
    expect(sanitizeHref('data:text/html,<script>1</script>')).toBeUndefined();
    expect(sanitizeHref('//evil.example.com')).toBeUndefined();
    expect(sanitizeHref('vbscript:msgbox(1)')).toBeUndefined();
  });

  it('rejects empty and whitespace', () => {
    expect(sanitizeHref('')).toBeUndefined();
    expect(sanitizeHref('   ')).toBeUndefined();
    expect(sanitizeHref(undefined)).toBeUndefined();
  });
});
