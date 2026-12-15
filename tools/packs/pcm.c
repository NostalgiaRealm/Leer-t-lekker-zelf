// Reversible predictor on pairs of bytes. Each block starts from zero so
// random access never depends on earlier sound data, even inside a WAV.
#include <stdint.h>
#include <stddef.h>

void predict(const uint8_t *src, uint8_t *out, size_t size) {
    uint16_t last=0, delta=0;
    for (size_t i=0; i<size/2; i++) {
        uint16_t value=src[2*i] | (uint16_t)src[2*i+1]<<8;
        uint16_t diff=value-last;
        uint16_t residual=diff-delta;
        uint16_t symbol=(residual<<1) ^ -(residual>>15);
        out[i]=(uint8_t)symbol;
        out[i+size/2]=symbol>>8;
        last=value;
        delta=diff;
    }
    if (size%2) out[size-1]=src[size-1];
}

void reverse_prediction(const uint8_t *src, uint8_t *out, size_t size) {
    uint16_t last=0,delta=0;
    for (size_t i=0; i<size/2; i++) {
        uint16_t symbol=src[i] | (uint16_t)src[i+size/2]<<8;
        delta+=(symbol>>1) ^ -(symbol&1);
        last+=delta;
        out[2*i]=last;
        out[2*i+1]=last>>8;
    }
    if (size%2) out[size-1]=src[size-1];
}
