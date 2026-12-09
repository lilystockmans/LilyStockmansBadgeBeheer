import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** Root application host rendering the active route tree. */
@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {}
