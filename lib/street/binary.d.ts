// next.config.mjs turns these imports into the address of the file, named after its contents
declare module "*.wasm?url" {
  const url: string;
  export default url;
}
declare module "*.bin" {
  const url: string;
  export default url;
}
declare module "*.glb" {
  const url: string;
  export default url;
}
