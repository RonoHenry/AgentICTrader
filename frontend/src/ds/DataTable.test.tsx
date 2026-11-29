/** The table (frontend-suite design.md "Primitives"): sortable, sticky, keyboard rows, virtualised past 500. */
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { expectAccessible } from '@/test/axe'

import { type Column, DataTable } from './DataTable'

type Row = { id: string; market: string; r: number }
const rows: Row[] = [{ id: 'a', market: 'XAUUSD', r: 2.1 }, { id: 'b', market: 'EURUSD', r: -1 }, { id: 'c', market: 'US500', r: 0.4 }]
const columns: Column<Row>[] = [
  { key: 'market', header: 'Market', cell: (r) => r.market, sort: (r) => r.market },
  { key: 'r', header: 'Result', cell: (r) => r.r.toFixed(2), sort: (r) => r.r, align: 'right' },
]
const table = (props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) =>
  <DataTable<Row> label="Broker trades" columns={columns} rows={rows} rowKey={(r) => r.id} {...props} />
const bodyRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)

describe('the table', () => {
  it('is named, with its headers and rows', () => {
    render(table())
    expect(screen.getByRole('table', { name: 'Broker trades' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Market/ })).toBeInTheDocument()
    expect(bodyRows()).toHaveLength(3)
  })

  it('sorts by a column when its header is pressed, then the other way', async () => {
    const user = userEvent.setup()
    render(table())
    await user.click(screen.getByRole('button', { name: /Result/ }))
    expect(screen.getByRole('columnheader', { name: /Result/ })).toHaveAttribute('aria-sort', 'ascending')
    expect(bodyRows().map((r) => r.textContent)).toEqual(['EURUSD-1.00', 'US5000.40', 'XAUUSD2.10'])
    await user.click(screen.getByRole('button', { name: /Result/ }))
    expect(screen.getByRole('columnheader', { name: /Result/ })).toHaveAttribute('aria-sort', 'descending')
    expect(bodyRows()[0]).toHaveTextContent('XAUUSD')
  })

  it('says it is empty in words', () => {
    render(table({ rows: [], empty: 'No broker trades yet.' }))
    expect(screen.getByText('No broker trades yet.')).toBeInTheDocument()
  })

  it('is busy while loading, with no rows', () => {
    render(table({ rows: [], loading: true }))
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
  })

  it('moves between rows with the arrows and opens one with Enter', async () => {
    const user = userEvent.setup()
    const onActivate = vi.fn()
    render(table({ onActivate }))
    act(() => bodyRows()[0].focus())                           // the header's sort buttons come first in the tab order
    expect(bodyRows()[0]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(bodyRows()[1]).toHaveFocus()
    await user.keyboard('{End}')
    expect(bodyRows()[2]).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onActivate).toHaveBeenCalledWith(rows[2])
  })

  it('renders only the rows in view past 500, and still counts them all', () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: String(i), market: `M${i}`, r: i }))
    render(<DataTable<Row> label="Many" columns={columns} rows={many} rowKey={(r) => r.id} height={320} />)
    expect(screen.getByRole('table')).toHaveAttribute('aria-rowcount', '2001')
    const rendered = bodyRows().filter((r) => r.getAttribute('aria-hidden') !== 'true')
    expect(rendered.length).toBeGreaterThan(5)
    expect(rendered.length).toBeLessThan(60)
  })

  it('is accessible', async () => {
    const { container } = render(table())
    await expectAccessible(container)
  })
})
