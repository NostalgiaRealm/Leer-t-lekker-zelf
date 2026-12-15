/* Learning Land browser bridge for the two uncommon AVI encodings.
 * SPDX-License-Identifier: LGPL-2.1-or-later
 * One decoder per WebAssembly instance. The caller can replace the module.
 */
#include <stdint.h>
#include <string.h>
#include <libavcodec/avcodec.h>
#include <libswscale/swscale.h>

#define ENTRY(name) __attribute__((export_name(#name)))
#define LIMIT 65536
static AVCodecContext *decoder;
static AVPacket *packet;
static AVFrame *frame;
static struct SwsContext *converter;
static uint8_t input[LIMIT + AV_INPUT_BUFFER_PADDING_SIZE];
static uint8_t result[640 * 480 * 4 + 128];

ENTRY(open_codec)
int open_codec(int type, int align) {
    const enum AVCodecID id = type == 1 ? AV_CODEC_ID_CINEPAK :
                              type == 2 ? AV_CODEC_ID_INDEO5 : AV_CODEC_ID_ADPCM_MS;
    const AVCodec *codec = avcodec_find_decoder(id);
    if (!codec) return -1;
    av_log_set_level(AV_LOG_QUIET);
    decoder = avcodec_alloc_context3(codec);
    packet = av_packet_alloc();
    frame = av_frame_alloc();
    if (!decoder || !packet || !frame) return -2;
    decoder->thread_count = 1;
    if (type == 3) {
        av_channel_layout_default(&decoder->ch_layout, 2);
        decoder->sample_rate = 22050;
        decoder->bits_per_coded_sample = 4;
        decoder->block_align = align;
    } else {
        decoder->width = 640;
        decoder->height = 480;
        decoder->bits_per_coded_sample = 24;
    }
    return avcodec_open2(decoder, codec, NULL);
}

ENTRY(input_ptr)
uint8_t *input_ptr(void) { return input; }
ENTRY(result_ptr)
uint8_t *result_ptr(void) { return result; }

ENTRY(decode_packet)
int decode_packet(int bytes) {
    if (bytes < 1 || bytes > LIMIT || !decoder) return -3;
    memset(input + bytes, 0, AV_INPUT_BUFFER_PADDING_SIZE);
    av_packet_unref(packet);
    packet->data = input;
    packet->size = bytes;
    int r = avcodec_send_packet(decoder, packet);
    if (r < 0) return r;
    r = avcodec_receive_frame(decoder, frame);
    if (r == AVERROR(EAGAIN)) return 0; /* Null frame, retain the previous image. */
    if (r < 0) return r;
    if (decoder->codec_type == AVMEDIA_TYPE_AUDIO) {
        if (frame->format != AV_SAMPLE_FMT_S16 || frame->nb_samples > 640 * 480 ||
            frame->ch_layout.nb_channels != 2) return -4;
        memcpy(result, frame->data[0], frame->nb_samples * 4);
        return frame->nb_samples * 4;
    }
    if (frame->width != 640 || frame->height != 480) return -5;
    if (!converter) {
        converter = sws_getContext(640, 480, frame->format, 640, 480,
                                   AV_PIX_FMT_RGBA, SWS_BICUBIC, NULL, NULL, NULL);
        if (!converter) return -6;
    }
    uint8_t *planes[4] = {result};
    int strides[4] = {640 * 4};
    r = sws_scale(converter, (const uint8_t * const *)frame->data,
                  frame->linesize, 0, 480, planes, strides);
    return r == 480 ? 640 * 480 * 4 : -7;
}
