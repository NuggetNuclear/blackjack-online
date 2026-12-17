/** A CSS custom property name, e.g. `--toast-bottom`. */
export type CSSCustomProperty = `--${string}`;

// Lets inline styles set custom properties (style={{ '--toast-bottom': '12px' }})
// without casting to CSSProperties.
declare module 'react' {
  interface CSSProperties {
    [customProperty: CSSCustomProperty]: string | number | undefined;
  }
}
