// Provides an attribute directive that blocks invalid characters as the user types or pastes into name or phone inputs.
import { Directive, input } from '@angular/core';

const NAME_CHAR_PATTERN = /^[\p{L}\s'-]+$/u;
const PHONE_CHAR_PATTERN = /^[\d+\s\-()]+$/;

/**
 * Prevents disallowed characters from being typed or pasted into name or phone inputs.
 */
@Directive({
  selector: '[appRestrictInput]',
  host: {
    '(beforeinput)': 'onBeforeInput($event)',
  },
})
export class InputRestrictDirective {
  readonly mode = input.required<'name' | 'phone'>({ alias: 'appRestrictInput' });

  protected onBeforeInput(event: InputEvent): void {
    if (!event.data) {
      return;
    }

    const pattern = this.mode() === 'name' ? NAME_CHAR_PATTERN : PHONE_CHAR_PATTERN;
    if (!pattern.test(event.data)) {
      event.preventDefault();
    }
  }
}
