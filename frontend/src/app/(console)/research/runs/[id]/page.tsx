import { Run } from '@/features/research/Run'

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <Run id={decodeURIComponent(id)} />
}
