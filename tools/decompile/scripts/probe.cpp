// Fast read-only SHA-256 and embedded movie signature pass over inventoried files.
#include <cstdint>
#include <fcntl.h>
#include <iostream>
#include <cstring>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#include <openssl/sha.h>
#include <cstdio>
#include <string>

int main() {
    std::ios::sync_with_stdio(false);
    std::string row;
    while (std::getline(std::cin,row,'\0')) {
        auto key=row.substr(0,64), path=row.substr(65);
        int fd=open(path.c_str(), O_RDONLY|O_NOFOLLOW);
        struct stat st{};
        if(fd<0 || fstat(fd,&st) || !S_ISREG(st.st_mode)) {std::cerr<<"unreadable "<<key<<"\n";return 2;}
        size_t n=st.st_size;
        const auto *p=n?(const uint8_t*)mmap(nullptr,n,PROT_READ,MAP_PRIVATE,fd,0):nullptr;
        if(p==MAP_FAILED){std::cerr<<"mmap "<<key<<"\n";return 2;}
        if(n > (1<<20)) madvise((void*)p,n,MADV_SEQUENTIAL);
        unsigned char digest[32];
        SHA256(p,n,digest);
        char hex[65];
        for(int i=0;i<32;++i) std::snprintf(hex+i*2,3,"%02x",digest[i]);
        if(key!=hex){std::cerr<<"digest "<<key<<" actual "<<hex<<"\n";return 3;}
        for(size_t i=0;i+8<=n;++i){
            auto *q=p+i;
            const char *type=nullptr;
            switch(q[0]){
                case 'F': case 'C': case 'Z':
                    if(q[1]=='W' && q[2]=='S' && q[3]>=1 && q[3]<=50){
                        uint32_t len;std::memcpy(&len,q+4,4);
                        if(len >= 14 && len < (1u<<30) && (q[0]!='F' || len<=n-i))
                            type=q[0]=='F'?"FWS":q[0]=='C'?"CWS":"ZWS";
                    }
                    break;
                case 'X': if(!memcmp(q,"XFIR",4))type="XFIR";break;
                case 'R':
                    if(!memcmp(q,"RIFX",4))type="RIFX";
                    if(i+12<=n && !memcmp(q,"RIFF",4) && !memcmp(q+8,"RMMP",4))type="RMMP";
                    break;
                case '.':
                    if((q[1]|32)=='s' && (q[2]|32)=='w' && (q[3]|32)=='f')type="swf-ref";
                    if(q[1]==0 && (q[2]|32)=='s' && !q[3] && (q[4]|32)=='w' && !q[5] && (q[6]|32)=='f' && !q[7])type="swf-ref16";
                    break;
            }
            if(type)std::cout<<key<<' '<<i<<' '<<type<<'\n';
        }
        if(n)munmap((void*)p,n);
        close(fd);
    }
}
