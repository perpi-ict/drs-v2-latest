const localHosts = new Set(['localhost', '127.0.0.1']);

export function isTrustedOrigin(
  origin: string | undefined,
  expectedOrigin: string,
  production: boolean,
  developmentLanOrigin?: string,
): boolean {
  if (!origin) return false;
  if (origin === expectedOrigin) return true;
  if (production) return false;
  if (origin === developmentLanOrigin) return true;
  try {
    const supplied = new URL(origin);
    const expected = new URL(expectedOrigin);
    return (
      supplied.origin === origin &&
      expected.origin === expectedOrigin &&
      localHosts.has(supplied.hostname) &&
      localHosts.has(expected.hostname) &&
      ['http:', 'https:'].includes(expected.protocol) &&
      supplied.protocol === expected.protocol &&
      supplied.port === expected.port
    );
  } catch {
    return false;
  }
}
