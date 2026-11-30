# VERA20K v0.4.3 deployment sources

Engine base is the official v0.4.3 release commit f0e5a0ebb2b250b745ed984232336af191f257d9.
The browser package uses single-threaded wasm-net without wasm-lan. Build with Rust 1.97.0,
wasm-bindgen 0.2.127 and the locked dependencies. Compute snapshot-layout from this source,
then export VERA20K_SNAPSHOT_LAYOUT. The Windows host tool needs /STACK:33554432.

Build the Wasm profile with CARGO_PROFILE_WASM_LTO=off and CARGO_PROFILE_WASM_CODEGEN_UNITS=32.
Run wasm-bindgen --target web and include pkg/fonts, pkg/Terrain and Maps as listed by
tools/wasm/build.py. The two Toy bindings use the same Wasm content and separate module URLs.
Both launchers reference the separately supplied official game logos.
No proprietary game archives or player data are included here.

The Pages wrapper is based on production release e821c29d1de7 and the Toy wrapper on the
previous dual-edition V3 candidate. The prior unbundled Toy launcher sources are in
iamapig120/vera20k at f0e62aae11b4637f49babdfd144f788466d23617.
