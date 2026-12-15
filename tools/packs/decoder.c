// Fixed memory interface for one independently verified Zstandard or LPC/Rice frame.
#include <stddef.h>
#include <stdint.h>
#include "pcm.c"
#include "rice.c"
#include "zstddeclib.c"
#define EXPORTED(name) __attribute__((export_name(#name)))
#define BLOCK 131072
static uint8_t input[BLOCK+1024], raw[BLOCK], pcm[BLOCK];
EXPORTED(compressed) uint8_t *compressed(void) { return input; }
EXPORTED(expand) uint8_t *expand(unsigned sourceSize, unsigned expected) {
    if(sourceSize < 6 || sourceSize > sizeof input || !expected || expected > BLOCK || input[0]>2) return 0;
    if(input[0]==2) return rice_decode(input+1,sourceSize-1,raw,expected) ? raw : 0;
    if(ZSTD_decompress(raw, expected, input+1,sourceSize-1)!=expected) return 0;
    if(!input[0]) return raw;
    reverse_prediction(raw,pcm,expected);
    return pcm;
}
