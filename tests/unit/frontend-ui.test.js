import { describe, expect, it } from 'vitest';
import { escapeHtml, plantCard, safeImageUrl } from '../../public/js/ui.js';

describe('frontend output encoding', () => {
  it('escapes HTML metacharacters from database content', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('rejects executable and untrusted image protocols', () => {
    expect(safeImageUrl('javascript:alert(1)')).toBe('/images/fern.webp');
    expect(safeImageUrl('data:text/html,evil')).toBe('/images/fern.webp');
  });

  it('encodes untrusted plant fields in card markup', () => {
    const markup = plantCard({
      id: '1',
      slug: 'safe-slug',
      name: '<script>alert(1)</script>',
      image_url: 'javascript:alert(2)',
      image_alt: '" onerror="alert(3)',
      nursery_name: '<b>Nursery</b>',
      price: '100.00',
      currency: 'PKR',
      stock_quantity: 1,
    });

    expect(markup).not.toContain('<script>');
    expect(markup).not.toContain('javascript:');
    expect(markup).not.toContain('<b>');
    expect(markup).toContain('&lt;script&gt;');
  });
});
