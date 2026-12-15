# JavaScript runtime power helper

The Brazilian Portuguese issue 3 copy of `js32.dll` has the sole function for which the primary Ghidra export produced assembly only. At `10035252` the decompiler reports overlapping input varnodes. The [primary listing](../../5c0183313682de67/disassembly.asm) preserves the 125 instructions and 467 bytes through `10035424`.

The instruction at `10035240` is the only direct call to that entry in the primary call list. It follows `FXCH`, a store and pop of the base to the stack, a store of the exponent without popping, then a load of that exponent's high 32 bits into EAX. This supplies two 64-bit arguments plus the live exponent in ST(0). A call to an error helper uses the string `pow` at `1004ab78`. The two nearby x87 helpers use half at `1004ab70` and the sequence `FRNDINT`, `F2XM1`, `FSCALE`. These data and instruction checks identify the operation independently of the function name assigned in the review.

[The new Ghidra export](decompiled.c) comes from an analysis copy with the two double parameters specified and the helper inlined at its call in `10035230`. Both procedures retain their original bytes. This recovers the control structure but misses some register and flag dependencies, notably the zero flag set by `1003b225`, the multiplication implicit in `FYL2X`, and the parity in CL. The following manually reviewed pseudocode summarizes those dependencies. It leaves the original floating-point, NaN and error routines as named calls. Exact x87 status, rounding, traps and NaN payloads require the machine instructions.

```text
10035230  x = double(ST1)
          y = double(ST0)
          pass x, y, high32(y) in EAX, ST0 still holding the exponent
10035252  saved = x87_control_word()
          if saved != 0x027f then set_control_word((saved & 0x0300) | 0x007f)

10035266  if exponent_bits(y) == 0x7ff then go to 10035319
1003527c  load x with 1003b225 and check its return flags
          if exponent_bits(x) == 0x7ff then go to 10035315
          if x is either signed zero then go to 1003539b
10035292  parity = 0
          if signbit(x) then
10035400      parity = classify_integer_10035425(y)
              if parity == 0 then report_100352ca(1, indefinite_1004ce70)
              x = -x
1003529f  t = ST_exponent * log2(x)                  [FYL2X]
100352a1  r = exp2_1003b1e0(t)
          if parity == 1 then r = -r
100352ad  if memory32(1004d924) != 0 then finish_1003b27e(r)
          else check_result_1003b2c9("pow", 0x1d, r)

10035319  load x with 1003b225
          if y is NaN then
100352e9      if quiet_bit(y) then report_100352ca(1, x + y)
              preserve the exceptional indicator in ECX
          go to 1003532f
10035315  ECX = 0
1003532f  if x is NaN then
10035305      if quiet_bit(x) then report_100352ca(1, x + y)
              else report_100352ca(7, x + y)
          if ECX != 0 then report_100352ca(7, x + y)
10035351  save floating-point state, call 1003b577(x, y, &r), restore state
          if the call returned 0 then finish_1003b27e(r)
          else report_100352ca(1, r)

1003539b  if exponent_bits(y) == 0 then
100353e5      if fraction_bits(y) == 0 then finish_1003b27e(1)
              else finish_1003b27e(+0)
100353a8  odd_negative_base = signbit(x) and classify_integer_10035425(y) == 1
          if signbit(y) then report_100352ca(2, signed_infinity(odd_negative_base))
          else finish_1003b27e(signed_zero(odd_negative_base))

10035425  classify_integer compares the exponent with its rounded value,
          then compares half the exponent with its rounded value.
          CL returns 0 for nonintegral, 1 for odd, 2 for even.
100352ca  report either goes directly to 1003b27e when memory32(1004d924)
          is nonzero, or calls 1003b180 with "pow", 0x1d and the error code.
1003b27e  finish restores the prior control word when needed, then returns.
```

The machine code's control-word and exceptional-value paths are part of the evidence. The pseudocode has no role in the port's execution.
