/**
 * The accessibility check of every component test (frontend-suite Requirements 18.5, 22.3), with axe-core.
 *
 * Two rules are off for a component on its own, and on for a whole screen in the e2e tests:
 * - `color-contrast`: jsdom has no layout or colours to measure. The tokens' contrast has its own test (task 473).
 * - `region`: a component rendered alone isn't inside the page's landmarks.
 */
import axe from 'axe-core'

const COMPONENT_RUN: axe.RunOptions = {
  rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
}

export async function axeViolations(container: Element): Promise<axe.Result[]> {
  return (await axe.run(container, COMPONENT_RUN)).violations
}

/** Fails with each broken rule and the elements that break it. */
export async function expectAccessible(container: Element): Promise<void> {
  const found = await axeViolations(container)
  if (found.length > 0) {
    const lines = found.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)
    throw new Error(`accessibility:\n${lines.join('\n')}`)
  }
}
