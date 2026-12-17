// kumi: a global Herdr's runtime gives every mod (`globalThis.performance === performance`,
// checked with `herdr-app check`) that the generated gpui-kit.d.ts leaves out. Types only, for `tsc`.
declare var performance: { now(): number };
