// Gives Node a real DOM (DOMParser, XMLSerializer) so the browser engines can be unit-tested.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
const g = globalThis as unknown as Record<string, unknown>;
g.DOMParser = dom.window.DOMParser;
g.XMLSerializer = dom.window.XMLSerializer;
g.document = dom.window.document;

let pass = 0;
let fail = 0;
export function check(name: string, ok: unknown, detail = ''): void {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${name} ${detail}`);
  }
}
export function done(label: string): void {
  console.log(`${label}: pass=${pass} fail=${fail}`);
  if (fail) process.exit(1);
}
