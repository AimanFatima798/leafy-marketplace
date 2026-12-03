import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('../../public/js/api.js', () => ({ api: apiMock }));

import { newPlantPage, nurseryPlantsPage } from '../../public/js/pages/nursery.pages.js';

const emptyResponse = { data: [], meta: { total: 0 } };

function plant(overrides = {}) {
  return {
    id: '7',
    name: 'Snake Plant',
    image_url: '/images/fern.webp',
    price: '1499.00',
    currency: 'PKR',
    stock_quantity: 0,
    low_stock_threshold: 5,
    status: 'out_of_stock',
    publication_status: 'active',
    is_admin_suspended: false,
    updated_at: '2026-12-03T10:00:00.000Z',
    ...overrides,
  };
}

describe('Nursery Plants & Stock tabs', () => {
  beforeEach(() => {
    apiMock.mockReset();
  });

  it.each([
    ['', '/nursery/plants/new"'],
    ['draft', '/nursery/plants/new?status=draft'],
    ['active', '/nursery/plants/new?status=active'],
  ])('shows Add Plant in the allowed %s tab', async (status, expectedHref) => {
    apiMock.mockResolvedValueOnce(emptyResponse);

    const page = await nurseryPlantsPage(
      new URL(`https://leafy.example/nursery/plants${status ? `?status=${status}` : ''}`),
    );

    expect(page.html).toContain(expectedHref);
    expect(page.html).toContain('Add plant');
  });

  it.each(['inactive', 'out_of_stock', 'archived', 'suspended'])(
    'removes Add Plant and unnecessary instructions from the %s tab',
    async (status) => {
      apiMock.mockResolvedValueOnce(emptyResponse);

      const page = await nurseryPlantsPage(
        new URL(`https://leafy.example/nursery/plants?status=${status}`),
      );

      expect(page.html).not.toContain('href="/nursery/plants/new');
      expect(page.html).not.toContain('Choose another status or add a new plant');
    },
  );

  it('uses a Restock action for active products with zero stock', async () => {
    apiMock.mockResolvedValueOnce({ data: [plant()], meta: { total: 1 } });

    const page = await nurseryPlantsPage(
      new URL('https://leafy.example/nursery/plants?status=out_of_stock'),
    );

    expect(page.html).toContain('>Restock</a>');
    expect(page.html).toContain('data-form="plant-lifecycle"');
    expect(page.html).not.toContain('href="/nursery/plants/new');
  });

  it('keeps Admin-suspended products read-only for lifecycle changes', async () => {
    apiMock.mockResolvedValueOnce({
      data: [
        plant({
          status: 'suspended',
          is_admin_suspended: true,
        }),
      ],
      meta: { total: 1 },
    });

    const page = await nurseryPlantsPage(
      new URL('https://leafy.example/nursery/plants?status=suspended'),
    );

    expect(page.html).toContain('Admin control');
    expect(page.html).not.toContain('data-form="plant-lifecycle"');
  });

  it.each([
    ['draft', 'draft'],
    ['active', 'active'],
    ['inactive', 'draft'],
  ])('defaults a new plant requested from %s to %s', async (requested, expected) => {
    apiMock
      .mockResolvedValueOnce({ data: [{ id: '2', name: 'Indoor Plants' }] })
      .mockResolvedValueOnce({ data: { configured: false, message: 'Uploads unavailable.' } });

    const page = await newPlantPage(
      new URL(`https://leafy.example/nursery/plants/new?status=${requested}`),
    );

    expect(page.html).toContain(
      `<option value="${expected}" selected>${expected === 'active' ? 'Active' : 'Draft'}</option>`,
    );
  });
});
