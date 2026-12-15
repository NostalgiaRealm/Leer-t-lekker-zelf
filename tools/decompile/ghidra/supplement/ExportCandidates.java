// Independent check of bounded candidate flows from candidates.py. Working copies only.
// @category LearningLand.Decompile
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.app.cmd.disassemble.DisassembleCommand;
import ghidra.base.project.GhidraProject;
import ghidra.program.model.address.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;

public class ExportCandidates extends GhidraScript {
    static String plain(String s) {
        return s == null ? "" : s.replaceAll("\\s+", " ").trim();
    }
    static Address addr(Program p, String s) {
        return p.getAddressFactory().getDefaultAddressSpace().getAddress(Long.parseUnsignedLong(s,16));
    }
    static AddressSet body(Program p, String ranges) {
        AddressSet result=new AddressSet();
        for(String span:ranges.split(";")){
            String[] pair=span.split("-");
            result.addRange(addr(p,pair[0]),addr(p,pair[1]));
        }
        return result;
    }
    void export(Program p, String digest, Path out) throws Exception {
        if (!digest.equalsIgnoreCase(p.getExecutableSHA256())) throw new IOException("Unexpected primary SHA-256");
        Listing listing=p.getListing();
        FunctionManager manager=p.getFunctionManager();
        List<String> seeds=Files.readAllLines(out.resolve("seeds.tsv"));
        Map<Address,String> rejection=new HashMap<>();
        Map<Address,Function> accepted=new LinkedHashMap<>();
        try(PrintWriter index=new PrintWriter(Files.newBufferedWriter(out.resolve("functions.tsv")));
            PrintWriter c=new PrintWriter(Files.newBufferedWriter(out.resolve("decompiled.c")));
            PrintWriter asm=new PrintWriter(Files.newBufferedWriter(out.resolve("disassembly.asm")));
            PrintWriter refs=new PrintWriter(Files.newBufferedWriter(out.resolve("references.tsv")))){
            index.println("address\tstatus\tflow_ranges\tinstructions\tbytes\tmessage");
            refs.println("candidate\tfrom\tto\ttype\tsymbol");
            c.println("/* Additional candidate procedures inferred from unclassified executable ranges. */");
            asm.println("; Additional candidate procedures in " + p.getName() + " SHA-256 " + digest);
            for(String line:seeds){
                if(line.startsWith("address\t")||line.isBlank())continue;
                monitor.checkCancelled();
                String[] fields=line.split("\t");
                Address start=addr(p,fields[0]);
                AddressSet span=body(p,fields[1]);
                if(manager.getFunctionsOverlapping(span).hasNext()){
                    rejection.put(start,"function overlap");
                    continue;
                }
                // Only an independently checked initializer write permits replacing defined data.
                if(!fields[11].isBlank()){
                    Instruction write=listing.getInstructionAt(addr(p,fields[13]));
                    if (write==null || !HexFormat.of().formatHex(write.getBytes()).equals(fields[14]))
                        throw new IOException("Missing initializer instruction for "+fields[11]);
                    for(AddressRange range:span)
                        listing.clearCodeUnits(range.getMinAddress(),range.getMaxAddress(),false);
                }
                DisassembleCommand command=new DisassembleCommand(start,span,true);
                command.enableCodeAnalysis(false);
                command.applyTo(p,monitor);
                AddressSet decoded=new AddressSet();
                StringJoiner boundaries=new StringJoiner(";");
                int count=0;
                for(Instruction i:listing.getInstructions(span,true)){
                    decoded.addRange(i.getMinAddress(),i.getMaxAddress());
                    boundaries.add(i.getMinAddress().toString());
                    count++;
                }
                if (!decoded.equals(span)||count!=Integer.parseInt(fields[3])||!boundaries.toString().equals(fields[15])){
                    rejection.put(start,"instruction boundaries differed between Capstone and Ghidra");
                    continue;
                }
                try {
                    String name=fields[11].isBlank()?null:fields[11];
                    Function function=manager.createFunction(name,start,span,SourceType.ANALYSIS);
                    if (function==null) rejection.put(start,"function creation rejected");
                    else accepted.put(start,function);
                } catch(Exception ex){ rejection.put(start,plain(ex.toString())); }
            }
            DecompInterface dc=new DecompInterface();
            try{
                dc.toggleSyntaxTree(false);
                dc.toggleCCode(true);
                if (!dc.openProgram(p)) throw new IOException("Cannot open program in decompiler");
                for(String line:seeds){
                    if(line.startsWith("address\t")||line.isBlank())continue;
                    monitor.checkCancelled();
                    String[] fields=line.split("\t");
                    Address start=addr(p,fields[0]);
                    String key=fields[0]+"\t";
                    String suffix="\t"+fields[1]+"\t"+fields[3]+"\t"+fields[4]+"\t";
                    if(!accepted.containsKey(start)){
                        index.println(key+"unresolved"+suffix+rejection.get(start));
                        continue;
                    }
                    Function f=accepted.get(start);
                    asm.println("\n; "+f.getName()+" @ "+start);
                    for(Instruction ins:listing.getInstructions(f.getBody(),true)){
                        asm.println(ins.getAddress()+"  "+HexFormat.of().formatHex(ins.getBytes())+"  "+ins);
                        for (Reference r:ins.getReferencesFrom()){
                            Symbol target=p.getSymbolTable().getPrimarySymbol(r.getToAddress());
                            refs.println(key+ins.getAddress()+"\t"+r.getToAddress()+"\t"+r.getReferenceType()+"\t"+(target==null?"":plain(target.getName(true))));
                        }
                    }
                    DecompileResults d=dc.decompileFunction(f,90,monitor);
                    boolean ok=d.decompileCompleted()&&d.getDecompiledFunction()!=null&&!d.getDecompiledFunction().getC().isBlank();
                    c.println("\n/* "+start+" "+f.getName()+" | "+fields[1]+" | "+fields[2]+" */");
                    if(ok)c.println(d.getDecompiledFunction().getC());
                    else c.println("/* Assembly only. See disassembly.asm. */");
                    index.println(key+(ok?"decompiled":"assembly_only")+suffix+plain(d.getErrorMessage()));
                }
            } finally {dc.dispose();}
            if (index.checkError()||c.checkError()||asm.checkError()||refs.checkError())throw new IOException("Output write failed");
        }
        Files.writeString(out.resolve("source.sha256"),digest+"\n");
        println("CANDIDATES COMPLETE "+digest+" accepted="+accepted.size()+" unresolved="+rejection.size());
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
        println("CANDIDATE BATCH COMPLETE");
    }
}
