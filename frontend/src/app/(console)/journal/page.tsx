import { Suspense } from 'react'

import { JournalScreen } from '@/features/journal/JournalScreen'

export default function Page() {
  // The filters are read from the URL, which a static render doesn't know: the screen renders on the client.
  return <Suspense><JournalScreen /></Suspense>
}
