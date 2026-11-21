import { ApplicationError } from './application-error.js';

export function parsePagination({ page = 1, pageSize = 12 }, maximumPageSize = 50) {
  const parsedPage = Number(page);
  const parsedPageSize = Number(pageSize);
  if (
    !Number.isInteger(parsedPage) ||
    parsedPage < 1 ||
    !Number.isInteger(parsedPageSize) ||
    parsedPageSize < 1 ||
    parsedPageSize > maximumPageSize
  ) {
    throw new ApplicationError({
      code: 'INVALID_PAGINATION',
      message: `Page must be positive and page size must be between 1 and ${maximumPageSize}.`,
      status: 422,
    });
  }
  return { page: parsedPage, pageSize: parsedPageSize, offset: (parsedPage - 1) * parsedPageSize };
}

export function paginationMeta({ page, pageSize, total }) {
  return {
    page,
    pageSize,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}
