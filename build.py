"""Build Prism against a verified Windows x64 T3 Code desktop archive."""
from pathlib import Path
import argparse
import copy
import hashlib
import json
import os
import re
import runpy
import shutil
import struct
import subprocess

ROOT=Path(__file__).resolve().parent
BASE="apps/server/dist/client/"
CHUNK="ThreadRouteView-CBonv_3i.js"
ORIGINAL_CHAT="5464ddf4e47841a1799079fdc05145474013f8c268224390b2dccf3f76521c9f"
SUPPORTED_BASES = {
    "1a6f9c5a4e467f0870a15c3991d3ca587c900befd646f75a9f1bcfab308c0543",
    "ec0da87fe24a356e14796c2fc7adab4c82003578fb98c48c5ca69238b85b091c",
}
BASE_014 = "c4f39ab47fbef6984e504ccddbdeb40d85e00d9b3464bb0d9265e172df6b2836"
BASE_015 = "e0c9ff753abdf81218420c8986fda712ac1501a7c69c26bbd10639d539e93c56"
SUPPORTED_BASES.update((BASE_014, BASE_015))

def adapter_family(archive, digest):
    if digest in SUPPORTED_BASES:
        return {BASE_015:"0.1.15", BASE_014:"0.1.14"}.get(digest, "0.1.13")
    from host_contract import code_digest
    try:
        tree, offset = catalog(archive)
        signature = code_digest(archive, tree, offset)
        known = {
            "5257c19ff729df05cd57bb77dd618b01f67132ced76a0dfd691f8e5982da8767":"0.1.13",
            "1b5efffcbbe885e7d63e3bcc09daaf772f5163322d7810ab2af3fd2bf9fce05a":"0.1.14",
            "e5c9cc12f1ad08be0c65e09ae48e75650bbfee4be33764bf906337bc2d10bad7":"0.1.15",
        }.get(signature)
        if known:
            return known
        from port_v015 import compatible_modules
        if compatible_modules(archive, tree, offset):
            return "0.1.15"
    except (KeyError, TypeError, ValueError, AssertionError, struct.error):
        return None
    return None
