import cookieParser from 'cookie-parser';

export function createSignedCookieParser(secret) {
  const parseCookies = cookieParser(secret);

  return function parseSignedCookies(request, response, next) {
    if (request.cookies && !request.signedCookies) {
      request.cookies = undefined;
    }
    return parseCookies(request, response, next);
  };
}
