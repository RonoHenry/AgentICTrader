import { Suspense } from 'react'

import { CompassScreen } from '@/features/compass/CompassScreen'

export default function Page() {
  // The week is read from the URL, which a static render doesn't know: the screen renders on the client.
  return <Suspense><CompassScreen /></Suspense>
}
