import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

// The look of the one button (AD-CMP-01 · AD-LAY-04 · AD-A11Y-05 · design D10), apart from its behaviour, so a
// link that must look like a button — the website's Book link, a real `<a href>` that works without
// JavaScript (FE-GLB-04) — wears the same classes as `Button` and the two never drift.

export const buttonVariants = cva(
  [
    'relative inline-flex max-w-full shrink-0 items-center justify-center gap-2 rounded-md border text-center text-sm font-semibold select-none',
    'transition-colors duration-[var(--motion-fast)] disabled:pointer-events-none disabled:opacity-50',
    "after:absolute after:content-[''] [&_svg]:size-5 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        primary: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'border-border bg-secondary text-secondary-foreground hover:bg-muted',
        ghost: 'border-transparent bg-transparent text-foreground hover:bg-muted',
        destructive:
          'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/90',
      },
      shape: {
        // A long label wraps (AD-L10N-04): the height is a minimum, and the label keeps its padding.
        label: 'min-h-12 px-4 py-1 md:min-h-10 md:after:inset-x-0 md:after:-inset-y-0.5',
        icon: 'size-12 md:size-10 md:after:-inset-0.5',
      },
      fullWidth: { true: 'w-full', false: '' },
    },
  },
);


export type ButtonStyleOptions = Pick<VariantProps<typeof buttonVariants>, 'variant' | 'fullWidth'>;

/** The classes of a text button (`label` shape) for a link or any other element. */
export function buttonClassName(
  { variant = 'secondary', fullWidth = false }: ButtonStyleOptions = {},
  className?: string,
): string {
  return cn(buttonVariants({ variant, shape: 'label', fullWidth }), className);
}
