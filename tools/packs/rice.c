// Independent lossless 16-bit Rice frames. Each input is a byte string including
// the RIFF header. Copy the first 44 bytes verbatim on every block to avoid
// modeling header fields as audio. Preserve odd trailing bytes separately.
// Only the encoder estimates coefficients. The decoder uses integer math.
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Wire format after tag 2, all little endian.
//   uint32 Adler-32 over the full uncompressed block
//   uint32 Adler-32 over all remaining compressed payload bytes
//   44 literal bytes, followed by an LSB-first stream with zero end padding
// Each window stores 12 signed Q10 coefficients, followed by groups of up to
// 64 residuals. The four-bit Rice parameter 15 means literal 16-bit symbols.
// For k < 15 store q zeros, a one, then k low bits. Escape large quotients
// with 16 zeros and an unmodified 16-bit symbol, bounding every code at 32 bits.
enum { LPC=12, WINDOW=1536, GROUP=64, LITERAL=44, CHECKS=8 };

static uint32_t rice_adler(const uint8_t *p, size_t n) {
    uint32_t a=1,b=0;
    while(n) {
        size_t count=n>5552?5552:n;
        n-=count;
        while(count--) {a+=*p++;b+=a;}
        a%=65521;b%=65521;
    }
    return a | (b<<16);
}

static uint16_t predict_word(const int16_t *x, const int16_t *coef) {
    // Width 32 is sufficient even with large coefficients. Wraparound drops
    // bits above bit 25, which cannot affect the low 16 reconstructed bits.
    uint32_t dot=512;
    for (int j=0;j<LPC;j++) dot+=(uint32_t)(x[-1-j]*coef[j]);
    return (uint16_t)(dot>>10);
}

static uint32_t get32(const uint8_t *src) {
    return src[0] | src[1]<<8 | src[2]<<16 | (uint32_t)src[3]<<24;
}
static uint32_t peek32(const uint8_t *src,size_t bytes,size_t bit) {
    size_t i=bit>>3;
    unsigned shift=bit&7;
    if (i+5<=bytes) {
        uint64_t word=get32(src+i) | ((uint64_t)src[i+4]<<32);
        return (uint32_t)(word>>shift);
    }
    uint64_t word=0;
    for(size_t j=0;i+j<bytes;j++) word|=(uint64_t)src[i+j]<<(8*j);
    return (uint32_t)(word>>shift);
}

int rice_decode(const uint8_t *p,size_t bytes,uint8_t *dst,size_t size) {
    if (bytes<=CHECKS+LITERAL || size<=LITERAL || size>131072 || bytes>132095) return 0;
    const uint32_t expect=get32(p);
    if(get32(p+4)!=rice_adler(p+CHECKS,bytes-CHECKS)) return 0;
    uint8_t *raw=dst;
    memcpy(dst,p+CHECKS,LITERAL);
    dst+=LITERAL;size-=LITERAL;
    p+=CHECKS+LITERAL;bytes-=CHECKS+LITERAL;
    int16_t history[WINDOW+LPC]={0},coef[LPC];
    size_t bit=0, words=size/2;
    for (size_t base=0;base<words;base+=WINDOW) {
        const size_t n=words-base>WINDOW?WINDOW:words-base;
        int16_t *x=history+LPC;
        for(int j=0;j<LPC;j++,bit+=16) coef[j]=(int16_t)peek32(p,bytes,bit);
        for(size_t i=0;i<n;) {
            unsigned k=peek32(p,bytes,bit)&15;
            bit+=4;
            size_t end=n-i<=GROUP?n:i+GROUP;
            for (;i<end;i++) {
                uint32_t lane=peek32(p,bytes,bit);
                unsigned q=k==15?16:__builtin_ctz(lane|65536);
                uint16_t symbol;
                if(q==16) {
                    symbol=(uint16_t)(lane>>(k==15?0:16));
                    bit+=k==15?16:32;
                } else {
                    symbol=(q<<k) | ((lane>>(q+1))&((1u<<k)-1));
                    bit+=q+1+k;
                }
                int delta=(symbol>>1)^-(symbol&1);
                uint16_t word=predict_word(x+i,coef)+delta;
                x[i]=(int16_t)word;
                dst[2*(base+i)]=(uint8_t)word;
                dst[2*(base+i)+1]=(uint8_t)(word>>8);
            }
            if(bit>8*bytes) return 0;
        }
        if (n==WINDOW) memcpy(history,x+WINDOW-LPC,2*LPC);
    }
    if(size&1) {
        dst[size-1]=(uint8_t)peek32(p,bytes,bit);
        bit+=8;
    }
    if((bit+7)/8!=bytes || peek32(p,bytes,bit)!=0) return 0;
    return expect==rice_adler(raw,size+LITERAL);
}

