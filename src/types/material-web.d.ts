import type { HTMLAttributes, Ref } from 'react';

type MaterialElementProps = HTMLAttributes<HTMLElement> & {
  autocomplete?: string;
  disabled?: boolean;
  error?: boolean;
  'error-text'?: string;
  'has-trailing-icon'?: boolean;
  inputmode?: string;
  label?: string;
  maxlength?: string | number;
  minlength?: string | number;
  name?: string;
  'no-asterisk'?: boolean;
  placeholder?: string;
  ref?: Ref<HTMLElement>;
  required?: boolean;
  'supporting-text'?: string;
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
