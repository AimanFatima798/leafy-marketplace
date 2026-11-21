import fs from 'node:fs/promises';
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

  it('offers COD first and hosted card payment second without collecting card data', async () => {
    const source = await fs.readFile(
      new URL('../../public/js/pages/customer.pages.js', import.meta.url),
      'utf8',
    );
    const codPosition = source.indexOf('Cash on delivery');
    const cardPosition = source.indexOf('Debit/Credit Card');

    expect(codPosition).toBeGreaterThan(-1);
    expect(cardPosition).toBeGreaterThan(codPosition);
    expect(source).not.toContain('Demo payment');
    expect(source).not.toMatch(/card.?number|cvv|security.?code/i);
    expect(source).toContain("PayFast's secure hosted checkout");
  });

  it('does not add sensitive card columns to the payment schema', async () => {
    const migration = await fs.readFile(
      new URL('../../database/migrations/002_real_card_payments.sql', import.meta.url),
      'utf8',
    );

    expect(migration).toContain('CREATE TABLE payment_transactions');
    expect(migration).toContain('gateway_transaction_reference');
    expect(migration).not.toMatch(/card.?number|\bcvv\b|security.?code/i);
  });
});
