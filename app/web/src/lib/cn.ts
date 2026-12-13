import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge has no access to our CSS, so every custom @theme name has to
// be registered per namespace or it is misclassified. An unregistered --text-*
// name is read as a text *color* and evicts the real one, and unregistered
// --font-*/--animate-* names stop deduplicating against each other.
// Keep these arrays in step with index.css. --color-* needs no entry (the
// library accepts any color name); --radius-* only overrides built-in names.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        'display-lg',
        'headline-lg',
        'headline-md',
        'headline-sm',
        'body-lg',
        'body-md',
        'body-sm',
        'body-xs',
        'label-caps',
      ],
      font: ['body', 'display'],
      animate: ['accordion-down', 'accordion-up'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
