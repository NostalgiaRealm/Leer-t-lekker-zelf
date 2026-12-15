// Boundaries depend on nearby bytes, so small insertions in a localized
// projector do not shift every later boundary. SHA-256 decides identity.
#include <stdint.h>
#include <stddef.h>
size_t split(const uint8_t *src, size_t n, unsigned bits, uint32_t *ends) {
    uint64_t table[256],seed=145;
    for (unsigned i=0;i<256;i++) {
        seed^=seed<<13;seed^=seed>>7;seed^=seed<<17;
        table[i]=seed;
    }
    const size_t low=1u<<(bits-2),high=1u<<(bits+2),mask=(1u<<bits)-1;
    size_t i=0,j=0;
    while (i<n) {
        size_t limit=i+high;
        if(limit>n)limit=n;
        i+=low;
        if(i>limit)i=limit;
        uint64_t h=0;
        while(i<limit) {
            h=h*2+table[src[i++]];
            if(!(h&mask))break;
        }
        ends[j++]=i;
    }
    return j;
}
