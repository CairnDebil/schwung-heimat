#!/usr/bin/env bash
# Heimat in the browser: builds the instrument's engine (src/dsp/heimat.c, the
# same file the Move runs) as WebAssembly, with the small C library in
# src/wasm. Needs only clang and wasm-ld (LLVM 15 or later); no Emscripten.
set -euo pipefail
cd "$(dirname "$0")/.."
CLANG=${CLANG:-clang}
OUT=build/wasm
mkdir -p "$OUT"
FLAGS=(--target=wasm32 -O2 -ffreestanding -nostdlibinc -isystem src/wasm/include -mbulk-memory
       -DHEIMAT_WASM -include src/wasm/include/prelude.h -Wall -Wno-unused-function -Wno-unknown-pragmas -fno-exceptions)
"$CLANG" "${FLAGS[@]}" -c src/dsp/heimat.c -o "$OUT/heimat.o"
"$CLANG" "${FLAGS[@]}" -fno-builtin -c src/wasm/libc.c -o "$OUT/libc.o"
"$CLANG" --target=wasm32 -nostdlib -Wl,--no-entry -Wl,--stack-first -Wl,-z,stack-size=2097152 \
    -Wl,--initial-memory=33554432 -Wl,--max-memory=2147483648 -Wl,--allow-undefined-file=src/wasm/imports.txt \
    -Wl,--export=__heap_base -Wl,--strip-all \
    "$OUT/heimat.o" "$OUT/libc.o" -o "$OUT/heimat.wasm"
ls -l "$OUT/heimat.wasm"
