export function BrandLockup({ decorative = false }: { decorative?: boolean }) {
  return (
    <img
      className="brand-lockup"
      src="/perpi-up-lockup.png"
      width={3768}
      height={948}
      alt={
        decorative
          ? ''
          : 'Philippine Energy Research & Policy Institute and University of the Philippines'
      }
    />
  );
}
