import Script from 'next/script';

export default function Layout({ children }: { children: React.ReactNode }) {
  if (!process.env.VAUL_RECORD_DIR) return children;
  return (
    <>
      {children}
      <Script src="/recorder.js" strategy="afterInteractive" />
      <Script src="/rev.js" strategy="afterInteractive" />
    </>
  );
}
