// Additional Win32 calls used by the original Borland runtime in TMS_MP.
export function installDelphi(m, host) {
  m.api('USER32.DLL!CharLowerBuffA', 2, (address, count) => {
    if (!address || address + count > m.u8.length) return 0;
    for (let i = address; i < address + count; i++) m.u8[i] = m.ansi.lower(m.u8[i]);
    return count;
  });
}
