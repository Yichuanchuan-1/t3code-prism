// Written against the existing model picker context and model option descriptors in T3 0.1.13.
function t3PrismWatchPickerAccessibility(update) {
  const query=matchMedia("(forced-colors: active)");
  query.addEventListener("change",update);
  const release=t3PrismWatchHomeTheme(update);
  return ()=>{release();query.removeEventListener("change",update)};
}
function t3PrismUsePicker(){return t3PrismHomeTheme()&&!matchMedia("(forced-colors: active)").matches}

function T3PrismEffortGate(props) {
  const enabled=Z.useSyncExternalStore(t3PrismWatchPickerAccessibility,t3PrismUsePicker,()=>false);
  const header=Z.useContext(qb);
  const desc=props.control.descriptor;
  const levels=enabled&&!props.locked&&props.control.kind==="select"?Gn(desc):[];
  const selected=levels.length?props.traits.selectValue(desc):null;
  if(levels.length<2 || !levels.some(level=>level.id===selected))return Z.createElement(Xz,props);
  const model=header?.prismModel||header?.modelLabel||"";
  return Z.createElement(T3PrismEffortControl,{key:model+"|"+desc.id,native:props,model,levels,selected});
}
function T3PrismEffortControl({native,model,levels,selected}) {
  const row=Z.useRef(null),track=Z.useRef(null),value=Z.useRef(null),state=Z.useRef(null),controller=Z.useRef(null);
  const [ready,setReady]=Z.useState(false);
  const title=/^zh/i.test(navigator.language)?"推理等级":native.control.descriptor.label;
  Z.useLayoutEffect(()=>{
    state.current={levels,currentEffort:selected,modelName:model,select(id){
      if(id!==selected&&levels.some(level=>level.id===id))native.traits.changeSelect(native.control.descriptor,id);
    }};
  },[levels,selected,model,native]);
  const levelSignature=JSON.stringify(levels.map(({id,label})=>[id,label]));
  Z.useLayoutEffect(()=>{controller.current?.refresh()},[selected,model,levelSignature]);
  Z.useEffect(()=>{
    let canceled=false;
    import("__PRISM_MODULE__").then(({mountCodexEffortSlider})=>{
      if(canceled||!track.current)return;
      const api=mountCodexEffortSlider({container:track.current,row:row.current,valueElement:value.current,
        label:title,seat:{_read:()=>state.current,selectEffort:item=>state.current.select(item.id)}});
      controller.current=api;setReady(true);
    }).catch(()=>{if(!canceled)setReady(false)});
    return ()=>{canceled=true;controller.current?.unmount();controller.current=null};
  },[title]);
  return Z.createElement(Z.Fragment,null,
    ready?null:Z.createElement(Xz,native),
    Z.createElement("div",{ref:row,className:"t3p-effort-control","data-t3p-effort-slider":"",hidden:!ready},
      Z.createElement("div",{className:"ces-ag-effort-head"},
        Z.createElement("span",{className:"ces-ag-effort-title"},title),
        Z.createElement("span",{className:"ces-ag-effort-value",ref:value})),
      Z.createElement("div",{className:"ces-inline",ref:track})));
}