#ifdef RICE_ENCODER
// Levinson-Durbin recursion, damped zero lag for silence and periodic signals.
// Quantize the coefficients at Q10. Only these integers enter decoding.
static void estimate(const int16_t *x,size_t n,int16_t *coef) {
    double r[LPC+1]={0},a[LPC]={0};
    for(int j=0;j<=LPC;j++) {
        int64_t s=0;
        for(size_t i=j;i<n;i++) s+=x[i]*x[i-j];
        r[j]=(double)s;
    }
    double energy=1.0+r[0]*1.000001;
    for(int j=0;j<LPC;j++) {
        double cross=r[j+1];
        for(int k=0;k<j;k++) cross-=a[k]*r[j-k];
        double gain=cross/energy;
        if(!(gain>-1.0 && gain<1.0)) break;
        for(int k=0;k<(j+1)/2;k++) {
            double u=a[k],v=a[j-1-k];
            a[k]=u-gain*v;
            a[j-1-k]=v-gain*u;
        }
        a[j]=gain;
        energy*=1.0-gain*gain;
    }
    for(int j=0;j<LPC;j++) {
        double c=a[j]*1024;
        coef[j]=(int16_t)(c>32767?32767:c<-32768?-32768:c+(c<0?-0.5:0.5));
    }
}

typedef struct {
    uint8_t *p;
    uint64_t acc;
    unsigned bits;
} writer;
static void emit(writer *w,uint32_t v,unsigned n) {
    w->acc|=(uint64_t)v<<w->bits;
    w->bits+=n;
    if(w->bits>=32) {
        for(int j=0;j<4;j++) w->p[j]=(uint8_t)(w->acc>>(8*j));
        w->p+=4;
        w->bits-=32;
        w->acc>>=32;
    }
}

size_t rice_encode(const uint8_t *src,size_t size,uint8_t *out,size_t cap) {
    if(size<=LITERAL || size>131072 || cap<CHECKS+LITERAL+8) return 0;
    const uint8_t *raw=src;
    memcpy(out+CHECKS,src,LITERAL);
    src+=LITERAL;size-=LITERAL;
    const size_t words=size/2;
    int16_t history[WINDOW+LPC]={0},coef[LPC];
    uint16_t symbols[GROUP];
    writer w={out+CHECKS+LITERAL,0,0};
    for(size_t base=0;base<words;base+=WINDOW) {
        const size_t n=words-base>WINDOW?WINDOW:words-base;
        int16_t *x=history+LPC;
        for(size_t i=0;i<n;i++) x[i]=(int16_t)(src[2*(base+i)]|(src[2*(base+i)+1]<<8));
        estimate(x,n,coef);
        if((size_t)(w.p-out)+2*LPC+8>cap) return 0;
        for(int j=0;j<LPC;j++) emit(&w,(uint16_t)coef[j],16);
        for(size_t i=0;i<n;) {
            const size_t len=n-i<GROUP?n-i:GROUP;
            unsigned sum=0;
            for(size_t j=0;j<len;j++,i++) {
                uint16_t e=x[i]-predict_word(x+i,coef);
                symbols[j]=(uint16_t)((e<<1)^-(e>>15));
                sum+=symbols[j];
            }
            int center=31-__builtin_clz(1+sum/len);
            unsigned best=16*len,k=15;
            for(int t=center>0?center-1:0;t<=center+1 && t<15;t++) {
                unsigned cost=0;
                for(size_t j=0;j<len;j++) {
                    unsigned q=symbols[j]>>t;
                    cost+=q>=16?32:1+t+q;
                }
                if(cost<best) {k=t;best=cost;}
            }
            if((size_t)(w.p-out)+(best+11)/8+8>cap) return 0;
            emit(&w,k,4);
            for(size_t j=0;j<len;j++) {
                unsigned s=symbols[j],q=s>>k;
                if(k==15) emit(&w,s,16);
                else if(q>=16) emit(&w,s<<16,32);
                else emit(&w,(1u|((s&((1u<<k)-1))<<1))<<q,1+k+q);
            }
        }
        if (n==WINDOW) memcpy(history,x+WINDOW-LPC,2*LPC);
    }
    if (size&1) emit(&w,src[size-1],8);
    for(unsigned j=0;j<w.bits;j+=8) *w.p++=(uint8_t)(w.acc>>j);
    uint32_t checksum=rice_adler(raw,size+LITERAL);
    uint32_t payload=rice_adler(out+CHECKS,(size_t)(w.p-out)-CHECKS);
    for(int j=0;j<4;j++) {
        out[j]=(uint8_t)(checksum>>(j*8));
        out[j+4]=(uint8_t)(payload>>(j*8));
    }
    return (size_t)(w.p-out);
}
#endif
