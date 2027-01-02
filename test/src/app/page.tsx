'use client';

import Link from 'next/link';

export default function Page() {
  return (
    <div className="w-screen h-screen bg-white p-8 flex flex-col justify-center gap-6 items-center">
      <Link href="/with-scaled-background">With scaled background</Link>
      <Link href="/without-scaled-background">Without scaled background</Link>
      <Link href="/with-snap-points">With snap points</Link>
      <Link href="/with-modal-false">With modal false</Link>
      <Link href="/scrollable-with-inputs">Scrollable with inputs</Link>
      <Link href="/nested-drawers">Nested drawers</Link>
      <Link href="/non-dismissible">Non-dismissible</Link>
      <Link href="/initial-snap">Initial snap</Link>
      <Link href="/controlled">Controlled</Link>
      <Link href="/default-open">Default open</Link>
      <Link href="/with-redirect">With redirect</Link>
      <Link href="/different-directions">Different directions</Link>
      <Link href="/with-handle">With handle</Link>
      <Link href="/callbacks">Callbacks</Link>
      <Link href="/third-party">Third-party layers</Link>
      <Link href="/shadcn">shadcn/ui</Link>
      <Link href="/compat">v1 compatibility</Link>
      <Link href="/native-shapes">Shapes that scroll differently on touch</Link>
      <Link href="/playground">Playground: every scenario to test by hand</Link>
    </div>
  );
}
