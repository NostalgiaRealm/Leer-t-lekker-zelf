// Reconcile functions added or resized by post-script auto-analysis against the first export.
// @category LearningLand.Decompile
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.base.project.GhidraProject;
import ghidra.program.model.address.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;

public class ExportSaved extends GhidraScript {
    static String plain(String s) {
        return s == null ? "" : s.replaceAll("\\s+", " ").trim();
    }
    static String ranges(AddressSetView body) {
        StringJoiner text=new StringJoiner(";");
        for(AddressRange r:body) text.add(r.getMinAddress()+"-"+r.getMaxAddress());
        return text.toString();
    }
    void export(Program p,String digest,Path out) throws Exception {
        if(!digest.equalsIgnoreCase(p.getExecutableSHA256()))throw new IOException("Wrong saved project");
        Map<String,String> primary=new TreeMap<>();
        for(String row:Files.readAllLines(out.resolveSibling("primary.tsv"))){
            String[] f=row.split("\t");
            primary.put(f[0],f[1]);
        }
        Listing listing=p.getListing();
        int identical=0;
        int changed=0;
        int added=0;
        DecompInterface dc=new DecompInterface();
        try(PrintWriter index=new PrintWriter(Files.newBufferedWriter(out.resolve("functions.tsv")));
            PrintWriter c=new PrintWriter(Files.newBufferedWriter(out.resolve("decompiled.c")));
            PrintWriter asm=new PrintWriter(Files.newBufferedWriter(out.resolve("disassembly.asm")));
            PrintWriter refs=new PrintWriter(Files.newBufferedWriter(out.resolve("references.tsv")))){
            index.println("address\tchange\tstatus\tprimary_ranges\tsaved_ranges\tinstructions\tmessage");
            refs.println("entry\tfrom\tto\ttype\tsymbol");
            c.println("/* Additional pseudocode from the saved project after final auto-analysis. */");
            asm.println("; Saved-project differences in "+p.getName()+" SHA-256 "+digest);
            boolean opened=false;
            for(Function f:p.getFunctionManager().getFunctions(true)){
                monitor.checkCancelled();
                if(f.isExternal())continue;
                String addr=f.getEntryPoint().toString();
                String saved=ranges(f.getBody());
                String prev=primary.remove(addr);
                if(saved.equals(prev)){identical++;continue;}
                if(!opened){
                    dc.toggleSyntaxTree(false);
                    dc.toggleCCode(true);
                    if(!dc.openProgram(p))throw new IOException("Decompiler initialization failed");
                    opened=true;
                }
                if(prev==null)added++;else changed++;
                String kind=(prev==null?"added":"resized");
                int insns=0;
                asm.println("\n; "+f.getName()+" @ "+addr);
                for(Instruction i:listing.getInstructions(f.getBody(),true)){
                    asm.println(i.getAddress()+"  "+HexFormat.of().formatHex(i.getBytes())+"  "+i);
                    insns++;
                    for(Reference r:i.getReferencesFrom()){
                        Symbol target=p.getSymbolTable().getPrimarySymbol(r.getToAddress());
                        refs.println(addr+"\t"+i.getAddress()+"\t"+r.getToAddress()+"\t"+r.getReferenceType()+"\t"+(target==null?"":plain(target.getName(true))));
                    }
                }
                DecompileResults d=dc.decompileFunction(f,90,monitor);
                boolean ok=d.decompileCompleted()&&d.getDecompiledFunction()!=null&&!d.getDecompiledFunction().getC().isBlank();
                c.println("\n/* "+addr+" "+f.getName()+" | "+saved+" | "+kind+" */");
                if(ok)c.println(d.getDecompiledFunction().getC());
                else c.println("/* Assembly only. See disassembly.asm. */");
                index.println(addr+"\t"+kind+"\t"+(ok?"decompiled":"assembly_only")+"\t"+(prev==null?"":prev)+"\t"+saved+"\t"+insns+"\t"+plain(d.getErrorMessage()));
            }
            for(Map.Entry<String,String> e:primary.entrySet())
                index.println(e.getKey()+"\tremoved\tprimary_only\t"+e.getValue()+"\t\t0\t");
            if(index.checkError()||c.checkError()||asm.checkError()||refs.checkError())throw new IOException("Write failure");
        }finally{dc.dispose();}
        Files.writeString(out.resolveSibling("finished.tsv"),digest+"\t"+identical+"\t"+added+"\t"+changed+"\t"+primary.size()+"\n");
        println("SAVED COMPLETE "+digest+" unchanged="+identical+" added="+added+" resized="+changed+" removed="+primary.size());
    }
    public void run() throws Exception {
        boolean first=true;
        for(String line:Files.readAllLines(Paths.get(getScriptArgs()[0]))){
            String[] f=line.split("\t");
            if(first){
                first=false;
                export(currentProgram,f[0],Paths.get(f[4]));
            }else{
                GhidraProject project=GhidraProject.openProject(f[1],f[2]);
                try{
                    Program p=project.openProgram("",f[3],false);
                    try{export(p,f[0],Paths.get(f[4]));}
                    finally{project.rollback(p);project.close(p);}
                }finally{project.close();}
            }
        }
        println("SAVED BATCH COMPLETE");
    }
}