def sha(data):return hashlib.sha256(data).hexdigest()
def filehash(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def catalog(path):
    with path.open("rb") as f:
        four,total,payload,size=struct.unpack("<4I",f.read(16))
        assert four==4 and total==payload+4
        return json.loads(f.read(size)),8+total
def entry(tree,path):
    for name in path.split("/"):tree=tree["files"][name]
    return tree
def extract(asr,tree,offset,path):
    n=entry(tree,path)
    with asr.open("rb") as f:
        f.seek(offset+int(n["offset"]));return f.read(n["size"])
def replace_one(s,old,new):
    if s.count(old)!=1:raise ValueError("T3 integration anchor changed: "+old[:65])
    return s.replace(old,new)
def build(esbuild, LIVE, OUTPUT):
    if not __debug__:
        raise ValueError("Run Python without -O so that archive verification stays enabled.")
    original_hash = filehash(LIVE)
    family = adapter_family(LIVE, original_hash)
    if not family:
        raise ValueError("Unsupported base. Use a verified Windows x64 T3 Code 0.1.13, 0.1.14 or 0.1.15 server.asar.")
    if LIVE.resolve() in {(OUTPUT / name).resolve() for name in ("server.prism.asar", "server.prism.building")}:
        raise ValueError("The source archive must be outside the generated archive paths.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    if family in {"0.1.14", "0.1.15"}:
        from port_v014 import build_adapter
        import port_v015
        return build_adapter(esbuild, LIVE, OUTPUT, original_hash, port_v015 if family == "0.1.15" else None)
    module=OUTPUT/"runtime.mjs"
    subprocess.run(["node",str(esbuild),str(ROOT/"runtime.mjs"),"--bundle","--platform=browser","--format=esm",
                    "--target=chrome125","--loader:.css=text","--minify","--legal-comments=inline",
                    "--banner:js=/*! T3 Prism. Includes Obsidian Prism v1.0.8 by RMvdesi. GPL-3.0-only. */",
                    "--outfile="+str(module)],check=True)
    runtime=module.read_bytes()
    module_name="t3-prism-"+sha(runtime)[:14]+".js"
    tree,offset=catalog(LIVE)
    original=extract(LIVE,tree,offset,BASE+"assets/"+CHUNK)
    assert sha(original)==ORIGINAL_CHAT
    home=OUTPUT/"token-home.js"
    subprocess.run(["node",str(esbuild),str(ROOT/"home-token-view.jsx"),"--bundle","--platform=browser",
                    "--format=iife","--global-name=T3PrismTokenUI","--jsx-factory=Z.createElement","--jsx-fragment=Z.Fragment",
                    "--target=chrome125","--loader:.css=text","--minify","--legal-comments=inline","--outfile="+str(home)],check=True)
    bridge=(ROOT/"native-bridge.js").read_text("utf-8").replace("__PRISM_MODULE__","./"+module_name)
    bridge += '\nimport {h as t3PrismAggregateUsage} from "./usageFormat-cavPL54A.js";\n'
    bridge += home.read_text("utf-8")+"\n"+(ROOT/"home-token-bridge.js").read_text("utf-8")
    bridge += "\n"+(ROOT/"picker-bridge.js").read_text("utf-8").replace("__PRISM_MODULE__","./"+module_name)
    markdown_chunk="ChatMarkdown-CQHbXAOD.js"
    markdown=extract(LIVE,tree,offset,BASE+"assets/"+markdown_chunk)
    assert sha(markdown)=="3cee9f0516633756a7f8910c434531318b88b385ad60f7feb6d97fa01eec8a5c"
    markdown+=b"\n"+(ROOT/"session-file-links.js").read_bytes()
    markdown_name="ChatMarkdown-Prism-"+sha(markdown)[:14]+".js"
    bridge+='\nimport {t3PrismResultLinks,t3PrismResultFile} from "./'+markdown_chunk+'";\n'
    details=OUTPUT/"session-ui.js"
    subprocess.run(["node",str(esbuild),str(ROOT/"session-details.jsx"),"--bundle","--platform=browser",
                    "--format=iife","--global-name=T3PrismSessionUI","--jsx-factory=Z.createElement","--jsx-fragment=Z.Fragment",
                    "--target=chrome125","--minify","--legal-comments=inline","--outfile="+str(details)],check=True)
    bridge+=details.read_text("utf-8")+"\n"
    patched=replace_one(original.decode(),"var JV=(0,Z.memo)",bridge+"\nvar JV=(0,Z.memo)")
    patched=replace_one(patched,"onContextMenu:A,children:j",
        "onContextMenu:A,children:density=>Z.createElement(T3PrismSessionUI.Gate,{host:e,project:u,density,renderNative:j,menuOpen:i!==null})")
    patched=replace_one(patched,"let ny;t[737]!==Fn",
        "if(Su)ey=Z.createElement(Z.Fragment,null,Z.createElement(T3PrismTokenGate,{environment:Zr.environmentId,"
        "providers:ds,sources:os?.usageLimitSources??$G,active:Ys,model:Qs}),ey);let ny;t[737]!==Fn")
    patched=replace_one(patched,"(0,$.jsx)(Xz,{control:e,traits:n,locked:s})",
        "(0,$.jsx)(T3PrismEffortGate,{control:e,traits:n,locked:s})")
    patched=replace_one(patched,"function Jz(e){let t=",
        "function Jz(e){if(e.target?.closest?.('[data-t3p-effort-slider]') && "
        "['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;let t=")
    start="(0,$.jsx)(JV,{activeThreadEnvironmentId:Zr.environmentId"
    end="...tg?{onFindInThread:ag}:{}})]}),(0,$.jsx)(`div`,{className:`relative flex min-h-0 min-w-0 flex-1`"
    patched=replace_one(patched,start,"(0,$.jsxs)(T3PrismScope,{environment:i,active:Ys,model:Qs,providers:ds,sources:os?.usageLimitSources??$G,draft:Su,thread:Zr.id,working:!!hl,hasError:!!ya,children:["+start)
    patched=replace_one(patched,end,end.replace(":{}})]}",":{}}),Z.createElement(T3PrismSlot)]})]}"))
    overlay=patched.encode()
    overlay_name="ThreadRouteView-Prism-"+sha(overlay)[:14]+".js"
    html=extract(LIVE,tree,offset,BASE+"index.html").decode()
    if 'type="importmap"' not in html:
        html=replace_one(html,"<head>",'<head>\n    <script type="importmap">{"imports":{}}</script>')
    map_tag=re.search(r'<script type="importmap">(.*?)</script>',html,re.S)
    assert map_tag and html.count('type="importmap"')==1
    im=json.loads(map_tag[1]);assert "/assets/"+CHUNK not in im["imports"]
    im["imports"]["/assets/"+CHUNK]="/assets/"+overlay_name
    assert "/assets/"+markdown_chunk not in im["imports"]
    im["imports"]["/assets/"+markdown_chunk]="/assets/"+markdown_name
    contract=runpy.run_path(str(ROOT/"home-contract.py"))
    net_name="network-DUK9MIbu.js"
    net_path=BASE+"assets/"+net_name
    net=contract["patch_contract"](extract(LIVE,tree,offset,net_path).decode(),True,replace_one).encode()
    net_overlay="network-Prism-"+sha(net)[:14]+".js"
    assert "/assets/"+net_name not in im["imports"]
    im["imports"]["/assets/"+net_name]="/assets/"+net_overlay
    picker_chunk="ProviderModelPicker-l8c5zbMp.js"
    raw_picker=extract(LIVE,tree,offset,BASE+"assets/"+picker_chunk)
    assert sha(raw_picker)=="c4632fecedcf8edb07f303a9cb4e7fa03aac302361849df81b23c9318896edf4"
    picker=replace_one(raw_picker.decode(),"hideIndicator:l,selectedFill:u,index:d,value:p,disabled:m,className:h,children:[o,T,B]",
        '"data-t3p-model":e.slug,hideIndicator:l,selectedFill:u,index:d,value:p,disabled:m,className:h,children:[o,T,B]')
    picker=replace_one(picker,"value:{modelLabel:N},children:", "value:{modelLabel:N,prismModel:e.model},children:").encode()
    picker_name="ProviderModelPicker-Prism-"+sha(picker)[:14]+".js"
    im["imports"]["/assets/"+picker_chunk]="/assets/"+picker_name
    main_chunk="main-GgskcymW.js"
    raw_main=extract(LIVE,tree,offset,BASE+"assets/"+main_chunk)
    assert sha(raw_main)=="c016e4750075b866ebfee6f747eef4db8e48fe7148556848bb9ca132b92ddd4d"
    main=(ROOT/"sidebar-bridge.js").read_text("utf-8")+"\n"+raw_main.decode()
    main=replace_one(main,"ge=ms(LW),_e=ms(IW)",
        "nativeFolders=ms(LW),prismFolders=Z.useSyncExternalStore(t3PrismFolderSubscription,t3PrismFolderTheme,()=>false),ge=nativeFolders||prismFolders,_e=ms(IW)")
    main=replace_one(main,"keepEmptyFolders:e=>vn.length>0||e.pinned&&!e.archived",
        "keepEmptyFolders:e=>vn.length>0||!e.archived&&(e.pinned||prismFolders&&!e.isScratch&&!e.representative?.isScratch)")
    main=replace_one(main,"else if(ar!==null&&i.marker===`active-placeholder`)for(let t of ar){",
        "else if(ar!==null&&i.marker===`active-placeholder`){if(ar.length&&prismFolders)n.push(Z.createElement('li',{key:'prism-projects'},Z.createElement('h2',{className:'t3p-projects-title'},r('Projects')==='Projects'&&/^zh/i.test(navigator.language)?'项目':r('Projects'))));for(let t of ar){")
    main=replace_one(main,"n.push(e(r,`active`,LH(t.group.projectKey)))}else bb2347:",
        "n.push(e(r,`active`,LH(t.group.projectKey)))}}else bb2347:")
    main=replace_one(main,'"data-testid":a?`sidebar-row-folder`:`sidebar-row-slim`',
        '"data-t3p-project":a?void 0:e.projectDisplayName,"data-testid":a?`sidebar-row-folder`:`sidebar-row-slim`').encode()
    main_name="main-Prism-"+sha(main)[:14]+".js"
    assert "/assets/"+main_chunk not in im["imports"]
    im["imports"]["/assets/"+main_chunk]="/assets/"+main_name
    dock=(ROOT/"conversation-dock.css").read_text("utf-8")
    dock_frames={}
    for mode in ("light","dark"):
        data=(ROOT/"vendor"/f"dock-{mode}.webp").read_bytes()
        name=f"prism-dock-{mode}-{sha(data)[:14]}.webp"
        dock_frames[BASE+"assets/"+name]=data
        dock=replace_one(dock,"__"+mode.upper()+"_FRAME__",name)
    sidebar=(ROOT/"sidebar-appearance.css").read_bytes()+b"\n"+dock.encode()+b"\n"+(ROOT/"session-details.css").read_bytes()
    sidebar_name="prism-shell-"+sha(sidebar)[:14]+".css"
    html=html[:map_tag.start(1)]+json.dumps(im,separators=(",",":"))+html[map_tag.end(1):]
    new_html=replace_one(html,"</head>",'<link rel="stylesheet" href="/assets/'+sidebar_name+'">\n  </head>').encode()
    model_path="apps/server/dist/model-BI7kj950.mjs"
    server_path="apps/server/dist/server-B8LwMtOy.mjs"
    model=contract["patch_contract"](extract(LIVE,tree,offset,model_path).decode(),False,replace_one).encode()
    server=contract["patch_server"](extract(LIVE,tree,offset,server_path).decode(),replace_one).encode()
    replacements={BASE+"index.html",model_path,server_path}
    changes={BASE+"index.html":new_html,BASE+"assets/"+module_name:runtime,BASE+"assets/"+overlay_name:overlay,
             BASE+"assets/"+net_overlay:net,BASE+"assets/"+picker_name:picker,BASE+"assets/"+main_name:main,
             BASE+"assets/"+sidebar_name:sidebar,BASE+"assets/"+markdown_name:markdown,**dock_frames,model_path:model,server_path:server}
    write_archive(LIVE, OUTPUT, tree, offset, changes, replacements, original_hash, module_name, overlay_name)


def write_archive(LIVE, OUTPUT, tree, offset, changes, replacements, original_hash, module_name, overlay_name):
    altered=copy.deepcopy(tree)
    body_size=LIVE.stat().st_size-offset
    cursor=body_size
    for path,data in changes.items():
        parent,_,name=path.rpartition("/")
        folder=entry(altered,parent)["files"]
        assert (name in folder)==(path in replacements)
        block=4194304
        folder[name]={"size":len(data),"offset":str(cursor),"integrity":{"algorithm":"SHA256","hash":sha(data),"blockSize":block,"blocks":[sha(data[i:i+block]) for i in range(0,len(data),block)]}}
        cursor+=len(data)
    header=json.dumps(altered,separators=(",",":"),ensure_ascii=False).encode()
    pad=(len(header)+3)//4*4
    tmp=OUTPUT/"server.prism.building";target=OUTPUT/"server.prism.asar"
    with tmp.open("wb") as dest,LIVE.open("rb") as f:
        dest.write(struct.pack("<4I",4,pad+8,pad+4,len(header))+header+b"\0"*(pad-len(header)))
        f.seek(offset);shutil.copyfileobj(f,dest,4*1024*1024)
        for data in changes.values():dest.write(data)
        dest.flush();os.fsync(dest.fileno())
    verify,new_offset=catalog(tmp)
    for path,data in changes.items():assert extract(tmp,verify,new_offset,path)==data
    for path in changes:
        parent,_,name=path.rpartition("/")
        if path in replacements:entry(verify,parent)["files"][name]=entry(tree,path)
        else:del entry(verify,parent)["files"][name]
    assert verify==tree
    with LIVE.open("rb") as a,tmp.open("rb") as b:
        a.seek(offset);b.seek(new_offset)
        while chunk:=a.read(4*1024*1024):assert b.read(len(chunk))==chunk
    for path, data in changes.items():
        if path.endswith((".js", ".mjs")):
            check = OUTPUT / (Path(path).stem + ".syntax.mjs")
            check.write_bytes(data)
            try:
                subprocess.run(["node", "--check", str(check)], check=True)
            finally:
                check.unlink()
    os.replace(tmp,target)
    manifest={"original":original_hash,"candidate":filehash(target),"runtime":module_name,"overlay":overlay_name}
    (OUTPUT/"manifest.json").write_text(json.dumps(manifest,indent=2),"utf-8")
    print(json.dumps(manifest))
if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True, help="Original resources/server.asar")
    parser.add_argument("--out", type=Path, default=ROOT / "build")
    parser.add_argument("--esbuild", type=Path, default=ROOT / "node_modules/esbuild/bin/esbuild")
    args = parser.parse_args()
    build(args.esbuild, args.base.resolve(), args.out.resolve())
