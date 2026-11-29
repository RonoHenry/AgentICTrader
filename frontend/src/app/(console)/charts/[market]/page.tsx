import { ScreenPlaceholder } from '@/features/shell/ScreenPlaceholder'

export default async function Page({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params
  return <ScreenPlaceholder screen="charts" market={decodeURIComponent(market).toUpperCase()} />
}
