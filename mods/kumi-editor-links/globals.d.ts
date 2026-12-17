// kumi: a global Herdr's runtime gives every mod (`globalThis.URL === URL`, checked with
// `herdr-app check`) that the generated gpui-kit.d.ts leaves out. Types only, for `tsc`.
declare var URL: new (url: string, base?: string) => { readonly href: string; readonly pathname: string };
