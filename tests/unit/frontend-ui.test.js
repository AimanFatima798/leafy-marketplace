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

  it('offers COD first and a hosted card handoff without local card inputs', async () => {
    const source = await fs.readFile(
      new URL('../../public/js/pages/customer.pages.js', import.meta.url),
      'utf8',
    );
    const codPosition = source.indexOf('Cash on Delivery');
    const cardPosition = source.indexOf('Credit/Debit Card');

    expect(codPosition).toBeGreaterThan(-1);
    expect(cardPosition).toBeGreaterThan(codPosition);
    expect(source).not.toContain('Demo payment');
    expect(source).toContain('Cardholder Name');
    expect(source).toContain('Card Number');
    expect(source).toContain('Expiry Date');
    expect(source).toContain('CVV');
    expect(source).toContain("entered only on PayFast's payment page");
    expect(source).not.toMatch(/<input[^>]+name=["'](?:cardholder|card.?number|expiry|cvv)/i);
    expect(source).not.toMatch(/autocomplete=["']cc-/i);
  });

  it('shows exact verified success and failure messages on card orders', async () => {
    const source = await fs.readFile(
      new URL('../../public/js/pages/customer.pages.js', import.meta.url),
      'utf8',
    );

    expect(source).toContain('Payment Successful!');
    expect(source).toContain('Payment Failed. Please try again.');
    expect(source).toContain("payment_status === 'paid'");
    expect(source).toContain("payment_status === 'failed'");
  });

  it('reveals the hosted-card panel and blocks payment when credentials are unavailable', async () => {
    const source = await fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8');

    expect(source).toContain("form.dataset.cardAvailable === 'true'");
    expect(source).toContain('cardPanel.hidden = !cardSelected');
    expect(source).toContain("'Pay Now Securely'");
    expect(source).toContain("'Card Payment Unavailable'");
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
