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

  it('offers only cash on delivery at checkout', async () => {
    const source = await fs.readFile(
      new URL('../../public/js/pages/customer.pages.js', import.meta.url),
      'utf8',
    );
    expect(source).toContain('Cash on Delivery');
    expect(source).toContain('name="paymentMethod" value="cod"');
    expect(source).not.toMatch(/Demo Payment|Credit\/Debit Card|PayFast|value="card"/i);
    expect(source).not.toMatch(/Cardholder Name|Card Number|Expiry Date|CVV/i);
  });

  it('keeps the homepage hero spacious and balanced across breakpoints', async () => {
    const styles = await fs.readFile(
      new URL('../../public/css/styles.css', import.meta.url),
      'utf8',
    );

    expect(styles).toMatch(/\.hero-grid\s*{[^}]*column-gap:\s*clamp\(/s);
    expect(styles).toMatch(/\.hero-grid\s*{[^}]*padding-block:\s*clamp\(/s);
    expect(styles).toMatch(/\.hero-copy h1\s*{[^}]*font-family:\s*var\(--leafy-display-font\)/s);
    expect(styles).toMatch(/\.hero-image\s*{[^}]*width:\s*min\(100%, 32\.5rem\)/s);
    expect(styles).not.toMatch(/\.hero-image\s*{[^}]*min-width:\s*50vw/s);
  });

  it('exposes database-backed admin order sections and detail navigation', async () => {
    const [adminPages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/admin.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(adminPages).toContain("['/admin/orders', 'Orders']");
    expect(adminPages).toContain("['/admin/orders/delivered', 'Delivered Orders']");
    expect(adminPages).toContain("['/admin/orders/cancelled', 'Cancelled Orders']");
    expect(adminPages).toContain('All Orders');
    expect(adminPages).toContain('Active Orders');
    expect(adminPages).toContain('View details');
    expect(app).toContain('adminOrderDetailPage(match[1])');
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
