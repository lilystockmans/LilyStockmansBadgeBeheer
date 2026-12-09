// Tests InputRestrictDirective character filtering in name and phone input modes.
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { InputRestrictDirective } from './input-restrict.directive';

@Component({
  imports: [InputRestrictDirective],
  template: `
    <input id="name-input" type="text" appRestrictInput="name" />
    <input id="phone-input" type="text" appRestrictInput="phone" />
  `,
})
class TestHostComponent {}

describe('InputRestrictDirective', () => {
  it('blocks disallowed characters in name and phone modes while permitting deletions', async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(TestHostComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const nameInput = el.querySelector('#name-input') as HTMLInputElement;
    const phoneInput = el.querySelector('#phone-input') as HTMLInputElement;

    const dispatchBeforeInput = (target: HTMLInputElement, data: string | null) => {
      const event = new InputEvent('beforeinput', { data, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(dispatchBeforeInput(nameInput, 'Jean-Luc')).toBe(false);
    expect(dispatchBeforeInput(nameInput, '1')).toBe(true);
    expect(dispatchBeforeInput(nameInput, '@')).toBe(true);
    expect(dispatchBeforeInput(nameInput, null)).toBe(false);

    expect(dispatchBeforeInput(phoneInput, '+32 475')).toBe(false);
    expect(dispatchBeforeInput(phoneInput, 'a')).toBe(true);
    expect(dispatchBeforeInput(phoneInput, null)).toBe(false);
  });
});
