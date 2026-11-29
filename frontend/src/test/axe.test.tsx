/** The accessibility check every component test runs (frontend-suite Requirements 18.5, 22.3). */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { axeViolations, expectAccessible } from './axe'

describe('the axe check', () => {
  it('finds a button without a name', async () => {
    const { container } = render(<button type="button"><svg aria-hidden="true" /></button>)
    const found = await axeViolations(container)
    expect(found.map((v) => v.id)).toContain('button-name')
  })

  it('passes a named control', async () => {
    const { container } = render(<button type="button">Pause entries</button>)
    await expectAccessible(container)
  })

  it('fails the test with the rule and the element when something is wrong', async () => {
    const { container } = render(<img src="x.png" />)
    await expect(expectAccessible(container)).rejects.toThrow(/image-alt/)
  })
})
