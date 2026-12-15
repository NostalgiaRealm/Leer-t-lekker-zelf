// Inspect an alternate entry for one function whose first instructions follow a no-return call.
// @category LearningLand.Decompile
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.address.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.SourceType;
import java.io.*;
import java.nio.file.*;

public class RecoverMessage extends GhidraScript {
    public void run() throws Exception {
        String digest=getScriptArgs()[0];
        if(!digest.equalsIgnoreCase(currentProgram.getExecutableSHA256())) throw new IOException("Wrong Spanish launcher");
        Path out=Paths.get(getScriptArgs()[1]);
        Function partial=getFunctionAt(toAddr(0x424e64L));
        if(partial==null || partial.getBody().getNumAddresses()!=73)throw new IOException("Unexpected primary boundary");
        Address start=toAddr(0x424e57L);
        AddressSet body=new AddressSet(start,toAddr(0x424eacL));
        FunctionManager manager=currentProgram.getFunctionManager();
        manager.removeFunction(partial.getEntryPoint());
        Function f=manager.createFunction("format_error_message",start,body,SourceType.USER_DEFINED);
        f.setCallingConvention("__thiscall");
        DecompInterface dc=new DecompInterface();
        try {
            dc.toggleSyntaxTree(false);
            dc.toggleCCode(true);
            if(!dc.openProgram(currentProgram))throw new IOException(dc.getLastMessage());
            DecompileResults d=dc.decompileFunction(f,90,monitor);
            if(!d.decompileCompleted() || d.getDecompiledFunction()==null || d.getDecompiledFunction().getC().isBlank())
                throw new IOException(d.getErrorMessage());
            String header="/* 00424e57-00424eac alternate entry in Spanish compilation launcher "+digest+"\n"
                +" * Extends the primary 00424e64 fragment to its matching frame prologue.\n"
                +" * Calling convention and function name inferred from the instruction sequence. */\n";
            Files.writeString(out.resolve("decompiled.c"),header+d.getDecompiledFunction().getC()+"\n");
            println("MESSAGE COMPLETE");
        } finally { dc.dispose(); }
    }
}
