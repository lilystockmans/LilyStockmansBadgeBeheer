// Defines the root Angular component that hosts the top-level router outlet.
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** Root application host rendering the active route tree. */
@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {}
