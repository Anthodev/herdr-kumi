// tell-apart.js (kumi-spaces): what differs between prompts that open alike, for their agents' titles.
import assert from "node:assert/strict";
import test from "node:test";
import { capitalized, tellApart } from "../mods/kumi-spaces/tell-apart.js";

const TEMPLATE = "Prototype the UI described below with exactly one `designer` subagent. You are the dispatcher.\n\nDon't edit files yourself.\nBrief: ";

test("prompts from one template are told apart by what follows it, over sentences and lines", () => {
  assert.deepEqual(tellApart({ a: `${TEMPLATE}a calmer sidebar.\nKeep the cable.`, b: `${TEMPLATE}the settings window`, c: "Fix the tests" }),
    { a: "a calmer sidebar.\nKeep the cable.", b: "the settings window" });
});

test("two words in common are a coincidence, three a template", () => {
  assert.deepEqual(tellApart({ a: "Fix the login", b: "Fix the tests" }), {});
  assert.deepEqual(tellApart({ a: "Fix the login page", b: "Fix the login form" }), { a: "login page", b: "login form" });
});

test("spacing between words doesn't tell two prompts apart, nor does a separator", () => {
  assert.deepEqual(tellApart({ a: "Review this change\n- naming", b: "Review  this change — tests" }), { a: "change - naming", b: "change — tests" });
});

test("the same prompt, or one that is the start of another, is left as it is", () => {
  assert.deepEqual(tellApart({ a: "Fix the login bug", b: "Fix the login bug" }), {});
  assert.deepEqual(tellApart({ a: "Fix the login bug", b: "Fix the login bug in Safari" }), {});
  // It doesn't keep the others from being told apart.
  assert.deepEqual(tellApart({ a: "Port the sidebar", b: "Port the sidebar to Rust", c: "Port the sidebar to Zig" }), { b: "sidebar to Rust", c: "sidebar to Zig" });
  assert.deepEqual(tellApart({ a: "Port the sidebar to Zig", b: "Port the sidebar to Zig", c: "Port the sidebar to Go" }), { c: "sidebar to Go" });
});

test("each prompt leaves the one it follows the longest", () => {
  assert.deepEqual(tellApart({ a: "Review the change in api today", b: "Review the change in web today", c: "Review the change of names" }),
    { a: "api today", b: "web today", c: "of names" });
});

test("nothing to compare, nothing to say", () => {
  assert.deepEqual(tellApart({}), {});
  assert.deepEqual(tellApart({ a: "One long enough prompt" }), {});
  assert.deepEqual(tellApart({ a: "One long prompt", b: "" }), {});
});

test("a dot or a dash is a separator only before a space", () => {
  assert.deepEqual(tellApart({ a: "Read this file ./src/api.js first", b: "Read this file .env and stop", c: "Read this file — the longest one" }),
    { a: "./src/api.js first", b: ".env and stop", c: "the longest one" });
  assert.equal(tellApart({ a: "Run the tool with -v and nothing", b: "Run the tool with care" }).a, "-v and nothing");
});

test("what is left keeps the last shared words when it says too little alone", () => {
  assert.deepEqual(tellApart({ a: "Implement the ticket 3", b: "Implement the ticket 41" }), { a: "ticket 3", b: "ticket 41" });
  assert.deepEqual(tellApart({ a: "Now read the .env", b: "Now read the .npmrc file" }), { a: "the .env", b: ".npmrc file" });
  assert.equal(tellApart({ a: "Do this:\nBrief:\n3", b: "Do this:\nBrief:\nthe others" }).a, "Brief: 3", "on one line, or a title would stop at the first");
});

test("a first word that is a path, a file, a flag or a name of its own keeps its case", () => {
  for (const title of ["./src/api.js first", ".env", "feature-a", "src/api", "api.js: tests", "snake_case names", "x86 build", "3 files"]) assert.equal(capitalized(title), title);
  assert.deepEqual(["sidebar.", "ticket 3", "été long", "`code`", "Done"].map(capitalized), ["Sidebar.", "Ticket 3", "Été long", "`code`", "Done"]);
});
