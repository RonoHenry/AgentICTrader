/**
 * WCAG 2.2 contrast (frontend-suite Requirement 18.1): relative luminance and the contrast ratio of two colours,
 * with a translucent colour composited over the surface it sits on.
 */
export type RGB = readonly [number, number, number]
export type Colour = { rgb: RGB; alpha: number }

/** `#RGB`, `#RRGGBB`, `rgb(r, g, b)` or `rgba(r, g, b, a)`; anything else is null. */
export function parseColour(value: string): Colour | null {
  const text = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text)
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1]
    return { rgb: [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as unknown as RGB, alpha: 1 }
  }
  const fn = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(text)
  if (fn) return { rgb: [Number(fn[1]), Number(fn[2]), Number(fn[3])], alpha: fn[4] === undefined ? 1 : Number(fn[4]) }
  return null
}

/** `top` laid over the opaque `bottom`. */
export function composite(top: Colour, bottom: RGB): RGB {
  return top.rgb.map((c, i) => top.alpha * c + (1 - top.alpha) * bottom[i]) as unknown as RGB
}

export function luminance([r, g, b]: RGB): number {
  const channel = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
