// Rapier's bundler-friendly package carries its WebAssembly as 4 MB of text inside the script. That is a third
// more to download, and a phone has to parse and decode it before it can compile it. This points it at the
// same file, shipped next to it in the package, which compiles while it downloads.
const INLINED = /[\w$]+\.toByteArray\("[A-Za-z0-9+/=]{100000,}"\)\.buffer/;

module.exports = function rapierLoader(source) {
  if (!INLINED.test(source)) throw new Error("rapier-loader: the inlined WebAssembly is not where it was, check the new Rapier version");
  return `import wasmUrl from "./rapier_wasm3d_bg.wasm";\n${source.replace(INLINED, "wasmUrl")}`;
};
