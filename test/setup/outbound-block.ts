import http from "node:http";
import https from "node:https";

// X-NET1: ReviewDesk makes no external request — no Google, no model API, no
// webhook. This harness block fails any test that attempts outbound HTTP.
// The database is unaffected: node-postgres speaks the PostgreSQL wire protocol
// over raw TCP sockets, not http/https/fetch.
const BLOCK_MESSAGE =
  "Outbound HTTP request blocked (X-NET1: ReviewDesk makes no external requests)";

function blocked(): never {
  throw new Error(BLOCK_MESSAGE);
}

// globalThis.fetch is typed to return Promise<Response>; the blocked stub throws
// before returning, so the cast is safe and commented per 01-AGENT-RULES.md.
globalThis.fetch = (() => blocked()) as unknown as typeof globalThis.fetch;

// http/https request and get accept many overloads; the blocked stub throws
// before use, so the casts are safe and commented per 01-AGENT-RULES.md.
http.request = (() => blocked()) as unknown as typeof http.request;
http.get = (() => blocked()) as unknown as typeof http.get;
https.request = (() => blocked()) as unknown as typeof https.request;
https.get = (() => blocked()) as unknown as typeof https.get;
