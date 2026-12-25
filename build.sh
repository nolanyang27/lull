#!/bin/sh
# Compile the wave model for the page. Needs clang with the wasm32 target and wasm-ld.
clang --target=wasm32 -O3 -ffast-math -msimd128 -mbulk-memory -nostdlib -DMAXN=192 -DMAXM=160 \
  -Wl,--no-entry -Wl,--export-memory -o web/surf.wasm sim/surf.c
clang --target=wasm32 -O3 -ffast-math -msimd128 -mbulk-memory -nostdlib -fno-builtin \
  -Wl,--no-entry -Wl,--export-memory -Wl,--initial-memory=33554432 -o web/net.wasm sim/net.c
