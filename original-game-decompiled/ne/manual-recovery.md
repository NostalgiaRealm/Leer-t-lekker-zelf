# Review of four 16-bit fallback entries

The Ghidra export lists 11,585 candidate functions in 44 executable NE images and five further resource-only images. It produced 11,581 pseudocode entries. These are static results, including possible embedded data or unreachable code. The four assembly fallbacks have been reviewed below. Addresses are selector and offset in the corresponding Ghidra project. Names and types in the listings below describe inferred roles. The far-pointer operations retain a 16-bit offset and a separate segment.

## JPEGIMP.X16 · 1000:643e

The [instruction listing](abfd539a7254a38b/disassembly.asm) shows a per-component, per-row transform over 128-byte coefficient blocks. Register and offset evidence supports a JPEG decompression controller. The particular inverse transform is selected through a per-component far function pointer. The two short fields at 0x56 and 0x5a are compared as signed values. The row counters at 0x58 and 0x5c are unsigned. The return value on a zero result from the input callback is that same zero.

```text
1000:643e  process(ctx, output_planes):
    controller = farptr(ctx + 0x120)
    last = word(ctx + 0xdc) - 1
1000:6463
    while signed16(ctx[0x56]) < signed16(ctx[0x5a]) or
          (word(ctx+0x56) == word(ctx+0x5a) and word(ctx+0x58) <= word(ctx+0x5c)):
        if call_far(farptr(ctx+0x128), 0x00, ctx) == 0: return 0
1000:6492
    for i from 0 to signed16(ctx[0x1c])-1:
        component = farptr(ctx+0x94) + i * 0x2e
        if byte(component+0x18) == 0: continue
        rows = word(component+6)
        blocks = call_far(farptr(ctx+4), 0x20, ctx,
                          farptr(controller+0x42+4*i), rows*word(ctx+0x5c), rows, 0)
1000:65f2
        if word(ctx+0x5c) >= last:
            remainder = word(component+0x10) modulo rows
            if remainder != 0: rows = remainder
1000:6526
        transform = farptr(farptr(ctx+0x134)+4+4*i)
        dest = farptr(output_planes+4*i)
        for row from 0 to signed16(rows)-1:
            block = farptr(blocks+4*row)
            column = 0
1000:6588
            for b from 0 to word(component+0x0e)-1:
                transform(ctx, component, block, dest, column)
                block.offset += 0x80
                column += word(component+0x12)
            dest.offset += 4 * word(component+0x12)
1000:660e
    increment word(ctx+0x5c)
    return 3 if word(ctx+0x5c) < word(ctx+0xdc) else 4
```

## PS3IMP.X16 · 1000:0e14 and 1000:0e70

The two [entry paths](862d501a46609807/disassembly.asm) converge at 1000:0ea3. Both reserve an 18-byte frame and preserve the data segment. The first uses live x87 operands and the second loads the two far-call arguments. The helper called at 1000:1516 and local frame bytes provide context for the shared floating-point error handling. The last jump uses an indirect table. Ghidra followed invalid destinations above the mapped code limit 1000:5dae. Those paths are not validated. The listing below retains the unresolved jump.

```text
1000:0e14:
    if byte(DS:0302) == 0:
        exchange ST(0) with ST(1)
        double(DS:016a) = ST(0)
        exchange ST(0) with ST(1)
        double(DS:0172) = ST(0)
    call 1000:1516
    byte(DS:019a) = 1
    goto shared
1000:0e70:
    push_x87 double(BP+6)
    push_x87 double(BP+14)
    call 1000:1516
    byte(DS:019a) = 0
1000:0ea3 shared:
    status = signed8(BP[-17])
    if status <= 0 or status == 6:
        clear_x87_exceptions()
        double(DS:0044) = ST(0)
        word(BP-10) = x87_status()
        if word(BP-10) & 8: status = 3
        else if status != 6:
            if byte(DS:019a) == 0:
                double(DS:0044) = pop_x87()
                DX:AX = DS:0044
            restore_x87_control(word(BP-6))
            return_far
1000:0ee9:
    word(DS:0164) = sign_extend(status)
    name = word(BP-16)+1
    farptr(DS:0166) = DS:name
    byte(DS:0199) = (bytes(DS:name,3) == "log" and status == 2)
    if byte(DS:019a) == 0:
        double(DS:016a) = double(BP+6)
        if byte(DS:name+12) != 1: double(DS:0172) = double(BP+14)
1000:0f34:
    index = byte(DS:name+sign_extend(status)+5)
    jump_near word(DS:0182+index)
```

## SECURE.X16 · 1000:6412

The [supposed function](4455ddb2efe2c66a/disassembly.asm) is the first 119 bytes of a 120-byte run of NUL-terminated option names, file modes and formatting strings. The first bytes form the ASCII string TrustOnlyListed. The last string ends immediately before the prologue at 1000:648a. There is no direct caller in the function table. The bytes are retained as data. Treating them as control flow would invent a routine. The original automated failure is preserved for audit.
