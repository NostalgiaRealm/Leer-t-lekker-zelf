// Retry the one primary x87 helper with types from its input preparation.
// @category LearningLand.Decompile
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.data.*;
import ghidra.program.model.symbol.SourceType;
import java.io.*;
import java.nio.file.*;

public class RecoverPower extends GhidraScript {
    public void run() throws Exception {
        String digest=getScriptArgs()[0];
        if(!digest.equalsIgnoreCase(currentProgram.getExecutableSHA256())) throw new IOException("Wrong js32.dll");
        Path out=Paths.get(getScriptArgs()[1]);
        Function f=getFunctionAt(toAddr(0x10035252L));
        if(f==null || f.getBody().getNumAddresses()!=467) throw new IOException("Unexpected pow body");
        f.setName("pow_x87",SourceType.USER_DEFINED);
        f.setCallingConvention("__cdecl");
        f.replaceParameters(Function.FunctionUpdateType.DYNAMIC_STORAGE_ALL_PARAMS,true,SourceType.USER_DEFINED,
            new ParameterImpl("base",DoubleDataType.dataType,currentProgram),
            new ParameterImpl("exponent",DoubleDataType.dataType,currentProgram));
        f.setReturnType(DoubleDataType.dataType,SourceType.USER_DEFINED);
        f.setInline(true);
        Function caller=getFunctionAt(toAddr(0x10035230L));
        caller.setName("pow_x87_entry",SourceType.USER_DEFINED);
        caller.setReturnType(DoubleDataType.dataType,SourceType.USER_DEFINED);
        for(String style:new String[]{"decompile","normalize","register"}) {
            DecompInterface dc=new DecompInterface();
            try {
                dc.toggleSyntaxTree(false);
                dc.toggleCCode(true);
                dc.setSimplificationStyle(style);
                if(!dc.openProgram(currentProgram)) throw new IOException(dc.getLastMessage());
                DecompileResults d=dc.decompileFunction(caller,90,monitor);
                if(d.decompileCompleted() && d.getDecompiledFunction()!=null && !d.getDecompiledFunction().getC().isBlank()) {
                    String header="/* 10035252-10035424 js32.dll x87 pow helper, SHA-256 "+digest+"\n"
                        +" * Ghidra "+style+" inlined at 10035240 after setting two double arguments from 10035230.\n"
                        +" * Caller also supplies the exponent in ST(0) and its high word in EAX.\n"
                        +" * See the reviewed reconstruction for additional register and flag dependencies. */\n";
                    Files.writeString(out.resolve("decompiled.c"),header+d.getDecompiledFunction().getC()+"\n");
                    println("POWER COMPLETE "+style);
                    return;
                }
                println("POWER RETRY "+style+" "+d.getErrorMessage());
            } finally { dc.dispose(); }
        }
        throw new IOException("Unresolved x87 power operation");
    }
}
