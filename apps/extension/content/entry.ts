/**
 * Content-script entry point.
 *
 * The manifest loads this file (via the build output `content/entry.js`) so the
 * controller starts exactly once when the script runs. `index.ts` deliberately
 * stays passive — it only exports start()/stop() — so unit tests can import and
 * drive the controller directly without triggering auto-start.
 */
import { start } from './index';

start();
