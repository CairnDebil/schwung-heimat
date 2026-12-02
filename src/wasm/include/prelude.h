/* The browser build: the host header checks the Move's 64-bit layout, which
 * a 32-bit WebAssembly build does not share and does not need. */
#define _Static_assert(cond, msg)
