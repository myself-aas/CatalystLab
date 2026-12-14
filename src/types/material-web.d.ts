import type { HTMLAttributes } from 'react';

type MaterialElementProps = HTMLAttributes<HTMLElement> & {
  autocomplete?: string;
  disabled?: boolean;
  label?: string;
  maxlength?: string | number;
  minlength?: string | number;
  name?: string;
  required?: boolean;
  type?: string;
  value?: string;
  onclick?: (event: Event) => void;
  oninput?: (event: Event) => void;
};

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'md-icon': HTMLAttributes<HTMLElement>;
      'md-filled-button': MaterialElementProps;
      'md-outlined-button': MaterialElementProps;
      'md-filled-text-field': MaterialElementProps;
      'md-outlined-text-field': MaterialElementProps;
    }
  }
}
