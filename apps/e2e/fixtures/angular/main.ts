import '@angular/compiler';
import '@surgijs/ui';
import '@surgijs/ui/themes.css';
import { SButtonDirective } from '@surgijs/ui/angular';
import { createStore } from '@surgijs/store';
import { fromStore } from '@surgijs/store/angular';
import { Component, CUSTOM_ELEMENTS_SCHEMA, provideZonelessChangeDetection, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

const store = createStore({ clicks: 0 });

// Applying the decorator as a function keeps the fixture free of a TypeScript decorator transform.
class AppRoot {
  readonly local = signal(0);
  readonly loading = signal(false);
  readonly clicks = fromStore(store, (s) => s.clicks);

  add(): void {
    this.local.update((n) => n + 1);
    store.set({ clicks: store.get((s) => s.clicks) + 1 });
  }
}

Component({
  selector: 'app-root',
  standalone: true,
  imports: [SButtonDirective],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <h1>SurgiJS in Angular</h1>
    <s-button id="add" variant="primary" (click)="add()">Add</s-button>
    <s-button id="busy" variant="secondary" [loading]="loading()" (click)="loading.set(!loading())">Toggle loading</s-button>
    <p id="local">local {{ local() }}</p>
    <p id="store">store {{ clicks() }}</p>
  `,
})(AppRoot);

bootstrapApplication(AppRoot, { providers: [provideZonelessChangeDetection()] }).catch((e) => {
  document.body.append(Object.assign(document.createElement('pre'), { id: 'error', textContent: String(e) }));
  throw e;
});
