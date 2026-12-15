# Following a calculation from the disc to the player

The addresses below belong to Dutch issue 1, SHA-256 `4c4550366a811e535e96aaca9abb72bb7b8d47134edb5be7a11917641114eace`. All addresses are hexadecimal VAs in the PE image unless marked as file offsets. The source of truth is the input image. The C file is generated pseudocode and the names of unnamed routines are inferred. This is static analysis. It does not establish that a given expression is reached in a play session.

## Startup

The 25,521,560-byte executable maps at 00400000 with code starting at 00401000. The last raw PE section ends at file offset 161400. The overlay there begins with the bytes `50 43 52 53 af bc ad ac 16 00 00 00 f8 ff ff ff`. The loader at 004d0220 checks the PCRS tag and complement, then handles the version fields. Look up evidence e619ef0d in the [evidence ledger](evidence.json). The reference table and independent resource parser agree for all 327 resource lengths, file offsets and hashes (f902f151). The native overview (f99fde86) and recursive decompiler infer different numbers of entry points. Use instruction and file offsets to test disputed boundaries.

Executable startup at 004ee180 (756f7be9, C lines 233930–234028) obtains the startup info, command line and module handle. Follow the call into 00480f70 (6f751976, 117230–117330). Initialization calls include 00476670, 004766b0, 00480dd0, 00476830 and 004808f0. The GetMessageA loop routes messages through 00480650, which can dispatch a window message. Follow 00434ec0 with argument 7fff and 004a7f60 during shutdown. Cross references and line positions are in [the native export](../native/4c4550366a811e53/functions.csv).

## Authored bytecode

See 004289a0 (2bc3d062, C lines 36417–36665). Each instruction occupies two little-endian words, opcode then operand. Branch indices refer to four-byte slots relative to the instruction array. The instruction array and the operand storage have different origins. Preserve the bytecode header when comparing offsets.

- Opcode 12 routes arithmetic via 00429580 to 00429cc0. Suboperations 3, 4, 5 and 6 multiply, divide, add and subtract. Operator 35 follows the string path through 004295c0 and 00429860 to lstrcatA.
- Opcode 13 uses 004295f0 and 00429ea0 (37552–37589). Values 7 through 12 are respectively equal, greater than, less than, less than or equal, greater than or equal and unequal.
- Opcode 14 reads the argument count and function ID at the operand offset from 00503eb0's referenced data. Values on this stack occupy 16 bytes each. A classification of 2 from 004cd5d0 leads to 00434ac0. IDs 7918 through 7a62 select an internal function. See 004cdf40 for the external path.
- 00434b10 (67edcb0c) indexes the table at the pointer in 0050414c with a stride of 15, prepares arguments and selects a calling path according to the byte at offset 5. Initialization at 00430740 builds 1365 hex bytes for 331 slots. The two older player tables use a different stride. [The reconstructed descriptors](native-functions.json) preserve initializer writes and target addresses for all eight groups.
- 004347e0 and 004bf6e0 (b62014a7 and e7f4f6de) use LoadStringA with 2270 + function ID − 7918. See 004c3549 (74cc4264) for the corresponding system-variable lookup using 2670 + ID − 2001. An empty resource for 20b6 is consistent with the literal references at 0042abdc and 004cf8ec. Some icon-qualified references to 2044 and 2063 become 20bc and 20bd. Keep unresolved identifiers numeric.

## Examples

The project record keyed by the full digest in `authorware/projects/` carries the original expression bytes. The field value for a decoded expression indexes that project's expressions array. The [handler list](handlers-4c4550366a811e53.json) maps the decimal token to the initialization site, function start and C line range.

| Icon or operation | Token in hex | Handler | Interpretation |
| --- | --- | --- | --- |
| 22 | 796c | 004b1a70 | AppendExtFile with an empty string on six player paths |
| 23 | 7955 | 004b1570 | ReadExtFile loads each player record |
| 25 | 7961 | 004b9580 | GetLine splits the selected record into fields |
| Saving | 7954 | 004b1d60 | WriteExtFile replaces the selected record |
| 4430 | 7924 | 004b88a0 | SubStr takes a character from the selected word |
| Length | 792d | 004b8ac0 | CharCount |
| 4435 | 794e | 004b1020 | Eval resolves a computed name for the picture |
| Presentation | 7986 | 004b46d0 | DisplayIcon |
| Media | 79c0 | 004b2fd0 | MediaPlay |

In this issue icon 4422 initializes a word list containing deur, lam, vlieger, bal and raket. Reading the source for 4430 and 4435 together explains why a global replacement of picture labels would break the expression. The text is both language data and part of the computed lookup. Verify other releases with their own resource tables.
