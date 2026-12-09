// Renders a lightweight placeholder card for feature routes that are not yet wired to a full module.
import { Component, input } from '@angular/core';

/**
 * Temporary lazy-loaded landing stub for feature routes before individual
 * feature branches replace their route `loadComponent` targets.
 */
@Component({
  selector: 'app-feature-placeholder',
  template: `
    <section class="dc-card p-4">
      <h1 class="h4 mb-2">{{ title() }}</h1>
      <p class="text-muted-slate mb-0">{{ description() }}</p>
    </section>
  `,
})
export class FeaturePlaceholderComponent {
  readonly title = input('Module wordt geladen');
  readonly description = input('Deze sectie wordt aangevuld vanuit de gekoppelde feature-module.');
}
