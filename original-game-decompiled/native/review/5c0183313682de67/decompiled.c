/* 10035252-10035424 js32.dll x87 pow helper, SHA-256 5c0183313682de67884f6d9c18f16575476ff5e05504ef21bdb88d3b7ee9cc3b
 * Ghidra decompile inlined at 10035240 after setting two double arguments from 10035230.
 * Caller also supplies the exponent in ST(0) and its high word in EAX.
 * See the reviewed reconstruction for additional register and flag dependencies. */

/* WARNING: Inlined function: pow_x87 */
/* WARNING: Globals starting with '_' overlap smaller symbols at the same address */

double pow_x87_entry(void)

{
  uint uVar1;
  uint uVar2;
  char extraout_CL;
  byte extraout_CL_00;
  char extraout_CL_01;
  byte bVar4;
  uint extraout_ECX;
  int extraout_ECX_00;
  int iVar3;
  int extraout_ECX_01;
  bool bVar5;
  short in_FPUControlWord;
  float10 in_ST0;
  float10 extraout_ST0;
  undefined1 auVar6 [10];
  float10 extraout_ST0_00;
  float10 extraout_ST0_01;
  float10 fVar7;
  float10 in_ST1;
  float10 extraout_ST1;
  float10 extraout_ST1_00;
  float10 extraout_ST1_01;
  float10 fVar8;
  unkbyte10 in_ST7;
  double *pdVar9;
  double adStack_8c [2];
  undefined4 uStack_78;
  undefined1 auStack_22 [10];
  undefined4 uVar10;
  double dVar11;
  double dVar12;
  
  dVar11 = (double)in_ST1;
  dVar12 = (double)in_ST0;
  uVar1 = (uint)((ulonglong)dVar12 >> 0x20);
  uVar10 = 0x10035245;
  uVar2 = uVar1;
  if (in_FPUControlWord != 0x27f) {
    auStack_22._6_4_ = 0x10035266;
    uVar1 = FUN_1003b1f5();
    uVar2 = extraout_ECX;
  }
  bVar5 = (uVar2 & 0x7ff00000) == 0x7ff00000;
  if (bVar5) {
    if ((uVar1 & 0xfffff) == 0 && SUB84(dVar12,0) == 0) {
      auStack_22._6_4_ = 0x1003532f;
      __fload_withFB(0,(int)&stack0xfffffff0);
      iVar3 = extraout_ECX_01;
      fVar7 = extraout_ST0_01;
      fVar8 = extraout_ST1_01;
LAB_1003532f:
      if ((((uint)((ulonglong)dVar11 >> 0x20) & 0x7ff00000) == 0x7ff00000) &&
         (((ulonglong)dVar11 & 0xfffff00000000) != 0 || SUB84(dVar11,0) != 0)) {
        if (((ulonglong)dVar11 & 0x8000000000000) != 0) goto LAB_100352fc;
      }
      else if (iVar3 == 0) {
        pdVar9 = adStack_8c;
        uStack_78 = 0x1003535d;
        auStack_22 = (undefined1  [10])in_ST7;
        iVar3 = FUN_1003b577(SUB84((double)fVar7,0),(int)((ulonglong)(double)fVar7 >> 0x20),
                             (double)fVar8,adStack_8c);
        auVar6 = (undefined1  [10])(float10)*pdVar9;
        if (iVar3 == 0) goto code_r0x10035245;
        goto LAB_100352ca;
      }
      auVar6 = (undefined1  [10])(fVar7 + fVar8);
    }
    else {
      auStack_22._6_4_ = 0x100352f2;
      __fload_withFB(0,(int)&stack0xfffffff0);
      fVar7 = extraout_ST0_00;
      fVar8 = extraout_ST1_00;
      if (((ulonglong)dVar12 & 0x8000000000000) == 0) {
        iVar3 = extraout_ECX_00 + 1;
        goto LAB_1003532f;
      }
LAB_100352fc:
      auVar6 = (undefined1  [10])(fVar7 + fVar8);
    }
  }
  else {
    auStack_22._6_4_ = 0x10035281;
    uVar2 = __fload_withFB(uVar2 & 0x7ff00000,(int)&stack0xfffffff0);
    if (bVar5) {
      iVar3 = 0;
      fVar7 = extraout_ST0;
      fVar8 = extraout_ST1;
      goto LAB_1003532f;
    }
    if (((uVar2 & 0x7ff00000) != 0) ||
       (((ulonglong)dVar11 & 0xfffff00000000) != 0 || SUB84(dVar11,0) != 0)) {
      fVar7 = extraout_ST0;
      if (((ulonglong)dVar11 & 0x8000000000000000) != 0) {
        auStack_22._6_4_ = 0x10035407;
        fVar7 = (float10)FUN_10035425();
        fVar7 = -fVar7;
        auVar6 = _DAT_1004ce70;
        if (extraout_CL_01 == '\0') goto LAB_100352ca;
      }
      log2(fVar7);
      auStack_22._6_4_ = 0x100352a6;
      auVar6 = FUN_1003b1e0();
      if (extraout_CL == '\x01') {
        auVar6 = (undefined1  [10])-(float10)auVar6;
      }
      if (DAT_1004d924 == 0) {
        auVar6 = (undefined1  [10])
                 FUN_1003b2c9(&DAT_1004ab78,0x1d,uVar10,SUB84(dVar11,0),
                              (int)((ulonglong)dVar11 >> 0x20),SUB84(dVar12,0),
                              (int)((ulonglong)dVar12 >> 0x20));
      }
      goto code_r0x10035245;
    }
    if (((ulonglong)dVar12 & 0x7ff0000000000000) == 0) {
      if (((ulonglong)dVar12 & 0xfffff00000000) == 0 && SUB84(dVar12,0) == 0) {
        auVar6 = (undefined1  [10])FUN_1003b27e();
      }
      else {
        auVar6 = (undefined1  [10])FUN_1003b27e();
      }
      goto code_r0x10035245;
    }
    auStack_22._6_4_ = 0x100353ad;
    FUN_10035425();
    bVar4 = (byte)((ulonglong)dVar11 >> 0x3f);
    if (((ulonglong)dVar12 & 0x8000000000000000) == 0) {
      auVar6 = (undefined1  [10])(float10)0;
      if ((bVar4 & extraout_CL_00) != 0) {
        auVar6 = (undefined1  [10])FUN_1003b27e();
      }
      goto code_r0x10035245;
    }
    auVar6 = _DAT_1004d000;
    if ((bVar4 & extraout_CL_00) != 0) {
      auVar6 = (undefined1  [10])-(float10)_DAT_1004d000;
    }
  }
LAB_100352ca:
  if (DAT_1004d924 == 0) {
    auStack_22._6_4_ = 0x100352e7;
    auVar6 = (undefined1  [10])
             FUN_1003b180(&DAT_1004ab78,0x1d,in_FPUControlWord,uVar10,SUB84(dVar11,0),
                          (int)((ulonglong)dVar11 >> 0x20),SUB84(dVar12,0),
                          (int)((ulonglong)dVar12 >> 0x20));
  }
code_r0x10035245:
  return (double)(float10)auVar6;
}


