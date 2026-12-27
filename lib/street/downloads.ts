import physics from "../../node_modules/@dimforge/rapier3d-compat/dist/rapier_wasm3d_bg.wasm?url"; // `?url` keeps the typings in the package from claiming this import
import people from "./models/people.bin";
import poza from "./models/poza.glb";

/** The large files the street cannot open without. The page asks for them before any script has run. */
export const DOWNLOADS = { physics, people, poza };
